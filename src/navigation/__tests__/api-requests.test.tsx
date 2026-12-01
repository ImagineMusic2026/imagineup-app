import { FlashList } from '@shopify/flash-list';
import {
  focusManager,
  onlineManager,
  QueryClientProvider,
  type QueryClient,
} from '@tanstack/react-query';
import type { AxiosRequestConfig } from 'axios';
import { router, Stack } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { getDoc, onSnapshot } from 'firebase/firestore';
import { AccessibilityInfo, AppState, Text, View, type AppStateStatus } from 'react-native';

import TabStackLayout, {
  unstable_settings as tabStackSettings,
} from '@/app/(tabs)/(inicio,explorar,ranking,perfil)/_layout';
import ArtistRoute from '@/app/(tabs)/(inicio,explorar,ranking,perfil)/artista/[artistaId]';
import ExploreRoute from '@/app/(tabs)/(explorar)/explorar';
import HomeRoute from '@/app/(tabs)/(inicio)/index';
import ProfileRoute from '@/app/(tabs)/(perfil)/perfil';
import RankingRoute from '@/app/(tabs)/(ranking)/ranking';
import TabsLayout from '@/app/(tabs)/_layout';
import PostRoute from '@/app/post/[postId]';
import {
  buildAgendaPageFixture,
  buildArtistAgendaPageFixture,
  rsvpFixture,
} from '@/domains/agenda/fixtures';
import { registerAgendaMutationDefaults } from '@/domains/agenda';
import { registerArtistMutationDefaults } from '@/domains/artists';
import {
  buildArtistDetailsFixture,
  buildArtistsFixture,
  buildFanCentralsFixture,
} from '@/domains/artists/fixtures';
import { checkinFixture } from '@/domains/checkin';
import { fanClubFixture } from '@/domains/fan-club/fixtures';
import { buildDailyMissionFixture, buildMissionsFixture } from '@/domains/missions/fixtures';
import { registerPostMutationDefaults } from '@/domains/posts';
import {
  buildArtistPostsPageFixture,
  buildCommentsPageFixture,
  buildFeedPageFixture,
  findPostFixture,
} from '@/domains/posts/fixtures';
import { profileKeys, registerProfileQueryDefaults, type Wallet } from '@/domains/profile';
import {
  buildLedgerPageFixture,
  buildMyAchievementsFixture,
  buildMyInviteFixture,
  buildMyProgressFixture,
  buildWalletFixture,
} from '@/domains/profile/fixtures';
import { GLOBAL_SCOPE, type RankingScope } from '@/domains/ranking';
import {
  buildLeaderboardPageFixture,
  buildMyRankFixture,
  buildSeasonFixture,
} from '@/domains/ranking/fixtures';
import { api } from '@/services/api';
import { ApiError } from '@/services/api/errors';
import { fixtureNow, setFixtureNow } from '@/services/fixtures';
import { haptics } from '@/services/haptics';
import { setupReactQueryForReactNative } from '@/services/query';
import { createQueryClient } from '@/services/query/client';
import { usePreferencesStore } from '@/stores/preferences';
import { useSessionStore } from '@/stores/session';

// Quantos pedidos a `api` recebe na abertura fria, na volta ao app, numa
// curtida e em três dias de uso (o estudo de custo de 30/11/2026, seção 44 de
// docs/arquitetura-api.md). As abas, a Início, a Explorar, o Ranking, o
// Perfil, a central e o post são os de verdade, e o axios falso responde cada
// rota com as fixtures do domínio dela, como o servidor responderia: o que se
// conta aqui são as chamadas do axios, uma por pedido. A versão mínima (`GET
// /app/version`) é do `_layout` raiz, fora desta árvore: 1 pedido a mais na
// abertura, antes e depois, e a cada volta passados 30 min. O "antes" de cada
// teste foi medido com este mesmo arquivo sobre a `main` `b8bb8f6`.

