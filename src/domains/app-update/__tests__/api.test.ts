import { MINIMUM_VERSION_TIMEOUT_MS } from '../consts';
import { fetchMinimumVersion } from '../api';

/**
 * O pedido da versão mínima (seção 43): um `fetch` à parte do cliente da API,
 * sem a sessão, com o 404 da `api` de antes valendo como sem mínimo.
 */

const mockEnv: { apiUrl: string | undefined } = { apiUrl: 'http://api.teste/' };
jest.mock('@/config/env', () => ({
  get apiUrl() {
    return mockEnv.apiUrl;
  },
}));

const fetchMock = jest.fn();
const realFetch = globalThis.fetch;

function reply(status: number, body?: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  mockEnv.apiUrl = 'http://api.teste/';
});

afterAll(() => {
  globalThis.fetch = realFetch;
});

describe('o GET /app/version', () => {
  it('pede a rota sem a sessão e lê o mínimo de cada sistema', async () => {
    fetchMock.mockResolvedValueOnce(
      reply(200, { minimumVersion: { android: '0.1.2', ios: '0.1.2' } }),
    );

    await expect(fetchMinimumVersion()).resolves.toEqual({ android: '0.1.2', ios: '0.1.2' });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://api.teste/app/version');
    expect(init.headers).toEqual({ Accept: 'application/json' });
  });

  it('a api de antes da rota (404) vale como sem mínimo', async () => {
    fetchMock.mockResolvedValueOnce(reply(404, { code: 'not_found' }));
    await expect(fetchMinimumVersion()).resolves.toEqual({ android: null, ios: null });
  });

  it('outra falha lança, para a consulta ficar com o que já sabia', async () => {
    fetchMock.mockResolvedValueOnce(reply(503, { code: 'unavailable' }));
    await expect(fetchMinimumVersion()).rejects.toThrow('503');
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
    await expect(fetchMinimumVersion()).rejects.toThrow('Network request failed');
  });

  it('sem a api (as fixtures), não pede nada', async () => {
    mockEnv.apiUrl = undefined;
    await expect(fetchMinimumVersion()).resolves.toEqual({ android: null, ios: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sem resposta no prazo, aborta o pedido e lança', async () => {
    jest.useFakeTimers();
    try {
      fetchMock.mockImplementationOnce(
        (_url: string, init: RequestInit) =>
          new Promise((_, reject) => {
            init.signal?.addEventListener('abort', () => reject(new Error('Aborted')));
          }),
      );
      const answer = expect(fetchMinimumVersion()).rejects.toThrow('Aborted');
      await jest.advanceTimersByTimeAsync(MINIMUM_VERSION_TIMEOUT_MS);
      await answer;
    } finally {
      jest.useRealTimers();
    }
  });
});
