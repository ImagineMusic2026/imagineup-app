import AsyncStorage from '@react-native-async-storage/async-storage';
import { onlineManager, QueryClientProvider } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import * as WebBrowser from 'expo-web-browser';
import { FirebaseError } from 'firebase/app';
import {
  deleteUser,
  EmailAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import { LogOut } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { AccessibilityInfo, BackHandler, Linking, Text } from 'react-native';

import DeleteAccountRoute from '@/app/excluir-conta';
import InviteCodeRoute from '@/app/tenho-um-codigo';
import SettingsRoute from '@/app/(tabs)/(perfil)/ajustes';
import { PRIVACY_URL, SUPPORT_EMAIL, TERMS_URL } from '@/config/links';
import { useAuthListener } from '@/domains/auth';
import {
  clearHandedOffEmail,
  handOffEmail,
  readHandedOffEmail,
} from '@/domains/auth/email-handoff';
import { readBoundInvite } from '@/domains/invites';
import { useSessionGate } from '@/hooks/use-session-gate';
import { api, ApiError } from '@/services/api';
import { queryClient, queryPersister } from '@/services/query';
import { haptics } from '@/services/haptics';
import { useInviteSettledStore } from '@/stores/invite-settled';
import { usePreferencesStore } from '@/stores/preferences';
import { useSessionStore } from '@/stores/session';
import { colors, spacing } from '@/theme';

jest.mock('firebase/app', () => ({
  FirebaseError: class FirebaseError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  },
}));

jest.mock('firebase/auth', () => ({
  createUserWithEmailAndPassword: jest.fn(),
  deleteUser: jest.fn(),
  EmailAuthProvider: {
    credential: jest.fn((email: string, password: string) => ({ email, password })),
  },
  onAuthStateChanged: jest.fn(),
  reauthenticateWithCredential: jest.fn(),
  sendPasswordResetEmail: jest.fn(),
  signInWithEmailAndPassword: jest.fn(),
  signOut: jest.fn(),
  updateProfile: jest.fn(),
}));

jest.mock('firebase/firestore', () => ({
  doc: jest.fn((_db: unknown, ...path: string[]) => path.join('/')),
  getDoc: jest.fn(),
  onSnapshot: jest.fn(() => () => undefined),
}));

// O usuário do Firebase que a tela exclui; a sessão já confirmada.
const mockUser = { uid: 'uid-descarte', email: 'descarte@teste.imagineup' };
const mockAuth = {
  authStateReady: jest.fn(() => Promise.resolve()),
  currentUser: mockUser as typeof mockUser | null,
};
jest.mock('@/firebase', () => ({
  getFirebaseAuth: () => mockAuth,
  getDb: () => ({}),
  isFirebaseConfigured: true,
}));
// Os erros de verdade: o código de convite (20.18) confere as recusas pelo ApiError.
jest.mock('@/services/api', () => ({
  ...jest.requireActual('@/services/api/errors'),
  api: { get: jest.fn(), post: jest.fn() },
}));
jest.mock('@/config/env', () => ({
  firebaseEnv: null,
  apiUrl: undefined,
  firebaseEmulatorHost: undefined,
}));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(() => Promise.resolve()) }));
// A config do app que está rodando. O `expoConfig` do jest-expo é um getter
// que não se troca (null sem manifesto); o resto das constantes segue o real.
jest.mock('expo-constants', () => {
  const actual = jest.requireActual('expo-constants');
  return {
    ...actual,
    __esModule: true,
    default: Object.create(actual.default, {
      expoConfig: { get: () => ({ name: 'ImagineUP', slug: 'imagineup', version: '0.1.0' }) },
    }),
  };
});
// O update que está rodando: o binário embutido por padrão; os casos da versão trocam.
const mockUpdate = {
  isEmbeddedLaunch: true,
  createdAt: null as Date | null,
  updateId: null as string | null,
};
jest.mock('expo-updates', () => ({
  __esModule: true,
  get isEmbeddedLaunch() {
    return mockUpdate.isEmbeddedLaunch;
  },
  get createdAt() {
    return mockUpdate.createdAt;
  },
  get updateId() {
    return mockUpdate.updateId;
  },
}));
// Nas fixtures por padrão; os casos da meta com a API trocam.
let mockDataSource: 'api' | 'fixtures' = 'fixtures';
jest.mock('@/config/data-source', () => ({
  sourceOf: () => mockDataSource,
  usesFixtures: () => mockDataSource === 'fixtures',
}));

/** Os guards do app, o listener do Auth de verdade e o cache do app (que ele limpa). */
function RootLayout() {
  useAuthListener();
  const { signedIn, onboarded } = useSessionGate();
  return (
    <QueryClientProvider client={queryClient}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && !onboarded}>
          <Stack.Screen name="(onboarding)" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && onboarded}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="editar-perfil" />
          <Stack.Screen name="trocar-senha" />
          <Stack.Screen name="trocar-email" />
          <Stack.Screen name="tenho-um-codigo" />
          <Stack.Screen name="suporte/[tipo]" />
          <Stack.Screen name="excluir-conta" />
        </Stack.Protected>
      </Stack>
    </QueryClientProvider>
  );
}

const label = (text: string) =>
  function Label(): ReactNode {
    return <Text>{text}</Text>;
  };

const appTree = {
  _layout: RootLayout,
  '(auth)/_layout': () => <Stack screenOptions={{ headerShown: false }} />,
  '(auth)/entrar': label('entrada'),
  '(onboarding)/_layout': () => <Stack screenOptions={{ headerShown: false }} />,
  '(onboarding)/artistas': label('onboarding'),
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
  '(tabs)/(perfil)/fas-bloqueados': label('fas bloqueados'),
  '(tabs)/(perfil)/meus-dados': label('meus dados'),
  'editar-perfil': label('editar perfil'),
  'trocar-senha': label('trocar senha'),
  'trocar-email': label('trocar email'),
  'tenho-um-codigo': InviteCodeRoute,
  convidar: label('convidar'),
  'suporte/[tipo]': label('suporte'),
  'excluir-conta': DeleteAccountRoute,
  '(tabs)/(inicio,explorar,ranking,perfil)/artista/[artistaId]': label('artist'),
};