// O build do Firebase que o Jest resolve é ESM; as telas só leem o perfil.
jest.mock('firebase/app', () => ({ FirebaseError: class FirebaseError extends Error {} }));
jest.mock('firebase/auth', () => ({}));
jest.mock('firebase/firestore', () => ({
  doc: jest.fn((_db: unknown, ...path: string[]) => path.join('/')),
  getDoc: jest.fn(),
  onSnapshot: jest.fn(),
}));
jest.mock('@/firebase', () => ({
  getFirebaseAuth: () => ({}),
  getDb: () => ({}),
  isFirebaseConfigured: true,
}));
jest.mock('@/services/api', () => ({
  api: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
    request: jest.fn(),
  },
}));
jest.mock('@/config/env', () => ({
  firebaseEnv: null,
  apiUrl: undefined,
  firebaseEmulatorHost: undefined,
}));
// Todos os domínios na API, como na produção.
jest.mock('@/config/data-source', () => ({
  sourceOf: () => 'api',
  usesFixtures: () => false,
}));

// Sem layout nativo no Jest, a FlashList não mede nada e não desenha item nenhum.
jest.mock('@shopify/flash-list/dist/recyclerview/utils/measureLayout', () => {
  const actual = jest.requireActual('@shopify/flash-list/dist/recyclerview/utils/measureLayout');
  const screenSize = { x: 0, y: 0, width: 402, height: 874 };
  return {
    ...actual,
    measureParentSize: jest.fn(() => screenSize),
    measureFirstChildLayout: jest.fn(() => screenSize),
    // Um post alto como no aparelho: a primeira página do mural enche a tela.
    measureItemLayout: jest.fn(() => ({ x: 0, y: 0, width: 402, height: 400 })),
  };
});

// Terça, 1º de dezembro de 2026, 20 h.
const NOW = new Date(2026, 11, 1, 20, 0);

const profileSnapshot = {
  exists: () => true,
  data: () => ({ displayName: 'Camila Ribeiro', username: 'camilarib', city: null }),
  metadata: { fromCache: false },
};

/** O que a curtida que rende pontos responde: 10 pontos e a missão de curtidas andou. */
const LIKE_WITH_POINTS = {
  pointsAwarded: 10,
  completedMissions: [],
  levelUp: null,
  unlockedAchievements: [],
  missionsChanged: true,
};

/** Os pedidos, na ordem: `GET /feed?cursor=10`, `PUT /posts/p1/like`. */
let requests: string[] = [];
/** Rotas que o teste não sabe responder: a tabela abaixo precisa delas. */
let unknownRoutes: string[] = [];

function describeRequest(method: string, url: string, params?: Record<string, unknown>): string {
  const query = Object.entries(params ?? {})
    .filter(([, value]) => value !== null && value !== undefined)
    .map(([key, value]) => `${key}=${String(value)}`)
    .join('&');
  return `${method.toUpperCase()} ${url}${query ? `?${query}` : ''}`;
}

const scopeOf = (params: Record<string, unknown>): RankingScope =>
  typeof params.artistId === 'string'
    ? { kind: 'artist', artistId: params.artistId }
    : GLOBAL_SCOPE;

