import {
  compareVersions,
  isBelowMinimum,
  minimumFor,
  parseMinimumVersion,
  versionParts,
} from '../version';

/**
 * A versão mínima do app (seção 43 de docs/arquitetura-api.md): o formato, a
 * comparação e o corpo do `GET /app/version`, que nunca liga o aviso por
 * engano.
 */

describe('o formato e a comparação das versões', () => {
  it('lê até três números, sem os espaços das pontas', () => {
    expect(versionParts('0.1.2')).toEqual([0, 1, 2]);
    expect(versionParts(' 1.10 ')).toEqual([1, 10]);
    expect(versionParts('2')).toEqual([2]);
  });

  it.each([['0.1.2.3'], ['v0.1.2'], ['0.1.x'], [''], ['0..1'], ['12345']])(
    'fora do formato (%j), null',
    (value) => {
      expect(versionParts(value)).toBeNull();
    },
  );

  it('compara número a número, e a parte que falta vale 0', () => {
    expect(compareVersions([0, 1, 10], [0, 1, 9])).toBeGreaterThan(0);
    expect(compareVersions([0, 1], [0, 1, 0])).toBe(0);
    expect(compareVersions([0, 2], [0, 10])).toBeLessThan(0);
    expect(compareVersions([1], [0, 99, 99])).toBeGreaterThan(0);
  });
});

describe('a versão instalada abaixo da mínima', () => {
  it.each<[string | null, string | null, boolean]>([
    ['0.1.1', '0.1.2', true],
    ['0.1.9', '0.1.10', true],
    ['0.1.2', '0.1.2', false],
    ['0.2.0', '0.1.2', false],
    ['0.1', '0.1.0', false],
    [null, '0.1.2', false],
    ['0.1.1', null, false],
    ['0.1.1', 'v0.1.2', false],
    ['desconhecida', '0.1.2', false],
  ])('instalada %j e mínima %j: %s', (installed, minimum, below) => {
    expect(isBelowMinimum(installed, minimum)).toBe(below);
  });

  it('vale o mínimo do sistema que está rodando', () => {
    const minimum = { android: '0.1.2', ios: '0.1.3' };
    expect(minimumFor('android', minimum)).toBe('0.1.2');
    expect(minimumFor('ios', minimum)).toBe('0.1.3');
    expect(minimumFor('web', minimum)).toBeNull();
    expect(minimumFor('ios', undefined)).toBeNull();
  });
});

describe('o corpo do GET /app/version', () => {
  it('lê o mínimo de cada sistema', () => {
    expect(parseMinimumVersion({ minimumVersion: { android: '0.1.2', ios: null } })).toEqual({
      android: '0.1.2',
      ios: null,
    });
  });

  it('o que vier fora do formato vale como sem mínimo', () => {
    expect(parseMinimumVersion(null)).toEqual({ android: null, ios: null });
    expect(parseMinimumVersion({ ok: true })).toEqual({ android: null, ios: null });
    expect(parseMinimumVersion({ minimumVersion: { android: 2, ios: 'v1' } })).toEqual({
      android: null,
      ios: null,
    });
  });
});
