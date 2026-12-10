import { Timestamp, type Firestore, type Transaction } from 'firebase-admin/firestore';

import { countDailyAction, enforceDailyCap } from '../moderation/caps';
import { planAwards, type AwardContext, type AwardPlan, type FanContext } from '../points/award';
import { writeAudit } from '../staff/service';

// A cópia dos dados pedida pelo próprio fã no app (seção 32, 32.20 de
// docs/arquitetura-api.md; decisão do dono de 10/12/2026, UP-64). O fã que
// entrou com a Apple e escondeu o e-mail tem um endereço de retransmissão que
// ninguém da equipe vê, e a mensagem da equipe a ele não chega (39.3): o
// pedido pelo painel, com o e-mail digitado (decisão 10), não serve. No app,
// o login prova a conta, e o uid sai só do token.
//
// O começo (`POST /me/data-export`, no runIdempotent) conta no teto do dia
// `data_export` e audita, como a primeira chamada do painel; as leituras
// (`GET /me/data-export` e as páginas) montam o mesmo arquivo pelas funções
// de read.ts e valem por uma hora depois do começo (a conferência mora na
// rota, que lê a chave de idempotência dele).

/** Por quanto tempo, depois do começo, o fã lê o arquivo e as páginas sem contar de novo. */
export const DATA_EXPORT_WINDOW_MS = 60 * 60 * 1000;

/**
 * O nome de quem pediu na auditoria (`staffAudit`, que os Logs do painel
 * mostram): o próprio fã, sem o nome dele, como o "Virada automática" do
 * ranking. O uid vai no `actorUid`, no `targetUid` e no `details`.
 */
export const SELF_EXPORT_ACTOR_NAME = 'O próprio fã, pelo app';

/** A resposta do começo: a hora até quando as leituras valem, em ISO. */
export type SelfExportStart = { status: 'started'; expiresAt: string };

export type SelfExportOutcome = { plan: AwardPlan; body: SelfExportStart };

/**
 * O começo da cópia, na transação do runIdempotent: o teto do dia (o 429 vem
 * antes, sem gravar), o planAwards sem lançamento, a soma no contador do dia e
 * a auditoria `fan.data.exported` com só o uid (decisão 12), com o próprio fã
 * como autor. Nada do arquivo passa por aqui: a resposta, guardada na chave de
 * idempotência, só leva a hora do fim da janela.
 */
export async function startSelfExport(
  tx: Transaction,
  db: Firestore,
  options: { fan: FanContext; award: AwardContext },
): Promise<SelfExportOutcome> {
  const { fan, award } = options;
  enforceDailyCap(fan, award, 'data_export');
  const plan = await planAwards(tx, db, [{ uid: fan.uid, fan, entries: [] }], award);
  countDailyAction(plan, fan, award, 'data_export');
  writeAudit(
    tx,
    db,
    {
      action: 'fan.data.exported',
      actorUid: fan.uid,
      actorName: SELF_EXPORT_ACTOR_NAME,
      targetEmail: '',
      targetUid: fan.uid,
      details: { uid: fan.uid },
    },
    Timestamp.fromMillis(award.now),
  );
  return {
    plan,
    body: {
      status: 'started',
      expiresAt: new Date(award.now + DATA_EXPORT_WINDOW_MS).toISOString(),
    },
  };
}

/**
 * Se as leituras ainda valem: o começo gravou há no máximo uma hora. No limite
 * exato, vale; um instante depois, não. O começo no futuro (o relógio de outra
 * instância um pouco à frente) vale.
 */
export function selfExportOpen(startedAt: number, now: number): boolean {
  return now - startedAt <= DATA_EXPORT_WINDOW_MS;
}
