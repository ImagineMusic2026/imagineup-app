import type { Auth } from 'firebase-admin/auth';
import * as logger from 'firebase-functions/logger';

import { clientIp, logAccess } from '../access-log';
import { MISSING_FAN_PHOTO_FILES, runStorageWork } from '../fan-profile/files';
import { createConfigSource } from '../points/config';
import { APP_CHECK_HEADER, appClientOf, checkAppCheck, type AppCheckConfig } from './app-check';
import { APP_VERSION_PATH, createMinimumVersionSource } from './app-version';
import { authenticate } from './auth';
import { ApiHttpError, apiError, toApiHttpError } from './errors';
import { parseIdempotencyKey, requestFingerprint, runIdempotent } from './idempotency';
import { matchRoute, normalizePath } from './router';
import { agendaRoutes } from './routes/agenda';
import { centralRoutes } from './routes/centrals';
import { checkinRoutes } from './routes/checkin';
import { dataExportRoutes } from './routes/data-export';
import { fanClubRoutes } from './routes/fan-clubs';
import { fanRoutes } from './routes/fans';
import { inviteRoutes } from './routes/invites';
import { meRoutes } from './routes/me';
import { missionRoutes } from './routes/missions';
import { moderationRoutes } from './routes/moderation';
import { postRoutes } from './routes/posts';
import { profileRoutes } from './routes/profile';
import { rankingRoutes } from './routes/ranking';
import { rewardRoutes } from './routes/rewards';
import { supportRoutes } from './routes/support';
import type { ApiDeps, ApiRequest, ApiResponse, ApiRoute, ResolvedDeps, RouteInput } from './types';

// API HTTP do app: uma função onRequest com roteador próprio, ID token do
// Firebase em toda rota e Idempotency-Key em toda rota que grava. O contrato
// é docs/arquitetura-api.md; os tipos das respostas, contract.ts.

export { apiError, ApiHttpError, API_ERRORS, type ApiErrorCode } from './errors';
export {
  canonicalJson,
  IDEMPOTENCY_KEY_PATTERN,
  idempotencyDocId,
  parseIdempotencyKey,
  requestFingerprint,
  runIdempotent,
} from './idempotency';
export { matchRoute } from './router';
export {
  APP_CHECK_HEADER,
  APP_CHECK_MODE,
  APP_PLATFORM_HEADER,
  APP_VERSION_HEADER,
  appClientOf,
  checkAppCheck,
  type AppCheckConfig,
  type AppCheckMode,
  type AppClient,
} from './app-check';
export {
  APP_CONFIG_DOC,
  APP_VERSION_PATH,
  createMinimumVersionSource,
  minimumVersionOf,
  type MinimumVersion,
  type MinimumVersionSource,
} from './app-version';
export {
  createRateLimiter,
  RATE_LIMIT_BURST,
  RATE_LIMIT_PER_SECOND,
  type RateLimiter,
} from './rate-limit';
export type * from './types';

/** Rotas de hoje. Cada bloco acrescenta as suas aqui. */
export const API_ROUTES: readonly ApiRoute[] = [
  ...meRoutes,
  ...centralRoutes,
  ...inviteRoutes,
  ...postRoutes,
  ...agendaRoutes,
  ...moderationRoutes,
  ...missionRoutes,
  ...rankingRoutes,
  ...profileRoutes,
  ...fanRoutes,
  ...rewardRoutes,
  ...fanClubRoutes,
  ...supportRoutes,
  ...checkinRoutes,
  ...dataExportRoutes,
];

/** Sem o segredo do convite nas dependências, só as rotas do convite falham (500). */
function missingInviteKey(): string {
  throw new Error('Falta o segredo do convite (inviteKey) nas dependências da API.');
}

/** Sem as contas do Auth nas dependências, só o começo do arquivo dos dados do fã falha (500). */
const MISSING_ACCOUNTS: Pick<Auth, 'getUser'> = {
  getUser: () =>
    Promise.reject(new Error('Faltam as contas do Auth (accounts) nas dependências da API.')),
};

/** Sem App Check nas dependências: desligado, sem ler o cabeçalho. */
const APP_CHECK_OFF: AppCheckConfig = {
  mode: 'off',
  verify: () => Promise.reject(new Error('App Check desligado.')),
};

/** Corpo até 16 KiB, medido em req.rawBody. */
export const MAX_BODY_BYTES = 16 * 1024;

/**
 * A rota de saúde, sem login (docs/arquitetura-api.md, 32.2): só o GET com
 * este caminho exato. Fica fora da API_ROUTES, que passa pelo App Check e
 * pelo login; o POST, o `/health/` e o `/health/x` seguem o caminho de hoje.
 */
