import { router } from 'expo-router';
import {
  Ban,
  CircleAlert,
  FileDown,
  FileText,
  KeyRound,
  Lightbulb,
  LogOut,
  Mail,
  MessageCircle,
  MessageSquareText,
  ScrollText,
  Shield,
  Ticket,
  UserCheck,
  UserPen,
} from 'lucide-react-native';
import { useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';

import { LargeTitleHeader } from '@/components/header';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { PRIVACY_URL, SUPPORT_EMAIL, TERMS_URL } from '@/config/links';
import { inviteWindowOpen, useSignOut } from '@/domains/auth';
import { SuspendedNotice, useMyProfileQuery, useMyProgressQuery } from '@/domains/profile';
import { useRewardsRulesUrl } from '@/domains/rewards';
import { SUPPORT_SLUGS } from '@/domains/support';
import { isFirebaseConfigured } from '@/firebase';
import { useTabBarInset } from '@/hooks/use-tab-bar-inset';
import { t } from '@/i18n';
import { openSupportEmail, openWebPage } from '@/services/web-page';
import { useInviteSettledStore } from '@/stores/invite-settled';
import { useSessionStore } from '@/stores/session';
import { colors, spacing } from '@/theme';
import { formatNumber } from '@/utils/number';

import { FanClubSection } from '../components/fan-club-section';
import { InviteCard } from '../components/invite-card';
import { MenuRow, MenuSection } from '../components/menu';
import { readAppVersion, type AppVersionInfo } from '../version';

/** A linha de baixo e o rótulo do rodapé da versão: com o EAS Update, a data e o id curto dele. */
function versionTexts({ version, update }: AppVersionInfo): { meta?: string; label: string } {
  if (!version) return { label: t('settings.version') };
  if (!update) {
    return {
      meta: t('settings.versionMeta', { version }),
      label: t('settings.versionLabel', { version }),
    };
  }
  const params = { version, date: update.date, id: update.id };
  return {
    meta: t('settings.versionMetaUpdate', params),
    label: t('settings.versionLabelUpdate', params),
  };
}

/**
 * Ajustes, aberto pela engrenagem do perfil, no molde da referência do dono de
 * 24/12/2026 (seção 53): cada seção num cartão, com o nome em cima, e cada
 * linha com o ícone simples, só o título e a seta. De cima para baixo: o aviso
 * da conta suspensa (só com a suspensão, seção 29, frente E); o cartão dourado
 * "Convide um amigo", que abre o "Gerar meu link"; o perfil e a conta, juntos,
 * com "Editar perfil" (bloco 9), "Meus convidados" (quantas
 * pessoas vieram pelo link do fã, que saíram do topo do Perfil em 23/12/2026,
 * seção 51; o toque abre o "Gerar meu link"), "Trocar e-mail" e "Trocar
 * senha" (só na conta com senha, frente D) e "Tenho um código de convite"
 * (só nos 7 primeiros dias da conta e enquanto ela não resolveu o convite
 * neste aparelho, 20.18); o fã-clube, só com a resposta do
 * servidor novo (seção 34); a privacidade e a segurança, juntas, com "Fãs
 * bloqueados" (frente B), "Baixar meus dados" (a cópia dos dados pelo próprio
 * fã, 32.20) e as páginas dos termos e da privacidade; o Suporte
 * (seção 38), com "Reportar problema", "Sugerir funcionalidade" e "Feedback
 * geral", que abrem a tela de cada um; o "Sobre" (frente C), com o
 * regulamento (só com o endereço no cache da loja) e o contato; o Sair, na cor
 * de perigo, num cartão só dele; e, no rodapé, o nome e a versão. Excluir conta fica no fim do "Editar perfil", a última
 * opção. Sair não pede confirmação (dá para entrar de novo) e por isso não
 * leva a seta de "abre outra tela". As páginas abrem no navegador dentro do
 * app, com a seta de "fora do app".
 *
 * Mora no domínio de composição `settings` (seção 29, decisão 11): os Ajustes
 * juntam o perfil, a conta (`auth`), a lista de bloqueados (`posts`) e o
 * regulamento (`rewards`), e o `posts` e o `rewards` já importam o `profile`.
 */
export function SettingsScreen() {
  const bottomInset = useTabBarInset();
  // Trocar a senha e o e-mail só na conta que entra com senha, e com o Firebase configurado.
  const canChangeCredentials = useSessionStore(
    (state) => state.user?.hasPassword === true && isFirebaseConfigured,
  );
  const uid = useSessionStore((state) => state.user?.uid ?? null);
  const profile = useMyProfileQuery();
  // Sem resposta ainda, a linha fica só com o título.
  const invited = useMyProgressQuery().data?.stats.peopleBrought;
  const invitees = invited === undefined ? undefined : formatNumber(invited);
  // A hora em que os Ajustes abriram: a janela de 7 dias se confere uma vez por abertura.
  const [openedAt] = useState(() => Date.now());
  // Antes de o disco responder, a conta conta como resolvida: a linha não pisca.
  const inviteSettled = useInviteSettledStore(
    (state) => !state.hydrated || (uid !== null && state.settled[uid] !== undefined),
  );
  const showInviteCode =
    uid !== null && !inviteSettled && inviteWindowOpen(profile.data?.createdAt, openedAt);
  const signOut = useSignOut();
  const rulesUrl = useRewardsRulesUrl();
  const [contactFailed, setContactFailed] = useState(false);
  // Depois de sair, a linha segue ocupada até o guard trocar a tela.
  const leaving = signOut.isPending || signOut.isSuccess;
  const version = versionTexts(readAppVersion());
  const contactError = t('settings.contactError', { email: SUPPORT_EMAIL });

  // Sem app de e-mail, o endereço aparece embaixo da seção, selecionável, e é anunciado.
  const writeToTeam = async (): Promise<void> => {
    const opened = await openSupportEmail(t('settings.contactSubject'));
    setContactFailed(!opened);
    if (!opened) AccessibilityInfo.announceForAccessibility(contactError);
  };

  return (
    <Screen scroll bottomInset={bottomInset}>
      <LargeTitleHeader title={t('settings.title')} showBack />
      <SuspendedNotice style={styles.suspended} />
      <InviteCard />
      <MenuSection title={t('settings.profileAccount')}>
        <MenuRow
          icon={UserPen}
          title={t('settings.editProfile')}
          trailing="chevron"
          onPress={() => router.push('/editar-perfil')}
          accessibilityHint={t('settings.editProfileHint')}
          testID="settings-edit-profile"
        />
        <MenuRow
          icon={UserCheck}
          title={t('settings.invitees')}
          value={invitees}
          trailing="chevron"
          onPress={() => router.push('/convidar')}
          accessibilityLabel={
            invitees === undefined ? undefined : t('settings.inviteesLabel', { count: invitees })
          }
          accessibilityHint={t('settings.inviteesHint')}
          testID="settings-invitees"
        />
        {canChangeCredentials ? (
          <MenuRow
            icon={Mail}
            title={t('settings.changeEmail')}
            trailing="chevron"
            onPress={() => router.push('/trocar-email')}
            accessibilityHint={t('settings.changeEmailHint')}
            testID="settings-change-email"
          />
        ) : null}
        {canChangeCredentials ? (
          <MenuRow
            icon={KeyRound}
            title={t('settings.changePassword')}
            trailing="chevron"
            onPress={() => router.push('/trocar-senha')}
            accessibilityHint={t('settings.changePasswordHint')}
            testID="settings-change-password"
          />
        ) : null}
        {showInviteCode ? (
          <MenuRow
            icon={Ticket}
            title={t('settings.inviteCode')}
            trailing="chevron"
            onPress={() => router.push('/tenho-um-codigo')}
            accessibilityHint={t('settings.inviteCodeHint')}
            testID="settings-invite-code"
          />
        ) : null}
      </MenuSection>
      <FanClubSection />
      <MenuSection title={t('settings.privacySecurity')}>
        <MenuRow
          icon={Ban}
          title={t('settings.blockedFans')}
          trailing="chevron"
          onPress={() => router.push('/fas-bloqueados')}
          accessibilityHint={t('settings.blockedFansHint')}
          testID="settings-blocked-fans"
        />
        <MenuRow
          icon={FileDown}
          title={t('settings.myData')}
          trailing="chevron"
          onPress={() => router.push('/meus-dados')}
          accessibilityHint={t('settings.myDataHint')}
          testID="settings-my-data"
        />
        <MenuRow
          icon={FileText}
          title={t('settings.terms')}
          trailing="external"
          onPress={() => openWebPage(TERMS_URL)}
          accessibilityRole="link"
          accessibilityHint={t('settings.pageHint')}
          testID="settings-terms"
        />
        <MenuRow
          icon={Shield}
          title={t('settings.privacy')}
          trailing="external"
          onPress={() => openWebPage(PRIVACY_URL)}
          accessibilityRole="link"
          accessibilityHint={t('settings.pageHint')}
          testID="settings-privacy"
        />
      </MenuSection>
      <MenuSection title={t('settings.support')}>
        <MenuRow
          icon={CircleAlert}
          title={t('settings.reportProblem')}
          trailing="chevron"
          onPress={() => router.push(`/suporte/${SUPPORT_SLUGS.problem}`)}
          accessibilityHint={t('settings.reportProblemHint')}
          testID="settings-report-problem"
        />
        <MenuRow
          icon={Lightbulb}
          title={t('settings.suggestFeature')}
          trailing="chevron"
          onPress={() => router.push(`/suporte/${SUPPORT_SLUGS.idea}`)}
          accessibilityHint={t('settings.suggestFeatureHint')}
          testID="settings-suggest-feature"
        />
        <MenuRow
          icon={MessageSquareText}
          title={t('settings.generalFeedback')}
          trailing="chevron"
          onPress={() => router.push(`/suporte/${SUPPORT_SLUGS.feedback}`)}
          accessibilityHint={t('settings.generalFeedbackHint')}
          testID="settings-general-feedback"
        />
      </MenuSection>
      <MenuSection title={t('settings.about')}>
        {rulesUrl ? (
          <MenuRow
            icon={ScrollText}
            title={t('settings.rules')}
            trailing="external"
            onPress={() => openWebPage(rulesUrl)}
            accessibilityRole="link"
            accessibilityHint={t('settings.pageHint')}
            testID="settings-rules"
          />
        ) : null}
        <MenuRow
          icon={MessageCircle}
          title={t('settings.contact')}
          onPress={() => void writeToTeam()}
          accessibilityRole="link"
          accessibilityHint={t('settings.contactHint')}
          testID="settings-contact"
        />
      </MenuSection>
      {contactFailed ? (
        <Text
          variant="caption"
          color={colors.textSecondary}
          selectable
          style={styles.message}
          testID="settings-contact-error"
        >
          {contactError}
        </Text>
      ) : null}
      <MenuSection>
        <MenuRow
          icon={LogOut}
          title={t('settings.signOut')}
          danger
          busy={leaving}
          onPress={() => {
            if (!leaving) signOut.mutate();
          }}
          accessibilityLabel={t('settings.signOutLabel')}
          accessibilityHint={t('settings.signOutHint')}
          testID="settings-sign-out"
        />
      </MenuSection>
      {signOut.isError ? (
        <Text variant="caption" color={colors.danger} style={styles.message}>
          {t('settings.signOutError')}
        </Text>
      ) : null}
      {/* O nome e a versão, sem toque: um elemento só para o leitor de tela. */}
      <View
        accessible
        accessibilityLabel={version.label}
        testID="settings-version"
        style={styles.footer}
      >
        <Text variant="label" color={colors.textSecondary} style={styles.footerText}>
          {t('settings.appName')}
        </Text>
        {version.meta ? (
          <Text variant="caption" color={colors.textMuted} style={styles.footerText}>
            {version.meta}
          </Text>
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  // O aviso da conta suspensa, entre o título e o cartão do convite.
  suspended: {
    marginBottom: spacing.lg,
  },
  message: {
    marginTop: spacing.md,
    textAlign: 'center',
  },
  // O rodapé centralizado do menu de referência: o nome e, embaixo, a versão.
  footer: {
    marginTop: spacing.xxl,
    alignItems: 'center',
    gap: spacing.xs,
  },
  footerText: {
    textAlign: 'center',
  },
});
