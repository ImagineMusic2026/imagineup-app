import type { Firestore } from 'firebase-admin/firestore';
import * as logger from 'firebase-functions/logger';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AgendaError } from '../agenda/model';
import { CentralError } from '../centrals/model';
import { CheckinError } from '../checkin/model';
import {
  FAN_CLUB_MEMBER_NOTICE_VERSION,
  FAN_CLUB_PRIZE_NOTICE,
  FanClubError,
} from '../fan-clubs/model';
import { InviteError } from '../invites/model';
import { ProfileEditError } from '../fan-profile/model';
import { DailyCapError, ModerationError } from '../moderation/model';
import {
  DEFAULT_POINTS_CONFIG,
  DEFAULT_SEASON_CONFIG,
  staticConfigSource,
  type SeasonConfig,
} from '../points/config';
import { PostError } from '../posts/model';
import { RewardError } from '../rewards/model';
import {
  API_LINE_SAMPLE_RATE,
  API_ROUTES,
  APP_CHECK_MODE,
  apiError,
  createApiHandler,
  createRateLimiter,
  HEALTH_BODY,
  idempotencyDocId,
  SLOW_REQUEST_MS,
} from './index';
import type { ApiDeps, ApiRequest, ApiRoute } from './types';

// O vi.mock sobe para antes dos imports: o logger acima já é o falso.
vi.mock('firebase-functions/logger', () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }));

// O filtro do que o fã publica (seção 30) trocado por um de palavras neutras:
// nenhum termo da lista de verdade entra no repositório (30.11).
vi.mock('../content-filter', async (importOriginal) => {
  const { fakeContentFilter } = await import('../../test/content-filter-fake.js');
  return fakeContentFilter(await importOriginal());
});

const NOW = Date.parse('2026-10-05T15:00:00.000Z');

// Firestore falso: toda carteira lida não existe, e toda contagem dá 0 (os
// links e as pessoas trazidas do convite, no /me/progress).
const zeroCount = { count: () => ({ get: async () => ({ data: () => ({ count: 0 }) }) }) };
const emptyDb = {
  collection: () => ({
    doc: () => ({
      get: async () => ({ data: () => undefined }),
      collection: () => zeroCount,
    }),
    where: () => zeroCount,
  }),
  // O perfil público lê o alvo e a lista de quem pede num getAll (seção 29).
  getAll: async (...refs: unknown[]) =>
    refs.map(() => ({ exists: false, data: () => undefined, get: () => undefined })),
} as unknown as Firestore;

// Firestore que lança na primeira leitura (e não tem transação): a rota que
// responde com ele não leu nada.
const noReads = {
  collection: () => {
    throw new Error('leu o Firestore');
  },
} as unknown as Firestore;

const auth = {
  verifyIdToken: vi.fn(async (token: string) => {
    if (token === 'token-da-camila') {
      return { uid: 'uid-camila', email: 'camila@teste.imagineup' } as never;
    }
    if (token === 'token-sem-email') return { uid: 'uid-sem-email' } as never;
    throw Object.assign(new Error('Decoding Firebase ID token failed.'), {
      code: 'auth/argument-error',
    });
  }),
};

function request(
  method: string,
  path: string,
  extra: Partial<ApiRequest> & { headers?: Record<string, string> } = {},
): ApiRequest {
  const headers = Object.fromEntries(
    Object.entries({ Authorization: 'Bearer token-da-camila', ...extra.headers }).map(([k, v]) => [
      k.toLowerCase(),
      v,
    ]),
  );
  return {
    method,
    path,
    get: (name) => headers[name.toLowerCase()],
    query: extra.query ?? {},
    body: extra.body,
    rawBody: extra.rawBody,
    ip: extra.ip,
  };
}

function response() {
  const sent: { status: number; headers: Record<string, string>; body: unknown } = {
    status: 0,
    headers: {},
    body: undefined,
  };
  const res = {
    status(code: number) {
      sent.status = code;
      return res;
    },
    set(field: string, value: string) {
      sent.headers[field] = value;
      return res;
    },
    json(body: unknown) {
      sent.body = body;
    },
  };
  return { res, sent };
}

async function call(
  req: ApiRequest,
  routes: readonly ApiRoute[] = API_ROUTES,
  db: Firestore = emptyDb,
  extra: Partial<ApiDeps> = {},
) {
  const handler = createApiHandler(
    {
      db,
      auth,
      now: () => NOW,
      random: () => 0,
      config: staticConfigSource(),
      // Fora da amostra: o pedido comum não escreve a linha `api` (31.15).
      sampleApiLine: () => false,
      ...extra,
    },
    routes,
  );
  const { res, sent } = response();
  await handler(req, res);
  return sent;
}

beforeEach(() => vi.clearAllMocks());

describe('formato da resposta e dos erros', () => {
  it('carteira que não existe responde zerada, sem envelope e sem cache', async () => {
    const sent = await call(request('GET', '/me/wallet'));
    expect(sent).toEqual({
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      body: { balance: 0, xp: 0, seasonPoints: 0, updatedAt: null },
    });
    // O pedido comum, fora da amostra, só deixa a linha `acesso` (31.15).
    expect(vi.mocked(logger.info).mock.calls.map(([message]) => message)).toEqual(['acesso']);
  });

  it('progresso de quem não tem carteira: nível 1, próximo 2, semana e números zerados', async () => {
    const sent = await call(request('GET', '/me/progress/'));
    expect(sent.body).toEqual({
      xp: 0,
      level: { number: 1, name: 'Primeiro passo', minXp: 0 },
      nextLevel: { number: 2, name: 'Na roda', minXp: 600 },
      weekEarned: 0,
      stats: { linksCreated: 0, peopleBrought: 0, seasons: 0 },
    });
  });

  it('rota que não existe: 404 not_found no formato combinado', async () => {
    const sent = await call(request('GET', '/me/carteira'));
    expect(sent.status).toBe(404);
    expect(sent.body).toEqual({ code: 'not_found', message: 'Não encontrado.' });
    expect(sent.headers['Cache-Control']).toBe('no-store');
  });

  it('método errado: 405 com os métodos aceitos', async () => {
    const sent = await call(request('POST', '/me/wallet'));
    expect(sent.status).toBe(405);
    expect(sent.body).toMatchObject({ code: 'method_not_allowed' });
    expect(sent.headers.Allow).toBe('GET');
  });

  it('sem token ou com token inválido: 401 unauthenticated', async () => {
    for (const header of [undefined, 'Bearer', 'Basic abc', 'Bearer token-falso']) {
      const req = request('GET', '/me/wallet');
      const get = req.get;
      req.get = (name) => (name.toLowerCase() === 'authorization' ? header : get(name));
      const sent = await call(req);
      expect(sent.status).toBe(401);
      expect(sent.body).toEqual({
        code: 'unauthenticated',
        message: 'Entre na sua conta para continuar.',
      });
    }
  });

  it('corpo acima de 16 KiB: 413 antes de olhar o token', async () => {
    const sent = await call(
      request('GET', '/me/wallet', {
        rawBody: Buffer.alloc(16 * 1024 + 1),
        headers: { Authorization: 'Bearer token-falso' },
      }),
    );
    expect(sent.status).toBe(413);
    expect(sent.body).toMatchObject({ code: 'payload_too_large' });
  });

  it('extrato com limite ou cursor fora do formato: 400 invalid_request', async () => {
    for (const query of [
      { limit: '0' },
      // O teto é 20 desde a proteção contra abuso (27.2).
      { limit: '21' },
      { limit: 'dez' },
      { limit: ['1', '2'] },
      { cursor: '!!!' },
      // Decodifica, mas o instante passa do que o Timestamp do Firestore aceita.
      { cursor: Buffer.from('[100000000000000000000,"mission:m1"]').toString('base64url') },
      // O id não é de lançamento (`<origem>:<evento>`).
      { cursor: Buffer.from('[1791000000000,"sem-origem"]').toString('base64url') },
    ]) {
      const sent = await call(request('GET', '/me/ledger', { query }));
      expect(sent.status).toBe(400);
      expect(sent.body).toMatchObject({ code: 'invalid_request' });
    }
  });

  it('id com barra codificada: 400', async () => {
    const routes: ApiRoute[] = [
      { method: 'GET', pattern: '/posts/:postId', writes: false, handle: async () => ({}) },
    ];
    const sent = await call(request('GET', '/posts/a%2Fb'), routes);
    expect(sent.status).toBe(400);
  });

  it('rota que grava sem Idempotency-Key: 400 idempotency_key_required', async () => {
    const routes: ApiRoute[] = [
      {
        method: 'PUT',
        pattern: '/posts/:postId/like',
        writes: true,
        handle: async () => ({ body: { pointsAwarded: 0 } }),
      },
    ];
    const sent = await call(request('PUT', '/posts/p1/like'), routes);
    expect(sent.status).toBe(400);
    expect(sent.body).toEqual({
      code: 'idempotency_key_required',
      message: 'Falta a chave de idempotência.',
    });
  });

  it('erro inesperado: 500 internal, com a rota e o uid no log, nunca o token', async () => {
    const routes: ApiRoute[] = [
      {
        method: 'GET',
        pattern: '/quebra',
        writes: false,
        handle: async () => {
          throw new Error('banco fora');
        },
      },
    ];
    const sent = await call(request('GET', '/quebra'), routes);
    expect(sent.status).toBe(500);
    expect(sent.body).toEqual({ code: 'internal', message: 'Algo deu errado. Tente de novo.' });
    expect(logger.error).toHaveBeenCalledWith('api: erro inesperado', {
      route: 'GET /quebra',
      uid: 'uid-camila',
      error: 'banco fora',
    });
    expect(JSON.stringify(vi.mocked(logger.error).mock.calls)).not.toContain('token-da-camila');
  });

  it('disputa que sobrou das tentativas: 503 unavailable com Retry-After', async () => {
    const routes: ApiRoute[] = [
      {
        method: 'GET',
        pattern: '/disputa',
        writes: false,
        handle: async () => {
          throw Object.assign(new Error('aborted'), { code: 10 });
        },
      },
    ];
    const sent = await call(request('GET', '/disputa'), routes);
    expect(sent.status).toBe(503);
    expect(sent.body).toMatchObject({ code: 'unavailable' });
    expect(sent.headers['Retry-After']).toBe('1');
  });

  // Os formatos que o verifyIdToken do firebase-admin 14 lança quando a busca
  // das chaves públicas do Google falha (mapJwtErrorToAuthError) e no erro interno.
  it.each([
    [
      'resposta do Google',
      'auth/argument-error',
      'Error fetching public keys for Google certs: backendError (Service Unavailable)',
    ],
    [
      'rede',
      'auth/argument-error',
      'Error while making request: getaddrinfo ENOTFOUND www.googleapis.com. Error code: ENOTFOUND',
    ],
    ['erro interno do Auth', 'auth/internal-error', 'Internal error.'],
  ])(
    'falha ao conferir o token (%s): 503 unavailable com Retry-After, não 401',
    async (_case, code, message) => {
      auth.verifyIdToken.mockRejectedValueOnce(Object.assign(new Error(message), { code }));
      const sent = await call(request('GET', '/me/wallet'));
      expect(sent.status).toBe(503);
      expect(sent.body).toEqual({
        code: 'unavailable',
        message: 'Serviço ocupado. Tente de novo.',
      });
      expect(sent.headers['Retry-After']).toBe('1');
    },
  );

  it('token com assinatura inválida ou vencido segue 401', async () => {
    for (const [code, message] of [
      ['auth/argument-error', 'Firebase ID token has invalid signature.'],
      ['auth/id-token-expired', 'Firebase ID token has expired.'],
    ]) {
      auth.verifyIdToken.mockRejectedValueOnce(Object.assign(new Error(message), { code }));
      const sent = await call(request('GET', '/me/wallet'));
      expect(sent.status).toBe(401);
      expect(sent.body).toMatchObject({ code: 'unauthenticated' });
    }
  });

  it('erro que não é do Auth (a rede do emulador) sobe como 500', async () => {
    auth.verifyIdToken.mockRejectedValueOnce(
      Object.assign(new Error('Error while making request: socket hang up.'), {
        code: 'app/network-error',
      }),
    );
    const sent = await call(request('GET', '/me/wallet'));
    expect(sent.status).toBe(500);
  });
});

