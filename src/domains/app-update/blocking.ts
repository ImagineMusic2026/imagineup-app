import { Platform } from 'react-native';

import { installedVersion } from './installed-version';
import type { MinimumVersion } from './types';
import { isBelowMinimum, minimumFor } from './version';

/** O mínimo (o guardado ou o que acabou de chegar) barra o app instalado neste sistema? */
export function blocksInstalledApp(minimum: MinimumVersion | undefined): boolean {
  return isBelowMinimum(installedVersion(), minimumFor(Platform.OS, minimum));
}