/** A resposta de cada leitura, pelas fixtures do domínio. */
function answerGet(url: string, params: Record<string, unknown>): unknown {
  const now = fixtureNow();
  const cursor = typeof params.cursor === 'string' ? params.cursor : null;
  switch (url) {
    case '/feed':
      return buildFeedPageFixture(now, cursor);
    case '/missions/daily':
      return { mission: buildDailyMissionFixture(now) };
    case '/missions':
      return buildMissionsFixture(now);
    case '/me/centrals':
      return buildFanCentralsFixture();
    case '/me/rsvps':
      return rsvpFixture.mine();
    case '/me/invite':
      return buildMyInviteFixture();
    case '/me/checkin':
      return checkinFixture.state();
    case '/me/fan-club':
      return fanClubFixture.mine();
    case '/me/fan-club-feed':
      return fanClubFixture.feed(cursor);
    case '/artists':
      return buildArtistsFixture();
    case '/agenda':
      return typeof params.artistId === 'string'
        ? buildArtistAgendaPageFixture(now, params.artistId, cursor)
        : buildAgendaPageFixture(now, cursor);
    case '/ranking/season':
      return { season: buildSeasonFixture(now) };
    case '/ranking':
      return buildLeaderboardPageFixture(scopeOf(params), cursor);
    case '/me/rank':
      return buildMyRankFixture(scopeOf(params));
    case '/me/wallet':
      return buildWalletFixture();
    case '/me/progress':
      return buildMyProgressFixture();
    case '/me/achievements':
      return buildMyAchievementsFixture(now);
    case '/me/ledger':
      return buildLedgerPageFixture(now, cursor);
    default:
      break;
  }
  const comments = /^\/posts\/([^/]+)\/comments$/.exec(url);
  if (comments?.[1]) return buildCommentsPageFixture(now, decodeURIComponent(comments[1]), cursor);
  const post = /^\/posts\/([^/]+)$/.exec(url);
  if (post?.[1]) return findPostFixture(now, decodeURIComponent(post[1]));
  const artistPosts = /^\/artists\/([^/]+)\/posts$/.exec(url);
  if (artistPosts?.[1]) {
    return buildArtistPostsPageFixture(now, decodeURIComponent(artistPosts[1]), cursor);
  }
  const artistClubs = /^\/artists\/([^/]+)\/fan-clubs$/.exec(url);
  if (artistClubs?.[1])
    return fanClubFixture.artistClubs(decodeURIComponent(artistClubs[1]), cursor);
  const artist = /^\/artists\/([^/]+)$/.exec(url);
  if (artist?.[1]) return buildArtistDetailsFixture(decodeURIComponent(artist[1]));
  unknownRoutes.push(url);
  throw new ApiError('notFound', `rota sem resposta no teste: ${url}`, 404, 'not_found');
}

function mockApi(): void {
  jest.mocked(api.get).mockImplementation(async (url: string, config?: AxiosRequestConfig) => {
    const params = (config?.params ?? {}) as Record<string, unknown>;
    requests.push(describeRequest('GET', url, params));
    return { data: answerGet(url, params) } as never;
  });
  jest.mocked(api.request).mockImplementation(async (config) => {
    const url = config.url ?? '';
    requests.push(describeRequest(config.method ?? 'GET', url));
    if (/^\/posts\/[^/]+\/like$/.test(url)) return { data: LIKE_WITH_POINTS } as never;
    unknownRoutes.push(url);
    throw new ApiError('notFound', `rota sem resposta no teste: ${url}`, 404, 'not_found');
  });
  jest
    .mocked(api.post)
    .mockImplementation(async (url: string, _body?: unknown, config?: AxiosRequestConfig) => {
      requests.push(describeRequest('POST', url));
      if (url === '/me/checkin') {
        // O check-in de hoje rende 5 pontos, como o do servidor (o de exemplo,
        // com a carteira na API, não rende).
        const key = String(config?.headers?.['Idempotency-Key'] ?? 'sem-chave');
        return { data: { ...checkinFixture.checkin(key), pointsAwarded: 5 } } as never;
      }
      unknownRoutes.push(url);
      throw new ApiError('notFound', `rota sem resposta no teste: ${url}`, 404, 'not_found');
    });
  for (const method of ['put', 'delete'] as const) {
    jest.mocked(api[method]).mockImplementation(async (url: string) => {
      requests.push(describeRequest(method, url));
      unknownRoutes.push(url);
      throw new ApiError('notFound', `rota sem resposta no teste: ${url}`, 404, 'not_found');
    });
  }
}

let client: QueryClient;

function RootLayout() {
  return (
    <QueryClientProvider client={client}>
      <Stack screenOptions={{ headerShown: false }} />
    </QueryClientProvider>
  );
}

const label = (text: string) =>
  function Label() {
    return <Text>{text}</Text>;
  };

