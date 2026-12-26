import { FlashList } from '@shopify/flash-list';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import {
  act,
  fireEvent,
  renderRouter,
  screen,
  testRouter,
  waitFor,
  within,
} from 'expo-router/testing-library';
import { AccessibilityInfo, Alert, Share, Text } from 'react-native';

import ArtistRoute from '@/app/(tabs)/(inicio,explorar,ranking,perfil)/artista/[artistaId]';
import LeaveCentralRoute from '@/app/sair-da-central/[artistaId]';
import { BrandBars } from '@/components/brand-bars';
import { VerifiedBadge } from '@/components/verified-badge';
import {
  artistKeys,
  type FanCentral,
  type JoinCentralResult,
  type LeaveCentralResult,
} from '@/domains/artists';
import { fetchArtist, joinCentral, leaveCentral } from '@/domains/artists/api';
import {
  buildArtistDetailsFixture,
  buildFanCentralsFixture,
  followFixture,
  JOIN_CENTRAL_POINTS,
} from '@/domains/artists/fixtures';
import { fetchArtistFanClubs, fetchMyFanClub } from '@/domains/fan-club/api';
import { fanClubFixture } from '@/domains/fan-club/fixtures';
import { missionKeys, missionsFixture } from '@/domains/missions';
import { buildMissionsFixture } from '@/domains/missions/fixtures';
import { t } from '@/i18n';
import { api } from '@/services/api';
import { ApiError } from '@/services/api/errors';
import { fixtureWallet, setFixtureNow } from '@/services/fixtures';
import { haptics } from '@/services/haptics';
import { createQueryClient } from '@/services/query/client';
import { resetRefusalAlerts } from '@/services/refusal-alert';
import { motion } from '@/theme';

// O build do Firebase que o Jest resolve é ESM; a página lê o nome do fã no perfil.
jest.mock('firebase/app', () => ({ FirebaseError: class FirebaseError extends Error {} }));
jest.mock('firebase/auth', () => ({}));
jest.mock('firebase/firestore', () => ({}));
jest.mock('@/firebase', () => ({
  getFirebaseAuth: () => ({}),
  getDb: () => ({}),
  isFirebaseConfigured: true,
}));
jest.mock('@/services/api', () => ({ api: { get: jest.fn() } }));
jest.mock('@/config/env', () => ({
  firebaseEnv: null,
  apiUrl: undefined,
  firebaseEmulatorHost: undefined,
}));
// Tudo nas fixtures; um teste põe as centrais na API (o modo misto do emulador).
let mockDomainSources: Record<string, 'api' | 'fixtures'> = {};
jest.mock('@/config/data-source', () => ({
  sourceOf: (domain: string) => mockDomainSources[domain] ?? 'fixtures',
  usesFixtures: () => true,
}));
// A central vem das fixtures; um teste faz a busca de novo falhar, e outro segura a entrada.
jest.mock('@/domains/artists/api', () => {
  const actual =
    jest.requireActual<typeof import('@/domains/artists/api')>('@/domains/artists/api');
  return {
    ...actual,
    fetchArtist: jest.fn(actual.fetchArtist),
    joinCentral: jest.fn(actual.joinCentral),
    leaveCentral: jest.fn(actual.leaveCentral),
  };
});

// Os fã-clubes também; um teste traz a `api` de antes da publicação deles (o 404).
jest.mock('@/domains/fan-club/api', () => {
  const actual =
    jest.requireActual<typeof import('@/domains/fan-club/api')>('@/domains/fan-club/api');
  return {
    ...actual,
    fetchMyFanClub: jest.fn(actual.fetchMyFanClub),
    fetchArtistFanClubs: jest.fn(actual.fetchArtistFanClubs),
  };
});

// Sem layout nativo no Jest, a FlashList não mede nada e não desenha item nenhum.
jest.mock('@shopify/flash-list/dist/recyclerview/utils/measureLayout', () => {
  const actual = jest.requireActual('@shopify/flash-list/dist/recyclerview/utils/measureLayout');
  const screenSize = { x: 0, y: 0, width: 402, height: 874 };
  return {
    ...actual,
    measureParentSize: jest.fn(() => screenSize),
    measureFirstChildLayout: jest.fn(() => screenSize),
    measureItemLayout: jest.fn(() => ({ x: 0, y: 0, width: 402, height: 60 })),
  };
});

