import { sourceOf } from '@/config/data-source';
import { api } from '@/services/api';
import { fixtureDelay } from '@/services/fixtures';

import type { MyDataReader } from './collect';
import { MY_DATA_FORMAT, MY_DATA_READ_TIMEOUT_MS } from './consts';
import type { MyDataPage, MyDataStart, MyDataStartRecord } from './types';

/** Chamadas cruas à API. Sem React: a mutação mora no queries.ts. */

/** Uma hora, como a janela do servidor (32.20). */
const FIXTURE_WINDOW_MS = 60 * 60 * 1000;

/**
 * Começa a cópia (`POST /me/data-export`, 32.20): conta no teto do dia e
 * abre as leituras por uma hora com a mesma chave. Sem corpo: o servidor tira
 * o uid do token. Sem a API (o Expo Go sem o `.env`), finge o começo.
 */
export async function startMyDataExport(idempotencyKey: string): Promise<MyDataStart> {
  if (sourceOf('myData') === 'fixtures') {
    await fixtureDelay();
    return {
      status: 'started',
      expiresAt: new Date(Date.now() + FIXTURE_WINDOW_MS).toISOString(),
    };
  }
  const { data } = await api.post<MyDataStart>('/me/data-export', undefined, {
    headers: { 'Idempotency-Key': idempotencyKey },
  });
  return data;
}

/** O arquivo das fixtures: só o cabeçalho, sem partes, para a tela andar sem a API. */
function fixtureStart(): MyDataStartRecord {
  return {
    formato: MY_DATA_FORMAT,
    versao: 1,
    geradoEm: new Date().toISOString(),
    uid: 'fixture',
    avisos: [],
    partes: [],
  };
}

/**
 * As leituras do arquivo com a chave do começo (`GET /me/data-export` e
 * `GET /me/data-export/:part`), com o prazo maior que o do cliente.
 */
export function myDataReader(idempotencyKey: string): MyDataReader {
  if (sourceOf('myData') === 'fixtures') {
    return {
      start: async () => {
        await fixtureDelay();
        return fixtureStart();
      },
      page: async (part) => ({ part, items: [], after: null }),
    };
  }
  return {
    start: async () => {
      const { data } = await api.get<MyDataStartRecord>('/me/data-export', {
        params: { key: idempotencyKey },
        timeout: MY_DATA_READ_TIMEOUT_MS,
      });
      return data;
    },
    page: async (part, after) => {
      const { data } = await api.get<MyDataPage>(`/me/data-export/${encodeURIComponent(part)}`, {
        params: after === null ? { key: idempotencyKey } : { key: idempotencyKey, after },
        timeout: MY_DATA_READ_TIMEOUT_MS,
      });
      return data;
    },
  };
}