/** O app de verdade nas abas e no post; as outras telas, vazias. */
const appTree = {
  _layout: RootLayout,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/(inicio,explorar,ranking,perfil)/_layout': {
    default: TabStackLayout,
    unstable_settings: tabStackSettings,
  },
  '(tabs)/(inicio)/index': HomeRoute,
  '(tabs)/(explorar)/explorar': ExploreRoute,
  '(tabs)/(ranking)/ranking': RankingRoute,
  '(tabs)/(ranking)/missoes': label('missões'),
  '(tabs)/(ranking)/recompensas': label('recompensas'),
  '(tabs)/(explorar,ranking)/agenda': label('agenda'),
  '(tabs)/(perfil)/perfil': ProfileRoute,
  '(tabs)/(perfil)/ajustes': label('ajustes'),
  '(tabs)/(perfil)/extrato': label('extrato'),
  '(tabs)/(inicio,explorar,ranking,perfil)/artista/[artistaId]': ArtistRoute,
  '(tabs)/(inicio,explorar,ranking,perfil)/fa-clubes-do-artista/[artistaId]': label('fã-clubes'),
  'sair-da-central/[artistaId]': label('sair da central'),
  'fa-clube/[clubeId]': label('fã-clube'),
  'post/[postId]': PostRoute,
  'fa/[fanId]': label('perfil público'),
  convidar: label('convidar'),
  'editar-perfil': label('editar perfil'),
};

/**
 * Quem escuta o `AppState` (o React Query e as telas): o app volta para a
 * frente, ou sai dela, e todos ouvem, como no aparelho.
 */
const appStateListeners = new Set<(status: AppStateStatus) => void>();
let teardownQuery: () => void = () => undefined;

async function moveTo(status: AppStateStatus): Promise<void> {
  await act(async () => {
    for (const listener of [...appStateListeners]) listener(status);
  });
}

/**
 * Deixa o app assentar: as buscas respondem, os timers curtos andam (a entrada
 * das abas, a vizinha que monta 600 ms depois). Anda o relógio em passos
 * curtos, e não pelo `runOnlyPendingTimers`, que pularia para o timer da
 * virada do dia do check-in e deixaria tudo vencido.
 */
async function settle(ms = 3000): Promise<void> {
  for (let elapsed = 0; elapsed < ms; elapsed += 100) {
    await act(async () => {
      jest.advanceTimersByTime(100);
    });
  }
}

/** O grupo das abas aparece na tela e termina de entrar em fade. */
async function enterTabs(): Promise<void> {
  const group = screen
    .UNSAFE_getAllByType(View)
    .find((node) => node.props.needsOffscreenAlphaCompositing === true);
  if (!group) throw new Error('abas sem o grupo que entra em fade');
  fireEvent(group, 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, width: 402, height: 874 } },
  });
  await settle();
}

/** Os pedidos que saíram durante `run`. */
async function requestsDuring(run: () => Promise<void>): Promise<string[]> {
  const before = requests.length;
  await run();
  return requests.slice(before);
}

/** Abre o app na Início, a frio, com as abas assentadas. */
async function coldOpen(): Promise<void> {
  renderRouter(appTree, { initialUrl: '/' });
  await enterTabs();
}

/** O fã rola o mural da Início até a página seguinte chegar. */
async function scrollFeed(): Promise<void> {
  const feed = screen
    .UNSAFE_getAllByType(FlashList)
    .find(
      (list) =>
        Array.isArray(list.props.data) &&
        (list.props.data as unknown[]).some(
          (item) => typeof (item as { likeCount?: unknown }).likeCount === 'number',
        ),
    );
  if (!feed) throw new Error('mural não encontrado');
  await act(async () => {
    (feed.props.onEndReached as (() => void) | undefined)?.();
  });
  await settle();
}

/** Visita as quatro abas e volta à Início. */
async function visitAllTabs(): Promise<void> {
  for (const path of ['/explorar', '/ranking', '/perfil', '/'] as const) {
    await act(async () => {
      router.navigate(path);
    });
    await settle();
  }
}

/** O fã sai do app, volta depois de `ms`, e o app assenta. */
async function resumeAfter(ms: number): Promise<void> {
  await moveTo('background');
  jest.setSystemTime(Date.now() + ms);
  setFixtureNow(new Date(Date.now()));
  await moveTo('active');
  await settle();
}

/** Abre um post do mural e curte, com a resposta de 10 pontos: os pedidos da curtida. */
async function openPostAndLike(postId = 'p-clipe'): Promise<string[]> {
  await act(async () => {
    router.push(`/post/${postId}`);
  });
  await settle();
  return requestsDuring(async () => {
    fireEvent.press(await screen.findByTestId('post-like'));
    await settle();
  });
}

