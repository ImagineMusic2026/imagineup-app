import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { readExportPage, readExportStart } from '../fan-data/read';
import { DATA_EXPORT_WINDOW_MS, selfExportOpen } from '../fan-data/self-export';
import { staticConfigSource } from '../points/config';
import { createApiHandler, idempotencyDocId } from './index';
import { dataExportRoutes } from './routes/data-export';
import type { ApiDeps, ApiRequest } from './types';

// As rotas da cópia dos dados pelo próprio fã (32.20, UP-64), sem emulador: o
// uid só do token, a chave do POST nas leituras, a janela de uma hora e as
// entradas das páginas. As leituras do arquivo são as do painel (read.ts),
// trocadas aqui por falsas que guardam com o que foram chamadas; o arquivo de
// verdade, o teto do dia e a auditoria ficam em
// test/fan-data.emulator.test.ts.

vi.mock('firebase-functions/logger', () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }));

vi.mock('../fan-data/read', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../fan-data/read')>()),
  readExportStart: vi.fn(async (_db: unknown, uid: string) => ({ formato: 'teste', uid })),
  readExportPage: vi.fn(async (_db: unknown, _uid: string, part: string) => ({
    part,
    items: [],
    after: null,
  })),
}));

const NOW = Date.parse('2026-12-10T15:00:00.000Z');
const KEY = 'chave-do-pedido-1';
const OTHER_KEY = 'chave-do-pedido-2';

const auth = {
  verifyIdToken: vi.fn(async (token: string) => {
    if (token === 'token-da-camila') return { uid: 'uid-camila' } as never;
    if (token === 'token-da-bia') return { uid: 'uid-bia' } as never;
    throw Object.assign(new Error('Decoding Firebase ID token failed.'), {
      code: 'auth/argument-error',
    });
  }),
};

const accounts = {
  getUser: vi.fn(async (uid: string) => ({ uid }) as never),
};

/** A chave guardada pelo POST (o que o runIdempotent grava), com o uid e a hora. */
function savedStart(uid: string, createdAt: number, route = 'POST /me/data-export') {
  return {
    uid,
    route,
    status: 200,
    body: { status: 'started' },
    createdAt: Timestamp.fromMillis(createdAt),
  };
}

/** Firestore falso só com `idempotency/{id}`; guarda os caminhos lidos. */
function keyDb(saved: Record<string, Record<string, unknown>> = {}) {
  const reads: string[] = [];
  const db = {
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => {
          reads.push(`${name}/${id}`);
          const data = name === 'idempotency' ? saved[id] : undefined;
          return { exists: data !== undefined, get: (field: string) => data?.[field] };
        },
      }),
    }),
  } as unknown as Firestore;
  return { db, reads };
}

function request(
  method: string,
  path: string,
  extra: { token?: string; query?: Record<string, unknown>; body?: unknown } = {},
): ApiRequest {
  const headers: Record<string, string> = {
    authorization: `Bearer ${extra.token ?? 'token-da-camila'}`,
  };
  return {
    method,
    path,
    get: (name) => headers[name.toLowerCase()],
    query: extra.query ?? {},
    body: extra.body,
  };
}

async function call(req: ApiRequest, db: Firestore, extra: Partial<ApiDeps> = {}) {
  const handler = createApiHandler(
    {
      db,
      auth,
      accounts,
      now: () => NOW,
      random: () => 0,
      config: staticConfigSource(),
      sampleApiLine: () => false,
      ...extra,
    },
    dataExportRoutes,
  );
  const sent: { status: number; body: unknown } = { status: 0, body: undefined };
  const res = {
    status(code: number) {
      sent.status = code;
      return res;
    },
    set: () => res,
    json(body: unknown) {
      sent.body = body;
    },
  };
  await handler(req, res);
  return sent;
}

beforeEach(() => vi.clearAllMocks());

describe('selfExportOpen: a janela de uma hora depois do começo', () => {
  it('vale até uma hora, no limite exato também; um instante depois, não', () => {
    expect(DATA_EXPORT_WINDOW_MS).toBe(60 * 60 * 1000);
    expect(selfExportOpen(NOW, NOW)).toBe(true);
    expect(selfExportOpen(NOW - DATA_EXPORT_WINDOW_MS, NOW)).toBe(true);
    expect(selfExportOpen(NOW - DATA_EXPORT_WINDOW_MS - 1, NOW)).toBe(false);
  });

  it('o começo um pouco no futuro (o relógio de outra instância) vale', () => {
    expect(selfExportOpen(NOW + 2_000, NOW)).toBe(true);
  });
});