const HEALTH_PATH = '/health';

/**
 * O corpo do GET /health. É contrato: o teste de disponibilidade do Cloud
 * Monitoring ("ImagineUP: api no ar", 32.7) confere o texto `"ok":true` no
 * corpo (o `--matcher-content`), e a política "ImagineUP: api fora do ar"
 * (docs/protecao/politicas/api-fora-do-ar.json) dispara quando ele falha em 2
 * ou mais regiões. Mudar o corpo pede o `gcloud monitoring uptime update ...
 * --matcher-content` no mesmo deploy (32.17); os testes conferem o texto
 * exato (32.10).
 */
export const HEALTH_BODY: Readonly<{ ok: true }> = Object.freeze({ ok: true });

/**
 * A linha `api` sai só no pedido com erro (status 400 ou mais), no lento (a
 * partir deste tempo no handler), na resposta repetida pela chave de
 * idempotência e na amostra dos outros (31.15). O pedido comum fica só com a
 * linha `acesso`, que vai ao bucket do registro de acesso.
 */
export const SLOW_REQUEST_MS = 1000;

/**
 * A amostra da linha `api` entre os pedidos comuns: 1 em cada 100. Ela mostra
 * a mistura das rotas e o tempo dos pedidos que deram certo; nas contas, cada
 * linha da amostra vale 100 pedidos (31.15).
 */
export const API_LINE_SAMPLE_RATE = 0.01;

function sampleApiLineAtRandom(): boolean {
  return Math.random() < API_LINE_SAMPLE_RATE;
}

/**
 * O `details.reason` que vai para a linha do log (seção 30, decisão 13): só no
 * formato fechado dos motivos, para nem no futuro um texto do cliente chegar
 * ao log.
 */
const LOGGED_REASON = /^[a-z_]{1,40}$/;

/** O código e o motivo da recusa para a linha do log; nunca o texto nem o `details.field`. */
function refusalOf(failure: ApiHttpError): { code: string; reason?: string } {
  const reason = failure.details?.reason;
  return typeof reason === 'string' && LOGGED_REASON.test(reason)
    ? { code: failure.code, reason }
    : { code: failure.code };
}

function send(
  res: ApiResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
) {
  res.status(status);
  res.set('Content-Type', 'application/json; charset=utf-8');
  res.set('Cache-Control', 'no-store');
  for (const [name, value] of Object.entries(headers)) res.set(name, value);
  res.json(body);
}

function queryOf(req: ApiRequest): Record<string, unknown> {
  return typeof req.query === 'object' && req.query !== null ? req.query : {};
}

/**
 * O handler que o onRequest recebe. As dependências vêm de fora para os
 * testes trocarem o relógio, o sorteio do shard e a configuração; `routes`
 * troca a tabela (os testes de emulador acrescentam uma rota que grava).
 */
