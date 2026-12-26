import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
} from 'react-native-reanimated';

import { usePrefersReducedMotion } from '@/hooks/use-prefers-reduced-motion';
import { motion } from '@/theme';

// A coroa 3D que o dono mandou (08/12/2026), sem a margem transparente e
// reduzida para 176 x 129 (4x da largura na tela).
export const CROWN_SOURCE = require('@/assets/images/coroa-ranking-3d.png');
const CROWN_ASPECT_RATIO = 176 / 129;
/** A largura da coroa sobre o avatar do 1º do pódio. */
const CROWN_WIDTH = 44;
// Quanto a coroa desce sobre o avatar, em fração da largura dela (10 em 44): o
// aro fica na cabeça, por cima do anel.
const CROWN_OVERLAP = 10 / 44;

/** O espaço que uma coroa desta largura pede acima do avatar do 1º. */
export function crownRoom(width: number): number {
  return width / CROWN_ASPECT_RATIO - width * CROWN_OVERLAP;
}

/** O espaço da coroa do pódio (nele e no esqueleto). */
export const CROWN_ROOM = crownRoom(CROWN_WIDTH);
// Entra depois de o degrau do 1º subir (o último dos três, 140 ms depois do 3º).
const CROWN_DELAY_MS = 260;
// Cai de um pouco acima, crescendo de .6 até o tamanho dela.
const CROWN_DROP = 10;
const CROWN_START_SCALE = 0.6;

export interface PodiumCrownProps {
  /** Acompanha o avatar: maior nos top fãs da central (1d) que no pódio (1f). */
  width?: number;
  testID?: string;
}

/**
 * Coroa do 1º do pódio (fase 1 do ranking) e dos top fãs da central (1d), a imagem 3D que o dono escolheu
 * em 08/12/2026 no lugar do ícone lima, apoiada na cabeça do avatar. Cai no
 * lugar com a mola depois de o pódio subir, só com a imagem carregada (para
 * não surgir no meio da queda); com reduzir movimento, já aparece no lugar.
 * Decorativa: o rótulo da coluna já diz "1º lugar".
 */
export function PodiumCrown({ width = CROWN_WIDTH, testID }: PodiumCrownProps) {
  const reducedMotion = usePrefersReducedMotion();
  const [loaded, setLoaded] = useState(false);
  const progress = useSharedValue(reducedMotion ? 1 : 0);

  useEffect(() => {
    if (reducedMotion) {
      progress.set(1);
      return;
    }
    if (!loaded) return;
    progress.set(withDelay(CROWN_DELAY_MS, withSpring(1, motion.spring.snappy)));
  }, [reducedMotion, loaded, progress]);

  const animatedStyle = useAnimatedStyle(() => {
    const value = progress.get();
    return {
      opacity: Math.min(1, Math.max(0, value)),
      transform: [
        { translateY: (1 - value) * -CROWN_DROP },
        { scale: CROWN_START_SCALE + (1 - CROWN_START_SCALE) * value },
      ],
    };
  });

  return (
    <Animated.View
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      testID={testID}
      style={[styles.crown, animatedStyle]}
    >
      <Image
        source={CROWN_SOURCE}
        style={{ width, height: width / CROWN_ASPECT_RATIO }}
        contentFit="contain"
        accessible={false}
        onLoad={() => setLoaded(true)}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  crown: {
    position: 'absolute',
    top: 0,
    alignSelf: 'center',
  },
});
