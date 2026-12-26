import { withAlpha } from '@/utils/color';

import { artwork, colors, palette, photoFallbackPairs, tints } from './colors';
import { layout } from './spacings';

/** Duas cores ou mais, como o `expo-linear-gradient` e o Skia pedem. */
export type GradientStops = readonly [string, string, ...string[]];
export type GradientLocations = readonly [number, number, ...number[]];

/** Ponto em fração da caixa: `{ x: 0, y: 0.5 }` é o meio da borda esquerda. */
export interface GradientPoint {
  x: number;
  y: number;
}

/**
 * Gradiente linear. Sem `start` e `end`, vai de cima para baixo (o 180° do CSS),
 * que é o padrão do `expo-linear-gradient`. `angle` (graus do CSS) fica nos que
 * o Skia desenha, porque lá os pontos dependem do tamanho da peça.
 */
export interface LinearGradientToken {
  colors: GradientStops;
  locations: GradientLocations;
  start?: GradientPoint;
  end?: GradientPoint;
  angle?: number;
}

/**
 * Transparente sempre com a cor do véu a 0, nunca a string 'transparent': no
 * iOS ela passa por preto transparente e cria uma faixa cinza no meio.
 */
const ink = (alpha: number) => withAlpha(palette.ink, alpha);

/**
 * Onde termina a curva do véu do card da central, em fração da caixa dele
 * (`layout.centralTileVeil`: a curva em cima, o véu cheio embaixo).
 */
const CENTRAL_FADE_END =
  layout.centralTileVeil.fade / (layout.centralTileVeil.fade + layout.centralTileVeil.below);
const centralFade = (t: number) => t * CENTRAL_FADE_END;

/**
 * Véus escuros sobre foto, de cima para baixo, com as paradas do protótipo.
 * O texto por cima fica na faixa quase opaca do fim.
 */
const scrims = {
  // 1k, tela cheia, sobre a parede de fotos: ela aparece em cima e some antes
  // do meio da tela, onde começam o título e a frase.
  auth: {
    colors: [ink(0.5), ink(0.16), ink(0.9), ink(1)],
    locations: [0, 0.2, 0.47, 0.56],
  },
  // 1k com a fonte grande: o texto passa da altura da tela e sobe para cima da
  // parede, então o véu fecha desde o topo.
  authLarge: { colors: [ink(0.82), ink(0.9), ink(1)], locations: [0, 0.3, 0.5] },
  // As perguntas da entrada (uma por tela), por cima do `auth`: a parede só
  // aparece de leve atrás do logo. É o complemento do `auth` que fica
  // embaixo: os dois juntos dão o véu do desenho (.8, .95 e 1 em 0, .15 e .27).
  authQuestion: { colors: [ink(0.6), ink(0.93), ink(1)], locations: [0, 0.15, 0.27] },
  // Entrar com e-mail e cadastro, por cima do `auth`.
  authForm: { colors: [ink(0.25), ink(0.88), ink(1)], locations: [0, 0.24, 0.38] },
  // Card da central na grade da Explorar e card de artista da 1l e da sheet de
  // todos os artistas: a foto fica limpa no card todo, e o véu escurece só
  // atrás do nome e do "N fãs", preso ao texto. Na curva de cima, ele vai do
  // transparente ao véu em smoothstep (3t² − 2t³, sem quina nas pontas); dali
  // para baixo, o véu cheio, que deixa o "N fãs" (branco a .6) acima de 5:1
  // mesmo sobre foto branca. É um degradê só: em duas camadas, a linha de
  // pixel da emenda escurecia em dobro e riscava o nome.
  centralTileCopy: {
    colors: [ink(0), ink(0.06), ink(0.21), ink(0.41), ink(0.61), ink(0.76), ink(0.82), ink(0.82)],
    locations: [
      0,
      centralFade(1 / 6),
      centralFade(2 / 6),
      centralFade(3 / 6),
      centralFade(4 / 6),
      centralFade(5 / 6),
      centralFade(1),
      1,
    ],
  },
  // Capa da 1d: escurece em cima (botões) e embaixo (nome).
  cover: { colors: [ink(0.7), ink(0), ink(0.55), ink(1)], locations: [0, 0.34, 0.66, 1] },
  // Destaque da 1h.
  rewardHero: {
    colors: [ink(0.15), ink(0.5), ink(0.99), ink(0.99)],
    locations: [0, 0.34, 0.54, 1],
  },
  // Destaque da 1m.
  eventHero: { colors: [ink(0.1), ink(0.5), ink(0.99)], locations: [0, 0.36, 0.56] },
  // Rodapé fixo com o botão (1l, `BottomActionBar`).
  bottomBar: { colors: [ink(0), ink(1)], locations: [0, 0.34] },
} as const satisfies Record<string, LinearGradientToken>;

