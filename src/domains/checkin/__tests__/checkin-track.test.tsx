import { fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions, ScrollView } from 'react-native';

import { MAX_FONT_SCALE } from '@/components/text';
import { layout, spacing } from '@/theme';

import {
  CheckinTrack,
  trackScrollTarget,
  type TrackScrollMetrics,
} from '../components/checkin-track';
import type { CheckinState } from '../types';

// A trilha do check-in: onde a rolagem para (a conta, em tabela, com números
// de um celular de 360) e quando ela volta para perto de hoje (pelo `scrollTo`
// do mock do ScrollView, que põe os métodos no protótipo). O Jest não tem
// layout: a janela e o conteúdo chegam pelos eventos, como o `onLayout` e o
// `onContentSizeChange` do aparelho.

const scrollTo = (ScrollView.prototype as unknown as { scrollTo: jest.Mock }).scrollTo;
const hidden = { includeHiddenElements: true } as const;

/** 4 dias seguidos até ontem, o de hoje por fazer (o dia 5 do ciclo). */
const PENDING: CheckinState = {
  enabled: true,
  checkedInToday: false,
  streak: 4,
  best: 4,
  cycle: [3, 3, 4, 4, 5, 6, 15],
  cycleDay: 5,
  todayPoints: 5,
  resetsAt: '2026-11-11T03:00:00.000Z',
};
const DONE: CheckinState = { ...PENDING, checkedInToday: true, streak: 5, best: 5 };

/**
 * Num celular de 360, a janela da trilha tem uns 290 (360 menos as margens da
 * Início, o padding e a borda do card), e o vão entre as células é 9. Com a
 * fonte padrão, a célula comum tem 72 e a destacada, 96; em 200%, o dobro.
 */
const PHONE = { gap: 9, viewportWidth: 290 };
const FONT_100 = { tileWidth: 72, highlightWidth: 96 };
const FONT_200 = { tileWidth: 144, highlightWidth: 192 };

describe('onde a trilha para', () => {
  it.each<[string, Omit<TrackScrollMetrics, 'gap' | 'viewportWidth'>, number]>([
    [
      'no primeiro dia, abre no começo',
      { cycleDay: 1, checkedInToday: false, ...FONT_100, contentWidth: 582 },
      0,
    ],
    [
      'no dia 3, abre com meio dia 2 à vista antes de hoje',
      { cycleDay: 3, checkedInToday: false, ...FONT_100, contentWidth: 582 },
      126,
    ],
    [
      'no dia 5, abre com meio dia 4 à vista',
      { cycleDay: 5, checkedInToday: false, ...FONT_100, contentWidth: 582 },
      288,
    ],
    [
      'no dia 6, para no fim, que vem antes do meio dia 5',
      { cycleDay: 6, checkedInToday: false, ...FONT_100, contentWidth: 582 },
      292,
    ],
    [
      'feito no dia 5, com a fonte padrão, amanhã cabe com meio dia 4 à vista',
      { cycleDay: 5, checkedInToday: true, ...FONT_100, contentWidth: 582 },
      288,
    ],
    [
      'feito no dia 5, com a fonte em 200%, amanhã fica inteiro na janela (antes, só 65 dos 192 à vista)',
      { cycleDay: 5, checkedInToday: true, ...FONT_200, contentWidth: 1110 },
      667,
    ],
    [
      'por fazer no dia 5, com a fonte em 200%, hoje inteiro e meio dia 4',
      { cycleDay: 5, checkedInToday: false, ...FONT_200, contentWidth: 1110 },
      540,
    ],
    [
      'feito no último dia, vai ao fim, com a prévia de amanhã (8 células)',
      { cycleDay: 7, checkedInToday: true, ...FONT_100, contentWidth: 663 },
      373,
    ],
  ])('%s', (_, metrics, expected) => {
    expect(trackScrollTarget({ ...PHONE, ...metrics })).toBe(expected);
  });

  it('a trilha que cabe inteira na janela não rola', () => {
    expect(
      trackScrollTarget({
        cycleDay: 5,
        checkedInToday: true,
        ...FONT_100,
        gap: 9,
        viewportWidth: 700,
        contentWidth: 582,
      }),
    ).toBe(0);
  });

  it('feito, com qualquer fonte, a célula de amanhã termina dentro da janela', () => {
    for (const font of [FONT_100, FONT_200]) {
      for (let cycleDay = 1; cycleDay <= 7; cycleDay += 1) {
        const cells = cycleDay === 7 ? 8 : 7;
        const contentWidth =
          (cells - 1) * font.tileWidth + font.highlightWidth + (cells - 1) * PHONE.gap;
        const x = trackScrollTarget({
          ...PHONE,
          ...font,
          cycleDay,
          checkedInToday: true,
          contentWidth,
        });
        const tomorrowEnd = cycleDay * (font.tileWidth + PHONE.gap) + font.highlightWidth;
        expect(tomorrowEnd - x).toBeLessThanOrEqual(PHONE.viewportWidth);
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(contentWidth - PHONE.viewportWidth);
      }
    }
  });
});

