import { CalendarPlus, Check } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { Icon } from '@/components/icon';
import { pillMinHeight } from '@/components/pill';
import { PointsToast } from '@/components/points-toast';
import { PressableScale } from '@/components/pressable-scale';
import { MAX_FONT_SCALE, maxFontScaleOf, Text } from '@/components/text';
import { useForegroundEpoch } from '@/hooks/use-foreground-epoch';
import { usePrefersReducedMotion } from '@/hooks/use-prefers-reduced-motion';
import { t } from '@/i18n';
import type { CalendarShow } from '@/services/show-calendar';
import {
  borderWidths,
  colors,
  layout,
  motion,
  radii,
  spacing,
  tints,
  type TypographyVariant,
} from '@/theme';
import { withAlpha } from '@/utils/color';

import { useShowCalendar } from '../hooks/use-show-calendar';
import { useIsGoing, useRsvpMutation } from '../queries';

/**
 * Onde o "Eu vou" aparece:
 * - `chip`: pílula do post de show da home (1b), com borda ciano;
 * - `chipMd`: a mesma pílula no tamanho das ações do post com comentários,
 *   ao lado do curtir e do comentar (a `Pill` `md` do compartilhar);
 * - `hero`: botão pequeno rosa do show em destaque da agenda (1m), sem brilho;
 * - `row`: botão contornado das linhas da agenda (1m).
 *
 * Confirmado, os três ficam no ciano tingido com check (proposta padrão da
 * 1m, 8,42:1): ciano é a cor de shows.
 */
export type RsvpLook = 'chip' | 'chipMd' | 'hero' | 'row';

export interface RsvpButtonProps {
  /**
   * O show: o id da presença, o nome (para o leitor de tela saber a que o "Eu
   * vou" se refere) e o começo e o local, que vão para a agenda do celular.
   */
  show: CalendarShow;
  look: RsvpLook;
  /** Vai no alvo de toque (margem, `alignSelf`), não no desenho. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export interface RsvpChipProps extends Omit<RsvpButtonProps, 'look'> {
  /** `sm` na linha do post da home (1b); `md` nas ações do post com comentários. */
  size?: 'sm' | 'md';
}

interface Tone {
  background: string;
  border: string;
  label: string;
}

interface LookStyle {
  rest: Tone;
  labelVariant: TypographyVariant;
  /** Até quanto o rótulo cresce com a fonte do sistema. */
  maxFontScale: number;
  /** Altura desenhada; o alvo de toque tem 44 em volta dela. */
  minHeight: number;
  paddingHorizontal: number;
  radius: number;
  checkSize: number;
  checkStroke: number;
  /**
   * Como a cor anda de um estado ao outro. Entre rosa e escuro, em HSV (regra
   * do app). Do contorno branco ao ciano, em RGB: o branco não tem matiz, e
   * em HSV a borda passaria por outras cores no caminho.
   */
  colorSpace: 'HSV' | 'RGB';
}

const GOING: Tone = {
  background: withAlpha(colors.events, tints.soft.fill),
  border: withAlpha(colors.events, tints.soft.border),
  label: colors.events,
};

// Superfície com borda ciano, como a pílula de shows (`Pill` events).
const CHIP_REST: Tone = {
  background: colors.surfaceRaised,
  border: colors.events,
  label: colors.events,
};

const LOOKS: Record<RsvpLook, LookStyle> = {
  // Medidas da `Pill` `sm` (6 x 11 no protótipo, com a borda de 1).
  chip: {
    rest: CHIP_REST,
    labelVariant: 'chipSmall',
    maxFontScale: maxFontScaleOf('chipSmall'),
    minHeight: pillMinHeight.sm,
    paddingHorizontal: spacing.gridGap,
    radius: radii.pill,
    checkSize: 12,
    checkStroke: 2.6,
    colorSpace: 'HSV',
  },
  // Medidas do "Compartilhar +2" `md` do post (9 x 14 no protótipo), no lugar dele.
  chipMd: {
    rest: CHIP_REST,
    labelVariant: 'chip',
    maxFontScale: maxFontScaleOf('chip'),
    minHeight: pillMinHeight.md,
    paddingHorizontal: spacing.cardPadding,
    radius: radii.pill,
    checkSize: 14,
    checkStroke: 2.2,
    colorSpace: 'HSV',
  },
  hero: {
    // O `Button` primário `sm`, com 14 dos lados (9 x 14 no protótipo):
    // accentStrong (branco sobre o rosa do protótipo reprova).
    rest: { background: colors.accentStrong, border: colors.accentStrong, label: colors.onAccent },
    labelVariant: 'chip',
    maxFontScale: MAX_FONT_SCALE,
    minHeight: layout.buttonHeight.sm,
    paddingHorizontal: spacing.cardPadding,
    radius: radii.xs,
    checkSize: 14,
    checkStroke: 2.2,
    colorSpace: 'HSV',
  },
  row: {
    // O `Button` `outline` `xs`. O fundo é o ciano a 0, para o tingido nascer dele.
    rest: {
      background: withAlpha(colors.events, 0),
      border: colors.borderOutline,
      label: colors.text,
    },
    labelVariant: 'buttonXs',
    maxFontScale: MAX_FONT_SCALE,
    minHeight: layout.buttonHeight.xs,
    paddingHorizontal: spacing.md,
    radius: radii.xxs,
    checkSize: 14,
    checkStroke: 2.2,
    colorSpace: 'RGB',
  },
};

