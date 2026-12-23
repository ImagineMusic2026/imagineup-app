import { LinearGradient } from 'expo-linear-gradient';
import { Check } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions, View, type ScrollView } from 'react-native';

import { HorizontalScroll } from '@/components/horizontal-scroll';
import { Icon } from '@/components/icon';
import { MAX_FONT_SCALE, Text } from '@/components/text';
import { t } from '@/i18n';
import { borderWidths, colors, gradients, layout, radii, spacing, tints } from '@/theme';
import { withAlpha } from '@/utils/color';

import { checkinCells, doneCycleDays, trackLabel, type CheckinCell } from '../describe-checkin';
import type { CheckinState } from '../types';
import { CheckinCoin, CheckinGift } from './checkin-artwork';

// O "+15", o "Amanhã" e o "Feito" encolhem até aqui antes de cortar, numa
// célula estreita. O servidor e o painel só aceitam de 1 a 999 por dia do
// ciclo: a célula nunca precisa desenhar quatro algarismos.
const MIN_FONT_SCALE = 0.7;
const CHECK_STROKE = 3;
// O reflexo branco da célula de amanhã.
const { colors: sheenStops, start: sheenStart, end: sheenEnd } = gradients.checkinHighlight;

/** As medidas que decidem onde a trilha para. */
export interface TrackScrollMetrics {
  cycleDay: number;
  checkedInToday: boolean;
  /** A célula comum e a destacada, já crescidas com a fonte. */
  tileWidth: number;
  highlightWidth: number;
  gap: number;
  /** A janela da rolagem e o conteúdo, do `onLayout` e do `onContentSizeChange`. */
  viewportWidth: number;
  contentWidth: number;
}

/**
 * Onde a trilha para: meio dia antes de hoje, para o fã ver que há dias para
 * trás, mas nunca com o dia em destaque cortado na borda (hoje, por fazer, ou
 * amanhã, depois do check-in), que com a fonte grande passava dela; e nunca
 * além do fim. Os dias antes de hoje têm a largura comum; o de hoje, por
 * fazer, e o de amanhã, a destacada.
 */
export function trackScrollTarget({
  cycleDay,
  checkedInToday,
  tileWidth,
  highlightWidth,
  gap,
  viewportWidth,
  contentWidth,
}: TrackScrollMetrics): number {
  const todayStart = (cycleDay - 1) * (tileWidth + gap);
  const halfDayBefore = todayStart - tileWidth / 2;
  const highlightEnd = checkedInToday
    ? todayStart + tileWidth + gap + highlightWidth
    : todayStart + highlightWidth;
  const end = Math.max(0, contentWidth - viewportWidth);
  return Math.min(end, Math.max(0, halfDayBefore, highlightEnd - viewportWidth));
}

/**
 * Um dia da trilha: "Dia 5", "Hoje" ou "Amanhã" em cima, a moeda (o presente,
 * no último dia do ciclo) com o selo do check nos dias feitos e, embaixo, o
 * "+N" ou "Feito" (os dias antes de hoje: o estado do servidor não guarda
 * quanto cada um rendeu). Hoje, por fazer, com o contorno lima; amanhã, depois
 * do check-in, em lima cheio. É desenho: quem fala é a trilha inteira.
 */
function TrackCell({ cell, last, width }: { cell: CheckinCell; last: boolean; width: number }) {
  const done = cell.status === 'done';
  const today = cell.status === 'today';
  const tomorrow = cell.status === 'tomorrow';
  const labelColor = tomorrow ? colors.onPoints : today ? colors.text : colors.textSecondary;
  const valueColor = tomorrow ? colors.onPoints : done || today ? colors.points : colors.text;

  return (
    <View
      testID={`checkin-cell-${cell.day}`}
      style={[
        styles.cell,
        last && styles.cellLast,
        done && styles.cellDone,
        today && styles.cellToday,
        tomorrow && styles.cellTomorrow,
        { width },
      ]}
    >
      {tomorrow ? (
        <LinearGradient
          colors={sheenStops}
          start={sheenStart}
          end={sheenEnd}
          pointerEvents="none"
          accessible={false}
          style={[StyleSheet.absoluteFill, styles.cellHighlight]}
        />
      ) : null}
      <Text
        variant="labelCompact"
        color={labelColor}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={MIN_FONT_SCALE}
      >
        {cell.label}
      </Text>
      <View style={styles.iconSlot} pointerEvents="none">
        {last ? <CheckinGift /> : <CheckinCoin />}
        {done ? (
          <View style={styles.mark}>
            <Icon
              icon={Check}
              color={colors.onPoints}
              size={layout.checkinTile.markIcon}
              strokeWidth={CHECK_STROKE}
            />
          </View>
        ) : null}
      </View>
      <Text
        variant={cell.value === null ? 'labelCompact' : tomorrow ? 'numberDate' : 'numberStat'}
        color={valueColor}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={MIN_FONT_SCALE}
      >
        {cell.value ?? t('checkin.claimed')}
      </Text>
    </View>
  );
}