describe('GET /me/data-export: o começo do arquivo', () => {
  const started = { [idempotencyDocId('uid-camila', KEY)]: savedStart('uid-camila', NOW - 60_000) };

  it('com a chave do POST de quem chama, dentro da hora: o começo pelo uid do token', async () => {
    const { db } = keyDb(started);
    const sent = await call(request('GET', '/me/data-export', { query: { key: KEY } }), db);
    expect(sent).toEqual({ status: 200, body: { formato: 'teste', uid: 'uid-camila' } });
    expect(accounts.getUser).toHaveBeenCalledWith('uid-camila');
    expect(vi.mocked(readExportStart)).toHaveBeenCalledWith(
      db,
      'uid-camila',
      { uid: 'uid-camila' },
      NOW,
    );
  });

  it('o uid e o e-mail da busca ou do corpo são ignorados: o arquivo é sempre o do token', async () => {
    const { db, reads } = keyDb(started);
    const sent = await call(
      request('GET', '/me/data-export', {
        query: { key: KEY, uid: 'uid-bia', email: 'bia@teste.imagineup' },
        body: { uid: 'uid-bia', email: 'bia@teste.imagineup' },
      }),
      db,
    );
    expect(sent.status).toBe(200);
    expect(reads).toEqual([`idempotency/${idempotencyDocId('uid-camila', KEY)}`]);
    expect(accounts.getUser).toHaveBeenCalledTimes(1);
    expect(accounts.getUser).toHaveBeenCalledWith('uid-camila');
  });

  it('a chave de outro fã não abre nada: o id da chave leva o uid de quem chama', async () => {
    // A Bia começou com a mesma chave; a Camila tenta usar a dela.
    const { db } = keyDb({
      [idempotencyDocId('uid-bia', KEY)]: savedStart('uid-bia', NOW - 60_000),
    });
    const sent = await call(request('GET', '/me/data-export', { query: { key: KEY } }), db);
    expect(sent).toEqual({
      status: 409,
      body: {
        code: 'data_export_expired',
        message: 'Este pedido dos seus dados venceu. Peça o arquivo de novo.',
      },
    });
    expect(vi.mocked(readExportStart)).not.toHaveBeenCalled();
    expect(accounts.getUser).not.toHaveBeenCalled();
  });

  it('sem começo, com a chave de outra rota ou depois de uma hora: 409, sem ler o arquivo', async () => {
    const id = idempotencyDocId('uid-camila', KEY);
    for (const saved of [
      {},
      { [id]: savedStart('uid-camila', NOW - 60_000, 'POST /me/support') },
      { [id]: { ...savedStart('uid-camila', NOW - 60_000), status: 201 } },
      { [id]: savedStart('uid-camila', NOW - DATA_EXPORT_WINDOW_MS - 1) },
      { [id]: { ...savedStart('uid-camila', NOW), createdAt: undefined } },
    ]) {
      const { db } = keyDb(saved);
      const sent = await call(request('GET', '/me/data-export', { query: { key: KEY } }), db);
      expect(sent.status).toBe(409);
      expect(sent.body).toMatchObject({ code: 'data_export_expired' });
    }
    expect(vi.mocked(readExportStart)).not.toHaveBeenCalled();
  });

  it('no limite exato de uma hora ainda vale', async () => {
    const { db } = keyDb({
      [idempotencyDocId('uid-camila', KEY)]: savedStart('uid-camila', NOW - DATA_EXPORT_WINDOW_MS),
    });
    const sent = await call(request('GET', '/me/data-export', { query: { key: KEY } }), db);
    expect(sent.status).toBe(200);
  });

  it('sem a chave ou com ela fora do formato: 400 com o campo key, sem ler nada', async () => {
    for (const query of [{}, { key: 'curta' }, { key: 'com espaço no meio' }, { key: [KEY] }]) {
      const { db, reads } = keyDb(started);
      const sent = await call(request('GET', '/me/data-export', { query }), db);
      expect(sent).toEqual({
        status: 400,
        body: { code: 'invalid_request', message: 'Pedido inválido.', details: { field: 'key' } },
      });
      expect(reads).toEqual([]);
    }
  });

  it('a conta que não existe mais no Auth: 404 fan_not_found', async () => {
    const { db } = keyDb(started);
    const missing = {
      getUser: vi.fn(async () => {
        throw Object.assign(new Error('Sem conta.'), { code: 'auth/user-not-found' });
      }),
    };
    const sent = await call(request('GET', '/me/data-export', { query: { key: KEY } }), db, {
      accounts: missing,
    });
    expect(sent.status).toBe(404);
    expect(sent.body).toMatchObject({ code: 'fan_not_found' });
    expect(vi.mocked(readExportStart)).not.toHaveBeenCalled();
  });

  it('sem token: 401, antes de qualquer leitura', async () => {
    const { db, reads } = keyDb(started);
    const sent = await call(
      request('GET', '/me/data-export', { token: 'token-falso', query: { key: KEY } }),
      db,
    );
    expect(sent.status).toBe(401);
    expect(reads).toEqual([]);
  });
});