const TIMING = { duration: motion.duration.base, easing: motion.easing.out };
/**
 * A tela de novo evento abre depois de o "Confirmado" chegar à tela (seção
 * 44). Aberta no toque, ela pausava o app antes de a troca do botão ir para o
 * nativo, e ele voltava mostrando "Eu vou" com a presença confirmada (no
 * emulador Android, 45.4).
 */
const CALENDAR_AFTER_CONFIRM_MS = motion.duration.base + 100;
// Nenhum rótulo chega perto disso, nem com a fonte grande.
const RULER_WIDTH = 1000;

const hiddenFromReader = {
  accessible: false,
  importantForAccessibility: 'no-hide-descendants',
  accessibilityElementsHidden: true,
} as const;

/** Largura de um rótulo medida fora do botão, sem nada apertando o texto. */
function widthOf(event: LayoutChangeEvent): number {
  return Math.ceil(event.nativeEvent.layout.width);
}

function RestLabel({ look }: { look: LookStyle }) {
  return (
    <Text
      variant={look.labelVariant}
      color={look.rest.label}
      maxFontSizeMultiplier={look.maxFontScale}
    >
      {t('agenda.rsvp.go')}
    </Text>
  );
}

function GoingLabel({ look }: { look: LookStyle }) {
  return (
    <>
      <Icon icon={Check} size={look.checkSize} color={GOING.label} strokeWidth={look.checkStroke} />
      <Text
        variant={look.labelVariant}
        color={GOING.label}
        maxFontSizeMultiplier={look.maxFontScale}
      >
        {t('agenda.rsvp.going')}
      </Text>
    </>
  );
}

interface CalendarActionProps {
  show: CalendarShow;
  look: LookStyle;
  /** O valor animado do "Eu vou": 0 sem presença, 1 confirmado. */
  progress: SharedValue<number>;
  going: boolean;
  onPress: () => void;
  testID?: string;
}

/**
 * "Pôr na agenda do celular", ao lado do "Confirmado" (seção 45), para quem
 * fechou a tela do sistema e quer pôr o show depois. É irmão do "Eu vou", e
 * não filho: cada um tem o seu foco. Sem presença, fica com largura 0, fora do
 * toque e do leitor de tela, e cresce e aparece pelo mesmo valor animado do
 * "Eu vou", no mesmo tempo (com reduzir movimento, troca na hora).
 */
function CalendarAction({ show, look, progress, going, onPress, testID }: CalendarActionProps) {
  const revealStyle = useAnimatedStyle(() => ({
    width: interpolate(progress.get(), [0, 1], [0, layout.minTouchTarget]),
    opacity: progress.get(),
  }));
  const surface = { width: look.minHeight, height: look.minHeight, borderRadius: look.radius };

  return (
    <Animated.View
      pointerEvents={going ? 'auto' : 'none'}
      {...(going ? {} : hiddenFromReader)}
      style={[styles.calendarReveal, revealStyle]}
    >
      <PressableScale
        onPress={onPress}
        haptic="tap"
        accessibilityLabel={t('agenda.calendar.label', { show: show.title })}
        accessibilityHint={t('agenda.calendar.hint')}
        testID={testID}
        style={styles.calendarTarget}
      >
        <View style={[styles.calendarSurface, surface]}>
          <Icon
            icon={CalendarPlus}
            size={look.checkSize + 2}
            color={GOING.label}
            strokeWidth={look.checkStroke}
          />
        </View>
      </PressableScale>
    </Animated.View>
  );
}

