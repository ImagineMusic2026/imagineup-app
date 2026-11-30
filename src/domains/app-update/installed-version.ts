import { isRunningInExpoGo, requireOptionalNativeModule } from 'expo';
import Constants from 'expo-constants';

let embedded: string | null | undefined;

/**
 * A `version` do app.config embutido no binário: o `manifest` nativo do
 * expo-constants (texto JSON no Android, mapa no iPhone), gravado no build e
 * que o EAS Update não troca. No Expo Go, seria a do próprio Expo Go.
 */
function embeddedVersion(): string | null {
  if (embedded !== undefined) return embedded;
  embedded = null;
  if (isRunningInExpoGo()) return embedded;
  try {
    let manifest: unknown = requireOptionalNativeModule<{ manifest?: unknown }>(
      'ExponentConstants',
    )?.manifest;
    if (typeof manifest === 'string') manifest = JSON.parse(manifest);
    const version =
      typeof manifest === 'object' && manifest !== null
        ? (manifest as { version?: unknown }).version
        : undefined;
    embedded = typeof version === 'string' && version.trim() ? version.trim() : null;
  } catch {
    embedded = null;
  }
  return embedded;
}

/**
 * A versão do app instalado (seção 43): a do binário, pelo app.config
 * embutido nele, e sem ele (o Expo Go) a da config do JS. Só a do binário é
 * certa: a `version` fica fora do fingerprint (seção 39), e um EAS Update
 * leva a config de quando saiu, que pode ser de uma versão mais nova com o
 * mesmo nativo e esconderia o aviso.
 */
export function installedVersion(): string | null {
  return embeddedVersion() ?? Constants.expoConfig?.version ?? null;
}
