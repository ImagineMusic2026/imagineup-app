import { router } from 'expo-router';
import { Pencil, Settings, UserPlus, type LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { PressableScale } from '@/components/pressable-scale';
import { Text } from '@/components/text';
import { t } from '@/i18n';
import { colors, layout } from '@/theme';

// Os ícones de 21 com o traço do protótipo (.7, 1,7), cada um num alvo de 44.
const ICON_SIZE = 21;
const ICON_STROKE = 1.7;

interface HeaderActionProps {
  icon: LucideIcon;
  onPress: () => void;
  /** O nome da ação, via `t()`: sem texto na tela, é ele que o leitor fala. */
  accessibilityLabel: string;
  accessibilityHint: string;
  testID: string;
}

function HeaderAction({ icon, ...pressable }: HeaderActionProps) {
  return (
    <PressableScale {...pressable} style={styles.action}>
      <Icon icon={icon} size={ICON_SIZE} color={colors.textSecondary} strokeWidth={ICON_STROKE} />
    </PressableScale>
  );
}

/**
 * "Meu perfil" com as ações da 1e em ícones à direita (pedido do dono de
 * 23/12/2026, para a página ficar limpa; até ali, "Editar perfil" e "Convidar
 * amigos" eram dois botões embaixo do nível):
 * - o lápis abre a edição na pilha raiz (seção 28);
 * - a pessoa com o "+" abre o "Gerar meu link" (`/convidar`), com o mesmo
 *   desenho do atalho do "+". Não existe link de perfil para compartilhar;
 * - a engrenagem abre os Ajustes (e não o sol do protótipo, que seria lido como
 *   troca de tema num app só escuro).
 */
export function ProfileHeader() {
  return (
    <View style={styles.header}>
      <Text variant="titleHeader" accessibilityRole="header" style={styles.title}>
        {t('profile.title')}
      </Text>
      <View style={styles.actions}>
        <HeaderAction
          icon={Pencil}
          onPress={() => router.push('/editar-perfil')}
          accessibilityLabel={t('profile.actions.edit')}
          accessibilityHint={t('profile.actions.editHint')}
          testID="profile-edit"
        />
        <HeaderAction
          icon={UserPlus}
          onPress={() => router.push('/convidar')}
          accessibilityLabel={t('profile.actions.invite')}
          accessibilityHint={t('profile.actions.inviteHint')}
          testID="profile-invite"
        />
        <HeaderAction
          icon={Settings}
          onPress={() => router.push('/ajustes')}
          accessibilityLabel={t('profile.settings')}
          accessibilityHint={t('profile.settingsHint')}
          testID="profile-settings"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // O título fica a 12 da área segura, no meio da linha de 44 dos ícones.
  header: {
    minHeight: layout.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  // Com a fonte grande, o título quebra em vez de empurrar os ícones para fora.
  title: {
    flexShrink: 1,
  },
  actions: {
    flexDirection: 'row',
  },
  // O último ícone encosta na margem da tela, como no protótipo; a sobra do alvo fica para dentro.
  action: {
    width: layout.minTouchTarget,
    height: layout.minTouchTarget,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
});
