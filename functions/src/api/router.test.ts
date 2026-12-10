import { describe, expect, it } from 'vitest';

import { API_ROUTES } from './index';
import { matchRoute, normalizePath } from './router';

const routes = [
  { method: 'GET', pattern: '/me/wallet' },
  { method: 'GET', pattern: '/posts/:postId' },
  { method: 'PUT', pattern: '/posts/:postId/like' },
  { method: 'DELETE', pattern: '/posts/:postId/like' },
] as const;

describe('roteador', () => {
  it('casa o caminho fixo e o padrão com parâmetro', () => {
    expect(matchRoute(routes, 'GET', '/me/wallet')).toMatchObject({
      kind: 'match',
      route: routes[0],
      params: {},
    });
    expect(matchRoute(routes, 'PUT', '/posts/p-clipe/like')).toMatchObject({
      kind: 'match',
      route: routes[2],
      params: { postId: 'p-clipe' },
    });
  });

  it('a barra do fim sai antes de casar', () => {
    expect(normalizePath('/me/wallet/')).toBe('/me/wallet');
    expect(matchRoute(routes, 'GET', '/me/wallet/').kind).toBe('match');
  });

  it('o id passa pelo decodeURIComponent', () => {
    expect(matchRoute(routes, 'GET', '/posts/p%C3%A9')).toMatchObject({ params: { postId: 'pé' } });
  });

  it('caminho que não existe é 404, inclusive / e o nome da função na frente', () => {
    expect(matchRoute(routes, 'GET', '/').kind).toBe('not_found');
    expect(matchRoute(routes, 'GET', '').kind).toBe('not_found');
    expect(matchRoute(routes, 'GET', '/me/carteira').kind).toBe('not_found');
    expect(matchRoute(routes, 'GET', '/api/me/wallet').kind).toBe('not_found');
    expect(matchRoute(routes, 'GET', '/posts//like').kind).toBe('not_found');
  });

  it('caminho que existe com outro método é 405, com os métodos aceitos', () => {
    expect(matchRoute(routes, 'POST', '/me/wallet')).toEqual({
      kind: 'method_not_allowed',
      allow: ['GET'],
    });
    expect(matchRoute(routes, 'GET', '/posts/p1/like')).toEqual({
      kind: 'method_not_allowed',
      allow: ['PUT', 'DELETE'],
    });
  });

  it('barra codificada ou escape quebrado dentro de um id é inválido (400)', () => {
    expect(matchRoute(routes, 'GET', '/posts/a%2Fb').kind).toBe('invalid');
    expect(matchRoute(routes, 'PUT', '/posts/a%2fb/like').kind).toBe('invalid');
    expect(matchRoute(routes, 'GET', '/posts/%E0%A4%A').kind).toBe('invalid');
  });
});

describe('rotas das centrais (bloco 4)', () => {
  it('/me/centrals e /me/centrals/:artistId não se confundem', () => {
    expect(matchRoute(API_ROUTES, 'GET', '/me/centrals')).toMatchObject({
      kind: 'match',
      route: { method: 'GET', pattern: '/me/centrals' },
    });
    expect(matchRoute(API_ROUTES, 'PUT', '/me/centrals/nenho')).toMatchObject({
      kind: 'match',
      route: { method: 'PUT', pattern: '/me/centrals/:artistId' },
      params: { artistId: 'nenho' },
    });
    expect(matchRoute(API_ROUTES, 'DELETE', '/me/centrals/nenho/')).toMatchObject({
      kind: 'match',
      route: { method: 'DELETE', pattern: '/me/centrals/:artistId' },
    });
  });

  it('GET /me/centrals/nenho é 405 com PUT e DELETE', () => {
    expect(matchRoute(API_ROUTES, 'GET', '/me/centrals/nenho')).toEqual({
      kind: 'method_not_allowed',
      allow: ['PUT', 'DELETE'],
    });
  });

  it('a lista, a página e seguir', () => {
    expect(matchRoute(API_ROUTES, 'GET', '/artists')).toMatchObject({ kind: 'match' });
    expect(matchRoute(API_ROUTES, 'GET', '/artists/nettobrito')).toMatchObject({
      kind: 'match',
      params: { artistId: 'nettobrito' },
    });
    expect(matchRoute(API_ROUTES, 'POST', '/me/artists')).toMatchObject({ kind: 'match' });
    expect(matchRoute(API_ROUTES, 'GET', '/me/artists')).toEqual({
      kind: 'method_not_allowed',
      allow: ['POST'],
    });
  });
});

