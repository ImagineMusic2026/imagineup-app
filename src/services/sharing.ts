import { requireOptionalNativeModule } from 'expo';

/**
 * O `expo-sharing`, que manda um arquivo pela folha de compartilhar do sistema
 * (o `Share` do React Native só manda texto no Android). No iOS, o `UTI` diz o
 * tipo do arquivo às opções da folha (o `public.json`, no arquivo dos dados).
 */
export interface SharingModule {
  shareAsync: (
    url: string,
    options?: { mimeType?: string; dialogTitle?: string; UTI?: string },
  ) => Promise<void>;
}

let sharing: SharingModule | null | undefined;

/**
 * O `expo-sharing` só com o nativo presente (a partir da 0.1.3): num binário
 * sem ele, o `import` quebraria o app inteiro, e quem chama tem o caminho de
 * volta dele (o ranking volta ao texto; a cópia dos dados, ao `Share` do iOS).
 * Lido uma vez por carga do app.
 */
export function loadSharing(): SharingModule | null {
  if (sharing !== undefined) return sharing;
  sharing = requireOptionalNativeModule('ExpoSharing')
    ? // eslint-disable-next-line @typescript-eslint/no-require-imports -- só com o módulo nativo presente.
      (require('expo-sharing') as SharingModule)
    : null;
  return sharing;
}