// Relógio fixo, nas fixtures e na tela: terça, 29 de setembro de 2026, 20 h.
const NOW = new Date(2026, 8, 29, 20, 0);
const mockNow = NOW;
jest.mock('@/hooks/use-now', () => ({ useNow: () => mockNow }));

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

/** As abas com a 1d de verdade, pela própria rota, e as outras telas vazias. */
const appTree = {
  _layout: RootLayout,
  '(tabs)/_layout': () => <Tabs />,
  '(tabs)/(inicio,explorar,ranking,perfil)/_layout': {
    default: () => <Stack screenOptions={{ headerShown: false }} />,
    unstable_settings: {
      inicio: { anchor: 'index' },
      explorar: { anchor: 'explorar' },
      ranking: { anchor: 'ranking' },
      perfil: { anchor: 'perfil' },
    },
  },
  '(tabs)/(inicio)/index': label('home'),
  '(tabs)/(explorar)/explorar': label('explore'),
  '(tabs)/(ranking)/ranking': label('ranking'),
  '(tabs)/(perfil)/perfil': label('profile'),
  '(tabs)/(inicio,explorar,ranking,perfil)/artista/[artistaId]': ArtistRoute,
  'post/[postId]': label('post'),
  'sair-da-central/[artistaId]': LeaveCentralRoute,
  'fa/[fanId]': label('fan'),
  'fa-clube/[clubeId]': label('fan-club'),
};

type Router = ReturnType<typeof renderRouter>;
type StateNode = { routes?: { name: string; state?: StateNode }[] };

/** Rotas da pilha raiz (o nível de cima é o contêiner `__root`). */
const rootRoutes = (view: Router): string[] => {
  const container = view.getRouterState() as StateNode | undefined;
  return container?.routes?.[0]?.state?.routes?.map((route) => route.name) ?? [];
};

/** A aba visível (a grudada, quando a lista a desenha grudada), pelo nome. */
const tab = (name: string) => screen.getAllByLabelText(name).at(-1)!;
const hidden = { includeHiddenElements: true } as const;
const selected = (name: string) => tab(name).props.accessibilityState?.selected === true;

/** O que recebeu o foco do leitor de tela: o texto do cabeçalho ou o `testID`. */
const focused = () =>
  jest
    .mocked(AccessibilityInfo.sendAccessibilityEvent)
    .mock.calls.filter(([, event]) => event === 'focus')
    .map(([node]) => {
      const { props } = node as unknown as { props: { testID?: string; children?: unknown } };
      return props.testID ?? props.children;
    });

/** O foco sai quando a rolagem até as abas termina. */
const afterScroll = () => act(() => jest.advanceTimersByTime(motion.duration.slow));

async function openArtist(id: string) {
  const view = renderRouter(appTree, { initialUrl: `/artista/${id}` });
  await screen.findByTestId('artist-heading');
  return view;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => undefined);
  jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate'] });
  setFixtureNow(NOW);
  mockDomainSources = {};
  followFixture.reset();
  missionsFixture.reset();
  fixtureWallet.reset();
  fanClubFixture.reset();
  client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity, networkMode: 'always' },
      mutations: { gcTime: Infinity },
    },
  });
});

afterEach(() => {
  client.clear();
  onlineManager.setOnline(true);
  setFixtureNow(null);
  jest.useRealTimers();
});