export function createApiHandler(deps: ApiDeps, routes: readonly ApiRoute[] = API_ROUTES) {
  const resolved: ResolvedDeps = {
    db: deps.db,
    auth: deps.auth,
    accounts: deps.accounts ?? MISSING_ACCOUNTS,
    now: deps.now ?? Date.now,
    random: deps.random ?? Math.random,
    config: deps.config ?? createConfigSource(deps.db),
    inviteKey: deps.inviteKey ?? missingInviteKey,
    files: deps.files ?? MISSING_FAN_PHOTO_FILES,
    rateLimiter: deps.rateLimiter ?? null,
    appCheck: deps.appCheck ?? APP_CHECK_OFF,
    minimumVersion: deps.minimumVersion ?? createMinimumVersionSource(deps.db),
    sampleApiLine: deps.sampleApiLine ?? sampleApiLineAtRandom,
  };

  return async (req: ApiRequest, res: ApiResponse): Promise<void> => {
    // A rota de saúde (32.2), antes de tudo: sem o IP, o tamanho do corpo, o
    // App Check, o token, o ritmo e o Firestore, e sem as linhas `acesso` e
    // `api` (decisão 18 de 32.1: a sonda não é acesso de quem usa o app).
    if (req.method.toUpperCase() === 'GET' && req.path === HEALTH_PATH) {
      send(res, 200, HEALTH_BODY);
      return;
    }

    // A versão mínima do app (seção 43), também antes de tudo: sem o login e
    // sem o App Check, para o app de antes do token do aparelho saber que
    // precisa atualizar mesmo com o `enforce`, e sem as linhas `acesso` e
    // `api`, porque o app pergunta a cada abertura. A leitura que falha é 503.
    if (req.method.toUpperCase() === 'GET' && req.path === APP_VERSION_PATH) {
      try {
        send(res, 200, { minimumVersion: await resolved.minimumVersion() });
      } catch (error) {
        logger.warn('api: versão mínima do app indisponível', { error: String(error) });
        const failure = new ApiHttpError('unavailable', undefined, { 'Retry-After': '30' });
        send(res, failure.status, failure.body(), failure.headers);
      }
      return;
    }

    const started = Date.now();
    const method = req.method.toUpperCase();
    // O IP da linha `acesso` (31.6), antes da rota: o pedido recusado também sai.
    const ip = clientIp(req);
    let route = 'unmatched';
    let uid: string | null = null;
    let status = 500;
    let replayed = false;
    // Só na resposta de erro: a linha de sucesso fica como era.
    let refusal: { code: string; reason?: string } | null = null;

    try {
      const match = matchRoute(routes, method, req.path);
      if (match.kind === 'not_found') throw apiError('not_found');
      if (match.kind === 'invalid') throw apiError('invalid_request');
      if (match.kind === 'method_not_allowed') {
        throw new ApiHttpError('method_not_allowed', undefined, { Allow: match.allow.join(', ') });
      }
      const target = match.route;
      route = `${target.method} ${target.pattern}`;

      if ((req.rawBody?.length ?? 0) > MAX_BODY_BYTES) throw apiError('payload_too_large');
      // Com a versão e o sistema do app, que separam no log do `monitor` a build
      // que deveria mandar o token das de antes (seção 42).
      await checkAppCheck(resolved.appCheck, req.get(APP_CHECK_HEADER), logger, {
        route,
        ...appClientOf((name) => req.get(name)),
      });
      const caller = await authenticate(resolved.auth, req.get('Authorization'));
      uid = caller.uid;
      // O ritmo conta depois do login, por fã, com o relógio de verdade: o
      // `now` das dependências fica parado em alguns testes (27.3).
      const wait = resolved.rateLimiter?.take(uid, Date.now()) ?? null;
      if (wait !== null) {
        throw new ApiHttpError('rate_limited', undefined, { 'Retry-After': String(wait) });
      }
      const key = target.writes ? parseIdempotencyKey(req.get('Idempotency-Key')) : null;

      const input: RouteInput = { params: match.params, query: queryOf(req), body: req.body };
      target.validate?.(input);
      const now = resolved.now();
      const base = { ...input, uid, email: caller.email, now, deps: resolved };

      if (!target.writes) {
        status = 200;
        send(res, status, await target.handle(base));
        return;
      }

      const { points, game } = await resolved.config.get();
      const callerUid = uid;
      const result = await runIdempotent(
        resolved,
        {
          uid: callerUid,
          key: key!,
          route,
          fingerprint: requestFingerprint(method, normalizePath(req.path), req.body),
          now,
          config: points,
          game,
          allowSuspended: target.allowSuspended === true,
        },
        ({ tx, fan, award, profile }) =>
          target.handle({ ...base, uid: callerUid, tx, fan, award, profile }),
      );
      status = result.status;
      replayed = result.replayed;
      // Os arquivos da rota (apagar e trocar o token), também na repetição: nunca lança.
      if (result.storageWork) await runStorageWork(resolved.files, result.storageWork);
      send(res, status, result.body, replayed ? { 'Idempotency-Replayed': 'true' } : {});
    } catch (error) {
      const { error: apiFailure, unexpected } = toApiHttpError(error);
      status = apiFailure.status;
      refusal = refusalOf(apiFailure);
      if (unexpected) {
        // Nunca o token, o corpo nem texto do fã: rota, uid e a mensagem do erro.
        logger.error('api: erro inesperado', {
          route,
          uid,
          error: error instanceof Error ? error.message : String(error),
        });
      }
      send(res, status, apiFailure.body(), apiFailure.headers);
    } finally {
      // Todo pedido que chega ao handler escreve a linha `acesso` (31.6), menos
      // o GET /health, que sai antes (32.1, decisão 18). O uid só vem depois
      // do token: a recusa que vem antes dele sai com null, mesmo com login.
      // O que o runtime ou o Cloud Run respondem antes do handler fica sem
      // ela (31.9). Ela vem antes da `api`, a última do pedido quando sai.
      logAccess(ip, uid);
      // A `api` só no erro, no lento, na repetição e na amostra (31.15). O
      // sorteio vem por último: o pedido que já escreve a linha não sorteia.
      const ms = Date.now() - started;
      if (status >= 400 || ms >= SLOW_REQUEST_MS || replayed || resolved.sampleApiLine()) {
        logger.info('api', { method, route, status, ms, uid, replayed, ...refusal });
      }
    }
  };
}