describe('rotas do convite (bloco 5)', () => {
  it('/me/invite e /me/invite/links/:linkId não se confundem; o : chega decodificado', () => {
    expect(matchRoute(API_ROUTES, 'GET', '/me/invite')).toMatchObject({
      kind: 'match',
      route: { method: 'GET', pattern: '/me/invite' },
    });
    expect(matchRoute(API_ROUTES, 'PUT', '/me/invite/links/post%3Ap-clipe')).toMatchObject({
      kind: 'match',
      route: { method: 'PUT', pattern: '/me/invite/links/:linkId' },
      params: { linkId: 'post:p-clipe' },
    });
    expect(matchRoute(API_ROUTES, 'PUT', '/me/invite')).toEqual({
      kind: 'method_not_allowed',
      allow: ['GET'],
    });
  });

  it('GET /me/invite/links/x é 405 com PUT; GET no claim e na visita é 405 com POST', () => {
    expect(matchRoute(API_ROUTES, 'GET', '/me/invite/links/invite')).toEqual({
      kind: 'method_not_allowed',
      allow: ['PUT'],
    });
    expect(matchRoute(API_ROUTES, 'GET', '/invites/claim')).toEqual({
      kind: 'method_not_allowed',
      allow: ['POST'],
    });
    expect(matchRoute(API_ROUTES, 'GET', '/invites/visit')).toEqual({
      kind: 'method_not_allowed',
      allow: ['POST'],
    });
    expect(matchRoute(API_ROUTES, 'POST', '/invites')).toEqual({ kind: 'not_found' });
  });
});

describe('rotas do mural, da agenda e da moderação (bloco 6)', () => {
  it('o post, os comentários, a curtida e a denúncia não se confundem', () => {
    expect(matchRoute(API_ROUTES, 'GET', '/posts/p-clipe')).toMatchObject({
      kind: 'match',
      route: { method: 'GET', pattern: '/posts/:postId' },
      params: { postId: 'p-clipe' },
    });
    expect(matchRoute(API_ROUTES, 'GET', '/posts/p-clipe/comments')).toMatchObject({
      kind: 'match',
      route: { method: 'GET', pattern: '/posts/:postId/comments' },
    });
    expect(matchRoute(API_ROUTES, 'POST', '/posts/p-clipe/comments')).toMatchObject({
      kind: 'match',
      route: { method: 'POST', pattern: '/posts/:postId/comments' },
    });
    expect(matchRoute(API_ROUTES, 'PUT', '/posts/p-clipe/like')).toMatchObject({
      kind: 'match',
      route: { method: 'PUT', pattern: '/posts/:postId/like' },
    });
    expect(
      matchRoute(API_ROUTES, 'POST', '/posts/p-clipe/comments/seed-c-clipe-bia/report'),
    ).toMatchObject({
      kind: 'match',
      route: { pattern: '/posts/:postId/comments/:commentId/report' },
      params: { postId: 'p-clipe', commentId: 'seed-c-clipe-bia' },
    });
  });

  it('GET /posts/x/like é 405 com PUT e DELETE; GET /me/blocks/x é 405', () => {
    expect(matchRoute(API_ROUTES, 'GET', '/posts/p-clipe/like')).toEqual({
      kind: 'method_not_allowed',
      allow: ['PUT', 'DELETE'],
    });
    expect(matchRoute(API_ROUTES, 'GET', '/me/blocks/uid-enzo')).toEqual({
      kind: 'method_not_allowed',
      allow: ['PUT', 'DELETE'],
    });
    expect(matchRoute(API_ROUTES, 'DELETE', '/posts/p-clipe/comments')).toEqual({
      kind: 'method_not_allowed',
      allow: ['GET', 'POST'],
    });
  });

  it('a lista de bloqueados e a denúncia de perfil (seção 29) não colidem com as rotas de antes', () => {
    expect(matchRoute(API_ROUTES, 'GET', '/me/blocks')).toMatchObject({
      kind: 'match',
      route: { method: 'GET', pattern: '/me/blocks', writes: false },
      params: {},
    });
    expect(matchRoute(API_ROUTES, 'PUT', '/me/blocks')).toEqual({
      kind: 'method_not_allowed',
      allow: ['GET'],
    });
    // O GET /me/blocks/x segue 405.
    expect(matchRoute(API_ROUTES, 'GET', '/me/blocks/uidEnzo')).toEqual({
      kind: 'method_not_allowed',
      allow: ['PUT', 'DELETE'],
    });
    expect(matchRoute(API_ROUTES, 'POST', '/fans/uidPromo/report')).toMatchObject({
      kind: 'match',
      route: { method: 'POST', pattern: '/fans/:fanId/report', writes: true },
      params: { fanId: 'uidPromo' },
    });
    expect(matchRoute(API_ROUTES, 'GET', '/fans/uidPromo/report')).toEqual({
      kind: 'method_not_allowed',
      allow: ['POST'],
    });
    // O perfil público continua no GET /fans/:fanId, e o PUT dele segue 405.
    expect(matchRoute(API_ROUTES, 'GET', '/fans/uidPromo')).toMatchObject({
      route: { pattern: '/fans/:fanId' },
    });
    expect(matchRoute(API_ROUTES, 'PUT', '/fans/uidPromo')).toEqual({
      kind: 'method_not_allowed',
      allow: ['GET'],
    });
  });

  it('/artists/:artistId e /artists/:artistId/posts não se confundem', () => {
    expect(matchRoute(API_ROUTES, 'GET', '/artists/nettobrito')).toMatchObject({
      route: { pattern: '/artists/:artistId' },
    });
    expect(matchRoute(API_ROUTES, 'GET', '/artists/nettobrito/posts')).toMatchObject({
      route: { pattern: '/artists/:artistId/posts' },
      params: { artistId: 'nettobrito' },
    });
  });

  it('a agenda, as presenças e o "Eu vou"', () => {
    expect(matchRoute(API_ROUTES, 'GET', '/agenda')).toMatchObject({ kind: 'match' });
    expect(matchRoute(API_ROUTES, 'GET', '/me/rsvps')).toMatchObject({ kind: 'match' });
    expect(matchRoute(API_ROUTES, 'PUT', '/events/sao-joao-irara/rsvp')).toMatchObject({
      kind: 'match',
      params: { eventId: 'sao-joao-irara' },
    });
    expect(matchRoute(API_ROUTES, 'GET', '/events/sao-joao-irara/rsvp')).toEqual({
      kind: 'method_not_allowed',
      allow: ['PUT', 'DELETE'],
    });
    expect(matchRoute(API_ROUTES, 'GET', '/feed')).toMatchObject({ kind: 'match' });
  });
});