type AuthCallback = (user: { uid: string; email: string | null } | null) => void;

/** O Firebase avisa que a sessão acabou (sair, conta excluída). */
function authSaysSignedOut(): void {
  const call = jest.mocked(onAuthStateChanged).mock.calls.at(-1);
  if (!call) throw new Error('listener não registrado');
  act(() => (call[1] as AuthCallback)(null));
}

const firebaseError = (code: string) => new FirebaseError(code, code);
const announced = () =>
  jest.mocked(AccessibilityInfo.announceForAccessibility).mock.calls.map(([text]) => text);

const DELETE = 'Excluir minha conta';

const hidden = { includeHiddenElements: true } as const;
const CONFIRM = 'Confirmar e excluir';

let removeClient: jest.SpyInstance;

/** A sessão de antes, com ou sem o provedor de senha (`undefined`: sem o campo). */
function setSessionPassword(hasPassword: boolean | undefined): void {
  useSessionStore.setState({
    user: {
      uid: 'uid-descarte',
      email: 'descarte@teste.imagineup',
      displayName: null,
      photoURL: null,
      ...(hasPassword === undefined ? {} : { hasPassword }),
    },
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockDataSource = 'fixtures';
  mockAuth.currentUser = mockUser;
  Object.assign(mockUpdate, { isEmbeddedLaunch: true, createdAt: null, updateId: null });
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  jest.mocked(onAuthStateChanged).mockReturnValue(() => undefined);
  jest.mocked(firebaseSignOut).mockResolvedValue(undefined);
  removeClient = jest.spyOn(queryPersister, 'removeClient').mockResolvedValue(undefined);
  useSessionStore.setState({
    status: 'signedIn',
    user: {
      uid: 'uid-descarte',
      email: 'descarte@teste.imagineup',
      displayName: null,
      photoURL: null,
    },
    authHolds: 0,
  });
  usePreferencesStore.setState({
    hydrated: true,
    hasCompletedOnboarding: true,
    lastSessionUid: 'uid-descarte',
  });
  useInviteSettledStore.setState({ settled: {}, hydrated: true });
  // Sem o `createdAt`, a conta fica fora da janela do código de convite (20.18).
  queryClient.setQueryData(['profile', 'me', 'uid-descarte'], { username: 'fa711224' });
  jest.spyOn(haptics, 'trigger').mockImplementation(() => undefined);
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
  jest
    .spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions')
    .mockImplementation(() => undefined);
});

afterEach(() => {
  onlineManager.setOnline(true);
  queryClient.clear();
  jest.restoreAllMocks();
});

/** O cartão do convite, as linhas dos Ajustes, as divisórias e os avisos, pelo testID (o rodapé da versão é o último). */
const MENU_ROW =
  /^settings-(invite-friend|menu-divider|edit-profile|invitees|change-email|change-password|invite-code|fan-club|fan-club-follows|blocked-fans|my-data|terms|privacy|report-problem|suggest-feature|general-feedback|rules|contact|contact-error|sign-out|delete-account|version)$/;

/** Os cabeçalhos e as linhas na ordem da tela: prende cada linha à seção dela. */
function menuOrder(): string[] {
  return screen.UNSAFE_root.findAll(
    (node) =>
      typeof node.type === 'string' &&
      (node.props.accessibilityRole === 'header' || MENU_ROW.test(node.props.testID ?? '')),
  ).map((node) =>
    node.props.accessibilityRole === 'header' ? String(node.props.children) : node.props.testID,
  );
}

describe('Ajustes', () => {
  it('o convite no topo, as seções em cartões com a linha fina só entre as linhas, e o rodapé no fim', () => {
    setSessionPassword(true);
    queryClient.setQueryData(['rewards', 'list'], {
      rulesUrl: 'https://imagineup-painel.vercel.app/regulamento/',
      rewards: [],
    });
    renderRouter(appTree, { initialUrl: '/ajustes' });

    expect(menuOrder()).toEqual([
      'Ajustes',
      'settings-invite-friend',
      'Perfil e conta',
      'settings-edit-profile',
      'settings-menu-divider',
      'settings-invitees',
      'settings-menu-divider',
      'settings-change-email',
      'settings-menu-divider',
      'settings-change-password',
      'Privacidade e segurança',
      'settings-blocked-fans',
      'settings-menu-divider',
      'settings-my-data',
      'settings-menu-divider',
      'settings-terms',
      'settings-menu-divider',
      'settings-privacy',
      'Suporte',
      'settings-report-problem',
      'settings-menu-divider',
      'settings-suggest-feature',
      'settings-menu-divider',
      'settings-general-feedback',
      'Sobre',
      'settings-rules',
      'settings-menu-divider',
      'settings-contact',
      'settings-sign-out',
      'settings-version',
    ]);
    // Sem a suspensão, nada de aviso no topo.
    expect(screen.queryByTestId('suspended-notice')).toBeNull();
  });

  it('sem a conta com senha e sem a loja no cache, o Perfil e conta fica só com "Editar perfil" e "Meus convidados"', () => {
    renderRouter(appTree, { initialUrl: '/ajustes' });

    expect(menuOrder()).toEqual([
      'Ajustes',
      'settings-invite-friend',
      'Perfil e conta',
      'settings-edit-profile',
      'settings-menu-divider',
      'settings-invitees',
      'Privacidade e segurança',
      'settings-blocked-fans',
      'settings-menu-divider',
      'settings-my-data',
      'settings-menu-divider',
      'settings-terms',
      'settings-menu-divider',
      'settings-privacy',
      'Suporte',
      'settings-report-problem',
      'settings-menu-divider',
      'settings-suggest-feature',
      'settings-menu-divider',
      'settings-general-feedback',
      'Sobre',
      'settings-contact',
      'settings-sign-out',
      'settings-version',
    ]);
  });

  it('a linha fina entre as linhas de um cartão começa embaixo do título e fica fora do leitor', () => {
    renderRouter(appTree, { initialUrl: '/ajustes' });

    const dividers = screen.getAllByTestId('settings-menu-divider', hidden);
    expect(dividers).toHaveLength(6);
    for (const divider of dividers) {
      // O recuo da linha, o ícone de 22 e o vão até o título.
      expect(divider).toHaveStyle({ marginLeft: spacing.gutter + 22 + spacing.lg, height: 1 });
      expect(divider.props.accessible).toBeFalsy();
    }
  });

  it('"Convide um amigo", no topo, é um botão só e abre o convite (seção 53)', async () => {
    const view = renderRouter(appTree, { initialUrl: '/ajustes' });

    const card = screen.getByRole('button', {
      name: 'Convide um amigo. Quem vier pelo seu link vale pontos',
    });
    expect(card).toHaveProp('accessibilityHint', 'Abre o seu link de convite');
    expect(within(card).getByText('Convide um amigo')).toBeTruthy();
    // Só o próprio cartão: nada dentro dele recebe foco de botão.
    expect(within(card).getAllByRole('button')).toEqual([card]);

    fireEvent.press(card);
    await waitFor(() => expect(view.getPathname()).toBe('/convidar'));
  });

  it('as linhas mostram só o título, sem a linha cinza embaixo, e o leitor ouve o título', () => {
    setSessionPassword(true);
    renderRouter(appTree, { initialUrl: '/ajustes' });

    for (const name of [
      'Editar perfil',
      'Trocar e-mail',
      'Trocar senha',
      'Fãs bloqueados',
      'Baixar meus dados',
      'Sair da conta',
    ]) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
    expect(screen.getByRole('link', { name: 'Fale com a equipe' })).toBeTruthy();
    for (const meta of [
      'Só leitura nesta versão do app',
      'Manda um link para o e-mail novo',
      'Pede a senha atual',
      'Veja e desbloqueie',
      'Entrou como descarte@teste.imagineup',
      SUPPORT_EMAIL,
    ]) {
      expect(screen.queryByText(meta)).toBeNull();
    }
  });

  it('os nomes das seções saem como escritos, sem a caixa alta das outras telas', () => {
    renderRouter(appTree, { initialUrl: '/ajustes' });

    expect(screen.getByRole('header', { name: 'Perfil e conta' })).not.toHaveStyle({
      textTransform: 'uppercase',
    });
    expect(screen.getByRole('header', { name: 'Suporte' })).toHaveStyle({
      color: colors.textSecondary,
    });
  });

  it('o Sair num cartão só dele, sem nome em cima: o título e o ícone na cor de perigo, e sem a seta, porque sai na hora', () => {
    renderRouter(appTree, { initialUrl: '/ajustes' });

    expect(screen.queryByText('Zona de perigo')).toBeNull();

    expect(screen.getByText('Sair')).toHaveStyle({ color: colors.danger });
    expect(screen.UNSAFE_getByType(LogOut).props.color).toBe(colors.danger);
    expect(screen.queryByTestId('settings-sign-out-trailing', hidden)).toBeNull();
    // Excluir conta saiu dos Ajustes: é a última opção do "Editar perfil".
    expect(screen.queryByTestId('settings-delete-account')).toBeNull();
    expect(screen.queryByText('Excluir conta')).toBeNull();
  });

  it('"Fãs bloqueados" abre a lista na pilha do Perfil', async () => {
    const view = renderRouter(appTree, { initialUrl: '/ajustes' });

    const row = screen.getByRole('button', { name: 'Fãs bloqueados' });
    expect(row).toHaveProp('accessibilityHint', 'Abre a lista de fãs bloqueados');
    expect(screen.getByTestId('settings-blocked-fans-trailing', hidden)).toBeTruthy();

    fireEvent.press(row);
    await waitFor(() => expect(view.getPathname()).toBe('/fas-bloqueados'));
    expect(view.getSegments()).toEqual(['(tabs)', '(perfil)', 'fas-bloqueados']);
    expect(screen.getByText('fas bloqueados')).toBeTruthy();
  });

  it('"Baixar meus dados" abre a tela na pilha do Perfil (32.20, UP-64)', async () => {
    const view = renderRouter(appTree, { initialUrl: '/ajustes' });

    const row = screen.getByRole('button', { name: 'Baixar meus dados' });
    expect(row).toHaveProp('accessibilityHint', 'Abre a tela para gerar uma cópia dos seus dados');
    expect(screen.getByTestId('settings-my-data-trailing', hidden)).toBeTruthy();

    fireEvent.press(row);
    await waitFor(() => expect(view.getPathname()).toBe('/meus-dados'));
    expect(view.getSegments()).toEqual(['(tabs)', '(perfil)', 'meus-dados']);
    expect(screen.getByText('meus dados')).toBeTruthy();
  });

  it('"Meus convidados" mostra quantas pessoas o fã trouxe, e o toque abre o convite (seção 51)', async () => {
    const view = renderRouter(appTree, { initialUrl: '/ajustes' });
    // Enquanto o número não chega, a linha fica só com o título.
    expect(screen.getByRole('button', { name: 'Meus convidados' })).toBeTruthy();

    const row = await screen.findByRole('button', { name: 'Meus convidados: 418' });
    expect(row).toHaveProp('accessibilityHint', 'Abre o seu link de convite');
    expect(within(row).getByText('418', hidden)).toBeTruthy();

    fireEvent.press(row);
    await waitFor(() => expect(view.getPathname()).toBe('/convidar'));
  });

  it('a conta suspensa: o aviso fixo no topo, com o motivo e "Escrever para a equipe" (seção 29)', () => {
    queryClient.setQueryData(['profile', 'me', 'uid-descarte'], {
      username: 'fa711224',
      suspendedAt: '2026-10-10T12:00:00.000Z',
      suspensionReason: 'spam',
    });
    renderRouter(appTree, { initialUrl: '/ajustes' });

    expect(screen.getByTestId('suspended-notice')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Sua conta está suspensa' })).toBeTruthy();
    expect(screen.getByText('Motivo: envio de spam.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Escrever para a equipe' })).toBeTruthy();
    // O aviso vem antes da primeira seção.
    const headers = screen.getAllByRole('header').map((node) => node.props.children);
    expect(headers.indexOf('Sua conta está suspensa')).toBeLessThan(
      headers.indexOf('Perfil e conta'),
    );
  });

  it('"Editar perfil" abre a tela fora das abas', async () => {
    const view = renderRouter(appTree, { initialUrl: '/ajustes' });

    const row = screen.getByRole('button', { name: 'Editar perfil' });
    expect(row).toHaveProp('accessibilityHint', 'Abre a edição do perfil');
    expect(screen.getByTestId('settings-edit-profile-trailing', hidden)).toBeTruthy();

    fireEvent.press(row);
    await waitFor(() => expect(view.getPathname()).toBe('/editar-perfil'));
    expect(view.getSegments()).toEqual(['editar-perfil']);
    expect(screen.getByText('editar perfil')).toBeTruthy();
  });

  it('"Trocar e-mail" e "Trocar senha" só aparecem na conta com senha (seção 29, frente D)', () => {
    setSessionPassword(true);
    renderRouter(appTree, { initialUrl: '/ajustes' });

    const email = screen.getByRole('button', { name: 'Trocar e-mail' });
    expect(email).toHaveProp('accessibilityHint', 'Abre a troca de e-mail');
    const password = screen.getByRole('button', { name: 'Trocar senha' });
    expect(password).toHaveProp('accessibilityHint', 'Abre a troca de senha');
  });

  it.each([
    ['sem o provedor de senha', false],
    ['sem o campo na sessão', undefined],
  ])('%s, as duas linhas não aparecem', (_, hasPassword) => {
    setSessionPassword(hasPassword);
    renderRouter(appTree, { initialUrl: '/ajustes' });

    expect(screen.queryByTestId('settings-change-email')).toBeNull();
    expect(screen.queryByTestId('settings-change-password')).toBeNull();
    expect(screen.getByTestId('settings-sign-out')).toBeTruthy();
  });

  it.each([
    ['Reportar problema', 'Abre a tela para contar um problema à equipe', '/suporte/problema'],
    [
      'Sugerir funcionalidade',
      'Abre a tela para mandar uma sugestão à equipe',
      '/suporte/sugestao',
    ],
    ['Feedback geral', 'Abre a tela para mandar a sua opinião sobre o app', '/suporte/feedback'],
  ])(
    'Suporte (seção 38): "%s" abre a tela dele fora das abas, na pilha raiz',
    async (title, hint, path) => {
      const view = renderRouter(appTree, { initialUrl: '/ajustes' });

      const row = screen.getByRole('button', { name: title });
      expect(row).toHaveProp('accessibilityHint', hint);
      fireEvent.press(row);
      await waitFor(() => expect(view.getPathname()).toBe(path));
      expect(view.getSegments()).toEqual(['suporte', '[tipo]']);
      expect(screen.getByText('suporte')).toBeTruthy();
    },
  );

  it('"Trocar senha" e "Trocar e-mail" abrem fora das abas, na pilha raiz', async () => {
    setSessionPassword(true);
    const view = renderRouter(appTree, { initialUrl: '/ajustes' });

    fireEvent.press(screen.getByTestId('settings-change-password'));
    await waitFor(() => expect(view.getPathname()).toBe('/trocar-senha'));
    expect(view.getSegments()).toEqual(['trocar-senha']);
    expect(screen.getByText('trocar senha')).toBeTruthy();

    act(() => router.back());
    await waitFor(() => expect(view.getPathname()).toBe('/ajustes'));
    fireEvent.press(screen.getByTestId('settings-change-email'));
    await waitFor(() => expect(view.getPathname()).toBe('/trocar-email'));
    expect(view.getSegments()).toEqual(['trocar-email']);
  });

  it('Sair esquece o e-mail guardado para o login (o da troca de e-mail ainda não entra)', async () => {
    handOffEmail('descarte.novo@teste.imagineup');
    renderRouter(appTree, { initialUrl: '/ajustes' });

    fireEvent.press(screen.getByTestId('settings-sign-out'));

    await waitFor(() => expect(firebaseSignOut).toHaveBeenCalled());
    expect(readHandedOffEmail()).toBeNull();
  });

  it('Sair: sai no Firebase, o cache do aparelho vai embora e o guard leva à entrada', async () => {
    const view = renderRouter(appTree, { initialUrl: '/ajustes' });

    fireEvent.press(screen.getByTestId('settings-sign-out'));
    await waitFor(() => expect(firebaseSignOut).toHaveBeenCalled());
    // A linha fica ocupada até a sessão cair, e o leitor ouve isso.
    await waitFor(() => expect(screen.getByTestId('settings-sign-out')).toBeBusy());
    expect(queryClient.getQueryData(['profile', 'me', 'uid-descarte'])).toBeDefined();

    authSaysSignedOut();

    await waitFor(() => expect(view.getPathname()).toBe('/entrar'));
    expect(queryClient.getQueryData(['profile', 'me', 'uid-descarte'])).toBeUndefined();
    expect(removeClient).toHaveBeenCalled();
    expect(usePreferencesStore.getState().lastSessionUid).toBeNull();
    expect(useSessionStore.getState().status).toBe('signedOut');
  });
});

describe('excluir conta', () => {
  it('exclui no Firebase Auth e, com a sessão encerrada, limpa o aparelho e volta à entrada', async () => {
    jest.mocked(deleteUser).mockResolvedValue(undefined);
    const view = renderRouter(appTree, { initialUrl: '/excluir-conta' });

    fireEvent.press(screen.getByRole('button', { name: DELETE }));

    await waitFor(() => expect(deleteUser).toHaveBeenCalledWith(mockUser));
    expect(mockAuth.authStateReady).toHaveBeenCalled();
    expect(reauthenticateWithCredential).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(AccessibilityInfo.announceForAccessibilityWithOptions).toHaveBeenCalledWith(
        'Sua conta foi excluída.',
        { queue: true },
      ),
    );
    // Até o guard trocar a tela, o botão segue ocupado e o voltar, desativado.
    expect(screen.getByRole('button', { name: DELETE })).toBeBusy();
    expect(screen.getByRole('button', { name: 'Voltar' })).toBeDisabled();

    // O Firebase encerra a sessão da conta excluída.
    authSaysSignedOut();
    await waitFor(() => expect(view.getPathname()).toBe('/entrar'));
    expect(queryClient.getQueryData(['profile', 'me', 'uid-descarte'])).toBeUndefined();
    expect(removeClient).toHaveBeenCalled();
  });

  it('a exclusão esquece o e-mail guardado para o login (o da troca de e-mail que não chegou a entrar)', async () => {
    jest.mocked(deleteUser).mockResolvedValue(undefined);
    handOffEmail('descarte.novo@teste.imagineup');
    renderRouter(appTree, { initialUrl: '/excluir-conta' });

    fireEvent.press(screen.getByRole('button', { name: DELETE }));

    await waitFor(() => expect(deleteUser).toHaveBeenCalledWith(mockUser));
    await waitFor(() => expect(readHandedOffEmail()).toBeNull());
  });

  it('a exclusão que falha deixa o e-mail guardado como estava', async () => {
    jest.mocked(deleteUser).mockRejectedValueOnce(firebaseError('auth/network-request-failed'));
    handOffEmail('descarte.novo@teste.imagineup');
    renderRouter(appTree, { initialUrl: '/excluir-conta' });

    fireEvent.press(screen.getByRole('button', { name: DELETE }));

    await waitFor(() => expect(haptics.trigger).toHaveBeenCalledWith('error'));
    expect(readHandedOffEmail()).toBe('descarte.novo@teste.imagineup');
    clearHandedOffEmail();
  });

  it('login antigo: pede a senha, reautentica com a credencial de e-mail e só então exclui', async () => {
    jest
      .mocked(deleteUser)
      .mockRejectedValueOnce(firebaseError('auth/requires-recent-login'))
      .mockResolvedValueOnce(undefined);
    jest.mocked(reauthenticateWithCredential).mockResolvedValue({} as never);
    renderRouter(appTree, { initialUrl: '/excluir-conta' });

    fireEvent.press(screen.getByRole('button', { name: DELETE }));

    const password = await screen.findByLabelText('Sua senha');
    expect(password).toHaveProp('secureTextEntry', true);
    expect(announced()).toContain('Por segurança, confirme sua senha para excluir a conta.');
    expect(haptics.trigger).toHaveBeenCalledWith('warning');

    // Vazia, nada vai ao Firebase.
    fireEvent.press(screen.getByRole('button', { name: CONFIRM }));
    // A mensagem chega ao leitor pelo próprio campo (hint), não pelo texto.
    expect(await screen.findByText('Digite sua senha.', hidden)).toBeTruthy();
    expect(password.props.accessibilityHint).toBe('Digite sua senha.');
    expect(reauthenticateWithCredential).not.toHaveBeenCalled();

    fireEvent.changeText(password, 'descarte-f10');
    fireEvent.press(screen.getByRole('button', { name: CONFIRM }));

    await waitFor(() => expect(deleteUser).toHaveBeenCalledTimes(2));
    expect(EmailAuthProvider.credential).toHaveBeenCalledWith(
      'descarte@teste.imagineup',
      'descarte-f10',
    );
    expect(reauthenticateWithCredential).toHaveBeenCalledWith(mockUser, {
      email: 'descarte@teste.imagineup',
      password: 'descarte-f10',
    });
    const reauthOrder = jest.mocked(reauthenticateWithCredential).mock.invocationCallOrder[0] ?? 0;
    const deleteOrder = jest.mocked(deleteUser).mock.invocationCallOrder[1] ?? 0;
    expect(reauthOrder).toBeLessThan(deleteOrder);
  });

  it('senha errada: erro no campo, a conta fica, e o erro sai quando o fã volta a digitar', async () => {
    jest.mocked(deleteUser).mockRejectedValueOnce(firebaseError('auth/requires-recent-login'));
    jest
      .mocked(reauthenticateWithCredential)
      .mockRejectedValueOnce(firebaseError('auth/invalid-credential'));
    renderRouter(appTree, { initialUrl: '/excluir-conta' });

    fireEvent.press(screen.getByRole('button', { name: DELETE }));
    const password = await screen.findByLabelText('Sua senha');
    fireEvent.changeText(password, 'senha-errada');
    fireEvent.press(screen.getByRole('button', { name: CONFIRM }));

    expect(await screen.findByText('Senha incorreta.', hidden)).toBeTruthy();
    expect(announced()).toContain('Senha incorreta.');
    expect(deleteUser).toHaveBeenCalledTimes(1);
    expect(firebaseSignOut).not.toHaveBeenCalled();

    fireEvent.changeText(password, 'senha-certa');
    await waitFor(() => expect(screen.queryByText('Senha incorreta.', hidden)).toBeNull());
  });

  it('sem conexão no meio: mensagem, conta como estava, na mesma tela', async () => {
    jest.mocked(deleteUser).mockRejectedValueOnce(firebaseError('auth/network-request-failed'));
    const view = renderRouter(appTree, { initialUrl: '/excluir-conta' });

    fireEvent.press(screen.getByRole('button', { name: DELETE }));

    const message =
      'Sem conexão. Sua conta continua como estava. Confira a internet e tente de novo.';
    expect(await screen.findByText(message)).toBeTruthy();
    expect(announced()).toContain(message);
    expect(firebaseSignOut).not.toHaveBeenCalled();
    expect(view.getPathname()).toBe('/excluir-conta');
    expect(useSessionStore.getState().status).toBe('signedIn');
    // Dá para tentar de novo.
    expect(screen.getByRole('button', { name: DELETE })).not.toBeDisabled();
  });

  it('sem internet, o botão fica desligado e diz por quê, no próprio botão', () => {
    act(() => onlineManager.setOnline(false));
    renderRouter(appTree, { initialUrl: '/excluir-conta' });

    const button = screen.getByRole('button', { name: DELETE });
    expect(button).toBeDisabled();
    // O leitor chega ao botão antes do aviso: o motivo vai na dica dele.
    expect(button).toHaveProp(
      'accessibilityHint',
      'Sem internet. Conecte-se para excluir a conta.',
    );
    expect(screen.getByText('Sem internet. Conecte-se para excluir a conta.')).toBeTruthy();
  });

  it('sem internet, nem o "ir" do teclado na senha manda o pedido', async () => {
    jest.mocked(deleteUser).mockRejectedValueOnce(firebaseError('auth/requires-recent-login'));
    renderRouter(appTree, { initialUrl: '/excluir-conta' });
    fireEvent.press(screen.getByRole('button', { name: DELETE }));
    const password = await screen.findByLabelText('Sua senha');

    act(() => onlineManager.setOnline(false));
    fireEvent.changeText(password, 'descarte-f10');
    fireEvent(password, 'submitEditing');

    expect(reauthenticateWithCredential).not.toHaveBeenCalled();
    expect(deleteUser).toHaveBeenCalledTimes(1);
  });

  it('na pilha raiz, por cima das abas: diz o que se perde, sem excluir nada, e "Manter minha conta" volta', async () => {
    const view = renderRouter(appTree, { initialUrl: '/ajustes' });

    act(() => router.push('/excluir-conta'));

    await waitFor(() => expect(view.getPathname()).toBe('/excluir-conta'));
    expect(view.getSegments()).toEqual(['excluir-conta']);
    expect(screen.getByRole('header', { name: 'Excluir conta' })).toBeTruthy();
    expect(screen.getByText(/A exclusão é definitiva/)).toBeTruthy();
    expect(screen.getByText(/bio, cidade e redes\. O @ fica livre para outra pessoa/)).toBeTruthy();
    expect(screen.getByText(/o saldo, o nível e as conquistas/)).toBeTruthy();
    expect(screen.getByRole('button', { name: DELETE })).toBeTruthy();
    expect(deleteUser).not.toHaveBeenCalled();

    fireEvent.press(screen.getByRole('button', { name: 'Manter minha conta' }));
    await waitFor(() => expect(view.getPathname()).toBe('/ajustes'));
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it('enquanto exclui, fora das abas, o voltar do Android não tira o fã da tela', async () => {
    const pending = new Promise<void>(() => undefined);
    jest.mocked(deleteUser).mockReturnValueOnce(pending);
    const backPress = jest.spyOn(BackHandler, 'addEventListener');
    const view = renderRouter(appTree, { initialUrl: '/ajustes' });
    act(() => router.push('/excluir-conta'));
    await waitFor(() => expect(view.getPathname()).toBe('/excluir-conta'));

    fireEvent.press(screen.getByRole('button', { name: DELETE }));
    await waitFor(() => expect(deleteUser).toHaveBeenCalled());

    const listener = backPress.mock.calls
      .filter(([event]) => event === 'hardwareBackPress')
      .at(-1)?.[1] as (() => boolean | null | undefined) | undefined;
    // `true` diz ao Android que o voltar já foi tratado: a tela fica.
    expect(listener?.()).toBe(true);
    expect(view.getPathname()).toBe('/excluir-conta');
  });

  it('aberta a frio, "Manter minha conta" cai no Perfil, e não numa pilha vazia', async () => {
    const view = renderRouter(appTree, { initialUrl: '/excluir-conta' });

    fireEvent.press(screen.getByRole('button', { name: 'Manter minha conta' }));

    await waitFor(() => expect(view.getPathname()).toBe('/perfil'));
  });

  it('sessão que já tinha caído (token revogado): sai da conta para o fã entrar de novo', async () => {
    jest.mocked(deleteUser).mockRejectedValueOnce(firebaseError('auth/user-token-expired'));
    renderRouter(appTree, { initialUrl: '/excluir-conta' });

    fireEvent.press(screen.getByRole('button', { name: DELETE }));

    await waitFor(() => expect(firebaseSignOut).toHaveBeenCalled());
    expect(announced()).toContain('Sua sessão terminou. Entre de novo para excluir a conta.');
  });

  it('sem conta logada no Firebase, nem tenta excluir', async () => {
    mockAuth.currentUser = null;
    renderRouter(appTree, { initialUrl: '/excluir-conta' });

    fireEvent.press(screen.getByRole('button', { name: DELETE }));

    await waitFor(() => expect(firebaseSignOut).toHaveBeenCalled());
    expect(deleteUser).not.toHaveBeenCalled();
  });
});

describe('as páginas, o Sobre e o rodapé (seção 29, frente C)', () => {
  it('privacidade e termos abrem no navegador dentro do app, com a seta de fora do app', () => {
    renderRouter(appTree, { initialUrl: '/ajustes' });

    const privacy = screen.getByRole('link', { name: 'Política de privacidade' });
    expect(privacy).toHaveProp('accessibilityHint', 'Abre a página no navegador');
    expect(screen.getByTestId('settings-privacy-trailing', hidden)).toBeTruthy();
    fireEvent.press(privacy);
    expect(WebBrowser.openBrowserAsync).toHaveBeenLastCalledWith(
      PRIVACY_URL,
      expect.objectContaining({ createTask: false }),
    );

    fireEvent.press(screen.getByRole('link', { name: 'Termos de uso' }));
    expect(WebBrowser.openBrowserAsync).toHaveBeenLastCalledWith(
      TERMS_URL,
      expect.objectContaining({ createTask: false }),
    );
  });

  it('o regulamento só aparece com o endereço no cache da loja', () => {
    queryClient.setQueryData(['rewards', 'list'], {
      rulesUrl: 'https://imagineup-painel.vercel.app/regulamento/',
      rewards: [],
    });
    renderRouter(appTree, { initialUrl: '/ajustes' });

    const rules = screen.getByRole('link', { name: 'Regulamento das recompensas' });
    expect(rules).toHaveProp('accessibilityHint', 'Abre a página no navegador');
    fireEvent.press(rules);
    expect(WebBrowser.openBrowserAsync).toHaveBeenLastCalledWith(
      'https://imagineup-painel.vercel.app/regulamento/',
      expect.anything(),
    );
  });

  it('sem a loja no cache, nem com o endereço null, a linha não aparece, e a loja não é buscada', () => {
    mockDataSource = 'api';
    const view = renderRouter(appTree, { initialUrl: '/ajustes' });

    expect(screen.queryByTestId('settings-rules')).toBeNull();
    expect(api.get).not.toHaveBeenCalledWith('/rewards');
    expect(queryClient.getQueryState(['rewards', 'list'])?.fetchStatus).toBe('idle');
    view.unmount();

    queryClient.setQueryData(['rewards', 'list'], { rulesUrl: null, rewards: [] });
    renderRouter(appTree, { initialUrl: '/ajustes' });
    expect(screen.queryByTestId('settings-rules')).toBeNull();
  });

  it('"Fale com a equipe" abre o app de e-mail com o endereço da equipe', async () => {
    renderRouter(appTree, { initialUrl: '/ajustes' });

    const contact = screen.getByRole('link', { name: 'Fale com a equipe' });
    expect(contact).toHaveProp('accessibilityHint', 'Abre o seu app de e-mail');
    fireEvent.press(contact);

    await waitFor(() =>
      expect(Linking.openURL).toHaveBeenCalledWith(
        `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Contato pelo app ImagineUP')}`,
      ),
    );
    expect(screen.queryByTestId('settings-contact-error')).toBeNull();
  });

  it('sem app de e-mail, o endereço aparece embaixo da seção, selecionável, e é anunciado', async () => {
    jest.mocked(Linking.openURL).mockRejectedValueOnce(new Error('sem app de e-mail'));
    renderRouter(appTree, { initialUrl: '/ajustes' });

    fireEvent.press(screen.getByTestId('settings-contact'));

    const message = `Não deu para abrir o e-mail. Escreva para ${SUPPORT_EMAIL}.`;
    const error = await screen.findByTestId('settings-contact-error');
    expect(error).toHaveTextContent(message);
    expect(error).toHaveProp('selectable', true);
    expect(announced()).toContain(message);
    // Logo depois do contato, antes do Sair.
    const order = menuOrder();
    expect(order.slice(order.indexOf('settings-contact'))).toEqual([
      'settings-contact',
      'settings-contact-error',
      'settings-sign-out',
      'settings-version',
    ]);
  });

  it('o rodapé: o nome e a versão do binário embutido, centralizados, sem toque', () => {
    renderRouter(appTree, { initialUrl: '/ajustes' });

    const version = screen.getByTestId('settings-version');
    expect(version).toHaveProp('accessibilityLabel', 'Versão do app, 0.1.0');
    expect(version).not.toHaveProp('accessibilityRole', 'button');
    expect(version).toHaveStyle({ alignItems: 'center' });
    // Um elemento só para o leitor: o nome e a versão ficam dentro dele.
    expect(within(version).getByText('ImagineUP')).toBeTruthy();
    expect(within(version).getByText('Versão 0.1.0')).toBeTruthy();
    // A antiga linha "Versão do app" saiu: o rodapé tomou o lugar dela.
    expect(screen.queryByText('Versão do app')).toBeNull();
  });

  it('num EAS Update, a versão traz a data e o id curto do update', () => {
    Object.assign(mockUpdate, {
      isEmbeddedLaunch: false,
      // Meio do dia em UTC: "13 out" em qualquer fuso de -12 a +11.
      createdAt: new Date('2026-10-13T12:00:00.000Z'),
      updateId: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
    });
    renderRouter(appTree, { initialUrl: '/ajustes' });

    expect(screen.getByText('Versão 0.1.0, atualização de 13 out (a1b2c3d4)')).toBeTruthy();
    expect(screen.getByTestId('settings-version')).toHaveProp(
      'accessibilityLabel',
      'Versão do app, 0.1.0, atualização de 13 out (a1b2c3d4)',
    );
  });
});

describe('o código de convite depois do cadastro (20.18)', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const post = jest.mocked(api.post);
  const FIELD = 'invite-code-field';

  /** O perfil nasceu há `days` dias. */
  function profileCreated(days: number): void {
    queryClient.setQueryData(['profile', 'me', 'uid-descarte'], {
      username: 'fa711224',
      createdAt: new Date(Date.now() - days * DAY).toISOString(),
    });
  }

  /** Abre a tela pela linha dos Ajustes. */
  async function openInviteCode() {
    const view = renderRouter(appTree, { initialUrl: '/ajustes' });
    fireEvent.press(screen.getByTestId('settings-invite-code'));
    await waitFor(() => expect(view.getPathname()).toBe('/tenho-um-codigo'));
    return view;
  }

  function sendCode(text: string): void {
    fireEvent.changeText(screen.getByTestId(FIELD), text);
    fireEvent.press(screen.getByTestId('invite-code-submit'));
  }

  beforeEach(async () => {
    await AsyncStorage.clear();
    profileCreated(1);
    post.mockResolvedValue({ data: { status: 'claimed' } });
  });

  it('nos 7 primeiros dias, "Tenho um código de convite" fecha o Perfil e conta e abre a tela fora das abas', async () => {
    setSessionPassword(true);
    const view = renderRouter(appTree, { initialUrl: '/ajustes' });

    expect(
      menuOrder()
        .filter((item) => item !== 'settings-menu-divider')
        .slice(0, 8),
    ).toEqual([
      'Ajustes',
      'settings-invite-friend',
      'Perfil e conta',
      'settings-edit-profile',
      'settings-invitees',
      'settings-change-email',
      'settings-change-password',
      'settings-invite-code',
    ]);
    const row = screen.getByRole('button', { name: 'Tenho um código de convite' });
    expect(row).toHaveProp('accessibilityHint', 'Abre o campo do código de quem te convidou');

    fireEvent.press(row);
    await waitFor(() => expect(view.getPathname()).toBe('/tenho-um-codigo'));
    expect(view.getSegments()).toEqual(['tenho-um-codigo']);
    expect(screen.getByText(/digite o código de quem te chamou/)).toBeTruthy();
  });

  it.each<[string, () => void]>([
    ['a conta de 8 dias', () => profileCreated(8)],
    [
      'o perfil sem a data',
      () => queryClient.setQueryData(['profile', 'me', 'uid-descarte'], { username: 'fa711224' }),
    ],
    [
      'a conta que já resolveu o convite neste aparelho',
      () =>
        useInviteSettledStore.setState({ settled: { 'uid-descarte': '2026-11-27T00:00:00.000Z' } }),
    ],
    ['antes de o disco responder', () => useInviteSettledStore.setState({ hydrated: false })],
  ])('sem a linha: %s', (_name, arrange) => {
    arrange();
    renderRouter(appTree, { initialUrl: '/ajustes' });
    expect(screen.queryByTestId('settings-invite-code')).toBeNull();
  });

  it('sem código, o erro fica no campo, é anunciado e nada sai', async () => {
    mockDataSource = 'api';
    await openInviteCode();
    sendCode('  ');

    expect(await screen.findByText('Digite o código de quem te convidou.', hidden)).toBeTruthy();
    expect(announced()).toContain('Digite o código de quem te convidou.');
    expect(post).not.toHaveBeenCalled();
  });

  it('aceito: a resposta toma o lugar do formulário, com o código, e a linha some dos Ajustes', async () => {
    mockDataSource = 'api';
    const view = await openInviteCode();
    sendCode('k7p3-m9qx');

    expect(await screen.findByText('Convite registrado')).toBeTruthy();
    expect(screen.getByText('O código K7P3M9QX ficou registrado na sua conta.')).toBeTruthy();
    expect(screen.queryByTestId(FIELD)).toBeNull();
    expect(announced()).toContain('Convite registrado.');
    expect(haptics.trigger).toHaveBeenCalledWith('success');
    // O código vai normalizado, como via code, com a chave do convite e o token só desta conta.
    expect(post).toHaveBeenCalledWith(
      '/invites/claim',
      { code: 'K7P3M9QX', via: 'code', link: null, openedAt: null },
      {
        headers: { 'Idempotency-Key': expect.stringMatching(/^invite-K7P3M9QX-/) },
        sessionUid: 'uid-descarte',
      },
    );

    fireEvent.press(screen.getByTestId('invite-code-close'));
    await waitFor(() => expect(view.getPathname()).toBe('/ajustes'));
    expect(screen.queryByTestId('settings-invite-code')).toBeNull();
  });

  it('a conta que já tinha convite: a resposta diz, e a linha some', async () => {
    mockDataSource = 'api';
    post.mockResolvedValueOnce({ data: { status: 'already_claimed' } });
    await openInviteCode();
    sendCode('K7P3M9QX');

    expect(await screen.findByText('Sua conta já tem um convite')).toBeTruthy();
    expect(announced()).toContain('Sua conta já tem um convite.');
    expect(useInviteSettledStore.getState().settled['uid-descarte']).toBeDefined();
  });

  it.each<[string, ApiError, string]>([
    [
      'o código que não existe',
      new ApiError('notFound', 'x', 404, 'invite_not_found'),
      'Não achamos esse código. Confira com quem te convidou.',
    ],
    [
      'o próprio código',
      new ApiError('validation', 'x', 409, 'invite_not_allowed', { reason: 'self' }),
      'Esse é o seu código. Digite o de quem te convidou.',
    ],
  ])(
    '%s: o erro fica no campo, para corrigir, e sai quando o fã volta a digitar',
    async (_name, error, message) => {
      mockDataSource = 'api';
      post.mockRejectedValueOnce(error);
      await openInviteCode();
      sendCode('K7P3M9QX');

      // O erro do campo chega ao leitor pelo próprio campo: o texto embaixo fica fora dele.
      expect(await screen.findByText(message, hidden)).toBeTruthy();
      expect(announced()).toContain(message);
      expect(haptics.trigger).toHaveBeenCalledWith('error');
      expect(useInviteSettledStore.getState().settled['uid-descarte']).toBeUndefined();

      fireEvent.changeText(screen.getByTestId(FIELD), 'K7P3M9Q');
      expect(screen.queryByText(message, hidden)).toBeNull();
    },
  );

  it('fora dos 7 dias pelo servidor: a resposta diz que o prazo passou', async () => {
    mockDataSource = 'api';
    post.mockRejectedValueOnce(
      new ApiError('validation', 'x', 409, 'invite_not_allowed', { reason: 'account_too_old' }),
    );
    await openInviteCode();
    sendCode('K7P3M9QX');

    expect(await screen.findByText('O prazo do convite passou')).toBeTruthy();
    expect(
      screen.getByText('O código de convite vale só nos 7 primeiros dias da conta.'),
    ).toBeTruthy();
  });

  it('sem resposta certa: avisa que o app manda sozinho, e o código fica amarrado à conta', async () => {
    mockDataSource = 'api';
    post.mockRejectedValueOnce(new ApiError('network', 'x'));
    await openInviteCode();
    sendCode('K7P3M9QX');

    const message =
      'Não deu para confirmar agora. O app manda o código sozinho quando a conexão voltar.';
    expect(await screen.findByText(message)).toBeTruthy();
    expect(announced()).toContain(message);
    await expect(readBoundInvite('uid-descarte')).resolves.toEqual(
      expect.objectContaining({ code: 'K7P3M9QX', via: 'code' }),
    );
  });

  it('sem internet, o botão desliga e diz por quê, no próprio botão', async () => {
    await openInviteCode();
    act(() => onlineManager.setOnline(false));

    const button = screen.getByRole('button', { name: 'Usar o código' });
    expect(button).toBeDisabled();
    expect(button).toHaveProp('accessibilityHint', 'Sem internet. Conecte-se para usar o código.');
    expect(screen.getByText('Sem internet. Conecte-se para usar o código.')).toBeTruthy();
  });
});
