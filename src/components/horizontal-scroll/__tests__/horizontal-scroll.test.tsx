import { render, screen } from '@testing-library/react-native';
import { createRef } from 'react';
import { Platform, ScrollView, Text } from 'react-native';
import { ScrollView as GestureScrollView } from 'react-native-gesture-handler';

import { HorizontalScroll } from '..';

function renderRow(ref = createRef<ScrollView>()) {
  render(
    <HorizontalScroll ref={ref} testID="fileira" showsHorizontalScrollIndicator={false}>
      <Text>card</Text>
    </HorizontalScroll>,
  );
  return ref;
}

describe('HorizontalScroll', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  // No deslize rápido, a rolagem comum perdia para o arraste das abas: só a do
  // gesture-handler entra na mesma fila de gestos.
  it('no Android, a fileira é a rolagem do gesture-handler', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    renderRow();
    expect(screen.UNSAFE_getByType(GestureScrollView).props.horizontal).toBe(true);
  });

  it('no iPhone, fica a rolagem comum', () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    renderRow();
    expect(screen.UNSAFE_queryByType(GestureScrollView)).toBeNull();
    expect(screen.UNSAFE_getByType(ScrollView).props.horizontal).toBe(true);
  });

  it.each(['android', 'ios'] as const)('no %s, repassa as props e a ref da rolagem', (os) => {
    jest.replaceProperty(Platform, 'OS', os);
    const ref = renderRow();
    expect(screen.getByTestId('fileira')).toHaveProp('showsHorizontalScrollIndicator', false);
    expect(screen.getByText('card')).toBeOnTheScreen();
    expect(typeof ref.current?.scrollTo).toBe('function');
  });
});