describe('rotas das missões e das conquistas (bloco 7)', () => {
  it('/missions e /missions/daily não se confundem; POST /missions é 405', () => {
    expect(matchRoute(API_ROUTES, 'GET', '/missions')).toMatchObject({
      kind: 'match',
      route: { pattern: '/missions' },
    });
    expect(matchRoute(API_ROUTES, 'GET', '/missions/daily')).toMatchObject({
      kind: 'match',
      route: { pattern: '/missions/daily' },
    });
    expect(matchRoute(API_ROUTES, 'POST', '/missions')).toEqual({
      kind: 'method_not_allowed',
      allow: ['GET'],
    });
  });

  it('/me/achievements e /me/ledger convivem com as rotas de me', () => {
    for (const path of ['/me/achievements', '/me/ledger', '/me/wallet', '/me/progress']) {
      expect(matchRoute(API_ROUTES, 'GET', path)).toMatchObject({
        kind: 'match',
        route: { pattern: path },
      });
    }
  });
});

describe('rotas do ranking (bloco 8)', () => {
  it('/ranking/season e /ranking não se confundem; /me/rank convive com as rotas de me', () => {
    expect(matchRoute(API_ROUTES, 'GET', '/ranking/season')).toMatchObject({
      kind: 'match',
      route: { pattern: '/ranking/season' },
    });
    expect(matchRoute(API_ROUTES, 'GET', '/ranking')).toMatchObject({
      kind: 'match',
      route: { pattern: '/ranking' },
    });
    expect(matchRoute(API_ROUTES, 'GET', '/me/rank')).toMatchObject({
      kind: 'match',
      route: { pattern: '/me/rank' },
    });
  });

  it('as três só leem: POST /ranking e PUT /me/rank são 405 com GET', () => {
    expect(matchRoute(API_ROUTES, 'POST', '/ranking')).toEqual({
      kind: 'method_not_allowed',
      allow: ['GET'],
    });
    expect(matchRoute(API_ROUTES, 'PUT', '/me/rank')).toEqual({
      kind: 'method_not_allowed',
      allow: ['GET'],
    });
  });
});

