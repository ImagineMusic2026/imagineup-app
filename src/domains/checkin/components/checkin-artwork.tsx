import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { usePrefersReducedMotion } from '@/hooks/use-prefers-reduced-motion';
import { artwork } from '@/theme';

// O desenho da chama (36 por 42), da moeda e do presente, nas medidas do
// `viewBox` de cada um. As cores são as do `artwork` do tema.
const FLAME_WIDTH = 36;
const FLAME_HEIGHT = 42;
const COIN_SIZE = 24;
const GIFT_SIZE = 29;
// A chama balança em volta da base dela, e não do meio da caixa.
const FLAME_PIVOT = '50% 77%';
// Uma volta do balanço: até 4° para cada lado e 5% mais alta, duas vezes por volta.
const SWAY_DURATION = 3600;
const SWAY_DEGREES = 4;
const SWAY_STRETCH = 0.05;
// A brasa, um ponto de 2 que nasce à direita da ponta, sobe 10 e anda 2 para
// a direita a cada volta, acendendo até .65 no meio do caminho e apagando nas
// pontas (o salto de volta ao começo acontece apagado).
const EMBER = { top: 15, right: 4, size: 2 } as const;
const EMBER_RISE = 10;
const EMBER_DRIFT = 2;
const EMBER_OPACITY = 0.65;

const decorative = {
  pointerEvents: 'none',
  accessible: false,
  accessibilityElementsHidden: true,
  importantForAccessibility: 'no-hide-descendants',
} as const;

/**
 * A chama da sequência e a brasa dela, no cabeçalho do card. Balança em laço
 * enquanto o card está aberto e a Início à vista (o `active`), e fica parada
 * com reduzir movimento; fechado o card, o laço para e a chama volta ao lugar.
 * É desenho: fora do leitor e do toque.
 */
export function CheckinFlame({ active }: { active: boolean }) {
  const reducedMotion = usePrefersReducedMotion();
  const phase = useSharedValue(0);
  const moving = active && !reducedMotion;

  useEffect(() => {
    if (!moving) {
      phase.set(0);
      return;
    }
    phase.set(withRepeat(withTiming(1, { duration: SWAY_DURATION, easing: Easing.linear }), -1));
    return () => cancelAnimation(phase);
  }, [moving, phase]);

  const sway = useAnimatedStyle(() => {
    const angle = phase.get() * Math.PI * 2;
    return {
      transform: [
        { rotate: `${Math.sin(angle) * SWAY_DEGREES}deg` },
        { scaleY: 1 + Math.sin(2 * angle) * SWAY_STRETCH },
      ],
    };
  });

  const drift = useAnimatedStyle(() => {
    const progress = phase.get();
    return {
      opacity: Math.sin(progress * Math.PI) ** 2 * EMBER_OPACITY,
      transform: [{ translateX: progress * EMBER_DRIFT }, { translateY: -progress * EMBER_RISE }],
    };
  });

  return (
    <View {...decorative} testID="checkin-flame" style={styles.flame}>
      <Animated.View testID="checkin-flame-body" style={[styles.flameBody, sway]}>
        <Svg width={FLAME_WIDTH} height={FLAME_HEIGHT} viewBox="0 0 36 42">
          <Defs>
            <LinearGradient id="flame-fill" x1="0%" y1="0%" x2="40%" y2="100%">
              <Stop offset="0%" stopColor={artwork.flame.tip} />
              <Stop offset="52%" stopColor={artwork.flame.center} />
              <Stop offset="100%" stopColor={artwork.flame.base} />
            </LinearGradient>
          </Defs>
          <Path
            d="M18 4.9c2.6 5.4 1.4 8.4 5.2 13.2 1 1.3 2.5 1.1 3-.5.3-1.2.4-2.4.1-3.6 4.8 6.2 6.4 10.9 4.5 15.7-1.9 4.7-6.7 7.3-12.6 7.3C10.4 37 5.6 32.3 5.6 26c0-3.8 1.8-7.3 5-10.1-1.1 4.8 3 5.8 5.1 2.6C18.6 14 19 9.9 18 4.9Z"
            fill="url(#flame-fill)"
            stroke={artwork.flame.edge}
            strokeWidth={1.15}
            strokeLinejoin="round"
          />
          <Path
            d="M20 23c.4 3 4.3 4.9 4.3 8.1 0 3.2-2.6 5.2-5.8 5.2-3.4 0-5.7-2.3-5.7-5.2 0-1.8.8-3.5 2.3-5 .1 2 1.3 2.6 2.4 1.3 1-1.1 1.8-2.9 2.5-4.4Z"
            fill={artwork.flame.core}
          />
        </Svg>
      </Animated.View>
      <Animated.View testID="checkin-flame-ember" style={[styles.ember, drift]} />
    </View>
  );
}

