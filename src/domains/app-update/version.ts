import type { MinimumVersion } from './types';

/** O formato aceito, o mesmo do servidor: até três números ("0.1.2"). */
const VERSION_FORMAT = /^\d{1,4}(\.\d{1,4}){0,2}$/;

/** Os números da versão ("0.1.2" vira [0, 1, 2]), ou `null` fora do formato. */
export function versionParts(version: string): number[] | null {
  const trimmed = version.trim();
  return VERSION_FORMAT.test(trimmed) ? trimmed.split('.').map(Number) : null;
}

/** Negativo, zero ou positivo, como no `sort`. A parte que falta vale 0: "0.1" é "0.1.0". */
export function compareVersions(a: readonly number[], b: readonly number[]): number {
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/**
 * A versão instalada está abaixo da mínima? Sem uma das duas, ou com uma fora
 * do formato, não: o aviso nunca aparece por engano.
 */
export function isBelowMinimum(installed: string | null, minimum: string | null): boolean {
  if (!installed || !minimum) return false;
  const current = versionParts(installed);
  const required = versionParts(minimum);
  return current !== null && required !== null && compareVersions(current, required) < 0;
}

/** O mínimo do sistema que está rodando (o `Platform.OS`); outro sistema não tem. */
export function minimumFor(platform: string, minimum: MinimumVersion | undefined): string | null {
  if (!minimum) return null;
  if (platform === 'android') return minimum.android;
  if (platform === 'ios') return minimum.ios;
  return null;
}

/** O corpo do `GET /app/version`, conferido: o que vier fora do formato vale como sem mínimo. */
export function parseMinimumVersion(body: unknown): MinimumVersion {
  const raw =
    typeof body === 'object' && body !== null
      ? (body as { minimumVersion?: unknown }).minimumVersion
      : undefined;
  const byPlatform =
    typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const pick = (value: unknown): string | null =>
    typeof value === 'string' && versionParts(value) ? value.trim() : null;
  return { android: pick(byPlatform.android), ios: pick(byPlatform.ios) };
}
