import { Platform, Share } from 'react-native';

import { rankLinkId, rankPath, rankShareMessage, shareRank, type RankShare } from '../share-rank';

const GLOBAL: RankShare = {
  position: 12,
  scope: { kind: 'global' },
  artistName: null,
  seasonName: 'São João',
  seasonOver: false,
};

const CENTRAL: RankShare = {
  ...GLOBAL,
  position: 5,
  scope: { kind: 'artist', artistId: 'nettobrito' },
  artistName: 'Netto Brito',
};

describe('mensagem de compartilhar a posição', () => {
  it.each<[string, RankShare, string | null, string]>([
    [
      'no geral, com o código',
      GLOBAL,
      'CAMILA12',
      'Estou em 12º no ranking da Temporada de São João no ImagineUP. Vem disputar comigo! Use o meu código de convite: CAMILA12',
    ],
    [
      'no geral, sem o código',
      GLOBAL,
      null,
      'Estou em 12º no ranking da Temporada de São João no ImagineUP. Vem disputar comigo!',
    ],
    [
      'na central',
      CENTRAL,
      null,
      'Estou em 5º no ranking da central de Netto Brito no ImagineUP. Vem disputar comigo!',
    ],
    [
      'na temporada encerrada',
      { ...GLOBAL, seasonOver: true },
      null,
      'Terminei em 12º no ranking da Temporada de São João no ImagineUP.',
    ],
    [
      'com o nome que já diz "Temporada"',
      { ...GLOBAL, seasonName: 'Temporada de lançamento' },
      null,
      'Estou em 12º no ranking da Temporada de lançamento no ImagineUP. Vem disputar comigo!',
    ],
    [
      'na central sem o nome dela, como o geral',
      { ...CENTRAL, artistName: null },
      null,
      'Estou em 5º no ranking da Temporada de São João no ImagineUP. Vem disputar comigo!',
    ],
  ])('%s', (_situation, share, code, expected) => {
    expect(rankShareMessage(share, code)).toBe(expected);
  });
});

describe('link do ranking', () => {
  it('leva ao ranking, com o chip da central no recorte dela (0.1.3)', () => {
    // O app abre /ranking pelos App Links; sem o app, o site/vercel.json manda à Baixar.
    expect(rankPath({ kind: 'global' })).toBe('/ranking');
    expect(rankPath({ kind: 'artist', artistId: 'netto brito' })).toBe(
      '/ranking?artista=netto%20brito',
    );
  });

  it('conta nos links criados como o Convidar ou como a central', () => {
    expect(rankLinkId({ kind: 'global' })).toBe('invite');
    expect(rankLinkId({ kind: 'artist', artistId: 'nettobrito' })).toBe('artist:nettobrito');
  });

  it('no Android, o link com o código vai na mensagem', async () => {
    const spy = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction });
    const original = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    try {
      await expect(shareRank(CENTRAL, 'CAMILA12', 'https://exemplo.app')).resolves.toBe(true);
      expect(spy).toHaveBeenCalledWith({
        message:
          'Estou em 5º no ranking da central de Netto Brito no ImagineUP. Vem disputar comigo! Use o meu código de convite: CAMILA12\nhttps://exemplo.app/ranking?artista=nettobrito&ref=CAMILA12',
      });
    } finally {
      Object.defineProperty(Platform, 'OS', { value: original, configurable: true });
      spy.mockRestore();
    }
  });
});

describe('mensagem da semana (fase 3)', () => {
  it('no geral e na central, "desta semana"', () => {
    expect(rankShareMessage({ ...GLOBAL, period: 'week' }, null)).toBe(
      'Estou em 12º no ranking desta semana no ImagineUP. Vem disputar comigo!',
    );
    expect(rankShareMessage({ ...CENTRAL, period: 'week' }, 'CAMILA12')).toBe(
      'Estou em 5º no ranking desta semana da central de Netto Brito no ImagineUP. Vem disputar comigo! Use o meu código de convite: CAMILA12',
    );
  });

  it('com a temporada encerrada, o resultado é o da temporada', () => {
    expect(rankShareMessage({ ...GLOBAL, period: 'week', seasonOver: true }, null)).toBe(
      'Terminei em 12º no ranking da Temporada de São João no ImagineUP.',
    );
  });
});