async function goBack(): Promise<void> {
  await act(async () => {
    router.back();
  });
  await settle();
}

/** Abre a página de uma central (1d) dentro da aba de agora. */
async function openCentral(artistId: string): Promise<void> {
  await act(async () => {
    router.push(`/artista/${artistId}`);
  });
  await settle();
}

/** O check-in de hoje pelo card que o ícone da saudação abre. */
async function checkIn(): Promise<void> {
  fireEvent.press(await screen.findByTestId('checkin-header-button'));
  await settle();
  fireEvent.press(await screen.findByTestId('checkin-action'));
  await settle();
}

beforeEach(() => {
  // O relógio falso parte de NOW, e o `renderRouter` o mantém: nada depende da data real.
  jest.useFakeTimers({ now: NOW });
  jest.clearAllMocks();
  requests = [];
  unknownRoutes = [];
  setFixtureNow(NOW);
  checkinFixture.reset();
  // O check-in está ligado para os fãs desde 26/11/2026.
  checkinFixture.setEnabled(true);
  client = createQueryClient({ mutations: { gcTime: Infinity } });
  registerPostMutationDefaults(client);
  registerAgendaMutationDefaults(client);
  registerArtistMutationDefaults(client);
  registerProfileQueryDefaults(client);
  mockApi();
  useSessionStore.setState({
    status: 'signedIn',
    user: {
      uid: 'uid-camila',
      email: 'camila@teste.imagineup',
      displayName: 'Camila Ribeiro',
      photoURL: null,
    },
    authHolds: 0,
  });
  usePreferencesStore.setState({
    hydrated: true,
    hasCompletedOnboarding: true,
    lastSessionUid: 'uid-camila',
  });
  jest.mocked(onSnapshot).mockReturnValue(() => undefined);
  jest.mocked(getDoc).mockResolvedValue(profileSnapshot as never);
  jest.spyOn(haptics, 'trigger').mockImplementation(() => undefined);
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
  jest
    .spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions')
    .mockImplementation(() => undefined);
  jest.spyOn(AppState, 'addEventListener').mockImplementation((type, listener) => {
    const onChange = listener as (status: AppStateStatus) => void;
    if (type === 'change') appStateListeners.add(onChange);
    return {
      remove: () => appStateListeners.delete(onChange),
    } as ReturnType<typeof AppState.addEventListener>;
  });
  teardownQuery = setupReactQueryForReactNative(client);
});

afterEach(() => {
  teardownQuery();
  appStateListeners.clear();
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  setFixtureNow(null);
  checkinFixture.reset();
  client.clear();
  jest.restoreAllMocks();
  jest.useRealTimers();
  expect(unknownRoutes).toEqual([]);
});

/** Os pedidos que saíram, sem contar a ordem (as buscas paralelas chegam em qualquer uma). */
function expectRequests(actual: string[], expected: string[]): void {
  expect([...actual].sort()).toEqual([...expected].sort());
}

/** O que a Início pede: a missão do dia, as centrais, o check-in, o mural e o resto da tela. */
const HOME = [
  'GET /missions/daily',
  'GET /me/centrals',
  'GET /me/checkin',
  'GET /feed',
  'GET /me/rsvps',
  'GET /me/fan-club-feed',
];

