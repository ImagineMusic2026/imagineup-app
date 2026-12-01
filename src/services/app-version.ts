import { isRunningInExpoGo, requireOptionalNativeModule } from 'expo';
import Constants from 'expo-constants';

type ExpoApplication = typeof import('expo-application');

let native: string | null | undefined;

/**
 * A versão do binário pelo `expo-application` (nativo desde a 0.1.2), ou
 * `null`: no Expo Go (que daria a versão do próprio Expo Go) e nos binários de
 * antes, sem o módulo nativo. Nesses, o pacote nem carrega: o JS dele lança
 * ao carregar, e o React Native reporta como erro o módulo que lança, mesmo
 * com o `catch` (seção 42.5).
 */
function nativeAppVersion(): string | null {
  if (native !== undefined) return native;
  native = null;
  if (isRunningInExpoGo() || !requireOptionalNativeModule('ExpoApplication')) return native;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- só com o módulo nativo no binário.
    native = (require('expo-application') as ExpoApplication).nativeApplicationVersion;
  } catch {
    native = null;
  }
  return native;
}

/**
 * A versão do app que está rodando (seção 42): a do binário e, sem ela, a da
 * config do JS. Só a do binário é certa: a `version` fica fora do fingerprint
 * (seção 39), e um EAS Update leva a config de quando saiu, que pode ser de
 * uma versão mais nova com o mesmo nativo.
 */
export function currentAppVersion(): string | null {
  return nativeAppVersion() ?? Constants.expoConfig?.version ?? null;
}
