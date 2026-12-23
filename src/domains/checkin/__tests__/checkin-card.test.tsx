import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { Check } from 'lucide-react-native';

import { HorizontalScroll } from '@/components/horizontal-scroll';
import { colors } from '@/theme';

import { CheckinCoin, CheckinGift } from '../components/checkin-artwork';
import { CheckinCard, type CheckinCardProps } from '../components/checkin-card';
import type { CheckinState } from '../types';

// O card do check-in, por fazer e feito, só com o estado que o servidor
// manda: o cabeçalho, a trilha rolável e o botão enquanto há check-in por fazer.
// As células da trilha são desenho, fora do leitor (quem fala é a trilha
// inteira): as buscas nelas levam o `hidden`. Onde a rolagem para fica no
// `checkin-track.test.tsx`.

/** 20 h de São Paulo de 10 de novembro de 2026: faltam 4 horas para a meia-noite. */
const NOW = new Date('2026-11-10T23:00:00.000Z');

const hidden = { includeHiddenElements: true } as const;

/** O estado do seed: 4 dias seguidos até ontem, o de hoje por fazer (o dia 5 do ciclo). */
function state(fields: Partial<CheckinState> = {}): CheckinState {
  return {
    enabled: true,
    checkedInToday: false,
    streak: 4,
    best: 4,
    cycle: [3, 3, 4, 4, 5, 6, 15],
    cycleDay: 5,
    todayPoints: 5,
    resetsAt: '2026-11-11T03:00:00.000Z',
    ...fields,
  };
}

function renderCard(props: Partial<CheckinCardProps> = {}) {
  const onCheckin = jest.fn();
  render(
    <CheckinCard
      state={state()}
      now={NOW}
      online
      pending={false}
      failure={null}
      onCheckin={onCheckin}
      {...props}
    />,
  );
  return onCheckin;
}

/** A célula de um dia da trilha. */
const cellOf = (day: number) => screen.getByTestId(`checkin-cell-${day}`, hidden);

/** O valor de uma célula numa linha só, encolhendo para caber, como os outros textos dela. */
function expectOneShrinkingLine(text: ReturnType<typeof screen.getByText>) {
  expect(text).toHaveProp('numberOfLines', 1);
  expect(text).toHaveProp('adjustsFontSizeToFit', true);
  expect(text).toHaveProp('minimumFontScale', 0.7);
}