// Os números de antes, medidos neste arquivo sobre a `main` `b8bb8f6` (sem a
// versão mínima, 1 pedido a mais nos dois lados na abertura e nas voltas
// passados 30 min), estão em cada teste e na seção 44 da nota.
describe('pedidos à api (estudo de custo de 30/11/2026)', () => {
  it('abertura fria: só a Início, sem a Explorar pré-carregada (antes, 10)', async () => {
    const sent = await requestsDuring(coldOpen);
    expectRequests(sent, [...HOME, 'GET /me/fan-club', 'GET /me/invite']);
  });

  it('volta ao app depois de 61 s: o mural (só a 1ª página), o fã-clube e o check-in (antes, 10)', async () => {
    await coldOpen();
    await scrollFeed();
    const sent = await requestsDuring(() => resumeAfter(61_000));
    expectRequests(sent, ['GET /feed', 'GET /me/fan-club-feed', 'GET /me/checkin']);
  });

  it('volta ao app depois de 6 min: só a Início, com o mural na 1ª página (antes, 10)', async () => {
    await coldOpen();
    await scrollFeed();
    const sent = await requestsDuring(() => resumeAfter(6 * 60_000));
    expectRequests(sent, HOME);
  });

  it('volta ao app depois de 6 min com as quatro abas visitadas: só a aba à vista (antes, 16)', async () => {
    await coldOpen();
    await scrollFeed();
    // A Explorar busca na primeira vez à vista, e não mais na abertura.
    const visits = await requestsDuring(visitAllTabs);
    expectRequests(visits, [
      'GET /agenda',
      'GET /artists',
      'GET /ranking/season',
      'GET /ranking',
      'GET /me/rank',
      'GET /me/achievements',
      'GET /me/progress',
      'GET /me/wallet',
    ]);
    const sent = await requestsDuring(() => resumeAfter(6 * 60_000));
    expectRequests(sent, HOME);
  }, 20_000);

  it('curtida que rende pontos no post aberto da Início (antes, 4)', async () => {
    await coldOpen();
    const sent = await openPostAndLike();
    // A curtida, e o que a Início (aba à vista, por baixo do post) mostra dela.
    expectRequests(sent, ['PUT /posts/p-clipe/like', 'GET /missions/daily', 'GET /me/centrals']);
  });

  it('curtida que rende pontos com as quatro abas visitadas (antes, 9)', async () => {
    await coldOpen();
    await visitAllTabs();
    const balance = client.getQueryData<Wallet>(profileKeys.wallet())?.balance ?? 0;
    const sent = await openPostAndLike();
    expectRequests(sent, ['PUT /posts/p-clipe/like', 'GET /missions/daily', 'GET /me/centrals']);
    await goBack();

    // O Perfil mostra o saldo com os pontos da resposta, sem buscar a carteira.
    const profile = await requestsDuring(async () => {
      await act(async () => {
        router.navigate('/perfil');
      });
      await settle();
    });
    expect(client.getQueryData<Wallet>(profileKeys.wallet())?.balance).toBe(balance + 10);
    expect(profile).not.toContain('GET /me/wallet');
    expect(profile).not.toContain('GET /me/progress');

    // O ranking, que a curtida mudou, busca quando o fã chega a ele.
    const ranking = await requestsDuring(async () => {
      await act(async () => {
        router.navigate('/ranking');
      });
      await settle();
    });
    expectRequests(ranking, ['GET /ranking/season', 'GET /ranking', 'GET /me/rank']);
  }, 20_000);

  it('dia do estudo: 2 aberturas, check-in, 1 central, 2 posts, 2 curtidas (antes, 39)', async () => {
    const sent = await requestsDuring(async () => {
      await coldOpen();
      await checkIn();
      await openPostAndLike('p-clipe');
      await goBack();
      await openCentral('nettobrito');
      await goBack();
      await resumeAfter(3 * 60 * 60_000);
      await openPostAndLike('p-texto');
      await goBack();
    });
    expect(sent).toHaveLength(33);
  }, 30_000);

  it('dia com voltas: as abas visitadas e quatro voltas ao app na Início (antes, 104)', async () => {
    const sent = await requestsDuring(async () => {
      await coldOpen();
      await visitAllTabs();
      await checkIn();
      await openPostAndLike('p-clipe');
      await goBack();
      await resumeAfter(2 * 60_000);
      await resumeAfter(10 * 60_000);
      await openPostAndLike('p-texto');
      await goBack();
      await resumeAfter(60 * 60_000);
      await resumeAfter(3 * 60 * 60_000);
    });
    expect(sent).toHaveLength(50);
  }, 30_000);

  it('dia que revisita todas as abas depois da volta: nunca mais que antes (antes, 46)', async () => {
    const sent = await requestsDuring(async () => {
      await coldOpen();
      await checkIn();
      await openPostAndLike('p-clipe');
      await goBack();
      await scrollFeed();
      await openPostAndLike('p-texto');
      await goBack();
      await visitAllTabs();
      await resumeAfter(3 * 60 * 60_000);
      await visitAllTabs();
    });
    expect(sent).toHaveLength(43);
  }, 30_000);
});