describe('centrais (bloco 4)', () => {
  it('central que não existe: 404 artist_not_found no formato combinado, com os ids', async () => {
    const routes: ApiRoute[] = [
      {
        method: 'GET',
        pattern: '/teste/central',
        writes: false,
        handle: async () => {
          throw new CentralError('artist_not_found', { artistIds: ['artista7'] });
        },
      },
    ];
    const sent = await call(request('GET', '/teste/central'), routes);
    expect(sent.status).toBe(404);
    expect(sent.body).toEqual({
      code: 'artist_not_found',
      message: 'Central não encontrada.',
      details: { artistIds: ['artista7'] },
    });
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('entradas demais no dia: 429 too_many_requests com o teto e o Retry-After', async () => {
    const routes: ApiRoute[] = [
      {
        method: 'GET',
        pattern: '/teste/teto',
        writes: false,
        handle: async () => {
          throw new CentralError('too_many_entries', { limit: 30 }, 3600);
        },
      },
    ];
    const sent = await call(request('GET', '/teste/teto'), routes);
    expect(sent.status).toBe(429);
    expect(sent.body).toEqual({
      code: 'too_many_requests',
      message: 'Tentativas demais por hoje. Tente amanhã.',
      details: { limit: 30 },
    });
    expect(sent.headers['Retry-After']).toBe('3600');
    expect(logger.error).not.toHaveBeenCalled();
  });

  it.each([
    ['GET', '/artists/Netto-Brito'],
    ['GET', '/artists/__trio__'],
    ['PUT', '/me/centrals/ab'],
    ['DELETE', '/me/centrals/net%C3%B6'],
  ])('id fora do formato do @ em %s %s: 404 artist_not_found', async (method, path) => {
    const sent = await call(
      request(method, path, { headers: { 'Idempotency-Key': 'chave-central-1' } }),
    );
    expect(sent.status).toBe(404);
    expect(sent.body).toEqual({ code: 'artist_not_found', message: 'Central não encontrada.' });
  });

  it('seguir com o corpo fora do formato: 400 com o campo', async () => {
    for (const body of [{ artistIds: [] }, { artistIds: ['nenho', 'nenho'] }, null]) {
      const sent = await call(
        request('POST', '/me/artists', { body, headers: { 'Idempotency-Key': 'chave-seguir-1' } }),
      );
      expect(sent.status).toBe(400);
      expect(sent.body).toMatchObject({ code: 'invalid_request', details: { field: 'artistIds' } });
    }
  });

  it('as três que gravam exigem a Idempotency-Key', async () => {
    for (const [method, path] of [
      ['POST', '/me/artists'],
      ['PUT', '/me/centrals/nenho'],
      ['DELETE', '/me/centrals/nenho'],
    ] as const) {
      const sent = await call(request(method, path, { body: { artistIds: ['nenho'] } }));
      expect(sent.status).toBe(400);
      expect(sent.body).toMatchObject({ code: 'idempotency_key_required' });
    }
  });

  it('GET /me/centrals/nenho: 405 com PUT e DELETE', async () => {
    const sent = await call(request('GET', '/me/centrals/nenho'));
    expect(sent.status).toBe(405);
    expect(sent.headers.Allow).toBe('PUT, DELETE');
  });
});

describe('convite (bloco 5)', () => {
  it('InviteError: 404 invite_not_found e 409 invite_not_allowed com o motivo', async () => {
    const routes: ApiRoute[] = [
      {
        method: 'GET',
        pattern: '/teste/sem-convite',
        writes: false,
        handle: async () => {
          throw new InviteError('invite_not_found');
        },
      },
      {
        method: 'GET',
        pattern: '/teste/autoconvite',
        writes: false,
        handle: async () => {
          throw new InviteError('invite_not_allowed', { reason: 'self' });
        },
      },
    ];
    const missing = await call(request('GET', '/teste/sem-convite'), routes);
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ code: 'invite_not_found', message: 'Convite não encontrado.' });
    const self = await call(request('GET', '/teste/autoconvite'), routes);
    expect(self.status).toBe(409);
    expect(self.body).toEqual({
      code: 'invite_not_allowed',
      message: 'Este convite não vale para esta conta.',
      details: { reason: 'self' },
    });
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('linkId fora do formato: 400 com o campo, antes de abrir a transação', async () => {
    for (const linkId of ['convite', 'artist%3A__trio__', 'post%3A', 'fanclub%3A__clube__']) {
      const sent = await call(
        request('PUT', `/me/invite/links/${linkId}`, {
          headers: { 'Idempotency-Key': 'chave-link-0001' },
        }),
      );
      expect(sent.status).toBe(400);
      expect(sent.body).toMatchObject({ code: 'invalid_request', details: { field: 'linkId' } });
    }
  });

  it('claim e visita com o corpo fora do formato: 400 com o campo', async () => {
    const claim = await call(
      request('POST', '/invites/claim', {
        body: { code: 'K7P3M9QX', via: 'install', link: { path: '/' } },
        headers: { 'Idempotency-Key': 'invite-K7P3M9QX-2026' },
      }),
    );
    expect(claim.status).toBe(400);
    expect(claim.body).toMatchObject({ code: 'invalid_request', details: { field: 'via' } });
    const visit = await call(
      request('POST', '/invites/visit', {
        body: { code: 'K7P3M9QX' },
        headers: { 'Idempotency-Key': 'visit-K7P3M9QX-2026' },
      }),
    );
    expect(visit.status).toBe(400);
    expect(visit.body).toMatchObject({ code: 'invalid_request', details: { field: 'link' } });
  });

  it('as três que gravam exigem a Idempotency-Key', async () => {
    for (const [method, path] of [
      ['POST', '/invites/claim'],
      ['POST', '/invites/visit'],
      ['PUT', '/me/invite/links/invite'],
    ] as const) {
      const sent = await call(request(method, path, { body: { code: 'K7P3M9QX' } }));
      expect(sent.status).toBe(400);
      expect(sent.body).toMatchObject({ code: 'idempotency_key_required' });
    }
  });

  it('o e-mail do contexto vem do token, nunca do corpo; o segredo vem das dependências', async () => {
    const seen: unknown[] = [];
    const routes: ApiRoute[] = [
      {
        method: 'POST',
        pattern: '/teste/quem',
        writes: false,
        handle: async ({ email, deps }) => {
          seen.push({ email, key: deps.inviteKey() });
          return { ok: true };
        },
      },
    ];
    const handler = createApiHandler(
      {
        db: emptyDb,
        auth,
        now: () => NOW,
        config: staticConfigSource(),
        inviteKey: () => 'segredo-fixo',
      },
      routes,
    );
    for (const token of ['token-da-camila', 'token-sem-email']) {
      const { res } = response();
      await handler(
        request('POST', '/teste/quem', {
          body: { email: 'falso@x.com' },
          headers: { Authorization: `Bearer ${token}` },
        }),
        res,
      );
    }
    expect(seen).toEqual([
      { email: 'camila@teste.imagineup', key: 'segredo-fixo' },
      { email: null, key: 'segredo-fixo' },
    ]);
  });

  it('sem o segredo nas dependências, a rota do convite falha com 500 e as outras seguem', async () => {
    const routes: ApiRoute[] = [
      ...API_ROUTES,
      {
        method: 'GET',
        pattern: '/teste/segredo',
        writes: false,
        handle: async ({ deps }) => ({ key: deps.inviteKey() }),
      },
    ];
    const failed = await call(request('GET', '/teste/segredo'), routes);
    expect(failed.status).toBe(500);
    expect((await call(request('GET', '/me/wallet'), routes)).status).toBe(200);
  });
});

describe('mural, agenda e moderação (bloco 6)', () => {
  const thrower = (error: unknown): ApiRoute[] => [
    {
      method: 'GET',
      pattern: '/teste/bloco6',
      writes: false,
      handle: async () => {
        throw error;
      },
    },
  ];

  it.each([
    [
      new PostError('post_not_found'),
      404,
      { code: 'post_not_found', message: 'Post não encontrado.' },
    ],
    [
      new PostError('comment_invalid', { reason: 'invisible' }),
      400,
      {
        code: 'comment_invalid',
        message:
          'Comentário vazio, longo demais, com caracteres invisíveis ou fora dos Termos de uso do ImagineUP.',
        details: { reason: 'invisible' },
      },
    ],
    [
      new AgendaError('event_not_found', { reason: 'ended' }),
      404,
      { code: 'event_not_found', message: 'Show não encontrado.', details: { reason: 'ended' } },
    ],
    [
      new ModerationError('comment_not_found'),
      404,
      { code: 'comment_not_found', message: 'Comentário não encontrado.' },
    ],
    [
      new ModerationError('fan_not_found'),
      404,
      { code: 'fan_not_found', message: 'Fã não encontrado.' },
    ],
    [
      new ModerationError('block_list_full'),
      409,
      { code: 'block_list_full', message: 'Você chegou ao limite de fãs bloqueados.' },
    ],
    [
      new ModerationError('own_comment'),
      400,
      { code: 'invalid_request', message: 'Pedido inválido.', details: { reason: 'own_comment' } },
    ],
    [
      new ModerationError('self'),
      400,
      { code: 'invalid_request', message: 'Pedido inválido.', details: { reason: 'self' } },
    ],
    // A denúncia de perfil (seção 29): o próprio perfil.
    [
      new ModerationError('own_profile'),
      400,
      { code: 'invalid_request', message: 'Pedido inválido.', details: { reason: 'own_profile' } },
    ],
  ])('%s vira o código combinado', async (error, status, body) => {
    const sent = await call(request('GET', '/teste/bloco6'), thrower(error));
    expect(sent.status).toBe(status);
    expect(sent.body).toEqual(body);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('teto do dia: 429 too_many_requests com o teto, a ação e o Retry-After', async () => {
    const sent = await call(
      request('GET', '/teste/bloco6'),
      thrower(new DailyCapError('like', 300, 1800)),
    );
    expect(sent.status).toBe(429);
    expect(sent.body).toEqual({
      code: 'too_many_requests',
      message: 'Tentativas demais por hoje. Tente amanhã.',
      details: { limit: 300, action: 'like' },
    });
    expect(sent.headers['Retry-After']).toBe('1800');
  });

  it.each([
    ['GET', '/posts/__x__', 'post_not_found'],
    ['GET', '/posts/p.clipe/comments', 'post_not_found'],
    ['PUT', '/posts/p%20clipe/like', 'post_not_found'],
    ['POST', '/posts/p-clipe/comments/c.1/report', 'comment_not_found'],
    ['PUT', '/events/sao.joao/rsvp', 'event_not_found'],
    ['PUT', '/me/blocks/uid-com-hifen', 'fan_not_found'],
    ['GET', '/artists/Netto/posts', 'artist_not_found'],
  ])('id fora do formato em %s %s: o 404 do recurso', async (method, path, code) => {
    const sent = await call(
      request(method, path, { headers: { 'Idempotency-Key': 'chave-bloco-6-1' }, body: {} }),
    );
    expect(sent.status).toBe(404);
    expect(sent.body).toMatchObject({ code });
  });

  it('limite e cursor fora do formato: 400 com o campo', async () => {
    for (const [query, field] of [
      [{ limit: '0' }, 'limit'],
      // O teto é 20 desde a proteção contra abuso (27.2).
      [{ limit: '21' }, 'limit'],
      [{ limit: 'dez' }, 'limit'],
      [{ cursor: 'não é cursor' }, 'cursor'],
      [{ cursor: Buffer.from('[1,"a/b"]').toString('base64url') }, 'cursor'],
      [{ cursor: Buffer.from('[253402300800000,"p-1"]').toString('base64url') }, 'cursor'],
    ] as const) {
      const sent = await call(request('GET', '/feed', { query }));
      expect(sent.status).toBe(400);
      expect(sent.body).toMatchObject({ code: 'invalid_request', details: { field } });
    }
    const agenda = await call(request('GET', '/agenda', { query: { artistId: 'Netto' } }));
    expect(agenda.status).toBe(404);
    expect(agenda.body).toMatchObject({ code: 'artist_not_found' });
  });

  it('comentário inválido: 400 comment_invalid com o motivo, antes de abrir a transação', async () => {
    for (const [text, reason] of [
      ['   \n  ', 'empty'],
      ['a'.repeat(501), 'too_long'],
      ['oi\nㅤ', 'invisible'],
    ] as const) {
      const sent = await call(
        request('POST', '/posts/p-clipe/comments', {
          body: { text },
          headers: { 'Idempotency-Key': 'chave-comentario-1' },
        }),
      );
      expect(sent.status).toBe(400);
      expect(sent.body).toMatchObject({ code: 'comment_invalid', details: { reason } });
    }
    const notText = await call(
      request('POST', '/posts/p-clipe/comments', {
        body: { text: 42 },
        headers: { 'Idempotency-Key': 'chave-comentario-2' },
      }),
    );
    expect(notText.body).toMatchObject({ code: 'invalid_request', details: { field: 'text' } });
  });

  it('denúncia com motivo fora da lista: 400 com o campo', async () => {
    const sent = await call(
      request('POST', '/posts/p-clipe/comments/seed-c-1/report', {
        body: { reason: 'chato' },
        headers: { 'Idempotency-Key': 'chave-denuncia-1' },
      }),
    );
    expect(sent.status).toBe(400);
    expect(sent.body).toMatchObject({ code: 'invalid_request', details: { field: 'reason' } });
  });

  it('as que gravam exigem a Idempotency-Key', async () => {
    for (const [method, path] of [
      ['POST', '/posts/p-clipe/comments'],
      ['PUT', '/posts/p-clipe/like'],
      ['DELETE', '/posts/p-clipe/like'],
      ['POST', '/posts/p-clipe/comments/c1/report'],
      ['PUT', '/me/blocks/uidEnzo'],
      ['DELETE', '/me/blocks/uidEnzo'],
      ['PUT', '/events/sao-joao-irara/rsvp'],
      ['DELETE', '/events/sao-joao-irara/rsvp'],
    ] as const) {
      const sent = await call(request(method, path, { body: { text: 'oi' } }));
      expect(sent.status).toBe(400);
      expect(sent.body).toMatchObject({ code: 'idempotency_key_required' });
    }
  });
});

describe('denúncia de perfil e lista de bloqueados (seção 29)', () => {
  /** O handler com o Firestore que lança na primeira leitura: a resposta veio sem ler. */
  async function withoutReads(req: ApiRequest) {
    const handler = createApiHandler({
      db: noReads,
      auth,
      now: () => NOW,
      random: () => 0,
      config: staticConfigSource(),
    });
    const { res, sent } = response();
    await handler(req, res);
    return sent;
  }

  const key = { 'Idempotency-Key': 'chave-denuncia-perfil-1' };

  it('POST /fans/:fanId/report com o id fora do formato: 404 fan_not_found, sem ler nada', async () => {
    for (const fanId of ['fa-rank-01', 'a'.repeat(129), 'uid%20com%20espaco']) {
      const sent = await withoutReads(
        request('POST', `/fans/${fanId}/report`, { headers: key, body: { reason: 'spam' } }),
      );
      expect(sent.status, fanId).toBe(404);
      expect(sent.body).toEqual({ code: 'fan_not_found', message: 'Fã não encontrado.' });
    }
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('POST /fans/:fanId/report com o motivo fora da lista: 400 com o campo, sem ler nada', async () => {
    for (const body of [{ reason: 'chato' }, { reason: 1 }, 'spam', []]) {
      const sent = await withoutReads(
        request('POST', '/fans/uidPromo/report', { headers: key, body }),
      );
      expect(sent.status).toBe(400);
      expect(sent.body).toMatchObject({ code: 'invalid_request', details: { field: 'reason' } });
    }
  });

  it('POST /fans/:fanId/report exige a Idempotency-Key, antes de ler', async () => {
    const sent = await withoutReads(
      request('POST', '/fans/uidPromo/report', { body: { reason: 'spam' } }),
    );
    expect(sent.status).toBe(400);
    expect(sent.body).toMatchObject({ code: 'idempotency_key_required' });
  });

  it('GET /me/blocks com o cursor e o limit fora do formato: 400 com o campo, sem ler nada', async () => {
    for (const [query, field] of [
      [{ limit: '0' }, 'limit'],
      [{ limit: '21' }, 'limit'],
      [{ limit: 'dez' }, 'limit'],
      [{ cursor: 'uidEnzo' }, 'cursor'],
      [{ cursor: '1000:uidEnzo' }, 'cursor'],
      [{ cursor: '-1:uidEnzo' }, 'cursor'],
      [{ cursor: '3:uid-com-hifen' }, 'cursor'],
      // O cursor das outras listas não vale aqui.
      [{ cursor: Buffer.from('[1,"p-1"]').toString('base64url') }, 'cursor'],
    ] as const) {
      const sent = await withoutReads(request('GET', '/me/blocks', { query }));
      expect(sent.status).toBe(400);
      expect(sent.body).toMatchObject({ code: 'invalid_request', details: { field } });
    }
  });

  it('GET /me/blocks só lê: sem chave; sem lista, a página vazia', async () => {
    const sent = await call(request('GET', '/me/blocks'));
    expect(sent).toMatchObject({ status: 200, body: { items: [], nextCursor: null } });
  });

  it('a denúncia de perfil grava e não aceita o suspenso; a lista de bloqueados só lê', () => {
    const report = API_ROUTES.find(
      (route) => route.method === 'POST' && route.pattern === '/fans/:fanId/report',
    );
    expect(report).toMatchObject({ writes: true });
    expect(report && 'allowSuspended' in report).toBe(false);
    const list = API_ROUTES.find(
      (route) => route.method === 'GET' && route.pattern === '/me/blocks',
    );
    expect(list).toMatchObject({ writes: false });
  });
});

describe('missões e conquistas (bloco 7)', () => {
  it('fã sem carteira e catálogo vazio: sem meta, sem missões e sem missão do dia', async () => {
    const list = await call(request('GET', '/missions'));
    expect(list).toMatchObject({ status: 200, body: { season: null, missions: [] } });
    const daily = await call(request('GET', '/missions/daily'));
    expect(daily).toMatchObject({ status: 200, body: { mission: null } });
  });

  it('as conquistas do fã novo: 0 de 10 (o Top 20 no ar, bloco 8), com a de nível seguinte primeiro', async () => {
    const sent = await call(request('GET', '/me/achievements'));
    expect(sent.status).toBe(200);
    expect(sent.body).toMatchObject({ unlockedCount: 0, totalCount: 10 });
    expect(
      (sent.body as { highlights: { id: string }[] }).highlights.map((item) => item.id),
    ).toEqual(['pe-de-serra', 'boca-a-boca', 'fa-de-show', 'missao-cumprida']);
  });

  it('as rotas novas só leem: sem Idempotency-Key e sem perfil', async () => {
    const sent = await call(
      request('GET', '/missions', { headers: { Authorization: 'Bearer token-sem-email' } }),
    );
    expect(sent.status).toBe(200);
  });
});

describe('ranking (bloco 8)', () => {
  it('cursor fora do formato: 400 com o campo; central fora do formato: 404 sem ler nada', async () => {
    const reads = vi.fn();
    const watchingDb = new Proxy(emptyDb, {
      get(target, prop, receiver) {
        reads(prop);
        return Reflect.get(target, prop, receiver);
      },
    });
    const handler = createApiHandler({
      db: watchingDb,
      auth,
      now: () => NOW,
      random: () => 0,
      config: staticConfigSource(),
    });
    for (const cursor of [
      'não é cursor',
      Buffer.from('[0,1,"uid",1]').toString('base64url'),
      Buffer.from('[10,1,"uid/x",1]').toString('base64url'),
      Buffer.from('[10,1,"uid",0]').toString('base64url'),
    ]) {
      const { res, sent } = response();
      await handler(request('GET', '/ranking', { query: { cursor } }), res);
      expect(sent.status).toBe(400);
      expect(sent.body).toMatchObject({ code: 'invalid_request', details: { field: 'cursor' } });
    }
    for (const path of ['/ranking', '/me/rank']) {
      for (const artistId of ['Netto', '__nenho__', 'a']) {
        const { res, sent } = response();
        await handler(request('GET', path, { query: { artistId } }), res);
        expect(sent.status).toBe(404);
        expect(sent.body).toMatchObject({ code: 'artist_not_found' });
      }
    }
    expect(reads).not.toHaveBeenCalled();
  });

  it('sem temporada: a temporada é null, o ranking vazio e o fã sem posição', async () => {
    expect((await call(request('GET', '/ranking/season'))).body).toEqual({ season: null });
    expect((await call(request('GET', '/ranking'))).body).toEqual({ items: [], nextCursor: null });
    expect((await call(request('GET', '/me/rank'))).body).toEqual({
      position: null,
      points: 0,
      target: null,
    });
  });

  it('period fora dos valores: 400 com o campo, sem ler nada (fase 3, 23.21)', async () => {
    for (const path of ['/ranking', '/me/rank']) {
      for (const period of ['semana', '', 'WEEK', 'Season', 'month', 'today']) {
        const sent = await call(request('GET', path, { query: { period } }), API_ROUTES, noReads);
        expect(sent.status).toBe(400);
        expect(sent.body).toMatchObject({ code: 'invalid_request', details: { field: 'period' } });
      }
    }
  });

  it('a semana sem a temporada em andamento ao vivo: ranking vazio e o fã sem posição, sem ler nada', async () => {
    const DAY_MS = 24 * 60 * 60 * 1000;
    const season = {
      id: 'temporada-sao-joao',
      name: 'São João',
      startsAt: NOW - 30 * DAY_MS,
      endsAt: NOW - 60_000,
      leaderTitle: null,
      topTarget: 10,
      endedEarly: null,
    };
    const configs: SeasonConfig[] = [
      DEFAULT_SEASON_CONFIG,
      // Encerrada esperando a virada (lida ao vivo).
      { ...DEFAULT_SEASON_CONFIG, season },
      // A última fechada, do arquivo.
      { ...DEFAULT_SEASON_CONFIG, lastClosed: { ...season, closedAt: NOW - 30_000 } },
    ];
    for (const config of configs) {
      const extra = { config: staticConfigSource({ season: config }) };
      const week = { query: { period: 'week' } };
      const page = await call(request('GET', '/ranking', week), API_ROUTES, noReads, extra);
      expect(page).toMatchObject({ status: 200, body: { items: [], nextCursor: null } });
      const rank = await call(request('GET', '/me/rank', week), API_ROUTES, noReads, extra);
      expect(rank).toMatchObject({ status: 200 });
      expect(rank.body).toEqual({ position: null, points: 0, target: null });
    }
  });

  it('period=season é o mesmo que sem o campo', async () => {
    const season = { query: { period: 'season' } };
    expect((await call(request('GET', '/ranking', season))).body).toEqual({
      items: [],
      nextCursor: null,
    });
    expect((await call(request('GET', '/me/rank', season))).body).toEqual({
      position: null,
      points: 0,
      target: null,
    });
  });
});

describe('perfil editável (bloco 9)', () => {
  const thrower = (error: unknown): ApiRoute[] => [
    {
      method: 'GET',
      pattern: '/teste/bloco9',
      writes: false,
      handle: async () => {
        throw error;
      },
    },
  ];

  it.each([
    [
      new ProfileEditError('username_invalid', { reason: 'reserved' }),
      400,
      {
        code: 'username_invalid',
        message: 'Este @ não vale. Use de 3 a 20 letras minúsculas e números.',
        details: { reason: 'reserved' },
      },
    ],
    [
      new ProfileEditError('photo_invalid', { reason: 'dimensions' }),
      400,
      {
        code: 'photo_invalid',
        message: 'Foto fora do formato. Escolha outra.',
        details: { reason: 'dimensions' },
      },
    ],
    [
      new ProfileEditError('photo_not_found'),
      404,
      { code: 'photo_not_found', message: 'Foto não encontrada. Envie de novo.' },
    ],
    [
      new ProfileEditError('username_taken'),
      409,
      { code: 'username_taken', message: 'Este @ já tem dono.' },
    ],
    [
      new ProfileEditError('username_change_too_soon', {
        changeableAt: '2026-11-06T15:00:00.000Z',
      }),
      409,
      {
        code: 'username_change_too_soon',
        message: 'Você trocou o @ há pouco. Tente de novo mais tarde.',
        details: { changeableAt: '2026-11-06T15:00:00.000Z' },
      },
    ],
    // O perfil novo (seção 28): o campo fora da regra, com o campo e o motivo.
    [
      new ProfileEditError('profile_invalid', { field: 'socials.x', reason: 'format' }),
      400,
      {
        code: 'profile_invalid',
        message: 'Perfil fora do formato. Confira os campos.',
        details: { field: 'socials.x', reason: 'format' },
      },
    ],
  ])('%s vira o código combinado', async (error, status, body) => {
    const sent = await call(request('GET', '/teste/bloco9'), thrower(error));
    expect(sent.status).toBe(status);
    expect(sent.body).toEqual(body);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('teto das trocas de foto: 429 com a ação photo', async () => {
    const sent = await call(
      request('GET', '/teste/bloco9'),
      thrower(new DailyCapError('photo', 10, 600)),
    );
    expect(sent.status).toBe(429);
    expect(sent.body).toMatchObject({ details: { limit: 10, action: 'photo' } });
    expect(sent.headers['Retry-After']).toBe('600');
  });

  it('disponibilidade: o username é obrigatório, texto de até 64; fora do formato é invalid sem ler', async () => {
    for (const query of [{}, { username: ['a', 'b'] }, { username: 'a'.repeat(65) }]) {
      const sent = await call(request('GET', '/me/username/availability', { query }));
      expect(sent.status).toBe(400);
      expect(sent.body).toMatchObject({ code: 'invalid_request', details: { field: 'username' } });
    }
    const sent = await call(
      request('GET', '/me/username/availability', { query: { username: ' @Camila_Rib ' } }),
    );
    expect(sent).toMatchObject({
      status: 200,
      body: { username: 'camila_rib', status: 'invalid' },
    });
  });

  it('PUT /me/username e PUT /me/photo conferem o corpo antes de abrir a transação', async () => {
    const key = { 'Idempotency-Key': 'chave-0001' };
    const cases: [string, unknown, number, Record<string, unknown>][] = [
      [
        '/me/username',
        { username: 'ab' },
        400,
        { code: 'username_invalid', details: { reason: 'format' } },
      ],
      ['/me/username', { username: 'camila.rib' }, 400, { code: 'username_invalid' }],
      [
        '/me/username',
        'camilarib',
        400,
        { code: 'invalid_request', details: { field: 'username' } },
      ],
      ['/me/username', { username: 7 }, 400, { code: 'invalid_request' }],
      [
        '/me/photo',
        { path: 'fans/uid/avatar.jpg' },
        400,
        { code: 'photo_invalid', details: { reason: 'path' } },
      ],
      ['/me/photo', { path: 'artists/nenho/photo-abcdefgh.jpg' }, 400, { code: 'photo_invalid' }],
      ['/me/photo', {}, 400, { code: 'invalid_request', details: { field: 'path' } }],
    ];
    for (const [path, body, status, expected] of cases) {
      const sent = await call(request('PUT', path, { body, headers: key }));
      expect(sent.status).toBe(status);
      expect(sent.body).toMatchObject(expected);
    }
    // A vaga do envio (27.4) confere o mesmo caminho, antes de abrir a transação.
    for (const [body, expected] of [
      [{ path: 'fans/uid/avatar.jpg' }, { code: 'photo_invalid', details: { reason: 'path' } }],
      [{ path: 'artists/nenho/photo-abcdefgh.jpg' }, { code: 'photo_invalid' }],
      [{}, { code: 'invalid_request', details: { field: 'path' } }],
    ] as const) {
      const sent = await call(request('POST', '/me/photo/upload', { body, headers: key }));
      expect(sent.status).toBe(400);
      expect(sent.body).toMatchObject(expected);
    }
  });

  it('os tetos do perfil novo (seção 28): 429 com a ação name ou profile e o Retry-After', async () => {
    for (const [action, limit] of [
      ['name', 5],
      ['profile', 20],
    ] as const) {
      const sent = await call(
        request('GET', '/teste/bloco9'),
        thrower(new DailyCapError(action, limit, 600)),
      );
      expect(sent.status).toBe(429);
      expect(sent.body).toMatchObject({ code: 'too_many_requests', details: { limit, action } });
      expect(sent.headers['Retry-After']).toBe('600');
    }
  });

  it('PUT /me/profile confere o corpo antes de abrir a transação (sem leitura)', async () => {
    // Com o `noReads`, qualquer leitura (da rota ou do handler antes dela) e o
    // corpo que passasse da conferência, sem transação, dariam 500.
    const key = { 'Idempotency-Key': 'chave-perfil-0001' };
    const cases: [unknown, Record<string, unknown>][] = [
      [undefined, { code: 'invalid_request', details: { field: 'body' } }],
      [{}, { code: 'invalid_request', details: { field: 'body' } }],
      [
        { bio: 'oi', photoURL: 'x' },
        { code: 'invalid_request', details: { field: 'photoURL' } },
      ],
      [
        JSON.parse('{"__proto__": {"bio": "oi"}}'),
        { code: 'invalid_request', details: { field: '__proto__' } },
      ],
      [
        { socials: JSON.parse('{"__proto__": "x"}') },
        { code: 'invalid_request', details: { field: 'socials.__proto__' } },
      ],
      [
        { privateAccount: 'sim' },
        { code: 'invalid_request', details: { field: 'privateAccount' } },
      ],
      [
        { displayName: '   ' },
        { code: 'profile_invalid', details: { field: 'displayName', reason: 'empty' } },
      ],
      [
        { bio: 'a\nb\nc\nd\ne\nf\ng' },
        { code: 'profile_invalid', details: { field: 'bio', reason: 'too_many_lines' } },
      ],
      [
        { city: 'x'.repeat(81) },
        { code: 'profile_invalid', details: { field: 'city', reason: 'too_long' } },
      ],
      [
        { gender: 'outro' },
        { code: 'profile_invalid', details: { field: 'gender', reason: 'unknown' } },
      ],
      [
        { socials: { instagram: 'https://golpe.example/camila' } },
        { code: 'profile_invalid', details: { field: 'socials.instagram', reason: 'host' } },
      ],
      [
        { username: 'ca', bio: 'oi' },
        { code: 'username_invalid', details: { reason: 'format' } },
      ],
    ];
    for (const [body, expected] of cases) {
      const sent = await call(
        request('PUT', '/me/profile', { body, headers: key }),
        API_ROUTES,
        noReads,
      );
      expect(sent.status, JSON.stringify(body)).toBe(400);
      expect(sent.body).toMatchObject(expected);
    }
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('GET /fans/:fanId com o id fora do formato: 404 fan_not_found, sem ler nada', async () => {
    const handler = createApiHandler({
      db: noReads,
      auth,
      now: () => NOW,
      random: () => 0,
      config: staticConfigSource(),
    });
    for (const fanId of ['fa-rank-01', 'a'.repeat(129), 'uid%20com%20espaco']) {
      const { res, sent } = response();
      await handler(request('GET', `/fans/${fanId}`), res);
      expect(sent.status, fanId).toBe(404);
      expect(sent.body).toEqual({ code: 'fan_not_found', message: 'Fã não encontrado.' });
    }
    // A barra codificada é 400, como em toda rota.
    const { res, sent } = response();
    await handler(request('GET', '/fans/a%2Fb'), res);
    expect(sent.status).toBe(400);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('as que gravam exigem a Idempotency-Key; o perfil público só lê', async () => {
    for (const [method, path, body] of [
      ['PUT', '/me/profile', { bio: 'Feira de Santana.' }],
      ['PUT', '/me/username', { username: 'camilaribeiro' }],
      ['PUT', '/me/photo', { path: 'fans/uidCamila/photo-abcdefgh.jpg' }],
      ['POST', '/me/photo/upload', { path: 'fans/uidCamila/photo-abcdefgh.jpg' }],
      ['DELETE', '/me/photo', undefined],
    ] as const) {
      const sent = await call(request(method, path, { body }));
      expect(sent.status).toBe(400);
      expect(sent.body).toMatchObject({ code: 'idempotency_key_required' });
    }
    // O perfil público não pede a chave: chega à leitura (aqui, o perfil que não existe).
    const read = await call(request('GET', '/fans/uidThalita'));
    expect(read).toMatchObject({ status: 404, body: { code: 'fan_not_found' } });
  });

  it('sem files nas dependências, só as rotas da foto falham com 500', async () => {
    // Firestore falso com transação: o perfil existe, sem foto, e nada mais.
    const profileOnly = {
      collection: (name: string) => ({
        doc: (id: string) => ({
          path: `${name}/${id}`,
          id,
          collection: (sub: string) => ({
            doc: (other: string) => ({ path: `${name}/${id}/${sub}/${other}` }),
          }),
          get: async () => ({ data: () => undefined }),
        }),
      }),
      runTransaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
        fn({
          getAll: async (...refs: { path: string }[]) =>
            refs.map((ref) => {
              const exists = ref.path === 'users/uidCamila';
              return {
                exists,
                data: () => (exists ? { displayName: 'Camila' } : undefined),
                get: (field: string) => (exists && field === 'displayName' ? 'Camila' : undefined),
              };
            }),
          get: async () => ({ exists: false, data: () => undefined, get: () => undefined }),
          create: vi.fn(),
          set: vi.fn(),
          update: vi.fn(),
          delete: vi.fn(),
        }),
    } as unknown as Firestore;
    const camila = { verifyIdToken: vi.fn(async () => ({ uid: 'uidCamila' }) as never) };
    const handler = createApiHandler({
      db: profileOnly,
      auth: camila,
      now: () => NOW,
      random: () => 0,
      config: staticConfigSource(),
    });
    const send = async (method: string, path: string, body?: unknown) => {
      const { res, sent } = response();
      await handler(
        request(method, path, { body, headers: { 'Idempotency-Key': `chave-${method}-0001` } }),
        res,
      );
      return sent;
    };
    // O caminho é de outro uid: recusa antes de olhar o Storage.
    const other = await send('PUT', '/me/photo', { path: 'fans/uidOutro/photo-abcdefgh.jpg' });
    expect(other.status).toBe(400);
    expect(other.body).toMatchObject({ code: 'photo_invalid', details: { reason: 'path' } });
    expect(logger.error).not.toHaveBeenCalled();
    // O da pasta dela chega ao Storage, que falta: 500, com o log.
    const own = await send('PUT', '/me/photo', { path: 'fans/uidCamila/photo-abcdefgh.jpg' });
    expect(own.status).toBe(500);
    expect(logger.error).toHaveBeenCalledOnce();
    // Sem foto, remover responde sem tocar no Storage; as leituras seguem.
    expect(await send('DELETE', '/me/photo')).toMatchObject({
      status: 200,
      body: { photoURL: null },
    });
    expect((await send('GET', '/me/wallet')).status).toBe(200);
  });
});

describe('loja e resgate (bloco 10)', () => {
  const thrower = (error: unknown): ApiRoute[] => [
    {
      method: 'GET',
      pattern: '/teste/bloco10',
      writes: false,
      handle: async () => {
        throw error;
      },
    },
  ];

  const cases: [RewardError, number, Record<string, unknown>][] = [
    [
      new RewardError('reward_not_found'),
      404,
      { code: 'reward_not_found', message: 'Recompensa não encontrada.' },
    ],
    ...(['closed', 'stock', 'event'] as const).map(
      (reason): [RewardError, number, Record<string, unknown>] => [
        new RewardError('sold_out', { reason }),
        409,
        { code: 'sold_out', message: 'Recompensa esgotada.', details: { reason } },
      ],
    ),
    [
      new RewardError('redeem_limit_reached', { limit: 1 }),
      409,
      {
        code: 'redeem_limit_reached',
        message: 'Você chegou ao limite de resgates desta recompensa.',
        details: { limit: 1 },
      },
    ],
    [
      new RewardError('reward_changed', { cost: 7_000 }),
      409,
      {
        code: 'reward_changed',
        message: 'O custo desta recompensa mudou. Confira antes de resgatar.',
        details: { cost: 7_000 },
      },
    ],
  ];

  it.each(cases)('%s vira o código combinado', async (error, status, body) => {
    const sent = await call(request('GET', '/teste/bloco10'), thrower(error));
    expect(sent.status).toBe(status);
    expect(sent.body).toEqual(body);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('teto dos resgates: 429 com a ação redeem e o Retry-After', async () => {
    const sent = await call(
      request('GET', '/teste/bloco10'),
      thrower(new DailyCapError('redeem', 10, 3600)),
    );
    expect(sent.status).toBe(429);
    expect(sent.body).toEqual({
      code: 'too_many_requests',
      message: 'Tentativas demais por hoje. Tente amanhã.',
      details: { limit: 10, action: 'redeem' },
    });
    expect(sent.headers['Retry-After']).toBe('3600');
  });

  it('corpo sem expectedCost, ou fora do formato: 400 com o campo, antes de abrir a transação', async () => {
    for (const body of [undefined, {}, { expectedCost: 0 }, { expectedCost: '6000' }, [6_000]]) {
      const sent = await call(
        request('POST', '/rewards/camisa/redeem', {
          headers: { 'Idempotency-Key': 'chave-resgate-1' },
          body,
        }),
      );
      expect(sent.status).toBe(400);
      expect(sent.body).toMatchObject({
        code: 'invalid_request',
        details: { field: 'expectedCost' },
      });
    }
  });

  it('WhatsApp fora do formato (seção 35): 400 com o campo, antes de abrir a transação', async () => {
    for (const whatsapp of [null, '', '(75) 3221-4567', '(20) 99123-4567', 75991234567, ['x']]) {
      const sent = await call(
        request('POST', '/rewards/camisa/redeem', {
          headers: { 'Idempotency-Key': 'chave-resgate-1' },
          body: { expectedCost: 15_000, whatsapp },
        }),
      );
      expect(sent.status).toBe(400);
      expect(sent.body).toMatchObject({
        code: 'invalid_request',
        details: { field: 'whatsapp' },
      });
    }
  });

  it('GET /me/contact (seção 35): o número guardado, conferido de novo, sem chave', async () => {
    const contactDb = (data: Record<string, unknown> | undefined) =>
      ({
        collection: (name: string) => ({
          doc: (uid: string) => ({
            collection: (sub: string) => ({
              doc: (id: string) => ({
                get: async () => {
                  expect([name, uid, sub, id]).toEqual(['users', 'uid-camila', 'contact', 'main']);
                  return { data: () => data };
                },
              }),
            }),
          }),
        }),
      }) as unknown as Firestore;
    const saved = await call(
      request('GET', '/me/contact'),
      API_ROUTES,
      contactDb({ whatsapp: '+5575991234567', source: 'store' }),
    );
    expect(saved.status).toBe(200);
    expect(saved.body).toEqual({ whatsapp: '+5575991234567' });
    for (const data of [undefined, { whatsapp: null }, { whatsapp: '(75) 99123-4567' }]) {
      const sent = await call(request('GET', '/me/contact'), API_ROUTES, contactDb(data));
      expect(sent.body).toEqual({ whatsapp: null });
    }
  });

  it('PUT /me/contact (seção 35): o corpo fora do formato é 400 com o campo, antes da transação; sem chave, 400', async () => {
    for (const body of [
      undefined,
      {},
      { whatsapp: '' },
      { whatsapp: '(75) 3221-4567' },
      { whatsapp: 75991234567 },
      [{ whatsapp: '+5575991234567' }],
    ]) {
      const sent = await call(
        request('PUT', '/me/contact', { headers: { 'Idempotency-Key': 'chave-contato-1' }, body }),
      );
      expect(sent.status).toBe(400);
      expect(sent.body).toMatchObject({ code: 'invalid_request', details: { field: 'whatsapp' } });
    }
    const keyless = await call(request('PUT', '/me/contact', { body: { whatsapp: null } }));
    expect(keyless.body).toMatchObject({ code: 'idempotency_key_required' });
  });

  it('id fora do formato: 404 reward_not_found, sem ler nada', async () => {
    for (const path of ['/rewards/__x__/redeem', '/rewards/meet.netto/redeem']) {
      const sent = await call(
        request('POST', path, {
          headers: { 'Idempotency-Key': 'chave-resgate-1' },
          body: { expectedCost: 10_000 },
        }),
      );
      expect(sent.status).toBe(404);
      expect(sent.body).toEqual({
        code: 'reward_not_found',
        message: 'Recompensa não encontrada.',
      });
    }
  });

  it('o resgate exige a Idempotency-Key; a loja só lê', async () => {
    const redeem = await call(
      request('POST', '/rewards/camisa/redeem', { body: { expectedCost: 15_000 } }),
    );
    expect(redeem.status).toBe(400);
    expect(redeem.body).toMatchObject({ code: 'idempotency_key_required' });
    const wrong = await call(request('GET', '/rewards/camisa/redeem'));
    expect(wrong.status).toBe(405);
    expect(wrong.headers.Allow).toBe('POST');
  });
});

describe('proteção contra abuso (27.3 e 27.5)', () => {
  async function callWith(req: ApiRequest, extra: Partial<ApiDeps>) {
    const handler = createApiHandler({
      db: emptyDb,
      auth,
      now: () => NOW,
      random: () => 0,
      config: staticConfigSource(),
      ...extra,
    });
    const { res, sent } = response();
    await handler(req, res);
    return sent;
  }

  it('sem ficha: 429 rate_limited com o Retry-After, sem rodar a rota; outro fã segue', async () => {
    const rateLimiter = createRateLimiter({ burst: 2, perSecond: 1 });
    for (let i = 0; i < 2; i += 1) {
      expect((await callWith(request('GET', '/me/wallet'), { rateLimiter })).status).toBe(200);
    }
    const sent = await callWith(request('GET', '/me/wallet'), { rateLimiter });
    expect(sent.status).toBe(429);
    expect(sent.headers['Retry-After']).toBe('1');
    expect(sent.body).toEqual({
      code: 'rate_limited',
      message: 'Muitos pedidos seguidos. Espere alguns segundos e tente de novo.',
    });
    const other = await callWith(
      request('GET', '/me/wallet', { headers: { Authorization: 'Bearer token-sem-email' } }),
      { rateLimiter },
    );
    expect(other.status).toBe(200);
  });

  it('o ritmo conta depois do login: o pedido sem token é 401 e não gasta ficha', async () => {
    const rateLimiter = { take: vi.fn(() => null) };
    const sent = await callWith(request('GET', '/me/wallet', { headers: { Authorization: '' } }), {
      rateLimiter,
    });
    expect(sent.status).toBe(401);
    expect(rateLimiter.take).not.toHaveBeenCalled();
  });

  it('App Check desligado não lê o cabeçalho', async () => {
    const verify = vi.fn();
    const sent = await callWith(request('GET', '/me/wallet'), {
      appCheck: { mode: 'off', verify },
    });
    expect(sent.status).toBe(200);
    expect(verify).not.toHaveBeenCalled();
  });

  it('App Check em monitor: sem token, segue com o aviso no log', async () => {
    const verify = vi.fn();
    const sent = await callWith(request('GET', '/me/wallet'), {
      appCheck: { mode: 'monitor', verify },
    });
    expect(sent.status).toBe(200);
    // A build de antes da 0.1.2 chega sem a versão e o sistema (seção 42).
    expect(logger.warn).toHaveBeenCalledWith('api: pedido sem App Check válido', {
      problem: 'missing',
      route: 'GET /me/wallet',
      version: null,
      platform: null,
    });
  });

  it('App Check em monitor: o aviso leva a versão e o sistema que o app manda (seção 42)', async () => {
    const verify = vi.fn(async () => {
      throw new Error('invalid');
    });
    const sent = await callWith(
      request('GET', '/me/wallet', {
        headers: {
          'X-Firebase-AppCheck': 'vencido',
          'X-App-Version': '0.1.2',
          'X-App-Platform': 'android',
        },
      }),
      { appCheck: { mode: 'monitor', verify } },
    );
    expect(sent.status).toBe(200);
    expect(logger.warn).toHaveBeenCalledWith('api: pedido sem App Check válido', {
      problem: 'invalid',
      route: 'GET /me/wallet',
      version: '0.1.2',
      platform: 'android',
    });
  });

  it('App Check exigido: sem token ou com token inválido, 403 app_check_failed; válido, segue', async () => {
    const verify = vi.fn(async (token: string) => {
      if (token !== 'token-do-aparelho') throw new Error('invalid');
    });
    const appCheck = { mode: 'enforce' as const, verify };
    const missing = await callWith(request('GET', '/me/wallet'), { appCheck });
    expect(missing.status).toBe(403);
    expect(missing.body).toMatchObject({
      code: 'app_check_failed',
      details: { reason: 'missing' },
    });
    const invalid = await callWith(
      request('GET', '/me/wallet', { headers: { 'X-Firebase-AppCheck': 'outro' } }),
      { appCheck },
    );
    expect(invalid.body).toMatchObject({
      code: 'app_check_failed',
      details: { reason: 'invalid' },
    });
    const valid = await callWith(
      request('GET', '/me/wallet', { headers: { 'X-Firebase-AppCheck': 'token-do-aparelho' } }),
      { appCheck },
    );
    expect(valid.status).toBe(200);
  });

  it('o App Check da função publicada está em monitor desde a 0.1.2 nas lojas', () => {
    expect(APP_CHECK_MODE).toBe('monitor');
  });
});

describe('suspensão do fã (bloco 11)', () => {
  it('as rotas que gravam e aceitam o suspenso são só as de desfazer e de segurança', () => {
    const allowed = API_ROUTES.filter((route) => route.writes && route.allowSuspended).map(
      (route) => `${route.method} ${route.pattern}`,
    );
    expect(allowed.sort()).toEqual(
      [
        'DELETE /me/centrals/:artistId',
        'DELETE /posts/:postId/like',
        'DELETE /events/:eventId/rsvp',
        'DELETE /me/photo',
        'PUT /me/blocks/:fanId',
        'DELETE /me/blocks/:fanId',
        // O fã-clube (seção 34): desistir da candidatura, retirar a publicação e
        // deixar de seguir são de desfazer.
        'DELETE /me/fan-club/application',
        'DELETE /me/fan-club/posts/:postId',
        'DELETE /me/fan-club-follows/:clubId',
        // A Fase 2 do fã-clube (seção 37, 37.8): tirar a reação é de desfazer.
        'DELETE /fan-club-posts/:postId/reaction',
        // O Suporte (seção 38, decisão 6): a exceção que cria, o caminho do
        // suspenso até a equipe.
        'POST /me/support',
        // A cópia dos dados pelo próprio fã (32.20): o direito do titular
        // (LGPD) vale também para o suspenso.
        'POST /me/data-export',
      ].sort(),
    );
    // Toda rota que lê ignora a trava (ela mora no runIdempotent).
    expect(API_ROUTES.filter((route) => !route.writes && 'allowSuspended' in route)).toEqual([]);
    // O perfil novo (seção 28, decisão 11): o suspenso não edita nada.
    const edit = API_ROUTES.find(
      (route) => route.method === 'PUT' && route.pattern === '/me/profile',
    );
    expect(edit).toMatchObject({ writes: true });
    expect(edit && 'allowSuspended' in edit).toBe(false);
  });

  it('o código do suspenso sem código novo: 403 account_suspended no formato combinado', async () => {
    const routes: ApiRoute[] = [
      {
        method: 'GET',
        pattern: '/teste/suspenso',
        writes: false,
        handle: async () => {
          throw new InviteError('account_suspended');
        },
      },
    ];
    const sent = await call(request('GET', '/teste/suspenso'), routes);
    expect(sent.status).toBe(403);
    expect(sent.body).toEqual({
      code: 'account_suspended',
      message: 'Sua conta está suspensa. Fale com a equipe do ImagineUP.',
    });
    expect(logger.error).not.toHaveBeenCalled();
  });
});

describe('filtro do que o fã publica (seção 30)', () => {
  const commentKey = { 'Idempotency-Key': 'chave-filtro-comentario-1' };
  const profileKey = { 'Idempotency-Key': 'chave-filtro-perfil-0001' };

  /** A última linha `api` do log. */
  const lastLine = () => vi.mocked(logger.info).mock.calls.at(-1)?.[1] as Record<string, unknown>;

  it('o comentário barrado: 400 comment_invalid com not_allowed, sem ler nada nem abrir transação', async () => {
    // Com o `noReads` (sem `runTransaction`), qualquer leitura ou transação daria 500.
    for (const text of ['Que pepino, Netto', 'Abacaxi!', 'chuchu azedo']) {
      const sent = await call(
        request('POST', '/posts/p-clipe/comments', { body: { text }, headers: commentKey }),
        API_ROUTES,
        noReads,
      );
      expect(sent.status, text).toBe(400);
      expect(sent.body).toEqual({
        code: 'comment_invalid',
        message:
          'Comentário vazio, longo demais, com caracteres invisíveis ou fora dos Termos de uso do ImagineUP.',
        details: { reason: 'not_allowed' },
      });
    }
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('também para o suspenso: a recusa vem antes do runIdempotent, que é quem dá o 403', async () => {
    // A transação recusa como o runIdempotent recusa o perfil suspenso.
    const runTransaction = vi.fn(async () => {
      throw apiError('account_suspended');
    });
    const suspended = {
      collection: () => ({ doc: () => ({}) }),
      runTransaction,
    } as unknown as Firestore;
    const send = (text: string) =>
      call(
        request('POST', '/posts/p-clipe/comments', { body: { text }, headers: commentKey }),
        API_ROUTES,
        suspended,
      );

    const barred = await send('Que pepino');
    expect(barred.status).toBe(400);
    expect(barred.body).toMatchObject({
      code: 'comment_invalid',
      details: { reason: 'not_allowed' },
    });
    expect(runTransaction).not.toHaveBeenCalled();

    const clean = await send('Que show');
    expect(clean.status).toBe(403);
    expect(clean.body).toMatchObject({ code: 'account_suspended' });
    expect(runTransaction).toHaveBeenCalledOnce();
  });

  it('o perfil barrado: 400 profile_invalid com o campo, sem ler nada nem abrir transação', async () => {
    for (const [body, field] of [
      [{ displayName: 'Abacaxi' }, 'displayName'],
      [{ bio: 'Fã do Netto. Que pepino.' }, 'bio'],
      [{ city: 'Altoberinjela' }, 'city'],
      [{ socials: { instagram: 'camila.pepino' } }, 'socials.instagram'],
      [{ socials: { x: 'pepino' } }, 'socials.x'],
    ] as const) {
      const sent = await call(
        request('PUT', '/me/profile', { body, headers: profileKey }),
        API_ROUTES,
        noReads,
      );
      expect(sent.status, field).toBe(400);
      expect(sent.body).toEqual({
        code: 'profile_invalid',
        message: 'Perfil fora do formato. Confira os campos.',
        details: { field, reason: 'not_allowed' },
      });
    }
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('a linha do log da recusa ganha o code e o reason, nunca o texto nem o field', async () => {
    await call(
      request('POST', '/posts/p-clipe/comments', {
        body: { text: 'Que pepino, Netto' },
        headers: commentKey,
      }),
      API_ROUTES,
      noReads,
    );
    expect(lastLine()).toEqual({
      method: 'POST',
      route: 'POST /posts/:postId/comments',
      status: 400,
      ms: expect.any(Number),
      uid: 'uid-camila',
      replayed: false,
      code: 'comment_invalid',
      reason: 'not_allowed',
    });

    await call(
      request('PUT', '/me/profile', { body: { bio: 'Que pepino' }, headers: profileKey }),
      API_ROUTES,
      noReads,
    );
    expect(lastLine()).toEqual({
      method: 'PUT',
      route: 'PUT /me/profile',
      status: 400,
      ms: expect.any(Number),
      uid: 'uid-camila',
      replayed: false,
      code: 'profile_invalid',
      reason: 'not_allowed',
    });
    const logged = JSON.stringify(vi.mocked(logger.info).mock.calls);
    expect(logged).not.toContain('pepino');
    expect(logged).not.toContain('"field"');
    expect(logged).not.toContain('bio');
  });

  it('o reason só entra no formato fechado; o field e os outros detalhes nunca entram', async () => {
    const thrower = (error: unknown): ApiRoute[] => [
      {
        method: 'GET',
        pattern: '/teste/log',
        writes: false,
        handle: async () => {
          throw error;
        },
      },
    ];
    for (const [error, expected] of [
      [apiError('invalid_request', { field: 'qualquer.chave' }), { code: 'invalid_request' }],
      [
        apiError('invalid_request', { reason: 'own_profile' }),
        { code: 'invalid_request', reason: 'own_profile' },
      ],
      [apiError('invalid_request', { reason: 'Texto do fã' }), { code: 'invalid_request' }],
      [apiError('invalid_request', { reason: 'a'.repeat(41) }), { code: 'invalid_request' }],
      [apiError('invalid_request', { reason: 'not-allowed' }), { code: 'invalid_request' }],
      [apiError('invalid_request', { reason: 42 }), { code: 'invalid_request' }],
      [
        new PostError('comment_invalid', { reason: 'not_allowed' }),
        { code: 'comment_invalid', reason: 'not_allowed' },
      ],
      [new DailyCapError('comment', 100, 600), { code: 'too_many_requests' }],
      [new Error('quebrou'), { code: 'internal' }],
    ] as const) {
      await call(request('GET', '/teste/log'), thrower(error));
      expect(lastLine(), JSON.stringify(expected)).toEqual({
        method: 'GET',
        route: 'GET /teste/log',
        status: expect.any(Number),
        ms: expect.any(Number),
        uid: 'uid-camila',
        replayed: false,
        ...expected,
      });
    }
    // A rota que não existe também leva o código.
    await call(request('GET', '/nao/existe'));
    expect(lastLine()).toMatchObject({ route: 'unmatched', status: 404, code: 'not_found' });
    expect(lastLine()).not.toHaveProperty('reason');
  });

  it('a linha de sucesso, quando sai na amostra, não muda: só method, route, status, ms, uid e replayed', async () => {
    const sampled = { sampleApiLine: () => true };
    expect((await call(request('GET', '/me/wallet'), API_ROUTES, emptyDb, sampled)).status).toBe(
      200,
    );
    expect(Object.keys(lastLine()).sort()).toEqual(
      ['method', 'ms', 'replayed', 'route', 'status', 'uid'].sort(),
    );
  });
});

describe('registro de acesso: a linha `acesso` (31.6)', () => {
  /** O cabeçalho forjado: o cliente escreve o primeiro item, o Google acrescenta o último. */
  const forged = { 'X-Forwarded-For': '203.0.113.7, 198.51.100.4' };
  /** O `req.ip` do Express que confia no proxy: o primeiro item, o forjado. */
  const forgedIp = '203.0.113.7';

  const messages = () => vi.mocked(logger.info).mock.calls.map(([message]) => message);
  const accessLines = () =>
    vi.mocked(logger.info).mock.calls.filter(([message]) => message === 'acesso');

  it('o 401 sem token: o último item do cabeçalho e o uid null', async () => {
    const sent = await call(
      request('GET', '/me/wallet', {
        headers: { ...forged, Authorization: '' },
        ip: forgedIp,
      }),
    );
    expect(sent.status).toBe(401);
    expect(accessLines()).toEqual([['acesso', { ip: '198.51.100.4', uid: null }]]);
  });

  it('o token inválido também sai com o uid null', async () => {
    const sent = await call(
      request('GET', '/me/wallet', {
        headers: { ...forged, Authorization: 'Bearer token-falso' },
        ip: forgedIp,
      }),
    );
    expect(sent.status).toBe(401);
    expect(accessLines()).toEqual([['acesso', { ip: '198.51.100.4', uid: null }]]);
  });

  it('com login, o uid de quem chamou; só as chaves ip e uid, sem rota nem status', async () => {
    const sent = await call(request('GET', '/me/wallet', { headers: forged, ip: forgedIp }));
    expect(sent.status).toBe(200);
    expect(accessLines()).toEqual([['acesso', { ip: '198.51.100.4', uid: 'uid-camila' }]]);
    expect(Object.keys(accessLines()[0][1] as object)).toEqual(['ip', 'uid']);
  });

  it('o 404 e o 500 também escrevem a linha; o 404 vem antes do token, com o uid null', async () => {
    // O pedido leva o token da Camila, mas a rota é conferida antes dele (31.6).
    expect((await call(request('GET', '/me/carteira', { headers: forged }))).status).toBe(404);
    const broken: ApiRoute[] = [
      {
        method: 'GET',
        pattern: '/teste/acesso',
        writes: false,
        handle: async () => {
          throw new Error('quebrou');
        },
      },
    ];
    expect((await call(request('GET', '/teste/acesso', { headers: forged }), broken)).status).toBe(
      500,
    );
    expect(accessLines()).toEqual([
      ['acesso', { ip: '198.51.100.4', uid: null }],
      ['acesso', { ip: '198.51.100.4', uid: 'uid-camila' }],
    ]);
  });

  it('sem o cabeçalho, o req.ip; com o último item fora do formato, null, nunca o texto', async () => {
    await call(request('GET', '/me/wallet', { ip: '198.51.100.9' }));
    await call(
      request('GET', '/me/wallet', {
        headers: { 'X-Forwarded-For': '198.51.100.4, {"uid":"outro"}' },
        ip: '198.51.100.4',
      }),
    );
    expect(accessLines()).toEqual([
      ['acesso', { ip: '198.51.100.9', uid: 'uid-camila' }],
      ['acesso', { ip: null, uid: 'uid-camila' }],
    ]);
    expect(JSON.stringify(vi.mocked(logger.info).mock.calls)).not.toContain('outro');
  });

  it('a `acesso` vem logo antes da `api`, que continua a última do pedido quando sai', async () => {
    const sampled = { sampleApiLine: () => true };
    await call(request('GET', '/me/wallet', { headers: forged }), API_ROUTES, emptyDb, sampled);
    await call(request('GET', '/nao/existe', { headers: forged }));
    // Fora da amostra, o pedido comum só deixa a `acesso`; o 404 deixa as duas.
    await call(request('GET', '/me/wallet', { headers: forged }));
    expect(messages()).toEqual(['acesso', 'api', 'acesso', 'api', 'acesso']);
  });
});

describe('a linha `api`: só no erro, no lento, na repetição e na amostra (31.15)', () => {
  const messages = () => vi.mocked(logger.info).mock.calls.map(([message]) => message);
  const apiLines = () =>
    vi
      .mocked(logger.info)
      .mock.calls.filter(([message]) => message === 'api')
      .map(([, fields]) => fields);

  /** O relógio do handler (o `Date.now`), que a rota abaixo adianta. */
  let clock = NOW;
  /** Uma rota que só lê e leva o tempo dado no handler. */
  const timed = (ms: number): ApiRoute[] => [
    {
      method: 'GET',
      pattern: '/teste/tempo',
      writes: false,
      handle: async () => {
        clock += ms;
        return { ok: true };
      },
    },
  ];

  it('o limite e a amostra: 1 s e 1 em cada 100', () => {
    expect(SLOW_REQUEST_MS).toBe(1000);
    expect(API_LINE_SAMPLE_RATE).toBe(0.01);
  });

  it('o pedido comum sorteia: fora da amostra, só a `acesso`; na amostra, a `api` de sempre', async () => {
    const outside = vi.fn(() => false);
    await call(request('GET', '/me/wallet'), API_ROUTES, emptyDb, { sampleApiLine: outside });
    expect(messages()).toEqual(['acesso']);
    expect(outside).toHaveBeenCalledTimes(1);

    await call(request('GET', '/me/wallet'), API_ROUTES, emptyDb, { sampleApiLine: () => true });
    expect(apiLines()).toEqual([
      {
        method: 'GET',
        route: 'GET /me/wallet',
        status: 200,
        ms: expect.any(Number),
        uid: 'uid-camila',
        replayed: false,
      },
    ]);
  });

  it('a recusa e o erro sempre escrevem, sem sortear: o 401, o 404 e o 500', async () => {
    const sample = vi.fn(() => false);
    const extra = { sampleApiLine: sample };
    const broken: ApiRoute[] = [
      {
        method: 'GET',
        pattern: '/teste/erro',
        writes: false,
        handle: async () => {
          throw new Error('quebrou');
        },
      },
    ];
    const noToken = request('GET', '/me/wallet', { headers: { Authorization: '' } });
    expect((await call(noToken, API_ROUTES, emptyDb, extra)).status).toBe(401);
    expect((await call(request('GET', '/nao/existe'), API_ROUTES, emptyDb, extra)).status).toBe(
      404,
    );
    expect((await call(request('GET', '/teste/erro'), broken, emptyDb, extra)).status).toBe(500);
    expect(apiLines()).toEqual([
      expect.objectContaining({ route: 'GET /me/wallet', status: 401, code: 'unauthenticated' }),
      expect.objectContaining({ route: 'unmatched', status: 404, code: 'not_found' }),
      expect.objectContaining({ route: 'GET /teste/erro', status: 500, code: 'internal' }),
    ]);
    expect(sample).not.toHaveBeenCalled();
  });

  it('o pedido lento escreve a partir de 1 s, sem sortear; o de 999 ms sorteia', async () => {
    const now = vi.spyOn(Date, 'now').mockImplementation(() => clock);
    try {
      const sample = vi.fn(() => false);
      const extra = { sampleApiLine: sample };
      await call(request('GET', '/teste/tempo'), timed(SLOW_REQUEST_MS - 1), emptyDb, extra);
      expect(apiLines()).toEqual([]);
      expect(sample).toHaveBeenCalledTimes(1);

      sample.mockClear();
      await call(request('GET', '/teste/tempo'), timed(SLOW_REQUEST_MS), emptyDb, extra);
      expect(apiLines()).toEqual([
        {
          method: 'GET',
          route: 'GET /teste/tempo',
          status: 200,
          ms: SLOW_REQUEST_MS,
          uid: 'uid-camila',
          replayed: false,
        },
      ]);
      expect(sample).not.toHaveBeenCalled();
    } finally {
      now.mockRestore();
    }
  });

  // A repetição pela chave de idempotência escreve sem sortear: o teste da
  // repetição do check-in (seção 40) roda com o sorteio desligado.

  it('o sorteio padrão: Math.random abaixo de 0,01 escreve; de 0,01 para cima, não', async () => {
    const random = vi.spyOn(Math, 'random');
    try {
      const handler = createApiHandler({
        db: emptyDb,
        auth,
        now: () => NOW,
        random: () => 0,
        config: staticConfigSource(),
      });
      random.mockReturnValue(0.0099);
      await handler(request('GET', '/me/wallet'), response().res);
      random.mockReturnValue(0.01);
      await handler(request('GET', '/me/wallet'), response().res);
      expect(messages()).toEqual(['acesso', 'api', 'acesso']);
    } finally {
      random.mockRestore();
    }
  });
});

describe('rota de saúde: o GET /health (32.2)', () => {
  /** Um Firestore que lança em qualquer uso: a rota que responde com ele não tocou nele. */
  const untouchable = new Proxy(
    {},
    {
      get() {
        throw new Error('usou o Firestore');
      },
    },
  ) as Firestore;

  it('200 com {"ok":true} e no-store, antes do Auth, do Firestore, do App Check, do ritmo e das linhas', async () => {
    const verifyIdToken = vi.fn();
    const verify = vi.fn();
    // Um limitador sem ficha nenhuma: qualquer pedido que passasse por ele seria 429.
    const rateLimiter = { take: vi.fn(() => 60) };
    const handler = createApiHandler({
      db: untouchable,
      auth: { verifyIdToken },
      now: () => NOW,
      appCheck: { mode: 'enforce', verify },
      rateLimiter,
    });
    // Sem login, com o cabeçalho de IP e um corpo acima do teto: nada disso é lido.
    const req = request('GET', '/health', {
      headers: { Authorization: '', 'X-Forwarded-For': '203.0.113.7, 198.51.100.4' },
      rawBody: Buffer.alloc(16 * 1024 + 1),
    });
    const get = vi.fn(req.get);
    req.get = get;
    const { res, sent } = response();
    await handler(req, res);

    expect(sent).toEqual({
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      body: { ok: true },
    });
    // O texto exato é contrato do teste de disponibilidade (o --matcher-content de 32.7).
    expect(JSON.stringify(sent.body)).toBe('{"ok":true}');
    expect(JSON.stringify(HEALTH_BODY)).toBe('{"ok":true}');
    expect(Object.isFrozen(HEALTH_BODY)).toBe(true);
    expect(get).not.toHaveBeenCalled();
    expect(verifyIdToken).not.toHaveBeenCalled();
    expect(verify).not.toHaveBeenCalled();
    expect(rateLimiter.take).not.toHaveBeenCalled();
    // Nem a linha `acesso` nem a `api` (decisão 18 de 32.1), e nenhum aviso.
    expect(logger.info).not.toHaveBeenCalled();
    expect(logger.warn).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('só o GET com o caminho exato: o POST, o HEAD, o /health/ e o /health/x dão 404 not_found, com a linha `acesso`', async () => {
    const forged = { 'X-Forwarded-For': '203.0.113.7, 198.51.100.4' };
    const cases: [string, string][] = [
      ['POST', '/health'],
      ['HEAD', '/health'],
      ['GET', '/health/'],
      ['GET', '/health/x'],
    ];
    for (const [method, path] of cases) {
      vi.mocked(logger.info).mockClear();
      const sent = await call(request(method, path, { headers: forged }));
      expect(sent.status).toBe(404);
      expect(sent.body).toEqual({ code: 'not_found', message: 'Não encontrado.' });
      expect(vi.mocked(logger.info).mock.calls).toEqual([
        ['acesso', { ip: '198.51.100.4', uid: null }],
        [
          'api',
          {
            method,
            route: 'unmatched',
            status: 404,
            ms: expect.any(Number),
            uid: null,
            replayed: false,
            code: 'not_found',
          },
        ],
      ]);
    }
  });

  it('fica fora da API_ROUTES: nenhuma rota da tabela tem o caminho /health', () => {
    expect(API_ROUTES.filter((route) => route.pattern.startsWith('/health'))).toEqual([]);
  });
});

describe('a versão mínima do app: o GET /app/version (seção 43)', () => {
  const untouchable = new Proxy(
    {},
    {
      get() {
        throw new Error('usou o Firestore');
      },
    },
  ) as Firestore;

  it('200 com a versão de cada sistema e no-store, sem login, com o App Check exigido, sem o ritmo e sem as linhas', async () => {
    const verifyIdToken = vi.fn();
    const verify = vi.fn();
    // Um limitador sem ficha nenhuma: qualquer pedido que passasse por ele seria 429.
    const rateLimiter = { take: vi.fn(() => 60) };
    const minimumVersion = vi.fn(async () => ({ android: '0.1.2', ios: null }));
    const handler = createApiHandler({
      db: untouchable,
      auth: { verifyIdToken },
      now: () => NOW,
      appCheck: { mode: 'enforce', verify },
      rateLimiter,
      minimumVersion,
    });
    const { res, sent } = response();
    await handler(request('GET', '/app/version', { headers: { Authorization: '' } }), res);

    expect(sent).toEqual({
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      body: { minimumVersion: { android: '0.1.2', ios: null } },
    });
    expect(verifyIdToken).not.toHaveBeenCalled();
    expect(verify).not.toHaveBeenCalled();
    expect(rateLimiter.take).not.toHaveBeenCalled();
    // Nem a linha `acesso` nem a `api`: o app pergunta a cada abertura.
    expect(logger.info).not.toHaveBeenCalled();
    expect(logger.warn).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('sem a fonte trocada, lê o config/app do Firestore', async () => {
    const get = vi.fn(async () => ({ data: () => ({ minimumVersion: { ios: '0.1.2' } }) }));
    const doc = vi.fn(() => ({ get }));
    const handler = createApiHandler({
      db: { doc } as unknown as Firestore,
      auth: { verifyIdToken: vi.fn() },
      now: () => NOW,
    });
    const { res, sent } = response();
    await handler(request('GET', '/app/version'), res);

    expect(doc).toHaveBeenCalledWith('config/app');
    expect(sent.body).toEqual({ minimumVersion: { android: null, ios: '0.1.2' } });
  });

  it('a leitura que falha é 503 unavailable, com o Retry-After e o aviso no log', async () => {
    const handler = createApiHandler({
      db: untouchable,
      auth: { verifyIdToken: vi.fn() },
      now: () => NOW,
      minimumVersion: vi.fn(async () => {
        throw new Error('deadline-exceeded');
      }),
    });
    const { res, sent } = response();
    await handler(request('GET', '/app/version'), res);

    expect(sent.status).toBe(503);
    expect(sent.headers['Retry-After']).toBe('30');
    expect(sent.body).toMatchObject({ code: 'unavailable' });
    expect(logger.warn).toHaveBeenCalledWith('api: versão mínima do app indisponível', {
      error: 'Error: deadline-exceeded',
    });
  });

  it('só o GET com o caminho exato: o POST e os caminhos parecidos dão 404 not_found', async () => {
    const minimumVersion = vi.fn();
    const handler = createApiHandler({
      db: untouchable,
      auth: { verifyIdToken: vi.fn() },
      now: () => NOW,
      minimumVersion,
    });
    for (const [method, path] of [
      ['POST', '/app/version'],
      ['GET', '/app/version/'],
      ['GET', '/app/versions'],
    ]) {
      const { res, sent } = response();
      await handler(request(method, path), res);
      expect(sent.status).toBe(404);
      expect(sent.body).toMatchObject({ code: 'not_found' });
    }
    expect(minimumVersion).not.toHaveBeenCalled();
  });

  it('fica fora da API_ROUTES: nenhuma rota da tabela começa com /app', () => {
    expect(API_ROUTES.filter((route) => route.pattern.startsWith('/app'))).toEqual([]);
  });
});

describe('fã-clube gerido pelo fã (seção 34)', () => {
  const thrower = (error: unknown): ApiRoute[] => [
    {
      method: 'GET',
      pattern: '/teste/fa-clube',
      writes: false,
      handle: async () => {
        throw error;
      },
    },
  ];

  it('o FanClubError vira o 400 fan_club_invalid e o 409 fan_club_refused, com os detalhes', async () => {
    const invalid = await call(
      request('GET', '/teste/fa-clube'),
      thrower(new FanClubError('fan_club_invalid', { field: 'name', reason: 'official' })),
    );
    expect(invalid).toMatchObject({
      status: 400,
      body: {
        code: 'fan_club_invalid',
        message: 'Campo fora do formato. Confira e tente de novo.',
        details: { field: 'name', reason: 'official' },
      },
    });
    const refused = await call(
      request('GET', '/teste/fa-clube'),
      thrower(
        new FanClubError('fan_club_refused', {
          reason: 'cooldown',
          canReapplyAt: '2026-11-04T15:00:00.000Z',
        }),
      ),
    );
    expect(refused).toMatchObject({
      status: 409,
      body: {
        code: 'fan_club_refused',
        message: 'Isso não pode ser feito no fã-clube agora.',
        details: { reason: 'cooldown', canReapplyAt: '2026-11-04T15:00:00.000Z' },
      },
    });
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('o teto das candidaturas: 429 com a ação club_apply e o Retry-After', async () => {
    const sent = await call(
      request('GET', '/teste/fa-clube'),
      thrower(new DailyCapError('club_apply', 3, 3600)),
    );
    expect(sent).toMatchObject({
      status: 429,
      headers: { 'Retry-After': '3600' },
      body: { code: 'too_many_requests', details: { limit: 3, action: 'club_apply' } },
    });
  });

  it('GET /me/fan-club sem candidatura: o programa e nada mais, com uma leitura', async () => {
    const read: string[] = [];
    const db = {
      collection: (name: string) => ({ doc: (id: string) => ({ path: name + '/' + id }) }),
      getAll: async (...refs: { path: string }[]) => {
        read.push(...refs.map((ref) => ref.path));
        return refs.map(() => ({ exists: false, data: () => undefined }));
      },
    } as unknown as Firestore;
    const sent = await call(request('GET', '/me/fan-club'), API_ROUTES, db);
    expect(sent).toMatchObject({
      status: 200,
      body: {
        open: true,
        rulesUrl: null,
        rulesVersion: 'termos-2026-10',
        notice: FAN_CLUB_PRIZE_NOTICE,
        application: null,
        club: null,
      },
    });
    expect(read).toEqual(['fanClubApplications/uid-camila']);
  });

  it('POST /me/fan-club/application confere o corpo antes de abrir a transação (sem leitura)', async () => {
    const key = { 'Idempotency-Key': 'chave-fa-clube-0001' };
    const valid = {
      artistId: 'nettobrito',
      name: 'Netto de Coração',
      instagram: 'camila.teste.up',
      whatsapp: '(75) 99123-4567',
      pitch: 'Divulgo o artista nos stories e no grupo dos fãs da cidade.',
      adult: true,
      rulesVersion: 'termos-2026-10',
    };
    const cases: [unknown, Record<string, unknown>][] = [
      [undefined, { code: 'invalid_request', details: { field: 'body' } }],
      [
        { ...valid, foto: 1 },
        { code: 'invalid_request', details: { field: 'foto' } },
      ],
      [
        { ...valid, artistId: 'Netto' },
        { code: 'invalid_request', details: { field: 'artistId' } },
      ],
      [
        { ...valid, adult: 'sim' },
        { code: 'invalid_request', details: { field: 'adult' } },
      ],
      [
        { ...valid, name: 'Netto Oficial' },
        { code: 'fan_club_invalid', details: { field: 'name', reason: 'official' } },
      ],
      [
        { ...valid, name: 'Netto Pepino' },
        { code: 'fan_club_invalid', details: { field: 'name', reason: 'not_allowed' } },
      ],
      [
        { ...valid, pitch: 'curto' },
        { code: 'fan_club_invalid', details: { field: 'pitch', reason: 'format' } },
      ],
      [
        { ...valid, instagram: null },
        { code: 'fan_club_invalid', details: { field: 'socials', reason: 'format' } },
      ],
      [
        { ...valid, whatsapp: 75991234567 },
        { code: 'invalid_request', details: { field: 'whatsapp' } },
      ],
      [
        { ...valid, whatsapp: '(75) 3221-4567' },
        { code: 'fan_club_invalid', details: { field: 'whatsapp', reason: 'format' } },
      ],
      [
        { ...valid, adult: false },
        { code: 'fan_club_invalid', details: { field: 'adult', reason: 'format' } },
      ],
      [
        { ...valid, rulesVersion: 'regulamento-2027' },
        { code: 'fan_club_invalid', details: { field: 'rulesVersion', reason: 'format' } },
      ],
    ];
    for (const [body, expected] of cases) {
      const sent = await call(
        request('POST', '/me/fan-club/application', { body, headers: key }),
        API_ROUTES,
        noReads,
      );
      expect(sent.status, JSON.stringify(body)).toBe(400);
      expect(sent.body).toMatchObject(expected);
    }
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('as que gravam exigem a Idempotency-Key; as de leitura, não', async () => {
    for (const [method, path] of [
      ['POST', '/me/fan-club/application'],
      ['DELETE', '/me/fan-club/application'],
      ['PUT', '/me/fan-club/rules'],
      ['POST', '/me/fan-club/upload'],
      ['POST', '/me/fan-club/posts'],
      ['DELETE', '/me/fan-club/posts/pub1'],
      ['POST', '/fan-club-posts/pub1/report'],
      ['PUT', '/me/fan-club-follows/clube1'],
      ['DELETE', '/me/fan-club-follows/clube1'],
      ['POST', '/fan-club-posts/pub1/comments'],
      ['PUT', '/fan-club-posts/pub1/reaction'],
      ['DELETE', '/fan-club-posts/pub1/reaction'],
      // A moderação dos comentários (etapa 3 de 37.13).
      ['POST', '/fan-club-comments/c1/report'],
      ['POST', '/fan-club-comments/c1/review'],
      ['PUT', '/me/fan-club/hidden-comments/c1'],
      ['DELETE', '/me/fan-club/hidden-comments/c1'],
    ] as const) {
      const sent = await call(request(method, path, { body: {} }), API_ROUTES, noReads);
      expect(sent.status, `${method} ${path}`).toBe(400);
      expect(sent.body).toMatchObject({ code: 'idempotency_key_required' });
    }
    const routes = API_ROUTES.filter(
      (route) =>
        route.pattern.startsWith('/me/fan-club') ||
        route.pattern.includes('/fan-club') ||
        route.pattern.startsWith('/fan-clubs'),
    );
    expect(routes.map((route) => [route.method, route.pattern, route.writes])).toEqual([
      ['GET', '/me/fan-club', false],
      ['GET', '/me/fan-club/numbers', false],
      ['GET', '/me/fan-club/artists', false],
      ['POST', '/me/fan-club/application', true],
      ['DELETE', '/me/fan-club/application', true],
      ['PUT', '/me/fan-club/rules', true],
      ['GET', '/me/fan-club/posts', false],
      ['POST', '/me/fan-club/upload', true],
      ['POST', '/me/fan-club/posts', true],
      ['DELETE', '/me/fan-club/posts/:postId', true],
      ['GET', '/artists/:artistId/fan-clubs', false],
      ['GET', '/fan-clubs/:clubId', false],
      ['GET', '/fan-clubs/:clubId/posts', false],
      ['POST', '/fan-club-posts/:postId/report', true],
      ['PUT', '/me/fan-club-follows/:clubId', true],
      ['DELETE', '/me/fan-club-follows/:clubId', true],
      ['GET', '/me/fan-club-follows', false],
      ['GET', '/me/fan-club-feed', false],
      // A Fase 2 (seção 37, etapa 1 de 37.13).
      ['GET', '/fan-club-posts/:postId', false],
      ['GET', '/fan-club-posts/:postId/comments', false],
      ['POST', '/fan-club-posts/:postId/comments', true],
      ['PUT', '/fan-club-posts/:postId/reaction', true],
      ['DELETE', '/fan-club-posts/:postId/reaction', true],
      // As sugestões do @ (etapa 2 de 37.13), só de leitura.
      ['GET', '/fan-clubs/:clubId/mentions', false],
      // A moderação dos comentários (etapa 3 de 37.13): todas gravam, e o
      // reexibir do gestor não é de desfazer (o suspenso não oculta nem reexibe).
      ['POST', '/fan-club-comments/:commentId/report', true],
      ['POST', '/fan-club-comments/:commentId/review', true],
      ['PUT', '/me/fan-club/hidden-comments/:commentId', true],
      ['DELETE', '/me/fan-club/hidden-comments/:commentId', true],
    ]);
    // Candidatar, publicar, abrir a vaga, o novo aceite, denunciar, seguir,
    // comentar, reagir, pedir revisão, ocultar e reexibir criam ou mudam: o
    // suspenso não manda (sem `allowSuspended`); retirar, deixar de seguir e
    // tirar a reação são de desfazer.
    for (const route of routes.filter((item) => item.writes)) {
      const undo =
        route.method === 'DELETE' &&
        (route.pattern === '/me/fan-club/application' ||
          route.pattern === '/me/fan-club/posts/:postId' ||
          route.pattern === '/me/fan-club-follows/:clubId' ||
          route.pattern === '/fan-club-posts/:postId/reaction');
      expect('allowSuspended' in route && route.allowSuspended, route.pattern).toBe(
        undo ? true : false,
      );
    }
  });

  it('os ids fora do formato são 404 sem ler nada (etapa 2)', async () => {
    const key = { 'Idempotency-Key': 'chave-fa-clube-0002' };
    const cases: [string, string, string][] = [
      ['GET', '/fan-clubs/__clube__', 'fan_club_not_found'],
      ['GET', '/fan-clubs/__clube__/posts', 'fan_club_not_found'],
      ['DELETE', '/me/fan-club/posts/__pub__', 'fan_club_post_not_found'],
      ['POST', '/fan-club-posts/__pub__/report', 'fan_club_post_not_found'],
      ['GET', '/artists/Netto/fan-clubs', 'artist_not_found'],
      // O seguir (etapa 4): o id fora do formato não existe, e nada é lido.
      ['PUT', '/me/fan-club-follows/__clube__', 'fan_club_not_found'],
      ['DELETE', '/me/fan-club-follows/__clube__', 'fan_club_not_found'],
      // A Fase 2 (seção 37): a publicação, os comentários e a reação.
      ['GET', '/fan-club-posts/__pub__', 'fan_club_post_not_found'],
      ['GET', '/fan-club-posts/__pub__/comments', 'fan_club_post_not_found'],
      ['POST', '/fan-club-posts/__pub__/comments', 'fan_club_post_not_found'],
      ['PUT', '/fan-club-posts/__pub__/reaction', 'fan_club_post_not_found'],
      ['DELETE', '/fan-club-posts/__pub__/reaction', 'fan_club_post_not_found'],
      // As sugestões do @ (etapa 2 de 37.13).
      ['GET', '/fan-clubs/__clube__/mentions', 'fan_club_not_found'],
      // A moderação dos comentários (etapa 3 de 37.13).
      ['POST', '/fan-club-comments/__c__/report', 'fan_club_comment_not_found'],
      ['POST', '/fan-club-comments/__c__/review', 'fan_club_comment_not_found'],
      ['PUT', '/me/fan-club/hidden-comments/__c__', 'fan_club_comment_not_found'],
      ['DELETE', '/me/fan-club/hidden-comments/__c__', 'fan_club_comment_not_found'],
    ];
    for (const [method, path, code] of cases) {
      const sent = await call(request(method, path, { headers: key }), API_ROUTES, noReads);
      expect(sent.status, `${method} ${path}`).toBe(404);
      expect(sent.body).toMatchObject({ code });
      expect(sent.body).not.toHaveProperty('details');
    }
  });

  it('POST /me/fan-club/posts confere o corpo antes de abrir a transação (sem leitura)', async () => {
    const key = { 'Idempotency-Key': 'chave-fa-clube-0003' };
    const cases: [unknown, Record<string, unknown>][] = [
      [undefined, { code: 'invalid_request', details: { field: 'body' } }],
      [
        { text: 'Oi', photo: false, foto: 1 },
        { code: 'invalid_request', details: { field: 'foto' } },
      ],
      [{ photo: false }, { code: 'invalid_request', details: { field: 'text' } }],
      [{ text: 'Oi' }, { code: 'invalid_request', details: { field: 'photo' } }],
      [
        { text: 'Oi', photo: 'sim' },
        { code: 'invalid_request', details: { field: 'photo' } },
      ],
      [
        { text: '   ', photo: false },
        { code: 'fan_club_invalid', details: { field: 'text', reason: 'format' } },
      ],
      [
        { text: 'a'.repeat(1_001), photo: false },
        { code: 'fan_club_invalid', details: { field: 'text', reason: 'format' } },
      ],
      [
        { text: 'Que pepino esse show', photo: true },
        { code: 'fan_club_invalid', details: { field: 'text', reason: 'not_allowed' } },
      ],
    ];
    for (const [body, expected] of cases) {
      const sent = await call(
        request('POST', '/me/fan-club/posts', { body, headers: key }),
        API_ROUTES,
        noReads,
      );
      expect(sent.status, JSON.stringify(body)).toBe(400);
      expect(sent.body).toMatchObject(expected);
    }
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('PUT /me/fan-club/rules e a denúncia conferem o corpo antes de abrir a transação', async () => {
    const key = { 'Idempotency-Key': 'chave-fa-clube-0004' };
    const cases: [string, string, unknown, Record<string, unknown>][] = [
      [
        'PUT',
        '/me/fan-club/rules',
        {},
        { code: 'invalid_request', details: { field: 'rulesVersion' } },
      ],
      [
        'PUT',
        '/me/fan-club/rules',
        { rulesVersion: 'termos-2026-10', outro: 1 },
        { code: 'invalid_request', details: { field: 'outro' } },
      ],
      [
        'PUT',
        '/me/fan-club/rules',
        { rulesVersion: 'regulamento-2027' },
        { code: 'fan_club_invalid', details: { field: 'rulesVersion', reason: 'format' } },
      ],
      [
        'POST',
        '/fan-club-posts/pub1/report',
        { reason: 'nudez' },
        { code: 'invalid_request', details: { field: 'reason' } },
      ],
      [
        'POST',
        '/fan-club-posts/pub1/report',
        ['spam'],
        { code: 'invalid_request', details: { field: 'reason' } },
      ],
    ];
    for (const [method, path, body, expected] of cases) {
      const sent = await call(request(method, path, { body, headers: key }), API_ROUTES, noReads);
      expect(sent.status, JSON.stringify(body)).toBe(400);
      expect(sent.body).toMatchObject(expected);
    }
  });

  it('PUT /me/fan-club-follows confere a versão do aviso de membro antes de abrir a transação (seção 37, "Estado")', async () => {
    const key = { 'Idempotency-Key': 'chave-fa-clube-0006' };
    const cases: [unknown, string][] = [
      [{ memberNoticeVersion: 'membros-2027-01' }, 'memberNoticeVersion'],
      [{ memberNoticeVersion: 2026 }, 'memberNoticeVersion'],
      [{ memberNoticeVersion: null }, 'memberNoticeVersion'],
      [{ memberNoticeVersion: FAN_CLUB_MEMBER_NOTICE_VERSION, aviso: true }, 'aviso'],
      [[FAN_CLUB_MEMBER_NOTICE_VERSION], 'body'],
      ['membros-2026-10', 'body'],
    ];
    for (const [body, field] of cases) {
      const sent = await call(
        request('PUT', '/me/fan-club-follows/clube1', { body, headers: key }),
        API_ROUTES,
        noReads,
      );
      expect(sent.status, JSON.stringify(body)).toBe(400);
      expect(sent.body).toMatchObject({ code: 'invalid_request', details: { field } });
    }
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('os 404 do fã-clube, da publicação e do comentário saem sem detalhes, e os tetos novos levam a ação', async () => {
    for (const [error, code, message] of [
      [
        new FanClubError('fan_club_not_found'),
        'fan_club_not_found',
        'Este fã-clube não está disponível.',
      ],
      [
        new FanClubError('fan_club_post_not_found'),
        'fan_club_post_not_found',
        'Publicação não encontrada.',
      ],
      [
        new FanClubError('fan_club_comment_not_found'),
        'fan_club_comment_not_found',
        'Comentário não encontrado.',
      ],
    ] as const) {
      const sent = await call(request('GET', '/teste/fa-clube'), thrower(error));
      expect(sent).toMatchObject({ status: 404, body: { code, message } });
      expect(sent.body).not.toHaveProperty('details');
    }
    for (const [action, limit] of [
      ['club_post', 5],
      ['club_upload', 10],
      ['club_follow', 30],
      ['club_react', 300],
      ['club_comment', 100],
    ] as const) {
      const sent = await call(
        request('GET', '/teste/fa-clube'),
        thrower(new DailyCapError(action, limit, 3600)),
      );
      expect(sent).toMatchObject({
        status: 429,
        body: { code: 'too_many_requests', details: { limit, action } },
      });
    }
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('comentar e reagir conferem o corpo antes de abrir a transação (seção 37, sem leitura)', async () => {
    const key = { 'Idempotency-Key': 'chave-fa-clube-0005' };
    const cases: [string, string, unknown, number, Record<string, unknown>][] = [
      [
        'POST',
        '/fan-club-posts/pub1/comments',
        undefined,
        400,
        { code: 'invalid_request', details: { field: 'body' } },
      ],
      [
        'POST',
        '/fan-club-posts/pub1/comments',
        { text: 'Bora!', foto: true },
        400,
        { code: 'invalid_request', details: { field: 'foto' } },
      ],
      [
        'POST',
        '/fan-club-posts/pub1/comments',
        { text: 42 },
        400,
        { code: 'invalid_request', details: { field: 'text' } },
      ],
      [
        'POST',
        '/fan-club-posts/pub1/comments',
        { text: 'Bora!', replyToId: 7 },
        400,
        { code: 'invalid_request', details: { field: 'replyToId' } },
      ],
      [
        'POST',
        '/fan-club-posts/pub1/comments',
        { text: '   ' },
        400,
        { code: 'comment_invalid', details: { reason: 'empty' } },
      ],
      [
        'POST',
        '/fan-club-posts/pub1/comments',
        { text: 'a'.repeat(501) },
        400,
        { code: 'comment_invalid', details: { reason: 'too_long' } },
      ],
      [
        'POST',
        '/fan-club-posts/pub1/comments',
        { text: 'Que pepino esse show' },
        400,
        { code: 'comment_invalid', details: { reason: 'not_allowed' } },
      ],
      // O comentário respondido fora do formato dos ids não existe: 404 sem ler.
      [
        'POST',
        '/fan-club-posts/pub1/comments',
        { text: 'Bora!', replyToId: '__c1__' },
        404,
        { code: 'fan_club_comment_not_found' },
      ],
      [
        'PUT',
        '/fan-club-posts/pub1/reaction',
        undefined,
        400,
        { code: 'invalid_request', details: { field: 'body' } },
      ],
      [
        'PUT',
        '/fan-club-posts/pub1/reaction',
        {},
        400,
        { code: 'invalid_request', details: { field: 'reaction' } },
      ],
      [
        'PUT',
        '/fan-club-posts/pub1/reaction',
        { reaction: '❤️' },
        400,
        { code: 'invalid_request', details: { field: 'reaction' } },
      ],
      [
        'PUT',
        '/fan-club-posts/pub1/reaction',
        { reaction: 'heart', extra: 1 },
        400,
        { code: 'invalid_request', details: { field: 'extra' } },
      ],
    ];
    for (const [method, path, body, status, expected] of cases) {
      const sent = await call(request(method, path, { body, headers: key }), API_ROUTES, noReads);
      expect(sent.status, JSON.stringify(body)).toBe(status);
      expect(sent.body).toMatchObject(expected);
    }
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('a lista dos comentários confere a busca antes de ler (seção 37)', async () => {
    const cases: [Record<string, string>, number, Record<string, unknown>][] = [
      [{ limit: '0' }, 400, { code: 'invalid_request', details: { field: 'limit' } }],
      [{ limit: '21' }, 400, { code: 'invalid_request', details: { field: 'limit' } }],
      [{ cursor: 'nao-e-cursor' }, 400, { code: 'invalid_request', details: { field: 'cursor' } }],
      [{ replyTo: '__c1__' }, 404, { code: 'fan_club_comment_not_found' }],
      [{ replyTo: 'c/1' }, 404, { code: 'fan_club_comment_not_found' }],
    ];
    for (const [query, status, expected] of cases) {
      const sent = await call(
        request('GET', '/fan-club-posts/pub1/comments', { query }),
        API_ROUTES,
        noReads,
      );
      expect(sent.status, JSON.stringify(query)).toBe(status);
      expect(sent.body).toMatchObject(expected);
    }
  });

  it('as sugestões do @ conferem a busca antes de ler (seção 37, etapa 2 de 37.13)', async () => {
    const badQ = { code: 'invalid_request', details: { field: 'q' } };
    const noPost = { code: 'fan_club_post_not_found' };
    const cases: [Record<string, unknown>, number, Record<string, unknown>][] = [
      // O `q`: de 2 a 30 de a-z, 0-9 e _, sem o "@" e em minúsculas, fora dos
      // ids `__.*__`, que o Firestore reserva (o `q` vira o cursor da busca).
      [{ q: 'b' }, 400, badQ],
      [{ q: '@bia' }, 400, badQ],
      [{ q: 'Bia' }, 400, badQ],
      [{ q: 'bia san' }, 400, badQ],
      [{ q: 'biá' }, 400, badQ],
      [{ q: 'b'.repeat(31) }, 400, badQ],
      [{ q: ['bi', 'bo'] }, 400, badQ],
      [{ q: '____' }, 400, badQ],
      [{ q: '__ab__' }, 400, badQ],
      // O `postId` fora do formato dos ids não existe: 404 sem ler.
      [{ postId: '__pub__' }, 404, noPost],
      [{ postId: 'pub/1' }, 404, noPost],
      [{ postId: '__pub__', q: 'bia' }, 404, noPost],
    ];
    for (const [query, status, expected] of cases) {
      const sent = await call(
        request('GET', '/fan-clubs/clube1/mentions', { query }),
        API_ROUTES,
        noReads,
      );
      expect(sent.status, JSON.stringify(query)).toBe(status);
      expect(sent.body).toMatchObject(expected);
    }
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('comentar e publicar conferem o filtro com o "@" tirado das marcações, antes de ler (seção 37, 37.7)', async () => {
    const key = { 'Idempotency-Key': 'chave-fa-clube-0007' };
    // O "@" colado num termo: com o "@", vira o termo pela troca do "@" por "a";
    // como marcação, o @ é conferido como palavra, e a conferência que vale é a
    // da transação (aqui, o `noReads` mostra que o corpo passou e a rota foi ler).
    for (const [path, body] of [
      ['/fan-club-posts/pub1/comments', { text: 'Olha a foto, @bacaxi!' }],
      ['/me/fan-club/posts', { text: 'Olha a foto, @bacaxi!', photo: false }],
    ] as const) {
      const sent = await call(request('POST', path, { body, headers: key }), API_ROUTES, noReads);
      expect(sent.status, path).toBe(500);
    }
    // Sem virar marcação (colado numa letra), o "@" continua trocado: barrado sem ler.
    expect(
      await call(
        request('POST', '/fan-club-posts/pub1/comments', {
          body: { text: 'Olha a foto, a@bacaxi!' },
          headers: key,
        }),
        API_ROUTES,
        noReads,
      ),
    ).toMatchObject({
      status: 400,
      body: { code: 'comment_invalid', details: { reason: 'not_allowed' } },
    });
    expect(
      await call(
        request('POST', '/me/fan-club/posts', {
          body: { text: 'Olha a foto, @pepino!', photo: false },
          headers: key,
        }),
        API_ROUTES,
        noReads,
      ),
    ).toMatchObject({
      status: 400,
      body: { code: 'fan_club_invalid', details: { field: 'text', reason: 'not_allowed' } },
    });
  });

  it('a denúncia de comentário confere o motivo antes de ler: os 4 do comentário, sem o de imagem (seção 37, etapa 3 de 37.13)', async () => {
    const key = { 'Idempotency-Key': 'chave-fa-clube-0008' };
    for (const body of [
      { reason: 'image_misuse' },
      { reason: 'chato' },
      { reason: 7 },
      'spam',
      ['spam'],
    ]) {
      const sent = await call(
        request('POST', '/fan-club-comments/c1/report', { body, headers: key }),
        API_ROUTES,
        noReads,
      );
      expect(sent.status, JSON.stringify(body)).toBe(400);
      expect(sent.body).toMatchObject({ code: 'invalid_request', details: { field: 'reason' } });
    }
    // Os motivos da lista e o sem motivo passam do corpo: a rota vai ler (o `noReads` falha).
    for (const body of [{ reason: 'spam' }, { reason: null }, {}, undefined]) {
      const sent = await call(
        request('POST', '/fan-club-comments/c1/report', { body, headers: key }),
        API_ROUTES,
        noReads,
      );
      expect(sent.status, JSON.stringify(body)).toBe(500);
    }
  });
});

describe('check-in diário (seção 40)', () => {
  const CYCLE = [3, 3, 4, 4, 5, 6, 15];
  const ON = { ...DEFAULT_POINTS_CONFIG, checkin: { enabled: true, cycle: CYCLE } };
  // O relógio do teste é meio-dia de 05/10/2026 em São Paulo: a meia-noite seguinte.
  const RESETS_AT = '2026-10-06T03:00:00.000Z';
  const OFF_STATE = {
    enabled: false,
    checkedInToday: false,
    streak: 0,
    best: 0,
    cycle: [],
    cycleDay: 0,
    todayPoints: 0,
    resetsAt: RESETS_AT,
  };
  const NO_REWARDS = {
    completedMissions: [],
    levelUp: null,
    unlockedAchievements: [],
    missionsChanged: false,
  };
  const key = { 'Idempotency-Key': 'chave-checkin-0001' };
  const KEY_DOC = `idempotency/${idempotencyDocId('uid-camila', 'chave-checkin-0001')}`;
  const PROFILE = { 'users/uid-camila': { displayName: 'Camila Ribeiro' } };

  /** Firestore falso com transação: guarda os caminhos lidos e o que foi gravado. */
  function fakeDb(existing: Record<string, Record<string, unknown>> = {}) {
    const reads: string[] = [];
    const writes: { op: string; path: string; data: Record<string, unknown> }[] = [];
    const read = (path: string) => {
      reads.push(path);
      return {
        exists: path in existing,
        data: () => existing[path],
        get: (field: string) => existing[path]?.[field],
      };
    };
    const ref = (path: string): unknown => ({
      path,
      id: path.slice(path.lastIndexOf('/') + 1),
      get: async () => read(path),
      collection: (name: string) => ({ doc: (id: string) => ref(`${path}/${name}/${id}`) }),
    });
    const write = (op: string) => (target: { path: string }, data: Record<string, unknown>) =>
      void writes.push({ op, path: target.path, data });
    const db = {
      collection: (name: string) => ({ doc: (id: string) => ref(`${name}/${id}`) }),
      runTransaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
        fn({
          getAll: async (...refs: { path: string }[]) => refs.map((item) => read(item.path)),
          get: async (target: { path: string }) => read(target.path),
          create: write('create'),
          set: write('set'),
          update: write('update'),
        }),
    } as unknown as Firestore;
    return { db, reads, writes };
  }

  /** O handler com a configuração dada (o padrão: a chave desligada). */
  async function callWith(req: ApiRequest, db: Firestore, points = DEFAULT_POINTS_CONFIG) {
    const handler = createApiHandler({
      db,
      auth,
      now: () => NOW,
      random: () => 0,
      config: staticConfigSource({ points }),
      // Fora da amostra: a recusa e a repetição escrevem a linha `api` mesmo assim (31.15).
      sampleApiLine: () => false,
    });
    const { res, sent } = response();
    await handler(req, res);
    return sent;
  }

  it('GET /me/checkin com a chave desligada (o padrão): 200 com enabled false e tudo zerado, sem ler o Firestore', async () => {
    const sent = await call(request('GET', '/me/checkin'), API_ROUTES, noReads);
    expect(sent).toEqual({
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      body: OFF_STATE,
    });
    // Sem perfil também: a rota só lê.
    const other = await call(
      request('GET', '/me/checkin', { headers: { Authorization: 'Bearer token-sem-email' } }),
      API_ROUTES,
      noReads,
    );
    expect(other).toMatchObject({ status: 200, body: OFF_STATE });
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('GET /me/checkin com a chave ligada lê só a carteira: o fã novo começa do dia 1', async () => {
    const { db, reads } = fakeDb();
    const sent = await callWith(request('GET', '/me/checkin'), db, ON);
    expect(sent).toMatchObject({
      status: 200,
      body: {
        enabled: true,
        checkedInToday: false,
        streak: 0,
        best: 0,
        cycle: CYCLE,
        cycleDay: 1,
        todayPoints: 3,
        resetsAt: RESETS_AT,
      },
    });
    expect(reads).toEqual(['wallets/uid-camila']);
  });

  it.each([
    ['fez ontem o 4º dia: o de hoje está por fazer', '2026-10-04', false, 4, 5, 5],
    ['fez hoje o 4º dia', '2026-10-05', true, 4, 4, 4],
    ['perdeu um dia: a sequência some e a melhor fica', '2026-10-03', false, 0, 1, 3],
  ])('GET /me/checkin com a sequência guardada, %s', async (_, lastDay, done, streak, day, pts) => {
    const { db } = fakeDb({
      'wallets/uid-camila': { balance: 40, checkin: { streak: 4, best: 9, lastDay } },
    });
    const sent = await callWith(request('GET', '/me/checkin'), db, ON);
    expect(sent.body).toEqual({
      enabled: true,
      checkedInToday: done,
      streak,
      best: 9,
      cycle: CYCLE,
      cycleDay: day,
      todayPoints: pts,
      resetsAt: RESETS_AT,
    });
  });

  it('POST /me/checkin exige a Idempotency-Key, antes de ler; grava, sem corpo conferido e sem aceitar o suspenso', async () => {
    const sent = await call(request('POST', '/me/checkin'), API_ROUTES, noReads);
    expect(sent.status).toBe(400);
    expect(sent.body).toEqual({
      code: 'idempotency_key_required',
      message: 'Falta a chave de idempotência.',
    });
    const route = API_ROUTES.find(
      (item) => item.method === 'POST' && item.pattern === '/me/checkin',
    );
    expect(route).toMatchObject({ writes: true });
    expect(route && 'allowSuspended' in route).toBe(false);
    expect(route?.validate).toBeUndefined();
  });

  it('POST /me/checkin com a chave desligada: 409 checkin_disabled, sem gravar nada (nem a chave, nem a atividade)', async () => {
    const { db, writes } = fakeDb(PROFILE);
    const sent = await callWith(request('POST', '/me/checkin', { headers: key }), db);
    expect(sent.status).toBe(409);
    expect(sent.body).toEqual({
      code: 'checkin_disabled',
      message: 'O check-in diário não está disponível agora.',
    });
    expect(writes).toEqual([]);
    expect(logger.error).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith(
      'api',
      expect.objectContaining({
        route: 'POST /me/checkin',
        status: 409,
        code: 'checkin_disabled',
        replayed: false,
      }),
    );
  });

  it('POST /me/checkin com a chave ligada: paga o dia 1, responde o estado novo e guarda a mesma resposta na chave', async () => {
    const { db, reads, writes } = fakeDb(PROFILE);
    // O corpo, se vier, é ignorado.
    const sent = await callWith(
      request('POST', '/me/checkin', { headers: key, body: { streak: 99 } }),
      db,
      ON,
    );
    const body = {
      pointsAwarded: 3,
      checkin: {
        enabled: true,
        checkedInToday: true,
        streak: 1,
        best: 1,
        cycle: CYCLE,
        cycleDay: 1,
        todayPoints: 3,
        resetsAt: RESETS_AT,
      },
      ...NO_REWARDS,
    };
    expect(sent.status).toBe(200);
    expect(sent.body).toEqual(body);
    expect(sent.headers).not.toHaveProperty('Idempotency-Replayed');
    expect(reads).toEqual([
      KEY_DOC,
      'users/uid-camila',
      'wallets/uid-camila',
      'config/season',
      'wallets/uid-camila/ledger/checkin:2026-10-05',
    ]);
    expect(writes.map((write) => [write.op, write.path])).toEqual([
      ['create', 'wallets/uid-camila'],
      ['create', 'wallets/uid-camila/ledger/checkin:2026-10-05'],
      ['set', 'statsDaily/2026-10-05/statsShards/0'],
      ['create', KEY_DOC],
    ]);
    expect(writes[0]!.data).toMatchObject({
      balance: 3,
      xp: 3,
      checkin: { streak: 1, best: 1, lastDay: '2026-10-05' },
      // O check-in é uma gravação pela API: marca o fã ativo no dia.
      activity: { lastDay: '2026-10-05' },
    });
    expect(writes[1]!.data).toMatchObject({ source: 'checkin', eventId: '2026-10-05', points: 3 });
    // A chave guarda a resposta como JSON do Firestore: igual à que saiu.
    expect(writes[3]!.data).toMatchObject({ status: 200, body, route: 'POST /me/checkin' });
  });

  it('o segundo toque do dia, com outra chave: 200 com 0 ponto e o mesmo estado, sem mexer na carteira', async () => {
    const { db, writes } = fakeDb({
      ...PROFILE,
      'wallets/uid-camila': {
        balance: 3,
        xp: 3,
        checkin: { streak: 1, best: 1, lastDay: '2026-10-05' },
        activity: { lastDay: '2026-10-05', lastWeek: '2026-W41', lastMonth: '2026-10' },
      },
      'wallets/uid-camila/ledger/checkin:2026-10-05': { points: 3 },
    });
    const sent = await callWith(request('POST', '/me/checkin', { headers: key }), db, ON);
    expect(sent.status).toBe(200);
    expect(sent.body).toMatchObject({
      pointsAwarded: 0,
      checkin: { checkedInToday: true, streak: 1, best: 1, cycleDay: 1, todayPoints: 3 },
      ...NO_REWARDS,
    });
    // Só a chave de idempotência é gravada.
    expect(writes.map((write) => [write.op, write.path])).toEqual([['create', KEY_DOC]]);
  });

  it('o fã suspenso não faz check-in: 403 account_suspended, com a chave ligada ou não', async () => {
    for (const points of [ON, DEFAULT_POINTS_CONFIG]) {
      const { db, writes } = fakeDb({
        'users/uid-camila': { displayName: 'Camila Ribeiro', suspendedAt: 'suspensa' },
      });
      const sent = await callWith(request('POST', '/me/checkin', { headers: key }), db, points);
      expect(sent.status).toBe(403);
      expect(sent.body).toMatchObject({ code: 'account_suspended' });
      expect(writes).toEqual([]);
    }
  });

  it.each([
    ['a conta sem perfil', 503, 'profile_not_ready', {}],
    ['a conta só da equipe', 403, 'not_fan', { 'staff/uid-camila': { status: 'active' } }],
  ])(
    'a ordem das recusas do POST: %s é recusada antes do 409 da chave desligada (%i %s), sem gravar',
    async (_, status, code, existing) => {
      // Com a chave desligada (o padrão) e com ela ligada: a resposta é a mesma.
      for (const points of [DEFAULT_POINTS_CONFIG, ON]) {
        const { db, reads, writes } = fakeDb(existing);
        const sent = await callWith(request('POST', '/me/checkin', { headers: key }), db, points);
        expect(sent.status).toBe(status);
        expect(sent.body).toMatchObject({ code });
        expect(writes).toEqual([]);
        // O perfil é conferido antes do trabalho da rota: a chave do check-in nem é olhada.
        expect(reads).toEqual([
          KEY_DOC,
          'users/uid-camila',
          'wallets/uid-camila',
          'staff/uid-camila',
        ]);
      }
    },
  );

  it('a chave de idempotência guardada com o check-in ligado é repetida também com ele desligado: 200 com Idempotency-Replayed, sem gravar', async () => {
    // O check-in feito com a chave ligada: o pedido grava a chave de idempotência dele.
    const first = fakeDb(PROFILE);
    const paid = await callWith(request('POST', '/me/checkin', { headers: key }), first.db, ON);
    expect(paid.body).toMatchObject({ pointsAwarded: 3, checkin: { streak: 1 } });
    const stored = first.writes.find((write) => write.path === KEY_DOC)!;

    // O mesmo pedido de novo, com a mesma chave, depois de o painel desligar o check-in.
    const { db, reads, writes } = fakeDb({ ...PROFILE, [KEY_DOC]: stored.data });
    const sent = await callWith(request('POST', '/me/checkin', { headers: key }), db);
    expect(sent.status).toBe(200);
    expect(sent.body).toEqual(paid.body);
    expect(sent.headers['Idempotency-Replayed']).toBe('true');
    // A resposta guardada volta antes de a rota olhar a chave do check-in: nada é pago nem gravado.
    expect(writes).toEqual([]);
    expect(reads).toEqual([KEY_DOC, 'users/uid-camila', 'wallets/uid-camila']);
    expect(logger.info).toHaveBeenLastCalledWith(
      'api',
      expect.objectContaining({ route: 'POST /me/checkin', status: 200, replayed: true }),
    );

    // A mesma chave com outro pedido segue sendo 422, e não o 409 do check-in desligado.
    const other = await callWith(
      request('POST', '/me/checkin', { headers: key, body: { outro: true } }),
      db,
    );
    expect(other.status).toBe(422);
    expect(other.body).toMatchObject({ code: 'idempotency_key_reused' });
    expect(writes).toEqual([]);
  });

  it('a recusa do domínio (CheckinError) vira o 409 no formato combinado', async () => {
    const routes: ApiRoute[] = [
      {
        method: 'GET',
        pattern: '/teste/checkin',
        writes: false,
        handle: async () => {
          throw new CheckinError('checkin_disabled');
        },
      },
    ];
    const sent = await call(request('GET', '/teste/checkin'), routes);
    expect(sent.status).toBe(409);
    expect(sent.body).toEqual({
      code: 'checkin_disabled',
      message: 'O check-in diário não está disponível agora.',
    });
    expect(logger.error).not.toHaveBeenCalled();
  });
});