describe('rotas do perfil editável (bloco 9)', () => {
  it('/me/username e /me/username/availability não se confundem', () => {
    expect(matchRoute(API_ROUTES, 'GET', '/me/username/availability')).toMatchObject({
      kind: 'match',
      route: { method: 'GET', pattern: '/me/username/availability' },
    });
    expect(matchRoute(API_ROUTES, 'PUT', '/me/username')).toMatchObject({
      kind: 'match',
      route: { method: 'PUT', pattern: '/me/username' },
    });
    expect(matchRoute(API_ROUTES, 'PUT', '/me/username/availability')).toEqual({
      kind: 'method_not_allowed',
      allow: ['GET'],
    });
  });

  it('GET /me/username, GET /me/photo e POST /me/photo são 405', () => {
    expect(matchRoute(API_ROUTES, 'GET', '/me/username')).toEqual({
      kind: 'method_not_allowed',
      allow: ['PUT'],
    });
    expect(matchRoute(API_ROUTES, 'GET', '/me/photo')).toEqual({
      kind: 'method_not_allowed',
      allow: ['PUT', 'DELETE'],
    });
    expect(matchRoute(API_ROUTES, 'POST', '/me/photo')).toEqual({
      kind: 'method_not_allowed',
      allow: ['PUT', 'DELETE'],
    });
    expect(matchRoute(API_ROUTES, 'DELETE', '/me/photo')).toMatchObject({ kind: 'match' });
  });
});

describe('rotas do perfil novo (seção 28)', () => {
  it('PUT /me/profile e GET /fans/:fanId, com o id decodificado', () => {
    expect(matchRoute(API_ROUTES, 'PUT', '/me/profile')).toMatchObject({
      kind: 'match',
      route: { method: 'PUT', pattern: '/me/profile', writes: true },
    });
    expect(matchRoute(API_ROUTES, 'GET', '/fans/Kq3vZ8wQb1TnUe0aRk5pL2mXy7Fd')).toMatchObject({
      kind: 'match',
      route: { method: 'GET', pattern: '/fans/:fanId', writes: false },
      params: { fanId: 'Kq3vZ8wQb1TnUe0aRk5pL2mXy7Fd' },
    });
  });

  it('GET /me/profile e PUT /fans/:fanId são 405', () => {
    expect(matchRoute(API_ROUTES, 'GET', '/me/profile')).toEqual({
      kind: 'method_not_allowed',
      allow: ['PUT'],
    });
    expect(matchRoute(API_ROUTES, 'PUT', '/fans/uidCamila')).toEqual({
      kind: 'method_not_allowed',
      allow: ['GET'],
    });
    expect(matchRoute(API_ROUTES, 'GET', '/fans').kind).toBe('not_found');
    expect(matchRoute(API_ROUTES, 'GET', '/fans/a%2Fb').kind).toBe('invalid');
  });
});

describe('o contato do fã (seção 35)', () => {
  it('GET /me/contact só lê; PUT /me/contact grava; os outros métodos são 405', () => {
    expect(matchRoute(API_ROUTES, 'GET', '/me/contact')).toMatchObject({
      kind: 'match',
      route: { method: 'GET', pattern: '/me/contact', writes: false },
    });
    expect(matchRoute(API_ROUTES, 'PUT', '/me/contact')).toMatchObject({
      kind: 'match',
      route: { method: 'PUT', pattern: '/me/contact', writes: true },
    });
    expect(matchRoute(API_ROUTES, 'DELETE', '/me/contact')).toEqual({
      kind: 'method_not_allowed',
      allow: ['GET', 'PUT'],
    });
  });
});

describe('rotas da loja (bloco 10)', () => {
  it('/rewards e /rewards/:rewardId/redeem não se confundem', () => {
    expect(matchRoute(API_ROUTES, 'GET', '/rewards')).toMatchObject({
      kind: 'match',
      route: { method: 'GET', pattern: '/rewards' },
      params: {},
    });
    expect(matchRoute(API_ROUTES, 'POST', '/rewards/meet-netto/redeem')).toMatchObject({
      kind: 'match',
      route: { method: 'POST', pattern: '/rewards/:rewardId/redeem' },
      params: { rewardId: 'meet-netto' },
    });
  });

  it('GET /rewards/x/redeem é 405 com POST; POST /rewards é 405 com GET', () => {
    expect(matchRoute(API_ROUTES, 'GET', '/rewards/camisa/redeem')).toEqual({
      kind: 'method_not_allowed',
      allow: ['POST'],
    });
    expect(matchRoute(API_ROUTES, 'POST', '/rewards')).toEqual({
      kind: 'method_not_allowed',
      allow: ['GET'],
    });
    expect(matchRoute(API_ROUTES, 'GET', '/rewards/camisa').kind).toBe('not_found');
  });
});

