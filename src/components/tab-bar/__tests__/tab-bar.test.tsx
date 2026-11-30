import { fireEvent, render, screen } from '@testing-library/react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { Platform, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { blur, colors, typography } from '@/theme';
import { withAlpha } from '@/utils/color';

import { TabBar, type TabItem } from '..';

let mockPathname = '/';
jest.mock('expo-router', () => ({
  ...jest.requireActual('expo-router'),
  usePathname: () => mockPathname,
}));

const metrics = {
  frame: { x: 0, y: 0, width: 402, height: 874 },
  insets: { top: 47, bottom: 34, left: 0, right: 0 },
};

function item(key: string, label: string, focused = false): TabItem {
  return {
    key,
    label,
    accessibilityLabel: label,
    focused,
    renderIcon: () => null,
    onPress: jest.fn(),
    onLongPress: jest.fn(),
  };
}

const items = [item('inicio', 'Início', true), item('ranking', 'Ranking')];

function renderBar() {
  return render(
    <SafeAreaProvider initialMetrics={metrics}>
      <TabBar items={items} />
    </SafeAreaProvider>,
  );
}

describe('TabBar', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    mockPathname = '/';
  });

  it('no iOS desfoca com a intensidade do tema, e só o desfoque é recortado', () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    renderBar();
    const blurView = screen.UNSAFE_getByType(BlurView);
    expect(blurView.props.intensity).toBe(blur.tabBar);
    expect(StyleSheet.flatten(blurView.props.style)).toMatchObject({ overflow: 'hidden' });
    // A barra não recorta: o brilho do "+" passa da borda de cima.
    const bar = screen.root.find(
      (node) => typeof node.type === 'string' && node.props.accessibilityRole === 'tablist',
    );
    expect(StyleSheet.flatten(bar.props.style).overflow).toBeUndefined();
  });

  it('no iOS o degradê começa no .4 do protótipo, por cima do desfoque, e fecha aos 45%', () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    renderBar();
    const gradient = screen.UNSAFE_getByType(LinearGradient);
    expect(gradient.props.colors[0]).toBe(withAlpha(colors.background, 0.4));
    expect(gradient.props.locations).toEqual([0, 0.45]);
  });

  it('no Android, que não desfoca, a barra é sólida em todas as abas, para nada aparecer por baixo', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    renderBar();
    // Mesmo com o degradê começando em .82, o "Compartilhar" lima aparecia na
    // faixa de cima da barra.
    expect(screen.UNSAFE_queryByType(BlurView)).toBeNull();
    expect(screen.UNSAFE_queryByType(LinearGradient)).toBeNull();
    const bar = screen.root.find(
      (node) => typeof node.type === 'string' && node.props.accessibilityRole === 'tablist',
    );
    expect(StyleSheet.flatten(bar.props.style).backgroundColor).toBe(colors.background);
  });

  it('no Ranking a barra fica sólida, sem desfoque', () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    mockPathname = '/ranking';
    renderBar();
    expect(screen.UNSAFE_queryByType(BlurView)).toBeNull();
  });

  it('o rótulo da aba tem a entrelinha colada no corpo, como no protótipo', () => {
    renderBar();
    // 10 para o corpo de 9,5: a barra fica na altura do desenho.
    const lineHeight = Math.ceil(typography.tabLabel.fontSize);
    expect(typography.tabLabel.lineHeight).toBe(lineHeight);
    expect(typography.tabLabelActive.lineHeight).toBe(lineHeight);
    expect(screen.getByText('Início')).toHaveStyle({ lineHeight });
    expect(screen.getByText('Ranking')).toHaveStyle({ lineHeight });
  });

  it('a aba ativa segue marcada como selecionada', () => {
    renderBar();
    expect(screen.getByLabelText('Início')).toBeSelected();
    expect(screen.getByLabelText('Ranking')).not.toBeSelected();
  });

  it('com o "+" de ação direta (o modo gestor do fã-clube), ele fica no meio, age no toque e não abre atalhos', () => {
    const onPress = jest.fn();
    const onHeightChange = jest.fn();
    render(
      <SafeAreaProvider initialMetrics={metrics}>
        <TabBar
          items={items}
          centerAction={{
            accessibilityLabel: 'Nova publicação',
            accessibilityHint: 'Abre o formulário da publicação',
            onPress,
            testID: 'center',
          }}
          onHeightChange={onHeightChange}
        />
      </SafeAreaProvider>,
    );

    const center = screen.getByRole('button', { name: 'Nova publicação' });
    expect(center.props.accessibilityHint).toBe('Abre o formulário da publicação');
    expect(screen.queryByLabelText('Abrir atalhos')).toBeNull();
    // Uma aba de cada lado do "+", na ordem da barra (no iOS, as abas também são "button").
    expect(screen.getAllByRole('button').map((node) => node.props.accessibilityLabel)).toEqual([
      'Início',
      'Nova publicação',
      'Ranking',
    ]);
    fireEvent.press(center);
    expect(onPress).toHaveBeenCalledTimes(1);

    const bar = screen.root.find(
      (node) => typeof node.type === 'string' && node.props.accessibilityRole === 'tablist',
    );
    fireEvent(bar, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 402, height: 80 } } });
    expect(onHeightChange).toHaveBeenCalledWith(80);
  });
});