describe('página do artista (1d)', () => {
  it('a capa diz quem é, os números vêm lidos por extenso e o fã já está na central do Netto', async () => {
    await openArtist('nettobrito');

    expect(
      screen.getByLabelText('Netto Brito, artista verificado, gestão oficial Imagine'),
    ).toBeTruthy();
    expect(screen.getByLabelText('412 mil fãs')).toBeTruthy();
    expect(screen.getByLabelText('1.284 posts')).toBeTruthy();
    expect(screen.getByLabelText('8,4 milhões de pontos da central')).toBeTruthy();
    expect(await screen.findByLabelText('Você está na central de Netto Brito')).toBeTruthy();
  });

  it('o nome da capa vai inteiro, com o selo colado à última palavra e sem as barras da marca', async () => {
    await openArtist('nettobrito');

    const heading = screen.getByTestId('artist-heading');
    // Numa linha só quando cabe: sem a quebra forçada no primeiro espaço (pedido do dono).
    const name = within(heading).getByText(/^Netto Brito/, hidden);
    expect(name).toHaveTextContent('Netto Brito\u2060', { exact: true });
    // O selo vai dentro do texto, depois do word joiner, que não deixa
    // a última palavra numa linha e o selo sozinho na de baixo.
    expect(within(name).UNSAFE_getByType(VerifiedBadge)).toBeTruthy();
    // As barras saíram a pedido do dono (26/12/2026).
    expect(within(name).UNSAFE_queryByType(BrandBars)).toBeNull();
  });

  it('as abas são Mural, Missões, Agenda, Ranking e Fã-clubes, com o Mural escolhido; Playlists não existe', async () => {
    await openArtist('nettobrito');

    expect(selected('Mural')).toBe(true);
    // A de fã-clubes entra quando a trava responde.
    await screen.findAllByLabelText('Fã-clubes');
    for (const name of ['Missões', 'Agenda', 'Ranking', 'Fã-clubes'])
      expect(selected(name)).toBe(false);
    expect(screen.queryByLabelText('Playlists')).toBeNull();
    // A fileira desenhada na lista e a grudada são a mesma tablist.
    const lists = [
      ...screen.queryAllByTestId('artist-tabs', hidden),
      ...screen.queryAllByTestId('artist-tabs-stuck', hidden),
    ];
    expect(lists.length).toBeGreaterThan(0);
    for (const list of lists) expect(list.props.accessibilityRole).toBe('tablist');
  });

  it('a aba Fã-clubes busca a lista só quando abre, e o toque leva ao fã-clube', async () => {
    const view = await openArtist('nettobrito');
    await screen.findAllByLabelText('Fã-clubes');
    // Fora da aba, nem o cartão nem o pedido.
    expect(screen.queryByText('Netto de Coração', hidden)).toBeNull();
    expect(fetchArtistFanClubs).not.toHaveBeenCalled();

    fireEvent.press(tab('Fã-clubes'));

    expect(selected('Fã-clubes')).toBe(true);
    const club = await screen.findByLabelText(/^Netto de Coração, fã-clube oficial, feito por @/);
    expect(fetchArtistFanClubs).toHaveBeenCalledTimes(1);
    expect(fetchArtistFanClubs).toHaveBeenCalledWith('nettobrito', null);

    fireEvent.press(club);
    await waitFor(() => expect(view.getPathname()).toMatch(/^\/fa-clube\//));
  });

  it('sem fã-clube na central, a aba diz isso com ícone, título e mensagem', async () => {
    await openArtist('juninhomoraes');
    await screen.findAllByLabelText('Fã-clubes');

    fireEvent.press(tab('Fã-clubes'));

    expect(
      await screen.findByLabelText(
        'Nenhum fã-clube. Os fã-clubes desta central vão aparecer aqui.',
      ),
    ).toBeTruthy();
  });

  it('antes da abertura do fã-clube (o 404 da api de antes), a aba não existe', async () => {
    jest.mocked(fetchMyFanClub).mockRejectedValueOnce(new ApiError('notFound', 'not_found', 404));
    await openArtist('nettobrito');
    await waitFor(() => expect(fetchMyFanClub).toHaveBeenCalled());
    await act(async () => undefined);

    expect(screen.queryByLabelText('Fã-clubes')).toBeNull();
    expect(selected('Mural')).toBe(true);
    expect(fetchArtistFanClubs).not.toHaveBeenCalled();
  });

  it('sem fã com pontos e sem post, o Mural mostra só o aviso, com título e mensagem lidos juntos', async () => {
    await openArtist('rocksalles');

    expect(
      await screen.findByLabelText(
        'Nenhuma atividade. Os posts mais recentes vão aparecer aqui em breve.',
      ),
    ).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('artist-top-fans')).toBeNull());
  });

  it('os top fãs são os três primeiros do ranking da temporada na central, e "Ver ranking" abre a aba Ranking', async () => {
    await openArtist('nettobrito');

    // A tabela do seed (23.15): Maria Clara, Aline e Bruna no topo do Netto.
    expect(await screen.findByLabelText('1º lugar, Maria S., 6.500 pontos')).toBeTruthy();
    expect(screen.getByLabelText('2º lugar, Aline F., 6.050 pontos')).toBeTruthy();
    expect(screen.getByLabelText('3º lugar, Bruna A., 5.700 pontos')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Ver o ranking da central'));

    expect(selected('Ranking')).toBe(true);
    // A aba mostra as mesmas posições, a partir do 1º.
    expect(await screen.findByTestId('artist-rank-1')).toBeTruthy();
    expect(screen.getByTestId('artist-rank-1').props.accessibilityLabel).toMatch(
      /^1º, Maria Clara Souza, .*6\.500 pontos/,
    );
    // O leitor de tela vai à temporada, o começo da aba.
    afterScroll();
    expect(focused()).toEqual(['artist-season']);
  });

  it('os top fãs e as linhas da aba Ranking abrem o perfil público; o voltar devolve à 1d, na mesma aba', async () => {
    const view = await openArtist('nettobrito');

    // A Aline, 2ª no Netto (conta privada nas fixtures).
    const aline = await screen.findByRole('button', { name: '2º lugar, Aline F., 6.050 pontos' });
    expect(aline.props.accessibilityHint).toBe('Abre o perfil de Aline F.');
    fireEvent.press(aline);
    await waitFor(() => expect(view.getPathname()).toBe('/fa/fa-rank-05'));
    expect(rootRoutes(view)).toEqual(['(tabs)', 'fa/[fanId]']);
    act(() => testRouter.back());
    await waitFor(() => expect(view.getPathname()).toBe('/artista/nettobrito'));

    fireEvent.press(tab('Ranking'));
    const row = await screen.findByTestId('artist-rank-1');
    expect(row.props.accessibilityRole).toBe('button');
    expect(row.props.accessibilityHint).toBe('Abre o perfil de Maria Clara Souza');
    fireEvent.press(row);
    await waitFor(() => expect(view.getPathname()).toBe('/fa/fa-rank-04'));
    act(() => testRouter.back());
    await waitFor(() => expect(view.getPathname()).toBe('/artista/nettobrito'));
    expect(selected('Ranking')).toBe(true);
    expect(rootRoutes(view)).toEqual(['(tabs)']);
  });

  it('com o ranking no servidor (bloco 8), os top fãs e a aba Ranking vêm dele, sem aviso de exemplo', async () => {
    mockDomainSources = { artists: 'api', ranking: 'api' };
    const fan = (position: number, displayName: string, points: number) => ({
      position,
      userId: `fa-${position}`,
      displayName,
      photoURL: null,
      city: null,
      points,
      change: 0,
      isMe: false,
    });
    jest.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === '/artists/nettobrito') {
        return { data: { ...buildArtistDetailsFixture('nettobrito'), fanCount: 3 } };
      }
      if (url === '/me/centrals') return { data: [] };
      if (url === '/ranking/season') return { data: { season: null } };
      if (url === '/ranking') {
        return {
          data: {
            items: [
              fan(1, 'Thalita Santos', 900),
              fan(2, 'Davi Lima', 800),
              fan(3, 'Jean Pereira', 700),
            ],
            nextCursor: null,
          },
        };
      }
      throw new Error(`rota sem resposta no teste: ${url}`);
    });
    await openArtist('nettobrito');

    expect(await screen.findByLabelText('1º lugar, Thalita S., 900 pontos')).toBeTruthy();
    expect(screen.queryByTestId('artist-top-fans-example')).toBeNull();
    expect(jest.mocked(api.get)).toHaveBeenCalledWith('/ranking', {
      params: { artistId: 'nettobrito', cursor: null },
    });
    fireEvent.press(tab('Ranking'));
    expect(await screen.findByTestId('artist-rank-1')).toBeTruthy();
    expect(screen.queryByTestId('artist-ranking-example')).toBeNull();
  });

  it('temporada encerrada sem ninguém na central: a aba Ranking diz o resultado, sem "ainda"', async () => {
    mockDomainSources = { artists: 'api', ranking: 'api' };
    const day = 24 * 60 * 60 * 1000;
    const season = {
      id: 'temporada-sao-joao',
      name: 'São João',
      startsAt: new Date(NOW.getTime() - 30 * day).toISOString(),
      endsAt: new Date(NOW.getTime() - day).toISOString(),
      status: 'ended',
      leaderTitle: null,
    };
    jest.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === '/artists/nettobrito') return { data: buildArtistDetailsFixture('nettobrito') };
      if (url === '/me/centrals') return { data: [] };
      if (url === '/ranking/season') return { data: { season } };
      if (url === '/ranking') return { data: { items: [], nextCursor: null } };
      throw new Error(`rota sem resposta no teste: ${url}`);
    });
    await openArtist('nettobrito');

    fireEvent.press(tab('Ranking'));
    expect(await screen.findByText(t('artist.ranking.emptyEnded'))).toBeTruthy();
    expect(screen.queryByText(t('artist.ranking.empty'))).toBeNull();
  });

  it('trocar de aba pela barra grudada leva o foco do leitor ao começo do conteúdo novo; pela da lista, não', async () => {
    await openArtist('nettobrito');

    // Na lista, o conteúdo vem logo depois das abas na ordem de leitura.
    fireEvent.press(screen.getByTestId('artist-tabs-agenda', hidden));
    expect(await screen.findByTestId('artist-event-sao-joao-irara')).toBeTruthy();
    afterScroll();
    expect(focused()).toEqual([]);

    // A grudada é lida depois do último item: o conteúdo novo ficaria para trás.
    fireEvent.press(screen.getByTestId('artist-tabs-stuck-missions'));
    expect(await screen.findByText('Comente em 3 posts da central')).toBeTruthy();
    afterScroll();
    expect(focused()).toEqual(['Hoje']);
  });

  it('a aba Missões mostra só as missões desta central, no desenho da 1g', async () => {
    await openArtist('nettobrito');

    fireEvent.press(tab('Missões'));

    expect(selected('Missões')).toBe(true);
    expect(await screen.findByText('Comente em 3 posts da central')).toBeTruthy();
    expect(screen.queryByText('Curta 5 posts do Nenho')).toBeNull();
    expect(screen.queryByText('Traga 3 amigos novos pro app')).toBeNull();
  });

  it('a missão que leva à própria central só troca para o Mural', async () => {
    await openArtist('nenho');
    fireEvent.press(tab('Missões'));

    fireEvent.press(await screen.findByText('Curta 5 posts do Nenho'));

    expect(selected('Mural')).toBe(true);
    expect(await screen.findByTestId('artist-top-fans')).toBeTruthy();
    afterScroll();
    expect(focused()).toEqual(['artist-top-fans-header-title']);
  });

  it('a missão de presença num show do artista troca para a Agenda da página, sem sair dela', async () => {
    // Uma missão de presença ligada ao Netto, como a API pode mandar.
    const base = buildMissionsFixture(NOW);
    client.setQueryDefaults(missionKeys.all, { staleTime: Infinity });
    client.setQueryData(missionKeys.list(), {
      ...base,
      missions: base.missions.map((mission) =>
        mission.action === 'rsvp'
          ? { ...mission, target: { ...mission.target, artistId: 'nettobrito' } }
          : mission,
      ),
    });
    const view = await openArtist('nettobrito');
    fireEvent.press(tab('Missões'));

    fireEvent.press(await screen.findByText('Confirme presença em um show'));

    expect(selected('Agenda')).toBe(true);
    expect(await screen.findByTestId('artist-event-sao-joao-irara')).toBeTruthy();
    expect(view.getPathname()).toBe('/artista/nettobrito');
  });

  it('a aba Agenda mostra os shows em que o artista toca, com o "Eu vou" da agenda', async () => {
    await openArtist('nettobrito');

    fireEvent.press(tab('Agenda'));

    expect(await screen.findByTestId('artist-event-sao-joao-irara')).toBeTruthy();
    expect(screen.getByTestId('artist-event-pra-encher-e-derramar')).toBeTruthy();
    expect(screen.queryByTestId('artist-event-festa-do-vaqueiro')).toBeNull();
    expect(screen.getByTestId('artist-event-sao-joao-irara-rsvp')).toBeTruthy();
  });

  it('tocar num post da grade abre o post, fora das abas', async () => {
    await openArtist('nettobrito');

    fireEvent.press(await screen.findByTestId('artist-post-p-clipe'));

    expect(await screen.findByText('post')).toBeTruthy();
  });

  it('entrar na central do Rock Salles: vira "Na central" na hora, sobe o "+N" da API e a central entra nas do fã', async () => {
    const trigger = jest.spyOn(haptics, 'trigger');
    // "Suas centrais" já carregada (home e perfil), para ver a central entrar nela.
    client.setQueryData(artistKeys.centrals(), buildFanCentralsFixture());
    await openArtist('rocksalles');

    fireEvent.press(await screen.findByLabelText('Entrar na central de Rock Salles'));

    expect(await screen.findByLabelText('Você está na central de Rock Salles')).toBeTruthy();
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(
      'Você entrou na central de Rock Salles.',
    );
    await waitFor(() =>
      expect(AccessibilityInfo.announceForAccessibilityWithOptions).toHaveBeenCalledWith(
        `Mais ${JOIN_CENTRAL_POINTS} pontos.`,
        { queue: true },
      ),
    );
    expect(trigger).toHaveBeenCalledWith('confirm');
    expect(trigger).toHaveBeenCalledWith('pointsEarned');
    expect(followFixture.followedIds()).toContain('rocksalles');
    await waitFor(() =>
      expect(
        client
          .getQueryData<FanCentral[]>(artistKeys.centrals())
          ?.some((central) => central.artistId === 'rocksalles'),
      ).toBe(true),
    );
  });

  it('"Na central" abre a sheet provisória de sair; "Sair da central" volta a página para "Entrar na central"', async () => {
    client.setQueryData(artistKeys.centrals(), buildFanCentralsFixture());
    const before = fixtureWallet.get();
    await openArtist('nettobrito');

    fireEvent.press(
      await screen.findByRole('button', { name: 'Você está na central de Netto Brito' }),
    );
    expect(await screen.findByText('Sair da central?')).toBeTruthy();
    expect(
      screen.getByText(
        'A central sai de Suas centrais, e você sai do ranking dela. Os pontos que você ganhou nela continuam com você e voltam a contar se você entrar de novo, mas a entrada não rende pontos outra vez. Os posts desta central saem do seu mural.',
      ),
    ).toBeTruthy();

    fireEvent.press(screen.getByRole('button', { name: 'Sair da central' }));

    expect(await screen.findByLabelText('Entrar na central de Netto Brito')).toBeTruthy();
    expect(screen.queryByText('Sair da central?')).toBeNull();
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(
      'Você saiu da central.',
    );
    expect(followFixture.followedIds()).not.toContain('nettobrito');
    expect(
      client
        .getQueryData<FanCentral[]>(artistKeys.centrals())
        ?.some((central) => central.artistId === 'nettobrito'),
    ).toBe(false);
    // Sair não tira pontos.
    expect(fixtureWallet.get()).toEqual(before);
  });

  it('a sheet fechada com o pedido indo (o arrasto do Android) não tira a 1d da pilha quando o servidor responde', async () => {
    let settle: () => void = () => undefined;
    jest.mocked(leaveCentral).mockImplementationOnce(
      ({ artistId, idempotencyKey }) =>
        new Promise<LeaveCentralResult>((resolve) => {
          settle = () => resolve(followFixture.leave(artistId, idempotencyKey));
        }),
    );
    const view = await openArtist('nettobrito');
    fireEvent.press(
      await screen.findByRole('button', { name: 'Você está na central de Netto Brito' }),
    );
    fireEvent.press(await screen.findByRole('button', { name: 'Sair da central' }));
    await waitFor(() => expect(jest.mocked(leaveCentral)).toHaveBeenCalled());

    // O voltar do Android e o gesto do iOS ficam presos; o arrasto da sheet no Android, não.
    act(() => router.back());
    await waitFor(() => expect(screen.queryByText('Sair da central?')).toBeNull());
    expect(view.getPathname()).toBe('/artista/nettobrito');

    await act(async () => settle());

    expect(await screen.findByLabelText('Entrar na central de Netto Brito')).toBeTruthy();
    expect(view.getPathname()).toBe('/artista/nettobrito');
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(
      'Você saiu da central.',
    );
  });

  it('"Continuar na central" fecha a sheet sem mudar nada', async () => {
    await openArtist('nettobrito');
    fireEvent.press(
      await screen.findByRole('button', { name: 'Você está na central de Netto Brito' }),
    );
    expect(await screen.findByText('Sair da central?')).toBeTruthy();

    fireEvent.press(screen.getByRole('button', { name: 'Continuar na central' }));

    await waitFor(() => expect(screen.queryByText('Sair da central?')).toBeNull());
    expect(
      screen.getByRole('button', { name: 'Você está na central de Netto Brito' }),
    ).toBeTruthy();
    expect(followFixture.followedIds()).toContain('nettobrito');
  });

  it('enquanto a entrada vai, o "Na central" fica sem toque (sair chegaria antes da entrada)', async () => {
    // A resposta só chega quando o teste manda, e aí a entrada vale nas fixtures.
    let settle: () => void = () => undefined;
    jest.mocked(joinCentral).mockImplementationOnce(
      ({ artistId, idempotencyKey }) =>
        new Promise<JoinCentralResult>((resolve) => {
          settle = () => resolve(followFixture.join(artistId, idempotencyKey));
        }),
    );
    await openArtist('rocksalles');
    fireEvent.press(await screen.findByLabelText('Entrar na central de Rock Salles'));

    const status = await screen.findByLabelText('Você está na central de Rock Salles');
    expect(status.props.accessibilityRole).toBe('text');
    fireEvent.press(status);
    expect(screen.queryByText('Sair da central?')).toBeNull();

    await act(async () => settle());
    expect(
      await screen.findByRole('button', { name: 'Você está na central de Rock Salles' }),
    ).toBeTruthy();
  });

  it('com a página montada de novo sobre uma entrada pausada sem rede, o "Na central" segue sem toque', async () => {
    const first = await openArtist('rocksalles');
    act(() => onlineManager.setOnline(false));
    fireEvent.press(await screen.findByLabelText('Entrar na central de Rock Salles'));
    expect(await screen.findByLabelText('Você está na central de Rock Salles')).toBeTruthy();
    expect(client.getMutationCache().getAll()[0]?.state.isPaused).toBe(true);
    first.unmount();

    // A página nasce de novo (outra instância do hook), com a entrada ainda na fila.
    await openArtist('rocksalles');
    const status = await screen.findByLabelText('Você está na central de Rock Salles');
    expect(status.props.accessibilityRole).toBe('text');
    fireEvent.press(status);
    expect(screen.queryByText('Sair da central?')).toBeNull();

    // A rede volta, a entrada chega ao servidor, e o "Na central" volta a abrir a sheet.
    await act(async () => onlineManager.setOnline(true));
    expect(
      await screen.findByRole('button', { name: 'Você está na central de Rock Salles' }),
    ).toBeTruthy();
    expect(followFixture.followedIds()).toContain('rocksalles');
  });

  it('entrar numa central que saiu do ar com a página aberta: a página diz que ela não existe mais', async () => {
    const trigger = jest.spyOn(haptics, 'trigger');
    await openArtist('rocksalles');
    const gone = () => new ApiError('notFound', 'Central não encontrada.', 404);
    jest.mocked(joinCentral).mockRejectedValueOnce(gone());
    jest.mocked(fetchArtist).mockRejectedValueOnce(gone());

    fireEvent.press(await screen.findByLabelText('Entrar na central de Rock Salles'));

    expect(await screen.findByText('Esta central não existe mais.')).toBeTruthy();
    expect(screen.queryByTestId('artist-heading')).toBeNull();
    expect(trigger).toHaveBeenCalledWith('error');
    // Sem o "Tente de novo": tentar de novo daria 404 para sempre.
    expect(AccessibilityInfo.announceForAccessibility).not.toHaveBeenCalledWith(
      'Não deu para entrar na central. Tente de novo.',
    );
  });

  it('compartilhar manda o link da central com o código de convite do fã', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    await openArtist('nettobrito');
    await waitFor(() => expect(client.getQueryData(['profile', 'invite'])).toBeDefined());

    fireEvent.press(screen.getByLabelText('Compartilhar a central'));

    expect(share).toHaveBeenCalledWith(
      expect.objectContaining({
        url: expect.stringMatching(/\/artista\/nettobrito\?ref=CAMILA12$/),
        message:
          'Entra na central de Netto Brito no ImagineUP. Use o meu código de convite: CAMILA12',
      }),
    );
  });

  it('central que não existe mostra o aviso, com o voltar para a raiz da aba', async () => {
    const view = renderRouter(appTree, { initialUrl: '/artista/ninguem' });

    expect(await screen.findByText('Esta central não existe mais.')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Voltar'));
    await waitFor(() => expect(view.getPathname()).toBe('/'));
  });

  it('a atualização que falha deixa a central na tela, avisa e tenta de novo', async () => {
    await openArtist('nettobrito');
    jest.mocked(fetchArtist).mockRejectedValueOnce(new ApiError('server', 'Erro.', 500));

    await act(async () => {
      screen.UNSAFE_getByType(FlashList).props.refreshControl.props.onRefresh();
    });

    expect(await screen.findByText('Não deu para atualizar a central.')).toBeTruthy();
    expect(screen.getByTestId('artist-heading')).toBeTruthy();
    await waitFor(() =>
      expect(AccessibilityInfo.announceForAccessibilityWithOptions).toHaveBeenCalledWith(
        'Não deu para atualizar a central.',
        { queue: true },
      ),
    );

    fireEvent.press(screen.getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => expect(screen.queryByText('Não deu para atualizar a central.')).toBeNull());
  });

  it('um link para outra central com esta aberta nasce de novo no Mural', async () => {
    await openArtist('nettobrito');
    fireEvent.press(tab('Agenda'));
    expect(selected('Agenda')).toBe(true);

    act(() => router.setParams({ artistaId: 'nenho' }));

    expect(
      await screen.findByLabelText('Nenho, artista verificado, gestão oficial Imagine'),
    ).toBeTruthy();
    expect(selected('Mural')).toBe(true);
  });
});

