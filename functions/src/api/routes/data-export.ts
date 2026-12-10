import {
  fanAccount,
  parseAfter,
  parsePart,
  readExportPage,
  readExportStart,
  selfExportOpen,
  startSelfExport,
  type ExportPage,
  type ExportRecord,
  type FanDataPart,
  type InvalidExportField,
} from '../../fan-data';
import type { DataExportStart } from '../contract';
import { apiError } from '../errors';
import { IDEMPOTENCY_KEY_PATTERN, idempotencyDocId } from '../idempotency';
import type { ApiRoute, ReadContext, RouteInput } from '../types';
import { queryText } from './paging';

// A cópia dos dados pedida pelo próprio fã no app (seção 32, 32.20 de
// docs/arquitetura-api.md; decisão do dono de 10/12/2026, UP-64). O mesmo
// arquivo do painel (`exportFanData`), com o uid só do token: nenhuma rota
// aceita uid nem e-mail no pedido.
//
// 1. `POST /me/data-export`, no runIdempotent: conta no teto do dia
//    `data_export` (3 por padrão), audita `fan.data.exported` e responde só a
//    hora do fim da janela. A chave guardada não leva nada do arquivo.
// 2. `GET /me/data-export?key=<a chave do POST>`: o começo do arquivo, como a
//    primeira chamada do painel.
// 3. `GET /me/data-export/:part?key=...&after=...`: as páginas das partes
//    longas, de até 500.
// As leituras valem por uma hora depois do POST, pela chave dele: sem ela, de
// outro fã ou depois da hora, 409 `data_export_expired`, e o app pede de novo.

/** A rota do começo, como o runIdempotent guarda na chave (`route`). */
const START_ROUTE = 'POST /me/data-export';

/** A recusa das entradas das páginas, no formato da `api`. */
const invalidField: InvalidExportField = (field) => apiError('invalid_request', { field });

/** A chave de idempotência do POST, no `key`; sem ela ou fora do formato, 400 com o campo. */
function exportKey(input: RouteInput): string {
  const key = queryText(input.query, 'key');
  if (key === undefined || !IDEMPOTENCY_KEY_PATTERN.test(key)) {
    throw apiError('invalid_request', { field: 'key' });
  }
  return key;
}

/** A parte do caminho e o `after` da busca, conferidos como no painel. */
function pageInput(input: RouteInput): { part: FanDataPart; after: string | null } {
  const part = parsePart(input.params.part, invalidField);
  return { part, after: parseAfter(part, queryText(input.query, 'after'), invalidField) };
}

/**
 * Confere que o fã começou esta cópia há no máximo uma hora: a chave do POST
 * dele, gravada com sucesso. A chave mora em `idempotency/{sha(uid, key)}`, e
 * a de outro fã nunca é achada com o uid deste.
 */
async function requireOpenExport(ctx: ReadContext, key: string): Promise<void> {
  const saved = await ctx.deps.db
    .collection('idempotency')
    .doc(idempotencyDocId(ctx.uid, key))
    .get();
  const createdAt = saved.get('createdAt') as { toMillis?: () => number } | undefined;
  const open =
    saved.exists &&
    saved.get('uid') === ctx.uid &&
    saved.get('route') === START_ROUTE &&
    saved.get('status') === 200 &&
    typeof createdAt?.toMillis === 'function' &&
    selfExportOpen(createdAt.toMillis(), ctx.now);
  if (!open) throw apiError('data_export_expired');
}

export const dataExportRoutes: ApiRoute[] = [
  {
    // O suspenso também pede (`allowSuspended`): a cópia dos dados é um
    // direito do titular (LGPD, art. 18), como a exclusão da conta. O corpo é
    // ignorado; o teto do dia segura o abuso.
    method: 'POST',
    pattern: '/me/data-export',
    writes: true,
    allowSuspended: true,
    async handle(ctx) {
      const { plan, body } = await startSelfExport(ctx.tx, ctx.deps.db, {
        fan: ctx.fan,
        award: ctx.award,
      });
      const result: DataExportStart = body;
      return { body: result, plan };
    },
  },
  {
    // O começo do arquivo: a conta do Auth (sem ela, 404 `fan_not_found`), os
    // documentos únicos, as listas curtas, as denúncias e `partes`.
    method: 'GET',
    pattern: '/me/data-export',
    writes: false,
    validate: (input) => void exportKey(input),
    async handle(ctx): Promise<ExportRecord> {
      await requireOpenExport(ctx, exportKey(ctx));
      const user = await fanAccount(ctx.deps.accounts, ctx.uid);
      if (user === null) throw apiError('fan_not_found');
      return readExportStart(ctx.deps.db, ctx.uid, user, ctx.now);
    },
  },
  {
    // Uma página de uma parte longa: a parte de `partes`, e o `after` da
    // página anterior (o caminho, nos comentários dos posts).
    method: 'GET',
    pattern: '/me/data-export/:part',
    writes: false,
    validate: (input) => {
      exportKey(input);
      pageInput(input);
    },
    async handle(ctx): Promise<ExportPage> {
      await requireOpenExport(ctx, exportKey(ctx));
      const { part, after } = pageInput(ctx);
      return readExportPage(ctx.deps.db, ctx.uid, part, after);
    },
  },
];
