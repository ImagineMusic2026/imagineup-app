import type { Firestore } from 'firebase-admin/firestore';
import { describe, expect, it, vi } from 'vitest';

import type { SeasonConfig } from '../points/config';
import type { Level, SeasonInfo } from '../points/model';
import type { ShownSeason } from './model';
import { liveCentralRank, profileView, readLeaderboard } from './service';

const SEASON: SeasonInfo = {
  id: 'temporada-sao-joao',
  name: 'São João',
  startsAt: 0,
  endsAt: Date.parse('2026-10-18T20:00:00.000Z'),
  leaderTitle: null,
  topTarget: 10,
  endedEarly: null,
};
const SHOWN: ShownSeason = { season: SEASON, source: 'live', status: 'active' };

/** Firestore falso: a transação só de leitura falha com o erro dado. */
function failingDb(error: Error): Firestore {
  return {
    runTransaction: vi.fn(async () => {
      throw error;
    }),
  } as unknown as Firestore;
}

describe('posição de "Suas centrais" (liveCentralRank)', () => {
  it('sem o índice (código 9, só em produção): null, com o erro e o link no log', async () => {
    const log = { error: vi.fn() };
    const missingIndex = Object.assign(
      new Error('9 FAILED_PRECONDITION: The query requires an index. https://console...'),
      { code: 9 },
    );
    const rank = await liveCentralRank(failingDb(missingIndex), 'uid-camila', SHOWN, 'nenho', log);
    expect(rank).toBeNull();
    expect(log.error).toHaveBeenCalledWith(expect.any(String), {
      artistId: 'nenho',
      error: expect.stringContaining('requires an index'),
    });
  });

  it('outro erro segue (a rota responde 500 como sempre)', async () => {
    const log = { error: vi.fn() };
    const busy = Object.assign(new Error('14 UNAVAILABLE'), { code: 14 });
    await expect(liveCentralRank(failingDb(busy), 'uid-camila', SHOWN, 'nenho', log)).rejects.toBe(
      busy,
    );
    expect(log.error).not.toHaveBeenCalled();
  });
});

describe('o perfil da linha (profileView)', () => {
  const snap = (data: Record<string, unknown> | undefined) =>
    ({ exists: data !== undefined, get: (field: string) => data?.[field] }) as never;

  it('nome, foto e cidade do perfil; texto vazio vale null', () => {
    expect(
      profileView(
        snap({ displayName: 'Camila Ribeiro', photoURL: '', city: 'Feira de Santana, BA' }),
      ),
    ).toEqual({ displayName: 'Camila Ribeiro', photoURL: null, city: 'Feira de Santana, BA' });
  });

  it('perfil que sumiu (conta sendo excluída): os três null, e a linha fica ("Fã" no app)', () => {
    expect(profileView(snap(undefined))).toEqual({ displayName: null, photoURL: null, city: null });
    expect(profileView(undefined)).toEqual({ displayName: null, photoURL: null, city: null });
  });
});

// --- Fases 2 e 3 (23.21): o nível na linha e a semana ------------------------------------

type Data = Record<string, unknown>;

/**
 * Firestore falso só do que a página do ranking lê: toda consulta devolve
 * `docs` (na ordem dada), e o getAll lê de `store` pelo caminho. O getAll
 * fica num vi.fn, para conferir que leitura a mais a página fez.
 */
function pageDb(docs: { path: string; data: Data }[], store: Record<string, Data> = {}) {
  const refOf = (path: string): unknown => {
    const parts = path.split('/');
    return {
      path,
      id: parts.at(-1),
      parent: { id: parts.at(-2), parent: parts.length > 2 ? { id: parts.at(-3) } : null },
      collection: (name: string) => collectionOf(`${path}/${name}`),
    };
  };
  const snapOf = (path: string, data: Data | undefined) => ({
    id: path.split('/').at(-1),
    ref: refOf(path),
    exists: data !== undefined,
    data: () => data,
    get: (field: string) => data?.[field],
  });
  const query: unknown = new Proxy(
    {},
    {
      get: (_target, prop) => {
        if (prop === 'then') return undefined;
        if (prop === 'get') return async () => ({ docs: docs.map((d) => snapOf(d.path, d.data)) });
        return () => query;
      },
    },
  );
  const collectionOf = (path: string) => ({
    doc: (id: string) => refOf(`${path}/${id}`),
    where: () => query,
    orderBy: () => query,
  });
  const getAll = vi.fn(async (...refs: { path: string }[]) =>
    refs.map((ref) => snapOf(ref.path, store[ref.path])),
  );
  const db = {
    collection: collectionOf,
    collectionGroup: () => query,
    runTransaction: async (fn: (tx: unknown) => unknown) =>
      fn({ get: (q: { get: () => unknown }) => q.get() }),
    getAll,
  };
  return { db: db as unknown as Firestore, getAll };
}