describe('rotas do fã-clube (seção 34, etapa 1)', () => {
  it('o estado, as centrais e a candidatura não se confundem', () => {
    expect(matchRoute(API_ROUTES, 'GET', '/me/fan-club')).toMatchObject({
      kind: 'match',
      route: { method: 'GET', pattern: '/me/fan-club', writes: false },
    });
    expect(matchRoute(API_ROUTES, 'GET', '/me/fan-club/artists')).toMatchObject({
      kind: 'match',
      route: { method: 'GET', pattern: '/me/fan-club/artists', writes: false },
    });
    expect(matchRoute(API_ROUTES, 'POST', '/me/fan-club/application')).toMatchObject({
      kind: 'match',
      route: { method: 'POST', pattern: '/me/fan-club/application', writes: true },
    });
    expect(matchRoute(API_ROUTES, 'DELETE', '/me/fan-club/application')).toMatchObject({
      kind: 'match',
      route: { method: 'DELETE', pattern: '/me/fan-club/application', writes: true },
    });
  });

  it('os métodos errados são 405 com os aceitos', () => {
    expect(matchRoute(API_ROUTES, 'POST', '/me/fan-club')).toEqual({
      kind: 'method_not_allowed',
      allow: ['GET'],
    });
    expect(matchRoute(API_ROUTES, 'PUT', '/me/fan-club/artists')).toEqual({
      kind: 'method_not_allowed',
      allow: ['GET'],
    });
    expect(matchRoute(API_ROUTES, 'GET', '/me/fan-club/application')).toEqual({
      kind: 'method_not_allowed',
      allow: ['POST', 'DELETE'],
    });
    // Desde a etapa 2, o novo aceite do regulamento (PUT).
    expect(matchRoute(API_ROUTES, 'GET', '/me/fan-club/rules')).toEqual({
      kind: 'method_not_allowed',
      allow: ['PUT'],
    });
  });
});

describe('rotas do fã-clube (seção 34, etapa 2)', () => {
  it('as publicações, a página, a lista do artista e a denúncia não se confundem', () => {
    const cases: [string, string, string, boolean, Record<string, string>][] = [
      ['PUT', '/me/fan-club/rules', '/me/fan-club/rules', true, {}],
      ['GET', '/me/fan-club/posts', '/me/fan-club/posts', false, {}],
      ['POST', '/me/fan-club/posts', '/me/fan-club/posts', true, {}],
      ['POST', '/me/fan-club/upload', '/me/fan-club/upload', true, {}],
      ['DELETE', '/me/fan-club/posts/pub1', '/me/fan-club/posts/:postId', true, { postId: 'pub1' }],
      [
        'GET',
        '/artists/nettobrito/fan-clubs',
        '/artists/:artistId/fan-clubs',
        false,
        { artistId: 'nettobrito' },
      ],
      ['GET', '/fan-clubs/clube1', '/fan-clubs/:clubId', false, { clubId: 'clube1' }],
      ['GET', '/fan-clubs/clube1/posts', '/fan-clubs/:clubId/posts', false, { clubId: 'clube1' }],
      [
        'POST',
        '/fan-club-posts/pub1/report',
        '/fan-club-posts/:postId/report',
        true,
        { postId: 'pub1' },
      ],
    ];
    for (const [method, path, pattern, writes, params] of cases) {
      expect(matchRoute(API_ROUTES, method, path), `${method} ${path}`).toMatchObject({
        kind: 'match',
        route: { method, pattern, writes },
        params,
      });
    }
  });

  it('os métodos errados são 405 com os aceitos', () => {
    expect(matchRoute(API_ROUTES, 'PUT', '/me/fan-club/posts')).toEqual({
      kind: 'method_not_allowed',
      allow: ['GET', 'POST'],
    });
    expect(matchRoute(API_ROUTES, 'GET', '/me/fan-club/upload')).toEqual({
      kind: 'method_not_allowed',
      allow: ['POST'],
    });
    expect(matchRoute(API_ROUTES, 'GET', '/me/fan-club/posts/pub1')).toEqual({
      kind: 'method_not_allowed',
      allow: ['DELETE'],
    });
    expect(matchRoute(API_ROUTES, 'DELETE', '/fan-clubs/clube1')).toEqual({
      kind: 'method_not_allowed',
      allow: ['GET'],
    });
    expect(matchRoute(API_ROUTES, 'GET', '/fan-club-posts/pub1/report')).toEqual({
      kind: 'method_not_allowed',
      allow: ['POST'],
    });
    // Desde a Fase 2 (seção 37, etapa 1 de 37.13), a publicação tem rota própria, só de leitura.
    expect(matchRoute(API_ROUTES, 'GET', '/fan-club-posts/pub1')).toMatchObject({
      kind: 'match',
      route: { method: 'GET', pattern: '/fan-club-posts/:postId', writes: false },
      params: { postId: 'pub1' },
    });
    expect(matchRoute(API_ROUTES, 'DELETE', '/fan-club-posts/pub1')).toEqual({
      kind: 'method_not_allowed',
      allow: ['GET'],
    });
  });
});

