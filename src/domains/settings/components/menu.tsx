import { ChevronRight, ExternalLink, type LucideIcon } from 'lucide-react-native';
import { Children, Fragment, isValidElement, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View, type AccessibilityRole } from 'react-native';

import { Icon } from '@/components/icon';
import { ListRow } from '@/components/list-row';
import { SectionLabel } from '@/components/section-label';
import { Text } from '@/components/text';
import { borderWidths, colors, radii, spacing } from '@/theme';

const ICON_SIZE = 22;
const TRAILING_ICON_SIZE = 18;

interface MenuSectionProps {
  /** Sem ele, o cartão vem sozinho, como o do Sair. */
  title?: string;
  /**
   * As linhas (`MenuRow`), cada uma como filha direta: o `false` e o `null` das
   * condicionais ficam de fora da conta das divisórias, mas um fragmento com
   * duas linhas contaria como uma.
   */
  children: ReactNode;
}

/**
 * Uma seção dos Ajustes, no molde da referência do dono (24/12/2026, seção
 * 53): o nome sem caixa alta e, embaixo, um cartão com as linhas e uma linha
 * fina entre elas, do título até a borda da direita.
 */
export function MenuSection({ title, children }: MenuSectionProps) {
  return (
    <>
      {title ? (
        <SectionLabel variant="plain" style={styles.label}>
          {title}
        </SectionLabel>
      ) : null}
      <View style={[styles.card, title ? null : styles.untitled]}>
        {Children.toArray(children).map((row, index) => (
          <Fragment key={isValidElement(row) ? row.key : index}>
            {index > 0 ? <View style={styles.divider} testID="settings-menu-divider" /> : null}
            {row}
          </Fragment>
        ))}
      </View>
    </>
  );
}

interface MenuRowProps {
  icon: LucideIcon;
  title: string;
  onPress: () => void;
  /** A seta de "abre outra tela" ou a de "abre fora do app"; sem ela, a ação é na hora (Sair). */
  trailing?: 'chevron' | 'external';
  /** O número da linha, antes da seta. O leitor só o ouve pelo `accessibilityLabel`. */
  value?: string;
  /** Sair: o título e o ícone na cor de perigo. */
  danger?: boolean;
  /** A ação está andando (sair): o indicador à direita, e o leitor ouve que ela está ocupada. */
  busy?: boolean;
  accessibilityRole?: AccessibilityRole;
  /** Padrão: o título. */
  accessibilityLabel?: string;
  accessibilityHint: string;
  testID: string;
}

/** Uma linha dos cartões dos Ajustes: o ícone simples, só o título (e o número, se houver) e a seta. */
export function MenuRow({
  icon,
  title,
  onPress,
  trailing,
  value,
  danger = false,
  busy = false,
  accessibilityRole,
  accessibilityLabel,
  accessibilityHint,
  testID,
}: MenuRowProps) {
  const arrow = trailing ? (
    <Icon
      icon={trailing === 'external' ? ExternalLink : ChevronRight}
      size={TRAILING_ICON_SIZE}
      color={colors.textMuted}
    />
  ) : undefined;
  const trailingNode = busy ? (
    <ActivityIndicator color={colors.textMuted} />
  ) : value ? (
    <View style={styles.trailing}>
      <Text variant="bodyLead" color={colors.textSecondary}>
        {value}
      </Text>
      {arrow}
    </View>
  ) : (
    arrow
  );

  return (
    <ListRow
      variant="menu"
      tone={danger ? 'danger' : 'default'}
      leading={
        <Icon icon={icon} size={ICON_SIZE} color={danger ? colors.danger : colors.textSecondary} />
      }
      title={title}
      trailing={trailingNode}
      onPress={onPress}
      busy={busy}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityHint={accessibilityHint}
      style={styles.row}
      testID={testID}
    />
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.group,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  // Sem o nome, o cartão guarda sozinho o vão até o de cima.
  untitled: {
    marginTop: spacing.xl,
  },
  row: {
    paddingHorizontal: spacing.gutter,
    paddingVertical: spacing.lg,
  },
  // Começa embaixo do título: o recuo da linha, o ícone e o vão entre os dois.
  divider: {
    height: borderWidths.default,
    marginLeft: spacing.gutter + ICON_SIZE + spacing.lg,
    backgroundColor: colors.borderStrong,
  },
  trailing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  // Alinhado aos ícones das linhas.
  label: {
    paddingTop: spacing.xl,
    paddingBottom: spacing.listGap,
    paddingHorizontal: spacing.gutter,
  },
});
