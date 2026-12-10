import {
  CircleCheck,
  CircleUser,
  MessageSquareText,
  Sparkles,
  Trophy,
  type LucideIcon,
} from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { LargeTitleHeader } from '@/components/header';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { shareMyDataFile, useDownloadMyDataMutation } from '@/domains/my-data';
import { useIsOnline } from '@/hooks/use-is-online';
import { useStayOnScreen } from '@/hooks/use-stay-on-screen';
import { useTabBarInset } from '@/hooks/use-tab-bar-inset';
import { t, type TranslationKey } from '@/i18n';
import { actionRefusal } from '@/services/api/refusal';
import { haptics } from '@/services/haptics';
import { colors, spacing } from '@/theme';

const CONTENT_ICON_SIZE = 18;
const READY_ICON_SIZE = 40;

/** O que vai no arquivo, em linhas do que o fã reconhece no app (as fontes de 32.3). */
const CONTENTS: readonly { key: TranslationKey; icon: LucideIcon }[] = [
  { key: 'myData.contents.account', icon: CircleUser },
  { key: 'myData.contents.points', icon: Trophy },
  { key: 'myData.contents.activity', icon: Sparkles },
  { key: 'myData.contents.fanClub', icon: MessageSquareText },
];

/**
 * Baixar meus dados (`/meus-dados`, seção 32, 32.20 de
 * docs/arquitetura-api.md; decisão do dono de 10/12/2026, UP-64), na pilha do
 * Perfil, aberta pela linha da seção "Privacidade e segurança" dos Ajustes.
 * Sem desenho, no visual da "Excluir conta": o que vai no arquivo, que o
 * arquivo é do fã, e um botão. O "Gerar arquivo" pede a cópia ao servidor
 * (conta no teto do dia), lê todas as partes, grava o JSON no cache e abre a
 * folha de compartilhar, onde o fã escolhe onde guardar. Enquanto gera, a tela
 * fica presa. Pronto, o "Compartilhar de novo" abre a folha com o mesmo
 * arquivo, sem outro pedido. Sem rede, o botão fica desligado.
 */
export function MyDataScreen() {
  const bottomInset = useTabBarInset();
  const online = useIsOnline();
  const myData = useDownloadMyDataMutation();
  const busy = myData.isPending;
  const [resharing, setResharing] = useState(false);
  const [shareFailed, setShareFailed] = useState(false);
  useStayOnScreen(busy || resharing);

  const ready = myData.isSuccess && myData.file !== null;
  useEffect(() => {
    if (!ready) return;
    haptics.trigger('success');
    AccessibilityInfo.announceForAccessibility(t('myData.ready.announce'));
  }, [ready]);

  const failure = myData.error ? t(actionRefusal(myData.error, 'myData').key) : null;
  useEffect(() => {
    if (!failure) return;
    haptics.trigger('error');
    AccessibilityInfo.announceForAccessibility(failure);
  }, [failure]);

  const generate = (): void => {
    if (busy || !online) return;
    setShareFailed(false);
    myData.download();
  };

  const shareAgain = async (): Promise<void> => {
    if (!myData.file || resharing) return;
    setShareFailed(false);
    setResharing(true);
    try {
      await shareMyDataFile(myData.file);
    } catch {
      setShareFailed(true);
      AccessibilityInfo.announceForAccessibility(t('myData.errors.share'));
    } finally {
      setResharing(false);
    }
  };

  return (
    <Screen scroll bottomInset={bottomInset}>
      <LargeTitleHeader title={t('myData.title')} showBack backDisabled={busy || resharing} />
      <Text variant="bodyLead" color={colors.textBody}>
        {t('myData.lead')}
      </Text>
      <Card style={styles.contents}>
        {CONTENTS.map(({ key, icon }) => (
          <View key={key} style={styles.content}>
            <Icon icon={icon} size={CONTENT_ICON_SIZE} color={colors.textSecondary} />
            <Text variant="body" color={colors.textBody} style={styles.contentText}>
              {t(key)}
            </Text>
          </View>
        ))}
      </Card>
      <Text variant="body" color={colors.textBody} style={styles.keep} testID="my-data-keep">
        {t('myData.keep')}
      </Text>
      <Text variant="bodySmall" color={colors.textMuted} style={styles.format}>
        {t('myData.format')}
      </Text>

      {ready ? (
        <View style={styles.ready} testID="my-data-ready">
          <Icon icon={CircleCheck} size={READY_ICON_SIZE} color={colors.accent} />
          <Text variant="headingSection" accessibilityRole="header" style={styles.center}>
            {t('myData.ready.title')}
          </Text>
          <Text variant="body" color={colors.textBody} style={styles.center}>
            {t('myData.ready.body')}
          </Text>
          <Button
            label={t('myData.ready.share')}
            accessibilityLabel={t('myData.ready.shareLabel')}
            variant="secondary"
            onPress={() => void shareAgain()}
            loading={resharing}
            style={styles.stretch}
            testID="my-data-share-again"
          />
          {shareFailed ? (
            <Text
              variant="caption"
              color={colors.danger}
              style={styles.center}
              testID="my-data-share-error"
            >
              {t('myData.errors.share')}
            </Text>
          ) : null}
        </View>
      ) : (
        <View style={styles.action}>
          {failure ? (
            <Text variant="caption" color={colors.danger} testID="my-data-error">
              {failure}
            </Text>
          ) : null}
          {online ? null : (
            <Text variant="caption" color={colors.textSecondary} testID="my-data-offline">
              {t('myData.offline')}
            </Text>
          )}
          <Button
            label={t('myData.generate')}
            accessibilityLabel={t('myData.generateLabel')}
            onPress={generate}
            loading={busy}
            disabled={!online}
            haptic="confirm"
            testID="my-data-generate"
          />
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  contents: {
    marginTop: spacing.blockGap,
    gap: spacing.md,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  contentText: {
    flex: 1,
  },
  keep: {
    marginTop: spacing.xl,
  },
  format: {
    marginTop: spacing.md,
  },
  action: {
    marginTop: spacing.xl,
    gap: spacing.md,
  },
  ready: {
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.xl,
  },
  center: {
    textAlign: 'center',
  },
  stretch: {
    alignSelf: 'stretch',
    marginTop: spacing.md,
  },
});
