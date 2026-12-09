import type * as ReactNative from 'react-native';

import type * as ShareRankModule from '../share-rank';

/**
 * O cartão da posição como imagem (fase 4, 0.1.3): no iPhone, pelo `Share` do
 * React Native com o texto e o link; no Android, só o arquivo, pelo
 * `expo-sharing`, que só existe nos binários a partir da 0.1.3.
 */

const mockSharing = {
  native: true,
  shareAsync: jest.fn((_url: string, _options?: object) => Promise.resolve()),
};

jest.mock('expo', () => ({
  ...jest.requireActual<object>('expo'),
  requireOptionalNativeModule: (name: string) =>
    name === 'ExpoSharing' && mockSharing.native ? {} : null,
}));
jest.mock('expo-sharing', () => ({
  shareAsync: (url: string, options?: object) => mockSharing.shareAsync(url, options),
}));

const FILE = 'file:///cache/ranking-cartao/ranking-1.png';

const CENTRAL: ShareRankModule.RankShare = {
  position: 5,
  scope: { kind: 'artist', artistId: 'nettobrito' },
  artistName: 'Netto Brito',
  seasonName: 'São João',
  seasonOver: false,
};

/** Módulos novos a cada teste: o `expo-sharing` carregado fica guardado no módulo. */
function load(os: 'ios' | 'android'): {
  rn: typeof ReactNative;
  mod: typeof ShareRankModule;
} {
  jest.resetModules();
  const rn = jest.requireActual<typeof ReactNative>('react-native');
  Object.defineProperty(rn.Platform, 'OS', { value: os, configurable: true });
  const mod = jest.requireActual<typeof ShareRankModule>('../share-rank');
  return { rn, mod };
}

beforeEach(() => {
  mockSharing.native = true;
  mockSharing.shareAsync.mockClear();
});

describe('cartão da posição como imagem', () => {
  it('no iPhone, a imagem vai com o texto e o link do ranking', async () => {
    const { rn, mod } = load('ios');
    const spy = jest.spyOn(rn.Share, 'share').mockResolvedValue({ action: rn.Share.sharedAction });

    expect(mod.canShareRankImage()).toBe(true);
    await expect(
      mod.shareRankImage(FILE, CENTRAL, 'CAMILA12', 'https://exemplo.app'),
    ).resolves.toBe(true);
    expect(spy).toHaveBeenCalledWith({
      message:
        'Estou em 5º no ranking da central de Netto Brito no ImagineUP. Vem disputar comigo! Use o meu código de convite: CAMILA12\nhttps://exemplo.app/ranking?artista=nettobrito&ref=CAMILA12',
      url: FILE,
    });
    expect(mockSharing.shareAsync).not.toHaveBeenCalled();
  });

  it('no iPhone, fechar a folha sem escolher ninguém não conta', async () => {
    const { rn, mod } = load('ios');
    jest.spyOn(rn.Share, 'share').mockResolvedValue({ action: rn.Share.dismissedAction });

    await expect(mod.shareRankImage(FILE, CENTRAL, 'CAMILA12')).resolves.toBe(false);
  });

  it('no Android, só o PNG, pelo expo-sharing (o código vai escrito na imagem)', async () => {
    const { rn, mod } = load('android');
    const spy = jest.spyOn(rn.Share, 'share');

    expect(mod.canShareRankImage()).toBe(true);
    await expect(mod.shareRankImage(FILE, CENTRAL, 'CAMILA12')).resolves.toBe(true);
    expect(mockSharing.shareAsync).toHaveBeenCalledWith(FILE, {
      mimeType: 'image/png',
      dialogTitle: 'Compartilhar minha posição',
    });
    expect(spy).not.toHaveBeenCalled();
  });

  it('num Android sem o expo-sharing no binário, a imagem não sai e fica o texto', async () => {
    mockSharing.native = false;
    const { mod } = load('android');

    expect(mod.canShareRankImage()).toBe(false);
    await expect(mod.shareRankImage(FILE, CENTRAL, 'CAMILA12')).rejects.toThrow();
    expect(mockSharing.shareAsync).not.toHaveBeenCalled();
  });
});