export type ScrimPreset = keyof typeof scrims;

export const gradients = {
  scrims,
  // Barra de nível da 1e (90°).
  progress: {
    colors: [colors.accent, colors.points],
    locations: [0, 1],
    start: { x: 0, y: 0.5 },
    end: { x: 1, y: 0.5 },
  } as const satisfies LinearGradientToken,
  // Anel do avatar da 1b (135° numa peça quadrada vai de canto a canto).
  brandRing: {
    colors: [colors.accent, colors.points],
    locations: [0, 1],
    start: { x: 0, y: 0 },
    end: { x: 1, y: 1 },
  } as const satisfies LinearGradientToken,
  // O ícone quadrado de iniciais do fã-clube no modo gestor (135°, de canto a canto).
  clubMark: {
    colors: [palette.pink, palette.electric],
    locations: [0, 1],
    start: { x: 0, y: 0 },
    end: { x: 1, y: 1 },
  } as const satisfies LinearGradientToken,
  // O brilho quente no canto de cima do card do check-in, atrás da chama: a
  // cor dela a .1, apagando até perto do meio do card.
  checkinGlow: {
    colors: [withAlpha(artwork.flame.center, tints.faint.fill), withAlpha(artwork.flame.center, 0)],
    locations: [0, 1],
    start: { x: 0, y: 0 },
    end: { x: 0.6, y: 0.7 },
  } as const satisfies LinearGradientToken,
  // O reflexo branco da célula de amanhã, na trilha do check-in (135°).
  checkinHighlight: {
    colors: [withAlpha(palette.white, tints.soft.border), withAlpha(palette.white, 0)],
    locations: [0, 1],
    start: { x: 0, y: 0 },
    end: { x: 1, y: 1 },
  } as const satisfies LinearGradientToken,
  // O cartão "Convide um amigo" dos Ajustes: o aro dourado, com o brilho no meio.
  inviteRing: {
    colors: [
      artwork.invite.light,
      artwork.invite.gold,
      artwork.invite.shine,
      artwork.invite.light,
      artwork.invite.deep,
    ],
    locations: [0, 0.27, 0.52, 0.75, 1],
    start: { x: 0, y: 0.5 },
    end: { x: 1, y: 0.5 },
  } as const satisfies LinearGradientToken,
  // Por dentro do aro, o mesmo dourado bem apagado sobre a superfície.
  inviteFill: {
    colors: [
      withAlpha(artwork.invite.gold, 0.2),
      withAlpha(artwork.invite.gold, 0.28),
      withAlpha(artwork.invite.shine, 0.2),
      withAlpha(artwork.invite.gold, 0.28),
      withAlpha(artwork.invite.deep, 0.18),
    ],
    locations: [0, 0.24, 0.52, 0.8, 1],
    start: { x: 0, y: 0.5 },
    end: { x: 1, y: 0.5 },
  } as const satisfies LinearGradientToken,
  // A faixa escura no meio da altura, atrás do texto: o dourado fica nas beiradas.
  inviteVeil: {
    colors: [
      withAlpha(palette.surface, 0.1),
      withAlpha(palette.surface, 0.6),
      withAlpha(palette.surface, 0.1),
    ],
    locations: [0, 0.5, 1],
  } as const satisfies LinearGradientToken,
  // Foto de show ausente (1m): ciano é a cor de shows.
  eventsTile: {
    colors: [palette.eventsDeep, palette.eventsDeeper],
    locations: [0, 1],
    angle: 150,
  } as const satisfies LinearGradientToken,
  /**
   * Placeholder de foto, igual ao do site: listras `stripes.placeholder`, um
   * brilho branco no canto de cima e um gradiente de 150° com um par escolhido
   * pelo id (`pickStable(id, gradients.photoFallback.pairs)`).
   */
  photoFallback: {
    pairs: photoFallbackPairs,
    locations: [0, 1],
    angle: 150,
    // radial-gradient(120% 80% at 18% 12%, branco .3, transparente 48%)
    sheen: {
      colors: [withAlpha(palette.white, 0.3), withAlpha(palette.white, 0)],
      // Os mesmos, em cor e opacidade: o SVG não lê o alfa do rgba nas paradas.
      color: palette.white,
      alphas: [0.3, 0],
      center: { x: 0.18, y: 0.12 },
      radius: { x: 1.2, y: 0.8 },
      stop: 0.48,
    },
  },
} as const;

