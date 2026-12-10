import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { getDoc, onSnapshot } from 'firebase/firestore';
import { AccessibilityInfo, Text } from 'react-native';

import MyDataRoute from '@/app/(tabs)/(perfil)/meus-dados';
import SettingsRoute from '@/app/(tabs)/(perfil)/ajustes';
import { saveMyDataFile, shareMyDataFile } from '@/domains/my-data/file';
import { api } from '@/services/api';
import { ApiError } from '@/services/api/errors';
import { haptics } from '@/services/haptics';
import { usePreferencesStore } from '@/stores/preferences';
import { useSessionStore } from '@/stores/session';

// Baixar meus dados (seção 32, 32.20 de docs/arquitetura-api.md; UP-64): a
// tela aberta pelos Ajustes, o começo contado, as leituras de todas as partes,
// o arquivo no formato do painel e a folha de compartilhar. O arquivo no
// cache e a folha (o `expo-file-system` e o `expo-sharing`, nativos) são
// falsos aqui.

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
  api: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn(), request: jest.fn() },
}));
jest.mock('@/config/env', () => ({
  firebaseEnv: null,
  apiUrl: undefined,
  firebaseEmulatorHost: undefined,
}));
let mockSources: Record<string, 'api' | 'fixtures'> = {};
jest.mock('@/config/data-source', () => ({
  sourceOf: (domain: string) => mockSources[domain] ?? 'fixtures',
  usesFixtures: () => true,
}));
jest.mock('@/domains/my-data/file', () => ({
  saveMyDataFile: jest.fn((_text: string, name: string) => ({
    uri: `file:///cache/meus-dados/${name}`,
    name,
  })),
  shareMyDataFile: jest.fn(async () => undefined),
}));

const UID = 'uid-camila';
const NAME = 'imagineup-meus-dados-2026-12-10.json';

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
  '(tabs)/(perfil)/ajustes': SettingsRoute,
  '(tabs)/(perfil)/meus-dados': MyDataRoute,
  '(tabs)/(perfil)/fas-bloqueados': label('fas bloqueados'),
  'editar-perfil': label('edit-profile'),
};

/** O começo do arquivo como a `api` responde, com duas partes. */
const START = {
  formato: 'imagineup-dados-do-fa',
  versao: 1,
  geradoEm: '2026-12-10T15:00:00.000Z',
  uid: UID,
  avisos: ['Um aviso.'],
  conta: { nome: 'Camila Ribeiro', email: 'camila@teste.imagineup' },
  partes: ['extrato', 'mensagensDeSuporte'],
};

const get = jest.mocked(api.get);
const post = jest.mocked(api.post);
const save = jest.mocked(saveMyDataFile);
const share = jest.mocked(shareMyDataFile);

/** A `api` da cópia: o POST e as leituras; o extrato em duas páginas. */
function mockApi(options: { failPage?: unknown } = {}) {
  mockSources = { myData: 'api' };
  post.mockResolvedValue({
    data: { status: 'started', expiresAt: '2026-12-10T16:00:00.000Z' },
  });
  get.mockImplementation(async (url, config) => {
    const params = (config as { params?: { key?: string; after?: string } }).params ?? {};
    if (url === '/me/data-export') return { data: START };
    if (url === '/me/data-export/extrato') {
      if (options.failPage) throw options.failPage;
      return params.after === undefined
        ? { data: { part: 'extrato', items: [{ id: 'l1' }], after: 'l1' } }
        : { data: { part: 'extrato', items: [{ id: 'l2' }], after: null } };
    }
    if (url === '/me/data-export/mensagensDeSuporte') {
      return { data: { part: 'mensagensDeSuporte', items: [{ text: 'Oi.' }], after: null } };
    }
    throw new Error(`rota sem resposta no teste: ${url}`);
  });
}

const postKeys = () =>
  post.mock.calls.map(
    ([, , config]) => (config as { headers: Record<string, string> }).headers['Idempotency-Key'],
  );

const spoken = () =>
  jest.mocked(AccessibilityInfo.announceForAccessibility).mock.calls.map(([text]) => text);

async function open() {
  const view = renderRouter(appTree, { initialUrl: '/meus-dados' });
  expect(await screen.findByRole('header', { name: 'Baixar meus dados' })).toBeTruthy();
  return view;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSources = {};
  client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity, networkMode: 'always' },
      mutations: { retry: false, gcTime: Infinity },
    },
  });
  useSessionStore.setState({
    status: 'signedIn',
    user: {
      uid: UID,
      email: 'camila@teste.imagineup',
      displayName: 'Camila Ribeiro',
      photoURL: null,
    },
    authHolds: 0,
  });
  usePreferencesStore.setState({
    hydrated: true,
    hasCompletedOnboarding: true,
    lastSessionUid: UID,
  });
  jest.mocked(getDoc).mockResolvedValue({
    exists: () => true,
    data: () => ({ displayName: 'Camila Ribeiro', username: 'camilarib', city: null }),
    metadata: { fromCache: false },
  } as never);
  jest.mocked(onSnapshot).mockReturnValue(() => undefined);
  jest.spyOn(haptics, 'trigger').mockImplementation(() => undefined);
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
  jest
    .spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions')
    .mockImplementation(() => undefined);
});

afterEach(() => {
  onlineManager.setOnline(true);
  client.clear();
  jest.restoreAllMocks();
});

