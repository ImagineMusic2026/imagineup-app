import { apiError, ApiHttpError } from './errors';

// App Check na função api (proteção contra abuso, docs/arquitetura-api.md,
// 27.5): o token do aparelho no cabeçalho X-Firebase-AppCheck, conferido pelo
// firebase-admin. Desligado até a 0.1.2, a primeira build que manda o token:
// o React Native Firebase pega o atestado do aparelho (Play Integrity, App
// Attest), e o app o manda em todo pedido, com a versão e o sistema (seção
// 42). As builds de antes e o Expo Go chegam sem ele. Em `monitor` desde a
// 0.1.2 nas lojas (42.11).
// Os três modos:
// - off: não lê o cabeçalho;
// - monitor: confere e só registra no log o pedido sem token ou com token
//   inválido, para medir antes de exigir;
// - enforce: recusa esses pedidos com 403 `app_check_failed`; a falha ao
//   buscar as chaves do Google é 503 `unavailable`, e o app tenta de novo.
// Trocar o modo é trocar APP_CHECK_MODE e publicar a api.

export type AppCheckMode = 'off' | 'monitor' | 'enforce';

/**
 * O modo de hoje: `monitor` desde a 0.1.2 nas lojas, a primeira build que
 * manda o token (42.11). Passa a `enforce` quando as builds de antes saírem de
 * uso, com a métrica de log e o alerta de 27.5.
 */
export const APP_CHECK_MODE: AppCheckMode = 'monitor';

export const APP_CHECK_HEADER = 'X-Firebase-AppCheck';

/** A versão e o sistema do app, que ele manda desde a 0.1.2 (seção 42); as builds de antes, não. */
export const APP_VERSION_HEADER = 'X-App-Version';
export const APP_PLATFORM_HEADER = 'X-App-Platform';

/** O tamanho máximo de cada um no log: o cabeçalho vem do aparelho e pode trazer qualquer coisa. */
const APP_CLIENT_FIELD_MAX = 32;

export type AppClient = { version: string | null; platform: string | null };

/**
 * A versão e o sistema do app no pedido, para o log do `monitor` separar a
 * build que deveria mandar o token das de antes (`null`, sem os cabeçalhos).
 */
export function appClientOf(header: (name: string) => string | undefined): AppClient {
  const field = (name: string): string | null => {
    const value = header(name)?.trim();
    return value ? value.slice(0, APP_CLIENT_FIELD_MAX) : null;
  };
  return { version: field(APP_VERSION_HEADER), platform: field(APP_PLATFORM_HEADER) };
}

/** Confere o token (o `getAppCheck().verifyToken` na função; os testes trocam). Lança se não vale. */
export type AppCheckVerifier = (token: string) => Promise<unknown>;

export type AppCheckConfig = { mode: AppCheckMode; verify: AppCheckVerifier };

export type AppCheckProblem = 'missing' | 'invalid' | 'unavailable';

/**
 * A falha ao buscar as chaves públicas do App Check: o firebase-admin devolve
 * com o código de token inválido e a causa `key-fetch-error`. Como no ID token
 * (Armadilhas), é indisponibilidade do Google, e não do aparelho.
 */
function isKeyFetchFailure(error: unknown): boolean {
  const cause = (error as { cause?: { code?: unknown } } | null)?.cause;
  return cause?.code === 'key-fetch-error';
}

type Log = { warn: (message: string, data: Record<string, unknown>) => void };

/**
 * Confere o App Check do pedido pelo modo. Em `monitor`, o problema vai para o
 * log e o pedido segue; em `enforce`, lança o 403. Devolve o problema (ou
 * null) para quem chama registrar.
 */
export async function checkAppCheck(
  config: AppCheckConfig,
  token: string | undefined,
  log: Log,
  context: Record<string, unknown> = {},
): Promise<AppCheckProblem | null> {
  if (config.mode === 'off') return null;
  let problem: AppCheckProblem | null = null;
  if (!token) problem = 'missing';
  else {
    try {
      await config.verify(token);
    } catch (error) {
      problem = isKeyFetchFailure(error) ? 'unavailable' : 'invalid';
    }
  }
  if (!problem) return null;
  if (config.mode === 'enforce') {
    if (problem === 'unavailable') {
      throw new ApiHttpError('unavailable', undefined, { 'Retry-After': '1' });
    }
    throw apiError('app_check_failed', { reason: problem });
  }
  log.warn('api: pedido sem App Check válido', { problem, ...context });
  return problem;
}
