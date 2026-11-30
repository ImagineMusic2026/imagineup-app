import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Button } from '@/components/button';
import { Text } from '@/components/text';
import { t, type TranslationKey } from '@/i18n';
import { borderWidths, colors, gradients, radii, spacing } from '@/theme';

import {
  actionLabel,
  actionText,
  checkinSummary,
  endsInText,
  streakText,
} from '../describe-checkin';
import type { CheckinState } from '../types';
import { CheckinFlame } from './checkin-artwork';
import { CheckinTrack } from './checkin-track';

const {
  colors: glowStops,
  locations: glowLocations,
  start: glowStart,
  end: glowEnd,
} = gradients.checkinGlow;

export interface CheckinCardProps {
  state: CheckinState;
  /** Relógio do "Termina em 4 h". */
  now: Date;
  /**
   * A gaveta está aberta e a Início está à vista: a chama balança, e a trilha
   * volta para perto de hoje cada vez que isso começa.
   */
  active?: boolean;
  /** Sem internet, o botão fica desligado: o check-in não entra na fila offline. */
  online: boolean;
  /** O pedido está indo. */
  pending: boolean;
  /** A frase da última falha do toque, embaixo do botão. */
  failure: TranslationKey | null;
  onCheckin: () => void;
  style?: StyleProp<ViewStyle>;
}

/**
 * O card do check-in de hoje, que o ícone do calendário abre (o card novo de
 * 30/11/2026, seção 40, 40.15 da nota). Não é pressável: tem o botão dentro.
 *
 * Para o leitor, três paradas: o cabeçalho ("Check-in diário. 4 dias
 * seguidos. Termina em 4 horas."), a trilha, um elemento só lido como
 * progresso, e o botão "Fazer check-in +5", com o valor por extenso no
 * rótulo. Sem internet, o botão fica desligado e diz o motivo na dica e
 * embaixo dele; a falha do toque aparece no mesmo lugar (o anúncio dela é do
 * hook). Com o de hoje feito, o prazo e o botão saem, o dia de hoje ganha o
 * selo do check na trilha, o de amanhã fica em destaque, e a confirmação
 * ("Check-in de hoje feito. Rendeu 5 pontos. Amanhã vale 6 pontos.") passa a
 * ser lida na trilha.
 */
export function CheckinCard({
  state,
  now,
  active = false,
  online,
  pending,
  failure,
  onCheckin,
  style,
}: CheckinCardProps) {
  const done = state.checkedInToday;
  const endsIn = done ? null : endsInText(state, now);
  // Sem rede, o motivo do botão desligado vem antes da falha de antes.
  const message = !online ? t('checkin.offline') : failure ? t(failure) : null;

  return (
    <View testID="checkin-card" style={[styles.card, style]}>
      <LinearGradient
        colors={glowStops}
        locations={glowLocations}
        start={glowStart}
        end={glowEnd}
        pointerEvents="none"
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        style={[StyleSheet.absoluteFill, styles.glow]}
      />
      <View
        accessible
        accessibilityRole="header"
        accessibilityLabel={checkinSummary(state, now)}
        style={styles.heading}
      >
        <CheckinFlame active={active} />
        <View style={styles.headingCopy}>
          <View style={styles.topRow}>
            <Text variant="overline" color={colors.textMuted}>
              {t('checkin.badge')}
            </Text>
            {endsIn ? (
              <Text variant="caption" color={colors.textMuted}>
                {endsIn}
              </Text>
            ) : null}
          </View>
          <Text variant="titleCard">{streakText(state.streak)}</Text>
        </View>
      </View>
      <CheckinTrack state={state} visible={active} />
      {done ? null : (
        <>
          <Button
            label={actionText(state)}
            variant="primary"
            size="md"
            // O brilho rosa do botão sairia cortado no recorte da gaveta.
            glow={false}
            loading={pending}
            disabled={!online}
            haptic="confirm"
            onPress={onCheckin}
            accessibilityLabel={actionLabel(state)}
            // Desligado sem rede: o leitor ouve o motivo no próprio botão, antes do aviso embaixo.
            accessibilityHint={t(online ? 'checkin.actionHint' : 'checkin.offline')}
            testID="checkin-action"
            style={styles.action}
          />
          {message ? (
            <Text
              variant="caption"
              color={online && failure ? colors.danger : colors.textMuted}
              testID="checkin-message"
              style={styles.message}
            >
              {message}
            </Text>
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: spacing.gutter,
    padding: spacing.lg,
    borderRadius: radii.xxl,
    borderWidth: borderWidths.default,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  glow: {
    borderRadius: radii.xxl - borderWidths.default,
  },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  headingCopy: {
    flex: 1,
    gap: spacing.xxs,
  },
  // Com fonte grande, o prazo quebra para a linha seguinte.
  topRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: spacing.sm,
    rowGap: spacing.xxs,
  },
  action: {
    marginTop: spacing.metaGap,
  },
  message: {
    marginTop: spacing.sm,
  },
});
