import { useEffect, useState } from 'react';
import {
  Platform,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { PressableScale } from '@/components/pressable-scale';
import { maxFontScaleOf, Text } from '@/components/text';
import { usePrefersReducedMotion } from '@/hooks/use-prefers-reduced-motion';
import { t, type TranslationKey } from '@/i18n';
import { borderWidths, colors, layout, motion, radii, spacing, typography } from '@/theme';
import { selectionAccessibility } from '@/utils/selection-accessibility';

import type { RankingPeriod } from '../types';

interface Segment {
  value: RankingPeriod;
  label: TranslationKey;
  hint: TranslationKey;
}

const SEGMENTS: readonly Segment[] = [
  { value: 'season', label: 'ranking.period.season', hint: 'ranking.period.seasonHint' },
  { value: 'week', label: 'ranking.period.week', hint: 'ranking.period.weekHint' },
];

// O vão entre o trilho e o marcador.
const TRACK_PADDING = 3;
// O marcador desenhado: o texto do chip com o mesmo respiro do chip (28).
const THUMB_HEIGHT = typography.chip.lineHeight + spacing.chipGap * 2;
const TRACK_HEIGHT = THUMB_HEIGHT + TRACK_PADDING * 2;
/**
 * Sobra do alvo de 44 em cima e embaixo do trilho desenhado: quem mede o vão
 * até o trilho (o título em cima, os chips embaixo) desconta esta sobra.
 */
export const PERIOD_SWITCH_SLACK = (layout.minTouchTarget - TRACK_HEIGHT) / 2;

const TIMING = { duration: motion.duration.base, easing: motion.easing.out };
const LABEL_MAX_FONT_SCALE = maxFontScaleOf('chip');

export interface RankingPeriodSwitchProps {
  value: RankingPeriod;
  onChange: (period: RankingPeriod) => void;
  /** Só margem: o trilho é absoluto e passa por cima de um `padding` daqui. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * "Temporada | Semana" em cima dos chips do ranking (fase 3, decisão do dono
 * de 08/12/2026): o ranking da temporada inteira ou só o da semana, de
 * segunda 00:00 de Brasília até agora. Um trilho escuro com um marcador mais
 * claro que desliza para o lado escolhido (parado com reduzir movimento), em
 * vez do branco dos chips: são duas escolhas diferentes, uma em cima da outra.
 *
 * Para o leitor, como os chips: no Android, uma lista de abas; no iOS, dois
 * botões com "selecionado". Cada metade é um alvo de 44 de altura.
 */
export function RankingPeriodSwitch({ value, onChange, style, testID }: RankingPeriodSwitchProps) {
  const reducedMotion = usePrefersReducedMotion();
  const [width, setWidth] = useState(0);
  const index = SEGMENTS.findIndex((segment) => segment.value === value);
  const progress = useSharedValue(index);

  useEffect(() => {
    progress.set(reducedMotion ? index : withTiming(index, TIMING));
  }, [index, reducedMotion, progress]);

  const thumbWidth = Math.max(0, (width - TRACK_PADDING * 2) / SEGMENTS.length);
  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: progress.get() * thumbWidth }],
  }));

  const onLayout = (event: LayoutChangeEvent): void => {
    const next = event.nativeEvent.layout.width;
    if (next !== width) setWidth(next);
  };

  return (
    <View
      accessibilityRole={Platform.OS === 'android' ? 'tablist' : undefined}
      onLayout={onLayout}
      testID={testID}
      style={[styles.row, style]}
    >
      <View pointerEvents="none" style={styles.track}>
        {width > 0 ? (
          <Animated.View
            testID={testID ? `${testID}-thumb` : undefined}
            style={[styles.thumb, { width: thumbWidth }, thumbStyle]}
          />
        ) : null}
      </View>
      {SEGMENTS.map((segment) => {
        const selected = segment.value === value;
        const { role, state } = selectionAccessibility('single', selected);
        return (
          <PressableScale
            key={segment.value}
            onPress={() => {
              if (!selected) onChange(segment.value);
            }}
            haptic={selected ? null : 'selection'}
            accessibilityRole={role}
            accessibilityState={state}
            accessibilityLabel={t(segment.label)}
            accessibilityHint={t(segment.hint)}
            testID={testID ? `${testID}-${segment.value}` : undefined}
            style={styles.segment}
          >
            <Text
              variant={selected ? 'chip' : 'labelSmall'}
              color={selected ? colors.text : colors.textSubtle}
              numberOfLines={1}
              maxFontSizeMultiplier={LABEL_MAX_FONT_SCALE}
            >
              {t(segment.label)}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    minHeight: layout.minTouchTarget,
  },
  // O trilho desenhado no meio do alvo de 44, de ponta a ponta da margem.
  track: {
    position: 'absolute',
    top: PERIOD_SWITCH_SLACK,
    bottom: PERIOD_SWITCH_SLACK,
    left: 0,
    right: 0,
    borderRadius: radii.pill,
    borderWidth: borderWidths.default,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  // Branco a .13 sobre o trilho: mais claro que ele, sem o branco cheio do chip escolhido.
  thumb: {
    position: 'absolute',
    top: TRACK_PADDING - borderWidths.default,
    bottom: TRACK_PADDING - borderWidths.default,
    left: TRACK_PADDING - borderWidths.default,
    borderRadius: radii.pill,
    borderWidth: borderWidths.default,
    borderColor: colors.borderGlass,
    backgroundColor: colors.trackStrong,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
});