/** As células como o componente as mede no Jest, com a fonte do mock do `Dimensions`. */
const scale = Math.min(MAX_FONT_SCALE, Math.max(1, Dimensions.get('window').fontScale));
const tileWidth = layout.checkinTile.width * scale;
const highlightWidth = layout.checkinTile.highlightedWidth * scale;
const VIEWPORT = 290;

/** O conteúdo de uma trilha de 7 dias com uma célula destacada. */
const CONTENT = 6 * tileWidth + highlightWidth + 6 * spacing.tileGap;

/** A janela e o conteúdo medidos, como o aparelho faria. */
function measure(contentWidth: number = CONTENT): void {
  const scroll = screen.getByTestId('checkin-scroll', hidden);
  fireEvent(scroll, 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, width: VIEWPORT, height: 120 } },
  });
  fireEvent(scroll, 'contentSizeChange', contentWidth, 120);
}

/** Onde a trilha deve parar, pela mesma conta, com as medidas do Jest. */
function targetFor(state: CheckinState, contentWidth: number = CONTENT): number {
  return trackScrollTarget({
    cycleDay: state.cycleDay,
    checkedInToday: state.checkedInToday,
    tileWidth,
    highlightWidth,
    gap: spacing.tileGap,
    viewportWidth: VIEWPORT,
    contentWidth,
  });
}

beforeEach(() => {
  scrollTo.mockClear();
});

describe('quando a trilha volta para perto de hoje', () => {
  it('com o card fechado, não rola; ao abrir, vai para perto de hoje, sem animação', () => {
    const { rerender } = render(<CheckinTrack state={PENDING} visible={false} />);
    measure();
    expect(scrollTo).not.toHaveBeenCalled();

    rerender(<CheckinTrack state={PENDING} visible />);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenLastCalledWith({ x: targetFor(PENDING), animated: false });
  });

  it('sem a janela e o conteúdo medidos, não rola', () => {
    render(<CheckinTrack state={PENDING} visible />);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('aberto, o arraste do fã fica onde ele deixou: um render sem mudança não rola de novo', () => {
    const { rerender } = render(<CheckinTrack state={PENDING} visible />);
    measure();
    expect(scrollTo).toHaveBeenCalledTimes(1);

    rerender(<CheckinTrack state={{ ...PENDING }} visible />);
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it('fechar e abrir de novo volta para perto de hoje, mesmo sem nada mudar no estado', () => {
    const { rerender } = render(<CheckinTrack state={PENDING} visible />);
    measure();
    expect(scrollTo).toHaveBeenCalledTimes(1);

    rerender(<CheckinTrack state={PENDING} visible={false} />);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    rerender(<CheckinTrack state={PENDING} visible />);
    expect(scrollTo).toHaveBeenCalledTimes(2);
    expect(scrollTo).toHaveBeenLastCalledWith({ x: targetFor(PENDING), animated: false });
  });

  it('com o check-in feito e o card aberto, a trilha vai para onde a célula de amanhã cabe', () => {
    const { rerender } = render(<CheckinTrack state={PENDING} visible />);
    measure();

    rerender(<CheckinTrack state={DONE} visible />);
    // As larguras trocam (hoje encolhe, amanhã cresce), e o conteúdo é medido de novo.
    const doneContent = CONTENT;
    measure(doneContent);
    expect(scrollTo).toHaveBeenLastCalledWith({ x: targetFor(DONE, doneContent), animated: false });
  });
});