const LEVELS: Level[] = [
  { number: 1, name: 'Ouvinte', minXp: 0 },
  { number: 2, name: 'Fã', minXp: 100 },
  { number: 3, name: 'Fã de carteirinha', minXp: 500 },
];
// Quarta-feira, 7 de outubro de 2026, 15:00 de São Paulo (semana 2026-W41).
const WEDNESDAY = Date.parse('2026-10-07T18:00:00.000Z');
const LIVE: SeasonConfig = { version: 1, season: SEASON, next: null, lastClosed: null };
const rankWeek = { seasonId: SEASON.id, week: '2026-W41', position: 5 };

describe('o nível na linha (fase 2, 23.21)', () => {
  it('no geral ao vivo, pelo XP da própria carteira, sem leitura a mais', async () => {
    const { db, getAll } = pageDb([
      { path: 'wallets/uid-a', data: { seasonId: SEASON.id, seasonPoints: 50, xp: 600 } },
      { path: 'wallets/uid-b', data: { seasonId: SEASON.id, seasonPoints: 40, xp: 120 } },
      { path: 'wallets/uid-c', data: { seasonId: SEASON.id, seasonPoints: 30 } },
    ]);
    const page = await readLeaderboard(db, 'uid-b', LIVE, WEDNESDAY, { kind: 'global' }, null, {
      levels: LEVELS,
    });
    expect(page.items.map((item) => [item.userId, item.level, item.isMe])).toEqual([
      ['uid-a', 3, false],
      ['uid-b', 2, true],
      ['uid-c', 1, false],
    ]);
    // Um getAll só, o dos perfis.
    expect(getAll).toHaveBeenCalledTimes(1);
    expect(getAll.mock.calls[0]!.every((ref) => ref.path.startsWith('users/'))).toBe(true);
  });

  it('na temporada do arquivo, pelas carteiras num getAll; carteira que sumiu, null', async () => {
    const closed: SeasonConfig = {
      version: 2,
      season: null,
      next: null,
      lastClosed: { ...SEASON, endsAt: WEDNESDAY - 60_000, closedAt: WEDNESDAY - 30_000 },
    };
    const { db, getAll } = pageDb(
      [
        { path: 'seasons/x/standings/uid-a', data: { uid: 'uid-a', position: 1, points: 50 } },
        { path: 'seasons/x/standings/uid-b', data: { uid: 'uid-b', position: 2, points: 40 } },
      ],
      { 'wallets/uid-a': { xp: 600 } },
    );
    const page = await readLeaderboard(db, '', closed, WEDNESDAY, { kind: 'global' }, null, {
      levels: LEVELS,
    });
    expect(page.items.map((item) => [item.userId, item.level, item.change])).toEqual([
      ['uid-a', 3, 0],
      ['uid-b', null, 0],
    ]);
    expect(getAll).toHaveBeenCalledTimes(1);
    expect(getAll.mock.calls[0]!.map((ref) => ref.path)).toEqual([
      'wallets/uid-a',
      'wallets/uid-b',
    ]);
  });
});

describe('a página da semana (fase 3, 23.21)', () => {
  const docs = [
    {
      path: 'wallets/uid-a',
      data: {
        seasonId: SEASON.id,
        seasonPoints: 900,
        weekId: '2026-W41',
        weekPoints: 70,
        xp: 900,
        rankWeek,
      },
    },
    {
      path: 'wallets/uid-b',
      data: {
        seasonId: SEASON.id,
        seasonPoints: 300,
        weekId: '2026-W41',
        weekPoints: 60,
        xp: 300,
        rankWeek,
      },
    },
  ];

  it('lê os pontos da semana e a seta fica em 0', async () => {
    const { db } = pageDb(docs);
    const week = await readLeaderboard(db, '', LIVE, WEDNESDAY, { kind: 'global' }, null, {
      levels: LEVELS,
      period: 'week',
    });
    expect(week.items.map((item) => [item.position, item.points, item.change])).toEqual([
      [1, 70, 0],
      [2, 60, 0],
    ]);
    const season = await readLeaderboard(db, '', LIVE, WEDNESDAY, { kind: 'global' }, null, {
      levels: LEVELS,
    });
    expect(season.items.map((item) => [item.position, item.points, item.change])).toEqual([
      [1, 900, 4],
      [2, 300, 3],
    ]);
  });

  it('sem a temporada em andamento ao vivo, vazia sem ler nada', async () => {
    const ended: SeasonConfig = { ...LIVE, season: { ...SEASON, endsAt: WEDNESDAY - 1 } };
    const db = {
      collection: () => {
        throw new Error('leu o Firestore');
      },
    } as unknown as Firestore;
    for (const config of [ended, { ...LIVE, season: null }]) {
      await expect(
        readLeaderboard(db, '', config, WEDNESDAY, { kind: 'global' }, null, {
          levels: LEVELS,
          period: 'week',
        }),
      ).resolves.toEqual({ items: [], nextCursor: null });
    }
  });
});