describe('card do check-in de hoje', () => {
  it('o selo, a sequência e o prazo são lidos juntos e abrem a seção como cabeçalho', () => {
    renderCard();
    expect(
      screen.getByRole('header', { name: 'Check-in diário. 4 dias seguidos. Termina em 4 horas.' }),
    ).toBeTruthy();
    expect(screen.getByText('Check-in diário')).toBeTruthy();
    expect(screen.getByText('4 dias seguidos')).toBeTruthy();
    expect(screen.getByText('Termina em 4 h')).toBeTruthy();
    // Um cabeçalho só por seção.
    expect(screen.getAllByRole('header')).toHaveLength(1);
  });

  it.each<[number, string]>([
    [0, 'Comece sua sequência'],
    [1, '1 dia seguido'],
  ])('com a sequência em %d, o topo diz "%s"', (streak, text) => {
    renderCard({ state: state({ streak, cycleDay: streak + 1, todayPoints: 3 }) });
    expect(screen.getByText(text)).toBeTruthy();
    expect(
      screen.getByRole('header', { name: `Check-in diário. ${text}. Termina em 4 horas.` }),
    ).toBeTruthy();
  });

  it('a trilha rola na horizontal e reúne os dias num indicador de progresso', () => {
    renderCard();
    expect(screen.getByTestId('checkin-scroll', hidden)).toHaveProp('horizontal', true);
    // A que ganha do arraste das abas.
    expect(screen.UNSAFE_getByType(HorizontalScroll).props.testID).toBe('checkin-scroll');
    const track = screen.getByRole('progressbar', {
      name: 'Dia 5 de 7. O check-in de hoje vale 5 pontos. O dia 7 vale 15 pontos.',
    });
    expect(track).toHaveProp('testID', 'checkin-track');
    expect(track).toHaveProp('accessibilityValue', { min: 0, max: 7, now: 4 });
    expect(screen.getAllByText('Feito', hidden)).toHaveLength(4);
    expect(screen.queryByText('+3', hidden)).toBeNull();
    expect(screen.queryByText('+4', hidden)).toBeNull();
    expect(screen.getByText('+5', hidden)).toBeTruthy();
    expect(screen.getByText('+6', hidden)).toBeTruthy();
    expect(screen.getByText('+15', hidden)).toBeTruthy();
    expect(screen.getByText('Hoje', hidden)).toBeTruthy();
    expect(screen.getAllByText(/^Dia \d$/, hidden).map((node) => node.props.children)).toEqual([
      'Dia 1',
      'Dia 2',
      'Dia 3',
      'Dia 4',
      'Dia 6',
      'Dia 7',
    ]);
  });

  it('a rolagem e as células ficam fora do leitor: no Android, a rolagem nasceria focável e seria uma segunda parada', () => {
    renderCard();
    const scroll = screen.getByTestId('checkin-scroll', hidden);
    expect(scroll).toHaveProp('importantForAccessibility', 'no-hide-descendants');
    expect(scroll).toHaveProp('accessibilityElementsHidden', true);
    // Fora do `hidden`, nada da trilha aparece além dela mesma.
    expect(screen.queryByText('Feito')).toBeNull();
    expect(screen.queryByText('+5')).toBeNull();
    expect(screen.getAllByRole('progressbar')).toHaveLength(1);
  });

  it('mostra o check nos dias feitos, a moeda nos dias comuns e o presente no último dia', () => {
    renderCard();

    const done = cellOf(1);
    expect(within(done).getByText('Feito', hidden)).toBeTruthy();
    expect(within(done).UNSAFE_getByType(Check)).toBeTruthy();
    expect(within(done).queryByText(/\+/, hidden)).toBeNull();

    const today = cellOf(5);
    expect(within(today).getByText('Hoje', hidden)).toBeTruthy();
    expect(within(today).getByText('+5', hidden)).toHaveStyle({ color: colors.points });
    expect(within(today).UNSAFE_getByType(CheckinCoin)).toBeTruthy();
    expect(within(today).UNSAFE_queryByType(Check)).toBeNull();

    const upcoming = cellOf(6);
    expect(within(upcoming).getByText('+6', hidden)).toHaveStyle({ color: colors.text });
    expect(within(upcoming).UNSAFE_getByType(CheckinCoin)).toBeTruthy();
    expect(within(upcoming).UNSAFE_queryByType(Check)).toBeNull();

    const last = cellOf(7);
    expect(within(last).getByText('+15', hidden)).toBeTruthy();
    expect(within(last).UNSAFE_getByType(CheckinGift)).toBeTruthy();
  });

  it('desenha uma célula por valor do servidor: o ciclo não é fixo em 7 no app', () => {
    renderCard({ state: state({ cycle: [1, 2, 9], cycleDay: 1, todayPoints: 1, streak: 0 }) });
    expect(
      screen.getByRole('progressbar', {
        name: 'Dia 1 de 3. O check-in de hoje vale 1 ponto. O dia 3 vale 9 pontos.',
      }),
    ).toHaveProp('accessibilityValue', { min: 0, max: 3, now: 0 });
    expect(screen.getAllByText(/^(Hoje|Dia \d)$/, hidden)).toHaveLength(3);
    expect(screen.getAllByTestId(/^checkin-cell-\d+$/, hidden)).toHaveLength(3);
    expect(screen.getByText('+9', hidden)).toBeTruthy();
    expect(within(cellOf(3)).UNSAFE_getByType(CheckinGift)).toBeTruthy();
  });

  it('o maior valor de um dia (999, o teto do servidor e do painel) vai numa linha só, encolhendo para caber, hoje e nos dias seguintes, e inteiro no rótulo e no botão', () => {
    renderCard({ state: state({ cycle: [3, 3, 4, 4, 999, 6, 999], todayPoints: 999 }) });

    // Na célula de hoje e numa das seguintes: três algarismos, nunca quatro.
    expectOneShrinkingLine(within(cellOf(5)).getByText('+999', hidden));
    expectOneShrinkingLine(within(cellOf(7)).getByText('+999', hidden));
    // O valor inteiro, por extenso, para o leitor de tela, e no botão.
    expect(
      screen.getByRole('progressbar', {
        name: 'Dia 5 de 7. O check-in de hoje vale 999 pontos. O dia 7 vale 999 pontos.',
      }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fazer check-in, vale 999 pontos' })).toBeTruthy();
    expect(screen.getByText('Fazer check-in +999')).toBeTruthy();
  });

  it('o botão diz o valor de hoje, por extenso no rótulo, e o toque faz o check-in', () => {
    const onCheckin = renderCard();
    const button = screen.getByRole('button', { name: 'Fazer check-in, vale 5 pontos' });
    expect(button).toHaveProp('accessibilityHint', 'Marca o seu check-in de hoje');
    expect(screen.getByText('Fazer check-in +5')).toBeTruthy();
    expect(button).toBeEnabled();

    fireEvent.press(button);
    expect(onCheckin).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('checkin-message')).toBeNull();
  });
});

describe('o botão do check-in', () => {
  it('com o pedido indo, fica ocupado e não aceita outro toque', () => {
    const onCheckin = renderCard({ pending: true });
    const button = screen.getByRole('button', { name: 'Fazer check-in, vale 5 pontos' });
    expect(button).toBeDisabled();
    expect(button).toHaveProp('accessibilityState', expect.objectContaining({ busy: true }));
    fireEvent.press(button);
    expect(onCheckin).not.toHaveBeenCalled();
  });

  it('sem internet, fica desligado e diz o motivo na dica e embaixo dele', () => {
    const onCheckin = renderCard({ online: false });
    const button = screen.getByRole('button', { name: 'Fazer check-in, vale 5 pontos' });
    expect(button).toBeDisabled();
    expect(button).toHaveProp(
      'accessibilityHint',
      'Sem internet. Conecte-se para fazer o check-in.',
    );
    expect(screen.getByTestId('checkin-message')).toHaveTextContent(
      'Sem internet. Conecte-se para fazer o check-in.',
    );
    fireEvent.press(button);
    expect(onCheckin).not.toHaveBeenCalled();
  });

  it('a falha do toque aparece embaixo do botão, que segue ligado para tentar de novo', () => {
    const onCheckin = renderCard({ failure: 'checkin.error' });
    expect(screen.getByTestId('checkin-message')).toHaveTextContent(
      'Não deu para fazer o check-in. Tente de novo.',
    );
    fireEvent.press(screen.getByRole('button', { name: 'Fazer check-in, vale 5 pontos' }));
    expect(onCheckin).toHaveBeenCalledTimes(1);
  });

  it('sem internet, o motivo do botão desligado vem antes da falha de antes', () => {
    renderCard({ online: false, failure: 'checkin.error' });
    expect(screen.getByTestId('checkin-message')).toHaveTextContent(
      'Sem internet. Conecte-se para fazer o check-in.',
    );
    expect(screen.queryByText('Não deu para fazer o check-in. Tente de novo.')).toBeNull();
  });

  it('com o check-in de hoje valendo 0 (o ciclo zerado), o botão sai sem o valor', () => {
    renderCard({ state: state({ cycle: [0, 0, 0, 0, 0, 0, 0], todayPoints: 0 }) });
    expect(screen.getByRole('button', { name: 'Fazer check-in' })).toBeTruthy();
    expect(screen.getByText('Fazer check-in')).toBeTruthy();
  });

  it('com o prazo vencido no relógio do aparelho, o topo sai sem o "Termina em"', () => {
    renderCard({ now: new Date('2026-11-11T03:05:00.000Z') });
    expect(screen.getByRole('header', { name: 'Check-in diário. 4 dias seguidos.' })).toBeTruthy();
    expect(screen.queryByText(/Termina em/)).toBeNull();
  });
});

describe('card com o check-in de hoje feito', () => {
  const done = state({ checkedInToday: true, streak: 5, best: 5 });

  it('o topo diz só a sequência: o prazo sai, porque o de hoje já está feito', () => {
    renderCard({ state: done });
    expect(screen.getByRole('header', { name: 'Check-in diário. 5 dias seguidos.' })).toBeTruthy();
    expect(screen.getByText('5 dias seguidos')).toBeTruthy();
    expect(screen.queryByText(/Termina em/)).toBeNull();
  });

  it('a trilha confirma o check-in com os pontos de hoje e destaca, em lima cheio, quanto vale amanhã', () => {
    renderCard({ state: done });
    expect(
      screen.getByRole('progressbar', {
        name: 'Dia 5 de 7. Check-in de hoje feito. Rendeu 5 pontos. Amanhã vale 6 pontos. O dia 7 vale 15 pontos.',
      }),
    ).toHaveProp('accessibilityValue', { min: 0, max: 7, now: 5 });

    const today = cellOf(5);
    expect(within(today).getByText('Hoje', hidden)).toBeTruthy();
    expect(within(today).getByText('+5', hidden)).toHaveStyle({ color: colors.points });
    expect(within(today).UNSAFE_getByType(Check)).toBeTruthy();

    const tomorrow = cellOf(6);
    expect(tomorrow).toHaveStyle({ backgroundColor: colors.points, borderColor: colors.points });
    expect(within(tomorrow).getByText('Amanhã', hidden)).toHaveStyle({ color: colors.onPoints });
    expect(within(tomorrow).getByText('+6', hidden)).toHaveStyle({ color: colors.onPoints });

    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByTestId('checkin-action')).toBeNull();
    expect(screen.queryByText('Check-in de hoje feito', hidden)).toBeNull();
  });

  it('amanhã valendo 999 também vai numa linha só, encolhendo para caber, na fonte maior do destaque', () => {
    renderCard({
      state: state({
        checkedInToday: true,
        streak: 6,
        cycle: [3, 3, 4, 4, 5, 6, 999],
        cycleDay: 6,
        todayPoints: 6,
      }),
    });
    expectOneShrinkingLine(within(cellOf(7)).getByText('+999', hidden));
  });

  it('depois do último dia, a prévia de amanhã usa o valor do primeiro dia sem aumentar o total do ciclo', () => {
    renderCard({ state: state({ checkedInToday: true, streak: 7, cycleDay: 7, todayPoints: 15 }) });
    expect(
      screen.getByRole('progressbar', {
        name: 'Dia 7 de 7. Check-in de hoje feito. Rendeu 15 pontos. Amanhã vale 3 pontos.',
      }),
    ).toHaveProp('accessibilityValue', { min: 0, max: 7, now: 7 });
    const today = cellOf(7);
    expect(within(today).getByText('Hoje', hidden)).toBeTruthy();
    expect(within(today).UNSAFE_getByType(CheckinGift)).toBeTruthy();
    const tomorrow = cellOf(8);
    expect(within(tomorrow).getByText('Amanhã', hidden)).toBeTruthy();
    expect(within(tomorrow).getByText('+3', hidden)).toBeTruthy();
    expect(within(tomorrow).UNSAFE_getByType(CheckinCoin)).toBeTruthy();
  });

  it('com o ciclo zerado, a trilha anuncia o check-in concluído sem prometer pontos', () => {
    renderCard({
      state: state({
        checkedInToday: true,
        streak: 5,
        cycle: [0, 0, 0, 0, 0, 0, 0],
        todayPoints: 0,
      }),
    });
    expect(
      screen.getByRole('progressbar', { name: 'Dia 5 de 7. Check-in de hoje feito.' }),
    ).toHaveProp('accessibilityValue', { min: 0, max: 7, now: 5 });
    expect(within(cellOf(5)).getByText('Hoje', hidden)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