/**
 * "Eu vou" de um show. A presença é uma só para o post de show da home (1b)
 * e para a agenda (1m): todos leem `useIsGoing` e mudam por
 * `useRsvpMutation`, e o mesmo show nunca aparece confirmado num lugar e não
 * no outro.
 *
 * Tocar confirma ou desfaz na hora (otimista); a cor anda para o ciano
 * tingido, o botão acompanha a largura de "Confirmado" e os rótulos trocam em
 * fade, recortados por ele, tudo no mesmo tempo e pelo mesmo valor animado. A
 * primeira presença rende pontos, e a pílula lima "+N" sobe do botão. Com
 * reduzir movimento, troca na hora.
 *
 * Os dois rótulos ficam sempre montados, um sobre o outro, e a largura sai
 * das larguras deles, medidas fora do botão. Montar o rótulo novo (entrada e
 * saída do Reanimated) ou animar o layout (`LinearTransition`) fazia o botão
 * dar um tranco no primeiro quadro, para o lado contrário.
 *
 * Na lista, a FlashList reaproveita a célula de um show para outro: quando o
 * show muda, cor, largura e rótulo vão direto para o estado dele, sem animar.
 * A presença que chega do servidor na primeira carga também não anima: só o
 * toque anima.
 *
 * Confirmar abre a tela de novo evento do sistema com o show (seção 45), e o
 * "Pôr na agenda do celular" fica ao lado do "Confirmado" para depois.
 * Desfazer esquece o show no aparelho; o evento fica na agenda do celular.
 */
export function RsvpButton(props: RsvpButtonProps) {
  // Remonta na volta do app para a frente, com o estado de agora. No Android,
  // a tela escondida na pilha (a Explorar, por baixo da Agenda) é desenhada de
  // novo depois de uma pausa pelas props que o React gravou, e a troca que o
  // Reanimated tinha aplicado direto no nativo se perdia: o botão voltava
  // mostrando "Eu vou" com a presença confirmada. A pausa vem a cada vez que
  // o "Eu vou" abre a agenda do celular (seção 45), mas também do botão de
  // início do aparelho.
  const epoch = useForegroundEpoch();
  return <RsvpButtonBody key={epoch} {...props} />;
}