describe('GET /me/data-export/:part: as páginas das partes longas', () => {
  const started = { [idempotencyDocId('uid-camila', KEY)]: savedStart('uid-camila', NOW - 60_000) };

  it('a página da parte, com o after, pelo uid do token', async () => {
    const { db } = keyDb(started);
    const sent = await call(
      request('GET', '/me/data-export/comentarios', {
        query: { key: KEY, after: 'posts/p-clipe/postComments/c1', uid: 'uid-bia' },
      }),
      db,
    );
    expect(sent).toEqual({ status: 200, body: { part: 'comentarios', items: [], after: null } });
    expect(vi.mocked(readExportPage)).toHaveBeenCalledWith(
      db,
      'uid-camila',
      'comentarios',
      'posts/p-clipe/postComments/c1',
    );
  });

  it('sem after, a primeira página', async () => {
    const { db } = keyDb(started);
    const sent = await call(request('GET', '/me/data-export/extrato', { query: { key: KEY } }), db);
    expect(sent.status).toBe(200);
    expect(vi.mocked(readExportPage)).toHaveBeenCalledWith(db, 'uid-camila', 'extrato', null);
  });

  it('a parte fora da lista, o after fora do formato e a chave faltando: 400 com o campo, sem ler', async () => {
    for (const [path, query, field] of [
      ['/me/data-export/conta', { key: KEY }, 'part'],
      ['/me/data-export/Extrato', { key: KEY }, 'part'],
      ['/me/data-export/comentarios', { key: KEY, after: 'c1' }, 'after'],
      ['/me/data-export/extrato', { key: KEY, after: '' }, 'after'],
      ['/me/data-export/extrato', { key: KEY, after: ['a', 'b'] }, 'after'],
      ['/me/data-export/extrato', {}, 'key'],
    ] as const) {
      const { db, reads } = keyDb(started);
      const sent = await call(request('GET', path, { query }), db);
      expect(sent.status).toBe(400);
      expect(sent.body).toMatchObject({ code: 'invalid_request', details: { field } });
      expect(reads).toEqual([]);
    }
    expect(vi.mocked(readExportPage)).not.toHaveBeenCalled();
  });

  it('com a chave vencida ou de outro começo: 409, sem ler a parte', async () => {
    const { db } = keyDb(started);
    const sent = await call(
      request('GET', '/me/data-export/extrato', { query: { key: OTHER_KEY } }),
      db,
    );
    expect(sent.status).toBe(409);
    expect(sent.body).toMatchObject({ code: 'data_export_expired' });
    expect(vi.mocked(readExportPage)).not.toHaveBeenCalled();
  });
});

describe('POST /me/data-export', () => {
  it('sem Idempotency-Key: 400, sem transação', async () => {
    const { db, reads } = keyDb();
    const sent = await call(request('POST', '/me/data-export'), db);
    expect(sent.status).toBe(400);
    expect(sent.body).toMatchObject({ code: 'idempotency_key_required' });
    expect(reads).toEqual([]);
  });

  it('é rota que grava e aceita o fã suspenso (o direito do titular)', () => {
    const post = dataExportRoutes.find(
      (route) => route.method === 'POST' && route.pattern === '/me/data-export',
    );
    expect(post).toMatchObject({ writes: true, allowSuspended: true });
    expect(post?.validate).toBeUndefined();
  });
});