describe('rotas do fã-clube (seção 34, etapa 3)', () => {
  it('os números do gestor não se confundem com o estado nem com as publicações', () => {
    expect(matchRoute(API_ROUTES, 'GET', '/me/fan-club/numbers')).toMatchObject({
      kind: 'match',
      route: { method: 'GET', pattern: '/me/fan-club/numbers', writes: false },
      params: {},
    });
    expect(matchRoute(API_ROUTES, 'POST', '/me/fan-club/numbers')).toEqual({
      kind: 'method_not_allowed',
      allow: ['GET'],
    });
  });

  it('o link do fã-clube (fanclub:<id>) chega decodificado na rota dos links', () => {
    expect(matchRoute(API_ROUTES, 'PUT', '/me/invite/links/fanclub%3Aclube1')).toMatchObject({
      kind: 'match',
      route: { method: 'PUT', pattern: '/me/invite/links/:linkId' },
      params: { linkId: 'fanclub:clube1' },
    });
  });
});

describe('rotas do fã-clube (seção 34, etapa 4)', () => {
  it('seguir, deixar de seguir, os seguidos e a Início não se confundem com o fã-clube', () => {
    const cases: [string, string, string, boolean, Record<string, string>][] = [
      [
        'PUT',
        '/me/fan-club-follows/clube1',
        '/me/fan-club-follows/:clubId',
        true,
        { clubId: 'clube1' },
      ],
      [
        'DELETE',
        '/me/fan-club-follows/clube1',
        '/me/fan-club-follows/:clubId',
        true,
        { clubId: 'clube1' },
      ],
      ['GET', '/me/fan-club-follows', '/me/fan-club-follows', false, {}],
      ['GET', '/me/fan-club-feed', '/me/fan-club-feed', false, {}],
    ];
    for (const [method, path, pattern, writes, params] of cases) {
      expect(matchRoute(API_ROUTES, method, path), `${method} ${path}`).toMatchObject({
        kind: 'match',
        route: { method, pattern, writes },
        params,
      });
    }
  });

  it('os métodos errados são 405 com os aceitos', () => {
    expect(matchRoute(API_ROUTES, 'GET', '/me/fan-club-follows/clube1')).toEqual({
      kind: 'method_not_allowed',
      allow: ['PUT', 'DELETE'],
    });
    expect(matchRoute(API_ROUTES, 'POST', '/me/fan-club-follows')).toEqual({
      kind: 'method_not_allowed',
      allow: ['GET'],
    });
    expect(matchRoute(API_ROUTES, 'POST', '/me/fan-club-feed')).toEqual({
      kind: 'method_not_allowed',
      allow: ['GET'],
    });
    expect(matchRoute(API_ROUTES, 'GET', '/me/fan-club-feed/clube1').kind).toBe('not_found');
  });
});

describe('rotas da Fase 2 do fã-clube (seção 37, etapa 1 de 37.13)', () => {
  it('a publicação, os comentários e a reação não se confundem com a denúncia', () => {
    const cases: [string, string, string, boolean, Record<string, string>][] = [
      ['GET', '/fan-club-posts/pub1', '/fan-club-posts/:postId', false, { postId: 'pub1' }],
      [
        'GET',
        '/fan-club-posts/pub1/comments',
        '/fan-club-posts/:postId/comments',
        false,
        { postId: 'pub1' },
      ],
      [
        'POST',
        '/fan-club-posts/pub1/comments',
        '/fan-club-posts/:postId/comments',
        true,
        { postId: 'pub1' },
      ],
      [
        'PUT',
        '/fan-club-posts/pub1/reaction',
        '/fan-club-posts/:postId/reaction',
        true,
        { postId: 'pub1' },
      ],
      [
        'DELETE',
        '/fan-club-posts/pub1/reaction',
        '/fan-club-posts/:postId/reaction',
        true,
        { postId: 'pub1' },
      ],
      [
        'POST',
        '/fan-club-posts/pub1/report',
        '/fan-club-posts/:postId/report',
        true,
        { postId: 'pub1' },
      ],
    ];
    for (const [method, path, pattern, writes, params] of cases) {
      expect(matchRoute(API_ROUTES, method, path), `${method} ${path}`).toMatchObject({
        kind: 'match',
        route: { method, pattern, writes },
        params,
      });
    }
  });

  it('os métodos errados são 405 com os aceitos', () => {
    expect(matchRoute(API_ROUTES, 'PUT', '/fan-club-posts/pub1/comments')).toEqual({
      kind: 'method_not_allowed',
      allow: ['GET', 'POST'],
    });
    expect(matchRoute(API_ROUTES, 'GET', '/fan-club-posts/pub1/reaction')).toEqual({
      kind: 'method_not_allowed',
      allow: ['PUT', 'DELETE'],
    });
    expect(matchRoute(API_ROUTES, 'POST', '/fan-club-posts/pub1/reaction')).toEqual({
      kind: 'method_not_allowed',
      allow: ['PUT', 'DELETE'],
    });
    // As respostas são a mesma rota, com o `?replyTo=`: não há caminho por comentário.
    expect(matchRoute(API_ROUTES, 'GET', '/fan-club-posts/pub1/comments/c1').kind).toBe(
      'not_found',
    );
  });
});

