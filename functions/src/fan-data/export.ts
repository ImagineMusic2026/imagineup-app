import type { Auth } from 'firebase-admin/auth';
import { Timestamp, type Firestore, type Transaction } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/https';

import { dayKey } from '../day';
import { parseLookupEmail } from '../fan-profile/panel';
import {
  addStaffLimit,
  checkStaffLimit,
  parseStaffLimit,
  readStaffLimit,
  staffLimitRef,
  type StaffLimitCheck,
} from '../staff/limits';
import { requestFields } from '../staff/model';
import { directRead, readPanelAdmin, transactionRead, type PanelActor } from '../staff/panel-actor';
import { panelError, targetFanUid } from '../staff/panel-errors';
import { writeAudit, type AuditAction, type CallerAuth } from '../staff/service';
import { isRecentLogin, parseAfter, parsePart, sameEmail, type ExportRecord } from './model';
import { fanAccount, readExportPage, readExportStart, type ExportPage } from './read';
import type { FanDataPart } from './sources';

// A exportação dos dados de um fã pela LGPD (seção 32, decisões 6, 7, 10, 12
// e 13, 32.2 e 32.4 de docs/arquitetura-api.md): a callable `exportFanData`,
// só de admin. A primeira chamada (sem `part`) confere o e-mail da conta e o
// login recente, conta no teto do dia, audita e devolve o começo do arquivo,
// com a conta, os documentos únicos e as listas curtas, e as denúncias
// inteiras, lidas em páginas internas de 500. As partes longas vêm depois, em
// páginas de até 500 (`part` e `after`), só com o admin: sem teto e sem
// auditoria, porque trazem o que o admin já lê pelas regras. O que vai ao
// arquivo sai da `FAN_DATA_SOURCES`, com o `omit` de cada fonte. Nada fica
// guardado no servidor, e nada do arquivo vai ao log. As leituras do arquivo
// moram em read.ts, divididas com as rotas do próprio fã na `api` (32.20). O
// que as duas callables dividem (as dependências, o login recente e a
// auditoria) mora aqui, e a exclusão (delete.ts) usa daqui.

export type FanDataDeps = {
  db: Firestore;
  auth: Pick<Auth, 'getUser' | 'deleteUser'>;
  /** Relógio em ms; os testes fixam. */
  now?: () => number;
};

export const clock = (deps: { now?: () => number }) => (deps.now ?? Date.now)();

/** O login de quem chama tem até 10 minutos (decisão 10); senão `recent-login-required`. */
export function requireRecentLogin(caller: CallerAuth | undefined, now: number): void {
  if (!isRecentLogin(caller?.token.auth_time, now)) throw panelError('recent-login-required');
}

/** A recusa do teto do dia dos pedidos de dados, com o número dele em `details.max`. */
export function staffLimitError(check: Extract<StaffLimitCheck, { ok: false }>): HttpsError {
  if (check.reason === 'export-daily-limit' || check.reason === 'deletion-daily-limit') {
    return panelError(check.reason, { max: check.max });
  }
  // O ajuste e a busca por e-mail têm as recusas deles e não passam por aqui.
  return new HttpsError('internal', `Recusa do teto fora dos pedidos de dados: ${check.reason}`);
}

/**
 * A auditoria dos pedidos de dados (decisão 12): só o uid em `details`, o
 * alvo `fan:<uid>` pelo prefixo `fan.` e o `targetEmail` vazio. Nunca o
 * e-mail digitado nem o da conta.
 */
export function auditFanData(
  tx: Transaction,
  db: Firestore,
  action: Extract<AuditAction, 'fan.data.exported' | 'fan.account.deleted'>,
  actor: PanelActor,
  uid: string,
  now: number,
): void {
  writeAudit(
    tx,
    db,
    {
      action,
      actorUid: actor.uid,
      actorName: actor.name,
      targetEmail: '',
      targetUid: uid,
      details: { uid },
    },
    Timestamp.fromMillis(now),
  );
}

/**
 * A primeira chamada (32.4): o admin e o login recente; o teto do dia, fora
 * de transação; a conta do Auth (sem ela, `fan-not-found`) e o e-mail
 * digitado contra o dela (`email-mismatch`); as leituras, fora de transação;
 * e uma transação curta com o admin relido, o teto relido e somado e a
 * auditoria `fan.data.exported`. Se a transação falhar, nada sai.
 */
async function exportStart(
  deps: FanDataDeps,
  caller: CallerAuth | undefined,
  uid: string,
  email: string,
): Promise<ExportRecord> {
  const { db } = deps;
  const admin = await readPanelAdmin(directRead, db, caller);
  const now = clock(deps);
  requireRecentLogin(caller, now);
  const used = parseStaffLimit((await staffLimitRef(db, admin.uid, now).get()).data(), dayKey(now));
  const before = checkStaffLimit(used, { kind: 'data-export' });
  if (!before.ok) throw staffLimitError(before);

  const user = await fanAccount(deps.auth, uid);
  if (user === null) throw panelError('fan-not-found');
  if (!sameEmail(user.email, email)) throw panelError('email-mismatch');

  const start = await readExportStart(db, uid, user, now);

  await db.runTransaction(async (tx) => {
    const actor = await readPanelAdmin(transactionRead(tx), db, caller);
    const limit = checkStaffLimit(await readStaffLimit(tx, db, actor.uid, now), {
      kind: 'data-export',
    });
    if (!limit.ok) throw staffLimitError(limit);
    addStaffLimit(tx, db, actor.uid, now, limit.next);
    auditFanData(tx, db, 'fan.data.exported', actor, uid, now);
  });

  return start;
}

/**
 * Uma página de uma parte longa (32.4): só o admin, sem login recente, sem
 * teto e sem auditoria (decisão 12). A leitura é a de `readExportPage`
 * (read.ts), a mesma das rotas do fã.
 */
async function exportPage(
  deps: FanDataDeps,
  caller: CallerAuth | undefined,
  uid: string,
  part: FanDataPart,
  after: string | null,
): Promise<ExportPage> {
  const { db } = deps;
  await readPanelAdmin(directRead, db, caller);
  return readExportPage(db, uid, part, after);
}

/**
 * exportFanData (32.2): sem `part`, a primeira chamada, com `{ uid, email }`;
 * com `part`, uma página, com `{ uid, part, after? }`. As recusas vêm na ordem
 * de 32.2: o login, o uid, a própria conta (`self`), o e-mail, a parte e o
 * `after`, e então o acesso de admin.
 */
export async function exportFanData(
  deps: FanDataDeps,
  caller: CallerAuth | undefined,
  data: unknown,
): Promise<ExportRecord | ExportPage> {
  const input = requestFields(data);
  const uid = targetFanUid(caller, input.uid);
  if (input.part === undefined) {
    const email = parseLookupEmail(input.email);
    return exportStart(deps, caller, uid, email);
  }
  const part = parsePart(input.part);
  const after = parseAfter(part, input.after);
  return exportPage(deps, caller, uid, part, after);
}
