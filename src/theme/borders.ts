/** Raios de borda do protótipo, do chip (pill) à sheet. */
export const radii = {
  xxs: 10,
  xs: 11,
  sm: 12,
  md: 14,
  cta: 15,
  lg: 16,
  xl: 18,
  xxl: 20,
  sheet: 24,
  // Os cartões dos Ajustes, no molde da referência do dono (seção 53).
  group: 28,
  pill: 999,
} as const;

export const borderWidths = {
  default: 1,
  strong: 2,
} as const;