/**
 * O brilho na cor do lugar atrás da foto de cada top fã (1d). `reach` é quanto
 * ele passa da foto, em fração do diâmetro dela; `at` vai da borda da foto (0)
 * até o fim do brilho (1), onde ele já sumiu (o dono recusa corte seco).
 */
export const halo = {
  reach: 0.42,
  stops: [
    { at: 0, alpha: 0.5 },
    { at: 0.25, alpha: 0.28 },
    { at: 0.5, alpha: 0.12 },
    { at: 0.75, alpha: 0.03 },
    { at: 1, alpha: 0 },
  ],
} as const;

/** Listras diagonais da marca, na inclinação das barras do logo. */
export interface StripeToken {
  color: string;
  alpha: number;
  /** Espessura da listra, em pt. */
  width: number;
  /** De uma listra à seguinte, medido ao longo do eixo do gradiente. */
  period: number;
  /** Graus do CSS (0 é para cima, sentido horário): 114 deixa as listras como "/". */
  angle: number;
}

export const STRIPE_ANGLE = 114;

export const stripes = {
  // Capa da 1d.
  photo: { color: palette.white, alpha: 0.05, width: 2, period: 12, angle: STRIPE_ANGLE },
  // 1k.
  auth: { color: palette.white, alpha: 0.05, width: 2, period: 13, angle: STRIPE_ANGLE },
  // Brilho do topo da 1e.
  profile: { color: palette.white, alpha: 0.045, width: 2, period: 12, angle: STRIPE_ANGLE },
  // Card lima da missão do dia (1b); a 1g usa alfa .08 por prop.
  onPoints: { color: palette.ink, alpha: 0.09, width: 3, period: 11, angle: STRIPE_ANGLE },
  // Placeholder de foto, igual ao do site.
  placeholder: { color: palette.white, alpha: 0.07, width: 2, period: 13, angle: STRIPE_ANGLE },
} as const satisfies Record<string, StripeToken>;

export type StripePreset = keyof typeof stripes;

/**
 * Brilho radial no topo da página, atrás do conteúdo (`RadialGradient` do SVG).
 * Em CSS: `radial-gradient(120% 100% at 50% 0%, cor, transparente <stop>)`
 * numa faixa de `height` pt a partir do topo da tela.
 */
export interface GlowToken {
  /** A cor do brilho; a opacidade vai à parte, porque o SVG não lê o alfa do rgba nas paradas. */
  color: string;
  /** Opacidade no centro e na parada `stop`. */
  alphas: readonly [number, number];
  /** Onde o brilho some, em fração do raio. */
  stop: number;
  height: number;
  /** Raios da elipse em fração da largura e da altura da faixa. */
  radius: { x: number; y: number };
  center: GradientPoint;
  stripes: StripePreset | null;
  /** Pt no fim da faixa em que as listras somem (o dono recusa corte seco). */
  stripesFade: number;
}

export const glows = {
  // 1e: rosa com as listras da marca.
  profile: {
    color: colors.accent,
    alphas: [0.28, 0],
    stop: 0.62,
    height: 250,
    radius: { x: 1.2, y: 1 },
    center: { x: 0.5, y: 0 },
    stripes: 'profile',
    stripesFade: 50,
  },
  // 1f: lima, porque a página é de pontos. Sem listras.
  ranking: {
    color: colors.points,
    alphas: [0.16, 0],
    stop: 0.6,
    height: 300,
    radius: { x: 1.2, y: 1 },
    center: { x: 0.5, y: 0 },
    stripes: null,
    stripesFade: 0,
  },
} as const satisfies Record<string, GlowToken>;

export type GlowPreset = keyof typeof glows;
