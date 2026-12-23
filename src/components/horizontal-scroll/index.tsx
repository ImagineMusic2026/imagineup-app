import type { Ref } from 'react';
import { Platform, ScrollView, type ScrollViewProps } from 'react-native';
import { ScrollView as GestureScrollView } from 'react-native-gesture-handler';

export interface HorizontalScrollProps extends Omit<ScrollViewProps, 'horizontal'> {
  ref?: Ref<ScrollView>;
}

/**
 * A fileira que rola de lado numa tela que também troca de aba no deslize (a
 * `TabSwipeArea` da tab bar). No Android, a rolagem comum só ganha do arraste
 * das abas se pegar o dedo antes, nos 8 dp dela contra os 20 dele. Num deslize
 * rápido, o primeiro movimento que chega já passa dos dois limites, o gesto das
 * abas decide primeiro, e a tela trocava de aba em vez de a fileira rolar. A
 * `ScrollView` do gesture-handler entra na mesma fila de gestos, e lá quem está
 * por dentro recebe o movimento antes: a fileira ganha sempre.
 *
 * No iPhone, fica a `ScrollView` comum: a do gesture-handler não muda essa
 * disputa lá e atrasaria a resposta do toque nos cards (`delaysContentTouches`).
 *
 * Serve de `renderScrollComponent` na FlashList horizontal.
 */
export function HorizontalScroll({ ref, ...props }: HorizontalScrollProps) {
  if (Platform.OS === 'android') return <GestureScrollView {...props} ref={ref} horizontal />;
  return <ScrollView {...props} ref={ref} horizontal />;
}
