import { ChevronDown, ChevronUp } from 'lucide-react-native';
import type { Ref } from 'react';
import {
  StyleSheet,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { Icon } from '@/components/icon';
import { ListRow } from '@/components/list-row';
import { Text } from '@/components/text';
import { t } from '@/i18n';
import { colors, radii, spacing, tints } from '@/theme';
import { withAlpha } from '@/utils/color';
import { formatNumber } from '@/utils/number';

import { LARGE_TEXT_SCALE } from '../consts';
import { describeRow, entryName, rowMeta } from '../describe-rank';
import type { LeaderboardEntry, RankingPeriod } from '../types';

import { EntryAvatar, type RankingSelf } from './entry-avatar';

// A coluna da posição tem a mesma largura em toda linha, até 3 dígitos: 22 no
// protótipo, 26 desde que a variação ("▲12") mora embaixo do número.
export const POSITION_WIDTH = 26;
const CHANGE_ICON_SIZE = 11;
const CHANGE_ICON_STROKE = 3;
// O traço do "sem mudança", no lugar da seta.
const UNCHANGED = '—';

export interface RankingRowProps {
  entry: LeaderboardEntry;
  self: RankingSelf;
  /**
   * A temporada já acabou pelo relógio: a seta some na hora (o resultado
   * congelado não tem seta), também antes de o servidor responder e sem rede.
   */
  seasonOver?: boolean;
  /**
   * O ranking da semana (fase 3) não tem seta: ele começa na segunda, junto
   * com o retrato que a seta compara. Sem ele, a temporada.
   */
  period?: RankingPeriod;
  /**
   * Abre o perfil público do fã da linha (seção 28). Na linha "Você" não vale:
   * ela fica estática, com o `ref` que o card "Você" usa para o foco.
   */
  onPress?: () => void;
  /** A linha do próprio fã (o card "Você" leva o foco até ela). */
  ref?: Ref<View>;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Variação desde o retrato de segunda-feira, embaixo da posição (fase 1 do
 * ranking, 08/12/2026; antes ficava embaixo dos pontos, pequena): divisa para
 * cima ou para baixo e quantas posições, ou um traço quando não mudou. A cor
 * muda com o sentido sem sair do branco (lima é só dos pontos, rosa é ação, e
 * verde e vermelho esperam a decisão do dono sobre cor): subida em branco
 * cheio, queda e traço apagados (.5). Na temporada encerrada, nada: o
 * resultado congelado não tem seta. O leitor ouve "subiu 3 posições" no rótulo
 * da linha; o traço não entra nele, porque o 0 também é a semana sem retrato.
 */
function RankChange({ change, hidden }: { change: number; hidden: boolean }) {
  if (hidden) return null;
  if (change === 0) {
    return (
      <Text variant="labelTiny" color={colors.textMuted} style={styles.change}>
        {UNCHANGED}
      </Text>
    );
  }
  const up = change > 0;
  const color = up ? colors.text : colors.textMuted;
  return (
    <View style={[styles.change, styles.changeRow]}>
      <Icon
        icon={up ? ChevronUp : ChevronDown}
        size={CHANGE_ICON_SIZE}
        strokeWidth={CHANGE_ICON_STROKE}
        color={color}
      />
      <Text variant="labelTiny" color={color} tabular>
        {formatNumber(Math.abs(change))}
      </Text>
    </View>
  );
}

/**
 * Uma posição do ranking (1f), do 4º em diante: posição, avatar, nome inteiro
 * (com reticências; com a fonte grande, em até duas linhas), embaixo o nível e
 * a cidade quando o fã informou ("Nível 7 · Salvador, BA", fase 2), pontos do
 * período e a variação. Um elemento só para o leitor.
 * Com `onPress`, a linha de outro fã é um botão só, que abre o perfil público
 * dele (seção 28), com a dica e o mesmo rótulo; os pontos e a seta ficam
 * ocultos dentro dela (o `trailing` da linha pressável). A linha do próprio fã
 * diz "Você", ganha um fundo rosa e não é tocável.
 *
 * Dois JSX: o `ListRowProps` é uma união, e um `onPress` opcional repassado
 * não casa com nenhum dos lados.
 */
export function RankingRow({
  entry: received,
  self,
  seasonOver,
  period = 'season',
  onPress,
  ref,
  style,
  testID,
}: RankingRowProps) {
  const noChange = seasonOver === true || period === 'week';
  const entry = noChange && received.change !== 0 ? { ...received, change: 0 } : received;
  const name = entry.isMe ? t('ranking.you') : entryName(entry);
  const largeText = useWindowDimensions().fontScale >= LARGE_TEXT_SCALE;

  const row = {
    ref,
    variant: 'divided' as const,
    title: name,
    meta: rowMeta(entry),
    titleNumberOfLines: largeText ? 2 : 1,
    leading: (
      <>
        <View style={styles.position}>
          <Text variant="points" color={colors.textMuted} tabular numberOfLines={1}>
            {entry.position}
          </Text>
          <RankChange change={entry.change} hidden={noChange} />
        </View>
        <EntryAvatar entry={entry} self={self} size="md" />
      </>
    ),
    trailing: (
      <Text variant="points" tabular>
        {formatNumber(entry.points)}
      </Text>
    ),
    accessibilityLabel: describeRow(entry, name),
    testID,
    style: [entry.isMe && styles.me, style],
  };

  if (onPress && !entry.isMe) {
    return (
      <ListRow {...row} onPress={onPress} accessibilityHint={t('fanProfile.openHint', { name })} />
    );
  }
  return <ListRow {...row} />;
}

const styles = StyleSheet.create({
  // A posição e a variação empilhadas, à esquerda, como o número da linha.
  position: {
    minWidth: POSITION_WIDTH,
    alignItems: 'flex-start',
  },
  change: {
    marginTop: spacing.xxs,
  },
  changeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
  },
  // Rosa .1, sangrando 8 para os lados para o texto ficar alinhado com as outras linhas.
  me: {
    marginHorizontal: -spacing.sm,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.sm,
    borderBottomColor: colors.transparent,
    backgroundColor: withAlpha(colors.accent, tints.faint.fill),
  },
});
