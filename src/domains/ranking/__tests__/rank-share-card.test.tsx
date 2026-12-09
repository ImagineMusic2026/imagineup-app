import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Image } from 'expo-image';

import { colors } from '@/theme';

import {
  placeColor,
  RANK_CARD_PHOTO_TIMEOUT_MS,
  RankShareCard,
  type RankCardData,
} from '../components/rank-share-card';
import { circlePhoto } from '../rank-card-image';

// O corte em círculo passa pelo Skia e pelo cache do app: aqui, só a URI de volta.
jest.mock('../rank-card-image', () => ({ circlePhoto: jest.fn() }));
const mockCirclePhoto = jest.mocked(circlePhoto);

const PHOTO_URL = 'https://exemplo.app/camila.jpg';
const ROUND_PHOTO = 'file:///cache/ranking-foto/ranking-foto-1.png';

const hidden = { includeHiddenElements: true } as const;

const LAYOUT = { nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 640 } } };

const CARD: RankCardData = {
  share: {
    position: 3,
    scope: { kind: 'global' },
    period: 'season',
    artistName: null,
    seasonName: 'São João',
    seasonOver: false,
  },
  points: 1234,
  person: { id: 'uid-camila', name: 'Camila Ribeiro', photoUrl: null },
  code: 'CAMILA12',
};

function renderCard(data: RankCardData = CARD, onReady = jest.fn()) {
  render(<RankShareCard {...data} onReady={onReady} testID="card" />);
  return onReady;
}

describe('cartão da posição (fase 4)', () => {
  beforeEach(() => {
    mockCirclePhoto.mockReset();
  });

  it('mostra a posição, o fã, os pontos, o recorte e o código de convite', () => {
    renderCard();

    expect(screen.getByText('Estou em', hidden)).toBeTruthy();
    expect(screen.getByText('3º', hidden)).toHaveStyle({ color: colors.podiumBronze });
    expect(screen.getByText('Camila Ribeiro', hidden)).toBeTruthy();
    expect(screen.getByText('1.234 pts', hidden)).toHaveStyle({ color: colors.points });
    expect(screen.getByText('no ranking da Temporada de São João', hidden)).toBeTruthy();
    expect(screen.getByText('Vem disputar comigo!', hidden)).toBeTruthy();
    expect(screen.getByText('CAMILA12', hidden)).toBeTruthy();
  });

  it('é só imagem: fica fora do leitor de tela', () => {
    renderCard();

    expect(screen.queryByText('3º')).toBeNull();
  });

  it('na temporada encerrada, "Terminei em", sem chamar para disputar', () => {
    renderCard({ ...CARD, share: { ...CARD.share, seasonOver: true }, code: null });

    expect(screen.getByText('Terminei em', hidden)).toBeTruthy();
    expect(screen.queryByText('Vem disputar comigo!', hidden)).toBeNull();
    expect(screen.queryByText('Meu código de convite', hidden)).toBeNull();
  });

  it('pinta o pódio de ouro, prata e bronze, e o resto de branco', () => {
    expect(placeColor(1)).toBe(colors.podiumGold);
    expect(placeColor(2)).toBe(colors.podiumSilver);
    expect(placeColor(3)).toBe(colors.podiumBronze);
    expect(placeColor(12)).toBe(colors.text);
  });

  it('sem foto, fica pronto quando é medido, uma vez só', () => {
    const onReady = renderCard();
    expect(onReady).not.toHaveBeenCalled();

    fireEvent(screen.getByTestId('card', hidden), 'layout', LAYOUT);
    fireEvent(screen.getByTestId('card', hidden), 'layout', LAYOUT);

    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it('com foto, corta em círculo e espera ela carregar', async () => {
    mockCirclePhoto.mockResolvedValue(ROUND_PHOTO);
    const onReady = renderCard({ ...CARD, person: { ...CARD.person, photoUrl: PHOTO_URL } });
    fireEvent(screen.getByTestId('card', hidden), 'layout', LAYOUT);
    await act(async () => {});

    expect(mockCirclePhoto).toHaveBeenCalledWith(PHOTO_URL, expect.any(Number));
    expect(onReady).not.toHaveBeenCalled();

    // A foto do avatar é a cortada, não a do Storage.
    const photo = screen
      .UNSAFE_getAllByType(Image)
      .find((image) => image.props.source?.uri === ROUND_PHOTO);
    expect(photo).toBeDefined();
    if (photo) fireEvent(photo, 'load', {});

    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it('a foto que não abre fica de fora, e o cartão sai com as iniciais', async () => {
    mockCirclePhoto.mockResolvedValue(null);
    const onReady = renderCard({ ...CARD, person: { ...CARD.person, photoUrl: PHOTO_URL } });
    fireEvent(screen.getByTestId('card', hidden), 'layout', LAYOUT);
    await act(async () => {});

    expect(onReady).toHaveBeenCalledTimes(1);
    expect(screen.getByText('CR', hidden)).toBeTruthy();
  });

  it('a foto que não chega a tempo fica de fora, e o cartão sai com as iniciais', () => {
    mockCirclePhoto.mockReturnValue(new Promise(() => {}));
    jest.useFakeTimers();
    try {
      const onReady = renderCard({ ...CARD, person: { ...CARD.person, photoUrl: PHOTO_URL } });
      fireEvent(screen.getByTestId('card', hidden), 'layout', LAYOUT);

      act(() => {
        jest.advanceTimersByTime(RANK_CARD_PHOTO_TIMEOUT_MS);
      });

      expect(onReady).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });
});
