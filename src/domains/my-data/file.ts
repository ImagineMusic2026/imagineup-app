import { Directory, File, Paths } from 'expo-file-system';
import { Platform, Share } from 'react-native';

import { t } from '@/i18n';
import { loadSharing } from '@/services/sharing';

import { MY_DATA_DIR, MY_DATA_MIME, MY_DATA_UTI } from './consts';
import type { SavedMyDataFile } from './types';

// O arquivo no aparelho: gravado no cache do app (o `expo-file-system`, que já
// vem com o `expo` e está no binário desde sempre) e aberto na folha de
// compartilhar do sistema, onde o fã escolhe onde guardar. A pasta é limpa a
// cada arquivo novo: só o último fica no cache, e o sistema pode apagá-lo.

/** Grava o texto em `<cache>/meus-dados/<nome>`, no lugar do arquivo anterior. */
export function saveMyDataFile(text: string, name: string): SavedMyDataFile {
  const dir = new Directory(Paths.cache, MY_DATA_DIR);
  if (dir.exists) dir.delete();
  dir.create();
  const file = new File(dir, name);
  file.create();
  file.write(text);
  return { uri: file.uri, name };
}

/**
 * Abre a folha de compartilhar com o arquivo: pelo `expo-sharing` (no binário
 * desde a 0.1.3) e, sem ele, pelo `Share` do iOS, que manda arquivo pelo
 * `url`. Num Android sem o `expo-sharing`, não há como mandar o arquivo: erro.
 */
export async function shareMyDataFile(saved: SavedMyDataFile): Promise<void> {
  const sharer = loadSharing();
  if (sharer) {
    await sharer.shareAsync(saved.uri, {
      mimeType: MY_DATA_MIME,
      UTI: MY_DATA_UTI,
      dialogTitle: t('myData.shareTitle'),
    });
    return;
  }
  if (Platform.OS === 'ios') {
    await Share.share({ url: saved.uri });
    return;
  }
  throw new Error('expo-sharing indisponível');
}