describe('o teto do dia de entrar com o cliente do app (seção 29, frente F)', () => {
  const DAILY_JOIN = 'Você chegou ao limite de entradas em centrais de hoje. Tente amanhã.';
  const JOIN = 'Entrar na central de Rock Salles';
  const dailyLimit = () =>
    new ApiError(
      'dailyLimit',
      'Tentativas demais por hoje.',
      429,
      'too_many_requests',
      { limit: 30 },
      43_200_000,
    );

  beforeEach(() => {
    client = createQueryClient({
      queries: { gcTime: Infinity, networkMode: 'always' },
      mutations: { gcTime: Infinity },
    });
    resetRefusalAlerts();
    jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  });

  it('abre o "Limite de hoje", um só para duas recusas, desfaz; a segunda anuncia a frase do teto', async () => {
    jest.mocked(joinCentral).mockRejectedValue(dailyLimit());
    await openArtist('rocksalles');

    fireEvent.press(await screen.findByLabelText(JOIN));
    await waitFor(() => expect(Alert.alert).toHaveBeenCalledTimes(1));
    expect(Alert.alert).toHaveBeenCalledWith('Limite de hoje', DAILY_JOIN, [
      { text: 'Entendi', style: 'cancel' },
    ]);
    // O botão volta a "Entrar" quando a entrada recusada termina (os avisos do
    // Query saem num setTimeout, preso no relógio falso deste arquivo).
    await waitFor(() => expect(client.isMutating()).toBe(0));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(AccessibilityInfo.announceForAccessibility).not.toHaveBeenCalledWith(DAILY_JOIN);

    // A segunda, com a trava de 30 s segurando o `Alert`, anuncia a frase do teto.
    fireEvent.press(await screen.findByLabelText(JOIN));
    await waitFor(() => expect(joinCentral).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(client.isMutating()).toBe(0));
    expect(Alert.alert).toHaveBeenCalledTimes(1);
    expect(await screen.findByLabelText(JOIN)).toBeTruthy();
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(DAILY_JOIN);
    expect(AccessibilityInfo.announceForAccessibility).not.toHaveBeenCalledWith(
      t('artist.join.error'),
    );
  });
});
