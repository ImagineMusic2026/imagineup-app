import { Flame } from 'lucide-react-native';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon } from '@/components/icon';
import { PressableScale } from '@/components/pressable-scale';
import { Skeleton } from '@/components/skeleton';
import { Text } from '@/components/text';
import { useCountedNumber } from '@/hooks/use-counted-number';
import { t } from '@/i18n';
import { colors, layout, spacing, typography } from '@/theme';
import { formatNumber } from '@/utils/number';

import { statLabel, statSpoken, type StatKind } from '../describe-profile';

const SKELETON_CELLS: readonly StatKind[] = ['points', 'streak', 'seasons'];
// O número e o rótulo do esqueleto, no tamanho do que vem.
const NUMBER_SKELETON_WIDTH = 48;
const LABEL_SKELETON_WIDTH = 44;
// A chama antes do número, na altura dos algarismos.
const FLAME_SIZE = 16;
const FLAME_STROKE = 2.2;

/** A sequência do check-in: os dias, a caminho, ou `null` (fora do ar: a coluna não aparece). */
export type StreakStat = number | 'loading' | null;

export interface ProfileNumbersProps {
  /** Saldo para resgatar: o mesmo número da pílula da loja (1h). */
  balance: number;
  streak: StreakStat;
  seasons: number;
  /** O número de pontos abre o extrato (bloco 7). */
  onPointsPress: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

function NumberText({
  children,
  color,
  tabular,
}: {
  children: string | null;
  color?: string;
  tabular?: boolean;
}) {
  return (
    <Text variant="titleHeader" color={color} tabular={tabular}>
      {children}
    </Text>
  );
}

function NumberLabel({ kind, value }: { kind: StatKind; value: number }) {
  return (
    <Text variant="caption" color={colors.textSecondary} style={styles.label}>
      {statLabel(kind, value)}
    </Text>
  );
}

/** Um número só de leitura: um foco só, com a frase do `statSpoken`. */
function StatCell({ kind, value }: { kind: Exclude<StatKind, 'points'>; value: number }) {
  return (
    <View
      accessible
      accessibilityLabel={statSpoken(kind, value)}
      testID={`profile-stat-${kind}`}
      style={styles.cell}
    >
      <View style={styles.number}>
        {kind === 'streak' ? (
          <Icon
            icon={Flame}
            size={FLAME_SIZE}
            color={value > 0 ? colors.accent : colors.textMuted}
            strokeWidth={FLAME_STROKE}
          />
        ) : null}
        <NumberText>{formatNumber(value)}</NumberText>
      </View>
      <NumberLabel kind={kind} value={value} />
    </View>
  );
}

/** O lugar de um número enquanto ele chega, no tamanho do que vem. */
function CellSkeleton() {
  return (
    <View style={styles.cell}>
      <Skeleton height={typography.titleHeader.lineHeight} width={NUMBER_SKELETON_WIDTH} />
      <Skeleton
        height={typography.caption.lineHeight}
        width={LABEL_SKELETON_WIDTH}
        style={styles.label}
      />
    </View>
  );
}

/**
 * Os três números do topo da 1e, ao lado do avatar e embaixo do nome, como no
 * perfil do Instagram: o saldo em lima (lima é só para pontos), que conta do
 * valor antigo ao novo e abre o extrato, a sequência do check-in diário com a
 * chama antes do número (acesa com a sequência valendo, apagada no 0) e as
 * temporadas, cada um centralizado sobre o nome dele. Cada número é um foco só
 * ("12.480 pontos"), e só o de pontos é botão, com a dica "Abre o extrato de
 * pontos." e nada tocável dentro.
 *
 * A sequência vem de outra consulta (`useCheckin`): a caminho, o lugar dela
 * fica guardado, para os outros não pularem; com o check-in desligado no
 * servidor ou sem resposta, ficam só os dois.
 *
 * Cada coluna fica da largura do que mostra, e as três se espalham pela
 * largura. Com o vão mínimo de 12, cabem ao lado do avatar num aparelho de 360
 * de largura com a fonte padrão e num de 412 com a fonte em 1,3; nenhuma
 * palavra quebra no meio, e a coluna que não cabe desce para a linha de baixo,
 * ainda ao lado do avatar.
 *
 * Algarismos tabulares só enquanto o saldo conta: parado, o "1" tabular da
 * Sora tem pé e alarga o número.
 */
export function ProfileNumbers({
  balance,
  streak,
  seasons,
  onPointsPress,
  style,
  testID,
}: ProfileNumbersProps) {
  const counted = useCountedNumber(balance);

  return (
    <View testID={testID} style={[styles.row, style]}>
      <PressableScale
        onPress={onPointsPress}
        haptic="tap"
        accessibilityRole="button"
        accessibilityLabel={statSpoken('points', balance)}
        accessibilityHint={t('profile.points.hint')}
        testID="profile-stat-points"
        style={styles.cell}
      >
        <NumberText color={colors.points} tabular={counted.counting}>
          {counted.text}
        </NumberText>
        <NumberLabel kind="points" value={balance} />
      </PressableScale>
      {streak === 'loading' ? <CellSkeleton /> : null}
      {typeof streak === 'number' ? <StatCell kind="streak" value={streak} /> : null}
      <StatCell kind="seasons" value={seasons} />
    </View>
  );
}

/** Os três números enquanto chegam (dentro do `SkeletonGroup` da tela, que diz o que carrega). */
export function ProfileNumbersSkeleton({ style }: { style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.row, style]}>
      {SKELETON_CELLS.map((kind) => (
        <CellSkeleton key={kind} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  // As colunas se espalham pela largura ao lado do avatar, como no Instagram;
  // o vão de 12 é o mínimo, e a coluna que não cabe desce.
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    columnGap: spacing.md,
    rowGap: spacing.sm,
  },
  // O número de pontos é botão: o alvo de 44 por 44 vale para os três, que
  // ficam iguais ("0 pontos" é mais estreito que o alvo).
  cell: {
    minWidth: layout.minTouchTarget,
    minHeight: layout.minTouchTarget,
    alignItems: 'center',
  },
  number: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  label: {
    marginTop: spacing.xxs,
  },
});
