import { RefreshCw } from 'lucide-react-native';
import { Linking, Platform, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { Logo } from '@/components/logo';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { STORE_URLS } from '@/config/links';
import { t } from '@/i18n';
import { colors, spacing } from '@/theme';

import { installedVersion } from '../installed-version';

const ICON_SIZE = 28;
const LOGO_HEIGHT = 20;

function openStore(): void {
  const url = Platform.OS === 'ios' ? STORE_URLS.ios : STORE_URLS.android;
  Linking.openURL(url).catch(() => undefined);
}

/**
 * "Atualize o ImagineUP" (seção 43): no lugar do app inteiro quando a versão
 * instalada está abaixo da mínima. Sem saída de propósito: com o App Check
 * exigido (27.5), a versão de antes não fala mais com o servidor. O botão
 * abre a página do app na loja do sistema.
 */
export function UpdateRequiredScreen() {
  const version = installedVersion();
  return (
    <Screen contentStyle={styles.content}>
      <Logo height={LOGO_HEIGHT} style={styles.logo} />
      <View style={styles.body}>
        <Icon icon={RefreshCw} size={ICON_SIZE} color={colors.accent} />
        <Text variant="titlePage" accessibilityRole="header" style={styles.centered}>
          {t('appUpdate.title')}
        </Text>
        <Text variant="bodyLead" color={colors.textSecondary} style={styles.centered}>
          {t('appUpdate.message')}
        </Text>
        {version ? (
          <Text variant="bodySmall" color={colors.textTertiary} style={styles.centered}>
            {t('appUpdate.installed', { version })}
          </Text>
        ) : null}
      </View>
      <Button label={t('appUpdate.action')} onPress={openStore} size="lg" style={styles.action} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    flex: 1,
    paddingBottom: spacing.xl,
  },
  logo: {
    alignSelf: 'center',
    marginTop: spacing.lg,
  },
  body: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
  },
  centered: {
    textAlign: 'center',
  },
  action: {
    alignSelf: 'stretch',
  },
});
