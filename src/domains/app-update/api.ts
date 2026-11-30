import { apiUrl } from '@/config/env';

import { MINIMUM_VERSION_PATH, MINIMUM_VERSION_TIMEOUT_MS } from './consts';
import type { MinimumVersion } from './types';
import { parseMinimumVersion } from './version';

const NO_MINIMUM: MinimumVersion = { android: null, ios: null };

/**
 * A versão mínima do app (`GET /app/version`, seção 43), por um `fetch` à
 * parte do cliente da API: sem o token da sessão, que espera o
 * `authStateReady` (a primeira resposta do Auth pode levar até 60 s no
 * React Native), e sem o App Check. A `api` de antes da rota (o 404) vale
 * como sem mínimo; outra falha lança, e a consulta fica com o que já sabia.
 */
export async function fetchMinimumVersion(
  baseUrl: string | undefined = apiUrl,
): Promise<MinimumVersion> {
  if (!baseUrl) return NO_MINIMUM;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MINIMUM_VERSION_TIMEOUT_MS);
  try {
    const response = await fetch(`${baseUrl.replace(/\/+$/, '')}${MINIMUM_VERSION_PATH}`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (response.status === 404) return NO_MINIMUM;
    if (!response.ok) throw new Error(`GET ${MINIMUM_VERSION_PATH}: ${response.status}`);
    return parseMinimumVersion(await response.json());
  } finally {
    clearTimeout(timer);
  }
}