/** A moeda dos dias da trilha, com a nota musical em relevo. */
export function CheckinCoin() {
  return (
    <Svg {...decorative} width={COIN_SIZE} height={COIN_SIZE} viewBox="0 0 24 24">
      <Defs>
        <LinearGradient id="coin-fill" x1="14%" y1="5%" x2="90%" y2="95%">
          <Stop offset="0%" stopColor={artwork.coin.highlight} />
          <Stop offset="43%" stopColor={artwork.coin.center} />
          <Stop offset="100%" stopColor={artwork.coin.gold} />
        </LinearGradient>
      </Defs>
      <Circle cx={12} cy={12.9} r={10.15} fill={artwork.coin.shadow} />
      <Circle
        cx={12}
        cy={11.4}
        r={10}
        fill="url(#coin-fill)"
        stroke={artwork.coin.highlight}
        strokeWidth={0.7}
      />
      <Circle
        cx={12}
        cy={11.4}
        r={7.35}
        fill="none"
        stroke={artwork.coin.ring}
        strokeWidth={0.75}
      />
      <Path
        d="M12.7 14.15V7l3.65 1.25M12.7 14.15c0 1.06-1.07 1.9-2.38 1.9-1.04 0-1.77-.57-1.77-1.35 0-1.06 1.08-1.9 2.4-1.9 1.07 0 1.75.53 1.75 1.35Z"
        transform="rotate(-12 12 12)"
        fill={artwork.coin.note}
        stroke={artwork.coin.note}
        strokeWidth={1.1}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/** O presente do último dia do ciclo. */
export function CheckinGift() {
  return (
    <Svg {...decorative} width={GIFT_SIZE} height={GIFT_SIZE} viewBox="0 0 29 29">
      <Defs>
        <LinearGradient id="gift-fill" x1="0%" y1="0%" x2="100%" y2="100%">
          <Stop offset="0%" stopColor={artwork.gift.rose} />
          <Stop offset="100%" stopColor={artwork.gift.fuchsia} />
        </LinearGradient>
      </Defs>
      <Path
        d="M14.5 10.3C9.2 10.3 6 8.6 6 5.6a2.8 2.8 0 0 1 4.1-2.4c2.3 1.2 3.6 4.1 4.4 7.1Zm0 0c5.3 0 8.5-1.7 8.5-4.7a2.8 2.8 0 0 0-4.1-2.4c-2.3 1.2-3.6 4.1-4.4 7.1Z"
        fill={artwork.gift.top}
        stroke={artwork.gift.edge}
        strokeWidth={0.8}
        strokeLinejoin="round"
      />
      <Rect x={4} y={12} width={21} height={14} rx={2.5} fill="url(#gift-fill)" />
      <Rect x={2.5} y={9.7} width={24} height={5.4} rx={1.5} fill={artwork.gift.top} />
      <Rect x={12.6} y={9.7} width={3.8} height={16.3} fill={artwork.gift.ribbon} />
      <Rect x={12.6} y={9.7} width={3.8} height={5.4} fill={artwork.gift.highlight} />
    </Svg>
  );
}

const styles = StyleSheet.create({
  flame: {
    width: FLAME_WIDTH,
    height: FLAME_HEIGHT,
  },
  flameBody: {
    transformOrigin: FLAME_PIVOT,
  },
  ember: {
    position: 'absolute',
    top: EMBER.top,
    right: EMBER.right,
    width: EMBER.size,
    height: EMBER.size,
    borderRadius: EMBER.size / 2,
    backgroundColor: artwork.flame.core,
  },
});
