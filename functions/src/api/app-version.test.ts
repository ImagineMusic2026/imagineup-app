import type { Firestore } from 'firebase-admin/firestore';
import { describe, expect, it, vi } from 'vitest';

import {
  APP_CONFIG_DOC,
  APP_VERSION_TTL_MS,
  createMinimumVersionSource,
  minimumVersionOf,
} from './app-version';

// A versão mínima do app (docs/arquitetura-api.md, seção 43): o formato que o
// documento `config/app` aceita e o cache da instância.

describe('a versão mínima no documento config/app', () => {
  it('lê a de cada sistema, sem os espaços das pontas', () => {
    expect(minimumVersionOf({ minimumVersion: { android: '0.1.2', ios: ' 0.1.3 ' } })).toEqual({
      android: '0.1.2',
      ios: '0.1.3',
    });
  });

  it('sem o documento, sem o campo ou sem um dos sistemas, esse fica sem mínimo', () => {
    expect(minimumVersionOf(undefined)).toEqual({ android: null, ios: null });
    expect(minimumVersionOf({})).toEqual({ android: null, ios: null });
    expect(minimumVersionOf({ minimumVersion: { ios: '1' } })).toEqual({
      android: null,
      ios: '1',
    });
  });

  it.each([['0.1.2.3'], ['v0.1.2'], ['0.1.x'], [''], ['12345.0'], ['0..1']])(
    'o valor fora do formato (%j) vale como sem mínimo',
    (value) => {
      expect(minimumVersionOf({ minimumVersion: { android: value } }).android).toBeNull();
    },
  );

  it('valor que não é texto, ou o campo que não é um mapa, também', () => {
    expect(minimumVersionOf({ minimumVersion: { android: 2, ios: null } })).toEqual({
      android: null,
      ios: null,
    });
    expect(minimumVersionOf({ minimumVersion: '0.1.2' })).toEqual({ android: null, ios: null });
  });
});

describe('o cache da versão mínima na instância', () => {
  function fakeDb(read: () => Promise<{ data: () => unknown }>) {
    const doc = vi.fn(() => ({ get: read }));
    return { db: { doc } as unknown as Firestore, doc };
  }

  it('lê o config/app uma vez por minuto', async () => {
    let clock = 0;
    const read = vi.fn(async () => ({ data: () => ({ minimumVersion: { android: '0.1.2' } }) }));
    const { db, doc } = fakeDb(read);
    const source = createMinimumVersionSource(db, { now: () => clock });

    await expect(source()).resolves.toEqual({ android: '0.1.2', ios: null });
    clock += APP_VERSION_TTL_MS - 1;
    await source();
    expect(read).toHaveBeenCalledTimes(1);
    expect(doc).toHaveBeenCalledWith(APP_CONFIG_DOC);

    clock += 1;
    await source();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('a leitura que falha não fica no cache: a seguinte tenta de novo', async () => {
    const read = vi
      .fn<() => Promise<{ data: () => unknown }>>()
      .mockRejectedValueOnce(new Error('unavailable'))
      .mockResolvedValueOnce({ data: () => undefined });
    const { db } = fakeDb(read);
    const source = createMinimumVersionSource(db, { now: () => 0 });

    await expect(source()).rejects.toThrow('unavailable');
    await expect(source()).resolves.toEqual({ android: null, ios: null });
    expect(read).toHaveBeenCalledTimes(2);
  });
});
