import { QueryClient } from '@tanstack/react-query';

import { rankingKeys } from '@/domains/ranking/queries';
import type { Season } from '@/domains/ranking/types';

import { applyEarnedPoints } from '../earned-points';
import { profileKeys } from '../keys';
import type { MyProgress, Wallet } from '../types';

// Os pontos de uma ação entram na carteira e no progresso em cache pela
// própria resposta, sem buscar (seção 44 de docs/arquitetura-api.md).

jest.mock('firebase/app', () => ({ FirebaseError: class FirebaseError extends Error {} }));
jest.mock('firebase/auth', () => ({}));
jest.mock('firebase/firestore', () => ({}));
jest.mock('@/firebase', () => ({
  getFirebaseAuth: () => ({}),
  getDb: () => ({}),
  isFirebaseConfigured: true,
}));

const NOW = new Date(2026, 11, 1, 20, 0);

const WALLET: Wallet = {
  balance: 12_480,
  xp: 12_480,
  seasonPoints: 4_120,
  updatedAt: '2026-12-01T22:00:00.000Z',
};

const PURAINHA = { number: 7, name: 'Purainha', minXp: 10_000 };
const XODO = { number: 8, name: 'Xodó', minXp: 15_000 };

const PROGRESS: MyProgress = {
  xp: 12_480,
  level: PURAINHA,
  nextLevel: XODO,
  weekEarned: 840,
  stats: { linksCreated: 3, peopleBrought: 1, seasons: 2 },
};

const SEASON: Season = {
  id: 'sao-joao',
  name: 'São João',
  startsAt: '2026-11-01T03:00:00.000Z',
  endsAt: '2027-01-01T03:00:00.000Z',
  status: 'active',
  leaderTitle: null,
};

const NO_REWARDS = { completedMissions: [], levelUp: null, unlockedAchievements: [] };

let client: QueryClient;

const wallet = () => client.getQueryData<Wallet>(profileKeys.wallet());
const progress = () => client.getQueryData<MyProgress>(profileKeys.progress());
const invalidated = (queryKey: readonly unknown[]) =>
  client.getQueryState(queryKey)?.isInvalidated ?? false;

beforeEach(() => {
  jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  client.setQueryData(profileKeys.wallet(), WALLET);
  client.setQueryData(profileKeys.progress(), PROGRESS);
  client.setQueryData(profileKeys.ledger(), { pages: [], pageParams: [] });
});

afterEach(() => {
  client.clear();
  jest.useRealTimers();
});

describe('applyEarnedPoints', () => {
  it('soma os pontos no saldo, no XP e nos ganhos da semana, sem buscar a carteira', async () => {
    await applyEarnedPoints(client, { pointsAwarded: 15, ...NO_REWARDS });

    expect(wallet()).toEqual({ ...WALLET, balance: 12_495, xp: 12_495 });
    expect(progress()).toEqual({ ...PROGRESS, xp: 12_495, weekEarned: 855 });
    expect(invalidated(profileKeys.wallet())).toBe(false);
    expect(invalidated(profileKeys.progress())).toBe(false);
    // O extrato ganhou uma linha que só o servidor conhece: busca onde está à vista.
    expect(invalidated(profileKeys.ledger())).toBe(true);
  });

  it('o `updatedAt` fica o do servidor, para a loja comparar as devoluções', async () => {
    await applyEarnedPoints(client, { pointsAwarded: 15, ...NO_REWARDS });
    expect(wallet()?.updatedAt).toBe(WALLET.updatedAt);
  });

  it('com a temporada ativa em cache, os pontos dela sobem junto', async () => {
    client.setQueryData(rankingKeys.season(), SEASON);
    await applyEarnedPoints(client, { pointsAwarded: 15, ...NO_REWARDS });
    expect(wallet()?.seasonPoints).toBe(4_135);
  });

  it.each<[string, Season | null]>([
    ['sem temporada', null],
    ['com a temporada encerrada', { ...SEASON, status: 'ended' }],
    ['antes de a temporada começar', { ...SEASON, startsAt: '2026-12-10T03:00:00.000Z' }],
    ['depois do fim da temporada', { ...SEASON, endsAt: '2026-11-30T03:00:00.000Z' }],
  ])('%s, os pontos da temporada ficam como estão', async (_name, season) => {
    client.setQueryData(rankingKeys.season(), season);
    await applyEarnedPoints(client, { pointsAwarded: 15, ...NO_REWARDS });
    expect(wallet()?.seasonPoints).toBe(4_120);
    expect(wallet()?.balance).toBe(12_495);
  });

  it('com a subida de nível na resposta, o progresso busca de novo em vez de somar', async () => {
    await applyEarnedPoints(client, { pointsAwarded: 15, ...NO_REWARDS, levelUp: XODO });
    expect(progress()).toEqual(PROGRESS);
    expect(invalidated(profileKeys.progress())).toBe(true);
    // O saldo soma do mesmo jeito.
    expect(wallet()?.balance).toBe(12_495);
  });

  it('o ganho que passa do próximo nível, mesmo sem o `levelUp`, faz o progresso buscar de novo', async () => {
    await applyEarnedPoints(client, { pointsAwarded: 2_600 });
    expect(progress()).toEqual(PROGRESS);
    expect(invalidated(profileKeys.progress())).toBe(true);
  });

  it('no nível máximo, o progresso só soma', async () => {
    client.setQueryData(profileKeys.progress(), { ...PROGRESS, nextLevel: null });
    await applyEarnedPoints(client, { pointsAwarded: 100_000 });
    expect(progress()?.xp).toBe(112_480);
    expect(invalidated(profileKeys.progress())).toBe(false);
  });

  it('sem pontos, nada muda e nada busca', async () => {
    await applyEarnedPoints(client, { pointsAwarded: 0, ...NO_REWARDS });
    expect(wallet()).toEqual(WALLET);
    expect(progress()).toEqual(PROGRESS);
    expect(invalidated(profileKeys.ledger())).toBe(false);
  });

  it('sem a carteira nem o progresso em cache, não cria nenhum dos dois', async () => {
    client.clear();
    await applyEarnedPoints(client, { pointsAwarded: 15, ...NO_REWARDS });
    expect(wallet()).toBeUndefined();
    expect(progress()).toBeUndefined();
  });

  it('a busca da carteira que já ia sai antes: ela voltaria com o saldo de antes por cima da soma', async () => {
    let answer: (value: Wallet) => void = () => undefined;
    const fetching = client
      .fetchQuery({
        queryKey: profileKeys.wallet(),
        queryFn: () =>
          new Promise<Wallet>((resolve) => {
            answer = resolve;
          }),
        staleTime: 0,
      })
      .catch(() => undefined);

    await applyEarnedPoints(client, { pointsAwarded: 15, ...NO_REWARDS });
    answer(WALLET);
    await fetching;

    expect(wallet()?.balance).toBe(12_495);
  });
});
