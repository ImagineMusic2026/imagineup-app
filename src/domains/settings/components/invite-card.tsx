import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { ChevronRight, UserPlus } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { PressableScale } from '@/components/pressable-scale';
import { Text } from '@/components/text';
import { t } from '@/i18n';
import {
  artwork,
  borderWidths,
  colors,
  gradients,
  radii,
  spacing,
  type LinearGradientToken,
} from '@/theme';
import { withAlpha } from '@/utils/color';

const ICON_SIZE = 26;
const ARROW_SIZE = 22;
// Mais grosso que o das linhas, para acompanhar o peso do título.
const ICON_STROKE = 2.2;

/** Uma camada de cor por baixo do conteúdo, do tamanho do cartão. */
function Layer({ token }: { token: LinearGradientToken }) {
  return (
    <LinearGradient
      colors={token.colors}
      locations={token.locations}
      start={token.start}
      end={token.end}
      style={StyleSheet.absoluteFill}
    />
  );
}

/**
 * O cartão dourado "Convide um amigo", no topo dos Ajustes (pedido do dono de
 * 24/12/2026, seção 53): o aro em degradê com o halo em volta e, por dentro, o
 * mesmo dourado apagado. Abre o "Gerar meu link", como a linha "Meus
 * convidados", que segue embaixo com o número. É um pressável só: o rótulo e a
 * dica ficam nele.
 */
export function InviteCard() {
  const ring = gradients.inviteRing;
  return (
    <PressableScale
      onPress={() => router.push('/convidar')}
      accessibilityLabel={t('settings.inviteFriendLabel')}
      accessibilityHint={t('settings.inviteesHint')}
      testID="settings-invite-friend"
      style={styles.halo}
    >
      <LinearGradient
        colors={ring.colors}
        locations={ring.locations}
        start={ring.start}
        end={ring.end}
        style={styles.ring}
      >
        <View style={styles.inside}>
          <Layer token={gradients.inviteFill} />
          <Layer token={gradients.inviteVeil} />
          <Icon icon={UserPlus} size={ICON_SIZE} strokeWidth={ICON_STROKE} />
          <View style={styles.texts}>
            <Text variant="titleHeader">{t('settings.inviteFriend')}</Text>
            <Text variant="bodySmall" color={colors.textSecondary}>
              {t('settings.inviteFriendLead')}
            </Text>
          </View>
          <Icon icon={ChevronRight} size={ARROW_SIZE} strokeWidth={ICON_STROKE} />
        </View>
      </LinearGradient>
    </PressableScale>
  );
}

// Cada camada de fora soma a espessura dela ao raio: as curvas ficam paralelas.
const styles = StyleSheet.create({
  halo: {
    padding: borderWidths.strong,
    borderRadius: radii.group + borderWidths.strong * 2,
    backgroundColor: withAlpha(artwork.invite.gold, 0.35),
  },
  ring: {
    padding: borderWidths.strong,
    borderRadius: radii.group + borderWidths.strong,
  },
  inside: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    paddingHorizontal: spacing.gutter,
    paddingVertical: spacing.sectionTopTight,
    borderRadius: radii.group,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  texts: {
    flex: 1,
    minWidth: 0,
    gap: spacing.xs,
  },
});