function RsvpButtonBody({ show, look: lookName, style, testID }: RsvpButtonProps) {
  const { id: eventId, title: eventTitle } = show;
  const look = LOOKS[lookName];
  const known = useIsGoing(eventId);
  const going = known ?? false;
  const rsvp = useRsvpMutation(eventId);
  const calendar = useShowCalendar();
  // A tela do sistema que ainda vai abrir: desfazer antes dela a cancela.
  const pendingCalendar = useRef<{ timer: ReturnType<typeof setTimeout> | null }>({
    timer: null,
  });
  const reducedMotion = usePrefersReducedMotion();
  const progress = useSharedValue(going ? 1 : 0);
  const shown = useRef({ eventId, loaded: known !== undefined });
  const [restWidth, setRestWidth] = useState<number | null>(null);
  const [goingWidth, setGoingWidth] = useState<number | null>(null);
  const widths =
    restWidth !== null && goingWidth !== null ? { rest: restWidth, going: goingWidth } : null;

  useEffect(() => {
    const target = going ? 1 : 0;
    // Show trocado (célula reaproveitada) ou presença que acabou de carregar: sem animar.
    const jump = reducedMotion || shown.current.eventId !== eventId || !shown.current.loaded;
    shown.current = { eventId, loaded: known !== undefined };
    progress.set(jump ? target : withTiming(target, TIMING));
  }, [going, known, eventId, reducedMotion, progress]);

  const chrome = look.paddingHorizontal * 2 + borderWidths.default * 2;
  const { rest, colorSpace } = look;
  const restLabelStyle = useAnimatedStyle(() => ({ opacity: 1 - progress.get() }));
  const goingLabelStyle = useAnimatedStyle(() => ({ opacity: progress.get() }));
  const surfaceStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(
      progress.get(),
      [0, 1],
      [rest.background, GOING.background],
      colorSpace,
    ),
    borderColor: interpolateColor(progress.get(), [0, 1], [rest.border, GOING.border], colorSpace),
    // Antes de medir, o botão fica com a largura do rótulo do estado atual.
    ...(widths && {
      width: chrome + interpolate(progress.get(), [0, 1], [widths.rest, widths.going]),
    }),
  }));

  const status = t(going ? 'agenda.rsvp.going' : 'agenda.rsvp.go');
  const { award } = rsvp;
  // Com a largura medida, cada rótulo fica com a dele: o botão mais estreito
  // recorta o texto em vez de quebrá-lo em duas linhas no meio da troca.
  const restFixed = widths && { width: widths.rest };
  const goingFixed = widths && { width: widths.going };
  const frame = {
    minHeight: look.minHeight,
    paddingHorizontal: look.paddingHorizontal,
    borderRadius: look.radius,
  };
  const overlay = [styles.overlay, { left: look.paddingHorizontal }];
  // O botão fica no meio do alvo de 44: o "+N" nasce no topo dele, não no do alvo.
  const toastBottom = layout.minTouchTarget - (layout.minTouchTarget - look.minHeight) / 2;

  useEffect(() => {
    const pending = pendingCalendar.current;
    return () => {
      if (pending.timer) clearTimeout(pending.timer);
    };
  }, []);

  const toggle = (): void => {
    const pending = pendingCalendar.current;
    if (pending.timer) clearTimeout(pending.timer);
    pending.timer = null;
    if (going) {
      rsvp.setGoing(false);
      calendar.forget([eventId]);
      return;
    }
    rsvp.setGoing(true);
    pending.timer = setTimeout(() => {
      pending.timer = null;
      void calendar.add(show);
    }, CALENDAR_AFTER_CONFIRM_MS);
  };

  return (
    <View style={[styles.row, style]}>
      <View style={styles.anchor}>
        <PressableScale
          onPress={toggle}
          haptic={going ? 'tap' : 'confirm'}
          accessibilityLabel={t('agenda.rsvp.label', { status, show: eventTitle })}
          accessibilityHint={t(going ? 'agenda.rsvp.cancelHint' : 'agenda.rsvp.goHint')}
          accessibilityState={{ selected: going }}
          testID={testID}
          style={styles.target}
        >
          <Animated.View style={[styles.surface, frame, surfaceStyle]}>
            {/* O rótulo do estado atual dá a altura; o outro fica por cima, sumindo. */}
            <Animated.View style={[styles.content, restFixed, going && overlay, restLabelStyle]}>
              <RestLabel look={look} />
            </Animated.View>
            <Animated.View style={[styles.content, goingFixed, !going && overlay, goingLabelStyle]}>
              <GoingLabel look={look} />
            </Animated.View>
          </Animated.View>
        </PressableScale>
        {/* Réguas invisíveis: a largura natural de cada rótulo, com a fonte do aparelho. */}
        <View pointerEvents="none" {...hiddenFromReader} style={styles.rulers}>
          <View style={styles.content} onLayout={(event) => setRestWidth(widthOf(event))}>
            <RestLabel look={look} />
          </View>
          <View style={styles.content} onLayout={(event) => setGoingWidth(widthOf(event))}>
            <GoingLabel look={look} />
          </View>
        </View>
        <PointsToast
          points={award?.points ?? 0}
          trigger={award?.id ?? null}
          announcement={award?.announcement}
          haptic={award?.haptic}
          style={{ bottom: toastBottom }}
        />
      </View>
      <CalendarAction
        show={show}
        look={look}
        progress={progress}
        going={going}
        onPress={() => void calendar.add(show)}
        testID={testID ? `${testID}-calendar` : undefined}
      />
    </View>
  );
}

/** "Eu vou" do post de show, na pílula: `sm` na home (1b), `md` no post aberto. */
export function RsvpChip({ size = 'sm', ...props }: RsvpChipProps) {
  return <RsvpButton {...props} look={size === 'md' ? 'chipMd' : 'chip'} />;
}

const styles = StyleSheet.create({
  // O "Eu vou" e, ao lado, o "Pôr na agenda do celular".
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  anchor: {
    alignItems: 'flex-start',
  },
  target: {
    minHeight: layout.minTouchTarget,
    minWidth: layout.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  surface: {
    justifyContent: 'center',
    // Os rótulos ficam com a própria largura, sem esticar com o botão.
    alignItems: 'flex-start',
    paddingVertical: spacing.xs,
    borderWidth: borderWidths.default,
    // Recorta o rótulo novo enquanto o botão ainda cresce até a largura dele.
    overflow: 'hidden',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  // Sobre o rótulo do estado atual, preso à esquerda do padding do botão.
  overlay: {
    position: 'absolute',
    top: 0,
    bottom: 0,
  },
  rulers: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: RULER_WIDTH,
    alignItems: 'flex-start',
    opacity: 0,
  },
  // Recorta o alvo de 44 enquanto a largura cresce de 0 até ele.
  calendarReveal: {
    overflow: 'hidden',
  },
  calendarTarget: {
    width: layout.minTouchTarget,
    height: layout.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calendarSurface: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: borderWidths.default,
    borderColor: GOING.border,
    backgroundColor: GOING.background,
  },
});
