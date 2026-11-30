/** As chaves da versão mínima do app (seção 43), num arquivo sem dependências. */
export const appUpdateKeys = {
  all: ['app-update'] as const,
  /** A versão mínima de cada sistema (`GET /app/version`). */
  minimumVersion: () => [...appUpdateKeys.all, 'minimum-version'] as const,
};
