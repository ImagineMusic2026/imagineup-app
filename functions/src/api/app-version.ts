import type { Firestore } from 'firebase-admin/firestore';

// A versão mínima do app (docs/arquitetura-api.md, seção 43): o app pergunta
// ao abrir e ao voltar para a frente e, abaixo dela, mostra o aviso de
// atualizar, com o link da loja. A rota fica fora do login e do App Check,
// como a de saúde: o app de antes da 0.1.2, que não manda o token do aparelho,
// precisa dela justamente quando o `enforce` (27.5) passar a barrá-lo.
//
// O valor mora no documento `config/app`, que a equipe edita no console do
// Firebase (`minimumVersion.android` e `minimumVersion.ios`). Sem o
// documento, ou com um valor fora do formato, não há mínimo.

/** O caminho da rota; só o GET com ele exato. */
export const APP_VERSION_PATH = '/app/version';

/** O documento da configuração do app. */
export const APP_CONFIG_DOC = 'config/app';

/** Quanto cada instância guarda o documento: a troca do mínimo chega em até 1 min. */
export const APP_VERSION_TTL_MS = 60_000;

export type MinimumVersion = { android: string | null; ios: string | null };

/** O formato aceito: até três números ("0.1.2"). */
const VERSION_FORMAT = /^\d{1,4}(\.\d{1,4}){0,2}$/;

function versionOf(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const version = value.trim();
  return VERSION_FORMAT.test(version) ? version : null;
}

/** A versão mínima de cada sistema no documento, ou `null` sem ela. */
export function minimumVersionOf(data: unknown): MinimumVersion {
  const raw =
    typeof data === 'object' && data !== null
      ? (data as { minimumVersion?: unknown }).minimumVersion
      : undefined;
  const byPlatform =
    typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return { android: versionOf(byPlatform.android), ios: versionOf(byPlatform.ios) };
}

export type MinimumVersionSource = () => Promise<MinimumVersion>;

/**
 * A versão mínima com cache na instância. A leitura que falha não fica no
 * cache: o pedido seguinte tenta de novo.
 */
export function createMinimumVersionSource(
  db: Firestore,
  options: { ttlMs?: number; now?: () => number } = {},
): MinimumVersionSource {
  const ttlMs = options.ttlMs ?? APP_VERSION_TTL_MS;
  const now = options.now ?? Date.now;
  let cached: { at: number; value: MinimumVersion } | null = null;
  return async () => {
    if (cached && now() - cached.at < ttlMs) return cached.value;
    const snapshot = await db.doc(APP_CONFIG_DOC).get();
    const value = minimumVersionOf(snapshot.data());
    cached = { at: now(), value };
    return value;
  };
}
