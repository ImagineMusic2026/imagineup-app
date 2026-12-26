import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';

import { halo } from '@/theme';

export interface FanHaloProps {
  /** A cor do lugar (ouro, prata ou bronze). */
  color: string;
  /** O diâmetro da foto que fica na frente. */
  size: number;
  testID?: string;
}

/**
 * O brilho na cor do lugar atrás da foto de um top fã (1d): nasce na borda da
 * foto e apaga aos poucos até sumir, sem corte. Só desenho: passa da caixa da
 * foto sem ocupar espaço, sem toque e fora do leitor de tela. Em SVG, como o
 * `PageGlow`, para sair no primeiro quadro no Android.
 */
export function FanHalo({ color, size, testID }: FanHaloProps) {
  const outset = size * halo.reach;
  const diameter = size + outset * 2;
  const radius = diameter / 2;
  // Onde a foto termina, em fração do raio do brilho.
  const edge = size / diameter;

  return (
    <View
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      testID={testID}
      style={[styles.halo, { top: -outset, left: -outset, width: diameter, height: diameter }]}
    >
      <Svg width={diameter} height={diameter}>
        <Defs>
          <RadialGradient
            id="halo"
            gradientUnits="userSpaceOnUse"
            cx={radius}
            cy={radius}
            rx={radius}
            ry={radius}
          >
            {halo.stops.map(({ at, alpha }) => (
              <Stop
                key={at}
                offset={edge + (1 - edge) * at}
                stopColor={color}
                stopOpacity={alpha}
              />
            ))}
          </RadialGradient>
        </Defs>
        <Circle cx={radius} cy={radius} r={radius} fill="url(#halo)" />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  halo: {
    position: 'absolute',
  },
});