describe('Baixar meus dados (32.20, UP-64)', () => {
  it('a entrada pelos Ajustes, na "Privacidade e segurança": o que vai no arquivo, que ele é do fã, e um botão', async () => {
    const view = renderRouter(appTree, { initialUrl: '/ajustes' });
    fireEvent.press(screen.getByRole('button', { name: 'Baixar meus dados' }));

    await waitFor(() => expect(view.getPathname()).toBe('/meus-dados'));
    expect(view.getSegments()).toEqual(['(tabs)', '(perfil)', 'meus-dados']);
    expect(screen.getByRole('header', { name: 'Baixar meus dados' })).toBeTruthy();
    expect(
      screen.getByText(
        'Gere um arquivo com uma cópia dos dados da sua conta no ImagineUP. Ele traz:',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText('Seus pontos: o extrato, o saldo, o nível, as conquistas e as temporadas.'),
    ).toBeTruthy();
    expect(screen.getByTestId('my-data-keep')).toHaveTextContent(/O arquivo é seu/);
    // Um botão só, com o rótulo que diz o que ele faz.
    expect(
      screen.getAllByRole('button', { name: 'Gerar o arquivo com os seus dados' }),
    ).toHaveLength(1);
  });

  it('gera o arquivo do painel com todas as partes, sem uid nem e-mail no pedido, e abre a folha', async () => {
    mockApi();
    await open();
    fireEvent.press(screen.getByTestId('my-data-generate'));
    await waitFor(() => expect(screen.getByTestId('my-data-ready')).toBeTruthy());

    // O começo: sem corpo (o uid vem do token), com a chave de idempotência.
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0]![0]).toBe('/me/data-export');
    expect(post.mock.calls[0]![1]).toBeUndefined();
    const [key] = postKeys();
    expect(key).toMatch(/^my-data-/);

    // As leituras com a mesma chave, e o extrato até o after null.
    expect(
      get.mock.calls.map(([url, config]) => [url, (config as { params: object }).params]),
    ).toEqual([
      ['/me/data-export', { key }],
      ['/me/data-export/extrato', { key }],
      ['/me/data-export/extrato', { key, after: 'l1' }],
      ['/me/data-export/mensagensDeSuporte', { key }],
    ]);

    // O arquivo: o começo sem `partes` e cada parte inteira, no texto do painel.
    const { partes: _parts, ...head } = START;
    const expected = {
      ...head,
      extrato: [{ id: 'l1' }, { id: 'l2' }],
      mensagensDeSuporte: [{ text: 'Oi.' }],
    };
    expect(save).toHaveBeenCalledWith(`${JSON.stringify(expected, null, 2)}\n`, NAME);
    expect(share).toHaveBeenCalledWith({ uri: `file:///cache/meus-dados/${NAME}`, name: NAME });
    expect(spoken()).toContain('Arquivo pronto. Escolha onde guardar.');
    expect(haptics.trigger).toHaveBeenCalledWith('success');

    // A folha abre de novo com o mesmo arquivo, sem outro pedido.
    fireEvent.press(
      screen.getByRole('button', { name: 'Abrir de novo a janela de compartilhar o arquivo' }),
    );
    await waitFor(() => expect(share).toHaveBeenCalledTimes(2));
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('o teto do dia: a frase dele, anunciada, sem ler o arquivo', async () => {
    mockApi();
    post.mockRejectedValue(
      new ApiError('dailyLimit', 'teto', 429, 'too_many_requests', {
        limit: 3,
        action: 'data_export',
      }),
    );
    await open();
    fireEvent.press(screen.getByTestId('my-data-generate'));

    const limit = 'Você chegou ao limite de arquivos de hoje. Tente amanhã.';
    expect(await screen.findByTestId('my-data-error')).toHaveTextContent(limit);
    expect(spoken()).toContain(limit);
    expect(get).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('a falha incerta no meio (a rede numa página): a genérica, e o toque seguinte repete a chave', async () => {
    mockApi({ failPage: new ApiError('network', 'sem rede') });
    await open();
    fireEvent.press(screen.getByTestId('my-data-generate'));
    expect(await screen.findByTestId('my-data-error')).toHaveTextContent(
      'Não deu para gerar o arquivo. Tente de novo.',
    );
    expect(save).not.toHaveBeenCalled();

    mockApi();
    fireEvent.press(screen.getByTestId('my-data-generate'));
    await waitFor(() => expect(screen.getByTestId('my-data-ready')).toBeTruthy());
    const keys = postKeys();
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
  });

  it('a recusa certa (a leitura vencida, 409) pede de novo com outra chave', async () => {
    mockApi();
    get.mockRejectedValueOnce(new ApiError('validation', 'venceu', 409, 'data_export_expired'));
    await open();
    fireEvent.press(screen.getByTestId('my-data-generate'));
    expect(await screen.findByTestId('my-data-error')).toBeTruthy();

    fireEvent.press(screen.getByTestId('my-data-generate'));
    await waitFor(() => expect(screen.getByTestId('my-data-ready')).toBeTruthy());
    const keys = postKeys();
    expect(keys).toHaveLength(2);
    expect(keys[1]).not.toBe(keys[0]);
  });

  it('sem conexão, o botão fica desligado e a tela diz por quê', async () => {
    mockApi();
    onlineManager.setOnline(false);
    await open();
    expect(screen.getByTestId('my-data-offline')).toHaveTextContent(
      'Sem conexão. Conecte-se para gerar o arquivo.',
    );
    fireEvent.press(screen.getByTestId('my-data-generate'));
    expect(post).not.toHaveBeenCalled();
  });

  it('sem a API (o Expo Go sem o .env), finge o arquivo, sem chamar o servidor', async () => {
    await open();
    fireEvent.press(screen.getByTestId('my-data-generate'));
    await waitFor(() => expect(screen.getByTestId('my-data-ready')).toBeTruthy());
    expect(post).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledTimes(1);
  });
});