describe('a rota das sugestões do @ (seção 37, etapa 2 de 37.13)', () => {
  it('as sugestões são do fã-clube, só de leitura, e não se confundem com a página nem com as publicações', () => {
    const cases: [string, string, string, boolean, Record<string, string>][] = [
      [
        'GET',
        '/fan-clubs/clube1/mentions',
        '/fan-clubs/:clubId/mentions',
        false,
        { clubId: 'clube1' },
      ],
      ['GET', '/fan-clubs/clube1/posts', '/fan-clubs/:clubId/posts', false, { clubId: 'clube1' }],
      ['GET', '/fan-clubs/clube1', '/fan-clubs/:clubId', false, { clubId: 'clube1' }],
    ];
    for (const [method, path, pattern, writes, params] of cases) {
      expect(matchRoute(API_ROUTES, method, path), `${method} ${path}`).toMatchObject({
        kind: 'match',
        route: { method, pattern, writes },
        params,
      });
    }
    expect(matchRoute(API_ROUTES, 'POST', '/fan-clubs/clube1/mentions')).toEqual({
      kind: 'method_not_allowed',
      allow: ['GET'],
    });
    // A busca vai no `?q=`: não há caminho por @, nem sugestão por publicação.
    expect(matchRoute(API_ROUTES, 'GET', '/fan-clubs/clube1/mentions/bia').kind).toBe('not_found');
    expect(matchRoute(API_ROUTES, 'GET', '/fan-club-posts/pub1/mentions').kind).toBe('not_found');
  });
});

describe('as rotas da moderação dos comentários (seção 37, etapa 3 de 37.13)', () => {
  it('a denúncia e o pedido de revisão são do comentário; o ocultar do gestor mora no "Meu fã-clube"', () => {
    const cases: [string, string, string, boolean, Record<string, string>][] = [
      [
        'POST',
        '/fan-club-comments/c1/report',
        '/fan-club-comments/:commentId/report',
        true,
        { commentId: 'c1' },
      ],
      [
        'POST',
        '/fan-club-comments/c1/review',
        '/fan-club-comments/:commentId/review',
        true,
        { commentId: 'c1' },
      ],
      [
        'PUT',
        '/me/fan-club/hidden-comments/c1',
        '/me/fan-club/hidden-comments/:commentId',
        true,
        { commentId: 'c1' },
      ],
      [
        'DELETE',
        '/me/fan-club/hidden-comments/c1',
        '/me/fan-club/hidden-comments/:commentId',
        true,
        { commentId: 'c1' },
      ],
      // A denúncia da publicação não se confunde com a do comentário.
      [
        'POST',
        '/fan-club-posts/c1/report',
        '/fan-club-posts/:postId/report',
        true,
        { postId: 'c1' },
      ],
    ];
    for (const [method, path, pattern, writes, params] of cases) {
      expect(matchRoute(API_ROUTES, method, path), `${method} ${path}`).toMatchObject({
        kind: 'match',
        route: { method, pattern, writes },
        params,
      });
    }
  });

  it('os métodos errados são 405 com os aceitos; não há leitura de um comentário pelo id', () => {
    expect(matchRoute(API_ROUTES, 'GET', '/fan-club-comments/c1/report')).toEqual({
      kind: 'method_not_allowed',
      allow: ['POST'],
    });
    expect(matchRoute(API_ROUTES, 'PUT', '/fan-club-comments/c1/review')).toEqual({
      kind: 'method_not_allowed',
      allow: ['POST'],
    });
    expect(matchRoute(API_ROUTES, 'POST', '/me/fan-club/hidden-comments/c1')).toEqual({
      kind: 'method_not_allowed',
      allow: ['PUT', 'DELETE'],
    });
    expect(matchRoute(API_ROUTES, 'GET', '/fan-club-comments/c1').kind).toBe('not_found');
    // A lista dos ocultos não tem rota: o gestor os vê na lista da publicação.
    expect(matchRoute(API_ROUTES, 'GET', '/me/fan-club/hidden-comments').kind).toBe('not_found');
  });

  it('a API tem 80 rotas: as 64 de antes, as 10 da Fase 2 (5 da etapa 1, 1 da etapa 2 e 4 da etapa 3), a do Suporte (seção 38), as 2 do check-in diário (seção 40) e as 3 da cópia dos dados (32.20)', () => {
    expect(API_ROUTES).toHaveLength(80);
  });
});