/**
 * A trilha do ciclo, uma célula por valor que o servidor mandou (e, no último
 * dia feito, a de amanhã, que abre o ciclo seguinte), numa rolagem lateral
 * com as células crescendo com a fonte. Para o leitor, é um elemento só, lido
 * como progresso ("Dia 5 de 7. O check-in de hoje vale 5 pontos. O dia 7 vale
 * 15 pontos."): a rolagem fica fora dele, porque no Android ela nasce focável
 * e o TalkBack pararia nela uma segunda vez, lendo as células uma a uma.
 *
 * Sempre que o card volta à vista (`visible`: aberto, com a Início à vista), a
 * rolagem volta para perto de hoje (`trackScrollTarget`), e de novo quando o
 * de hoje muda de estado ou as medidas mudam; aberto, o arraste do fã fica
 * onde ele deixou. Arrastar a trilha não troca de aba: ela pega o dedo antes
 * do deslize entre as abas, como os carrosséis da Início.
 */
export function CheckinTrack({ state, visible }: { state: CheckinState; visible: boolean }) {
  const scroll = useRef<ScrollView>(null);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [contentWidth, setContentWidth] = useState(0);
  const { fontScale } = useWindowDimensions();
  const scale = Math.min(MAX_FONT_SCALE, Math.max(1, fontScale));
  const tileWidth = layout.checkinTile.width * scale;
  const highlightWidth = layout.checkinTile.highlightedWidth * scale;
  const { checkedInToday, cycle, cycleDay } = state;
  const cells = checkinCells(state);

  useEffect(() => {
    if (!visible || viewportWidth === 0 || contentWidth === 0) return;
    const x = trackScrollTarget({
      cycleDay,
      checkedInToday,
      tileWidth,
      highlightWidth,
      gap: spacing.tileGap,
      viewportWidth,
      contentWidth,
    });
    scroll.current?.scrollTo({ x, animated: false });
  }, [visible, checkedInToday, cycleDay, contentWidth, tileWidth, highlightWidth, viewportWidth]);

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={trackLabel(state)}
      accessibilityValue={{ min: 0, max: cycle.length, now: doneCycleDays(state) }}
      testID="checkin-track"
      style={styles.track}
    >
      <HorizontalScroll
        ref={scroll}
        nestedScrollEnabled
        directionalLockEnabled
        indicatorStyle="white"
        persistentScrollbar
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        contentContainerStyle={styles.trackContent}
        onLayout={(event) => setViewportWidth(event.nativeEvent.layout.width)}
        onContentSizeChange={setContentWidth}
        testID="checkin-scroll"
      >
        {cells.map((cell) => (
          <TrackCell
            key={cell.day}
            cell={cell}
            last={cell.day === cycle.length}
            width={
              cell.status === 'today' || cell.status === 'tomorrow' ? highlightWidth : tileWidth
            }
          />
        ))}
      </HorizontalScroll>
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    marginTop: spacing.listGap,
  },
  trackContent: {
    gap: spacing.tileGap,
    paddingBottom: spacing.sm,
  },
  cell: {
    minHeight: layout.checkinTile.minHeight,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.xs,
    borderRadius: radii.sm,
    borderWidth: borderWidths.default,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSunken,
  },
  // O último dia do ciclo, o do presente.
  cellLast: {
    borderColor: withAlpha(colors.accent, tints.faint.border),
    backgroundColor: withAlpha(colors.accent, tints.soft.fill),
  },
  cellDone: {
    borderColor: withAlpha(colors.points, tints.faint.border),
    backgroundColor: withAlpha(colors.points, tints.faint.fill),
  },
  cellToday: {
    borderColor: colors.points,
    backgroundColor: withAlpha(colors.points, tints.faint.fill),
  },
  cellTomorrow: {
    borderColor: colors.points,
    backgroundColor: colors.points,
  },
  cellHighlight: {
    borderRadius: radii.sm - borderWidths.default,
  },
  iconSlot: {
    width: layout.checkinTile.iconSlot,
    height: layout.checkinTile.iconSlot,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // O selo do check, no canto da moeda, com a borda na cor do card.
  mark: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: layout.checkinTile.markSize,
    height: layout.checkinTile.markSize,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    borderColor: colors.surface,
    borderWidth: borderWidths.default,
    backgroundColor: colors.points,
  },
});