describe('rotas do check-in diário (seção 40)', () => {
  it('GET /me/checkin só lê e POST /me/checkin grava; os outros métodos são 405', () => {
    expect(matchRoute(API_ROUTES, 'GET', '/me/checkin')).toMatchObject({
      kind: 'match',
      route: { method: 'GET', pattern: '/me/checkin', writes: false },
      params: {},
    });
    expect(matchRoute(API_ROUTES, 'POST', '/me/checkin')).toMatchObject({
      kind: 'match',
      route: { method: 'POST', pattern: '/me/checkin', writes: true },
      params: {},
    });
    for (const method of ['PUT', 'DELETE']) {
      expect(matchRoute(API_ROUTES, method, '/me/checkin')).toEqual({
        kind: 'method_not_allowed',
        allow: ['GET', 'POST'],
      });
    }
  });

  it('/me/checkin convive com as rotas de me e não tem filha', () => {
    for (const path of ['/me/wallet', '/me/progress', '/me/ledger', '/me/achievements']) {
      expect(matchRoute(API_ROUTES, 'GET', path)).toMatchObject({
        kind: 'match',
        route: { pattern: path },
      });
    }
    expect(matchRoute(API_ROUTES, 'GET', '/me/checkin/').kind).toBe('match');
    expect(matchRoute(API_ROUTES, 'GET', '/me/checkin/2026-11-10').kind).toBe('not_found');
    expect(matchRoute(API_ROUTES, 'POST', '/checkin').kind).toBe('not_found');
  });

  it('as duas vêm depois da do Suporte, antes das da cópia dos dados (32.20)', () => {
    expect(API_ROUTES.slice(-6, -3).map((route) => `${route.method} ${route.pattern}`)).toEqual([
      'POST /me/support',
      'GET /me/checkin',
      'POST /me/checkin',
    ]);
  });
});

describe('rotas da cópia dos dados pelo próprio fã (32.20, UP-64)', () => {
  it('o POST grava; o começo e as páginas só leem; os outros métodos são 405', () => {
    expect(matchRoute(API_ROUTES, 'POST', '/me/data-export')).toMatchObject({
      kind: 'match',
      route: { method: 'POST', pattern: '/me/data-export', writes: true },
      params: {},
    });
    expect(matchRoute(API_ROUTES, 'GET', '/me/data-export')).toMatchObject({
      kind: 'match',
      route: { method: 'GET', pattern: '/me/data-export', writes: false },
    });
    expect(matchRoute(API_ROUTES, 'GET', '/me/data-export/extrato')).toMatchObject({
      kind: 'match',
      route: { method: 'GET', pattern: '/me/data-export/:part', writes: false },
      params: { part: 'extrato' },
    });
    expect(matchRoute(API_ROUTES, 'DELETE', '/me/data-export')).toMatchObject({
      kind: 'method_not_allowed',
      allow: ['POST', 'GET'],
    });
    expect(matchRoute(API_ROUTES, 'POST', '/me/data-export/extrato')).toMatchObject({
      kind: 'method_not_allowed',
      allow: ['GET'],
    });
  });

  it('sem uid no caminho: nenhuma rota lê os dados de outro fã', () => {
    expect(matchRoute(API_ROUTES, 'GET', '/me/data-export/extrato/uid-bia').kind).toBe('not_found');
    expect(matchRoute(API_ROUTES, 'GET', '/fans/uid-bia/data-export').kind).toBe('not_found');
  });

  it('as três vêm no fim da tabela, depois das do check-in', () => {
    expect(API_ROUTES.slice(-3).map((route) => `${route.method} ${route.pattern}`)).toEqual([
      'POST /me/data-export',
      'GET /me/data-export',
      'GET /me/data-export/:part',
    ]);
  });
});
