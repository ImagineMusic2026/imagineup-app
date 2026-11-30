import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { STORE_URLS } from '@/config/links';
import { t } from '@/i18n';

import { UpdateGate } from '../components/update-gate';
import { MINIMUM_VERSION_BLOCKED_REFETCH_MS, MINIMUM_VERSION_STALE_MS } from '../consts';
import { appUpdateKeys } from '../keys';
import type { MinimumVersion } from '../types';

/**
 * O aviso de atualizar (seção 43 de docs/arquitetura-api.md): abaixo da
 * versão mínima do sistema, o app inteiro vira o aviso, com o link da loja;
 * na mínima ou acima, sem resposta ou com a falha dela, o app segue.
 */

// A api ligada (o jest.setup.js trava o servidor sem ela) e a versão instalada.
jest.mock('@/config/env', () => ({ apiUrl: 'http://api.teste' }));
const mockInstalled: { version: string | null } = { version: '0.1.1' };
jest.mock('../installed-version', () => ({ installedVersion: () => mockInstalled.version }));
const mockFetchMinimum = jest.fn<Promise<MinimumVersion>, []>();
jest.mock('../api', () => ({ fetchMinimumVersion: () => mockFetchMinimum() }));

const metrics = {
  frame: { x: 0, y: 0, width: 402, height: 874 },
  insets: { top: 47, bottom: 34, left: 0, right: 0 },
};

let client: QueryClient;

function renderGate() {
  return render(
    <SafeAreaProvider initialMetrics={metrics}>
      <QueryClientProvider client={client}>
        <UpdateGate>
          <Text>o app</Text>
        </UpdateGate>
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

/** Espera a consulta da versão mínima terminar, para nenhuma atualização sair fora do `act`. */
async function settled() {
  await waitFor(() => {
    const state = client.getQueryState(appUpdateKeys.minimumVersion());
    expect(state?.fetchStatus).toBe('idle');
    expect(state?.status).not.toBe('pending');
  });
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mockInstalled.version = '0.1.1';
  mockFetchMinimum.mockReset();
});

afterEach(() => {
  client.clear();
});

describe('o aviso de atualizar', () => {
  it('abaixo da versão mínima, o app vira o aviso, e o botão abre a loja do sistema', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    mockFetchMinimum.mockResolvedValue({ android: '0.1.2', ios: '0.1.2' });

    renderGate();

    expect(await screen.findByRole('header', { name: t('appUpdate.title') })).toBeOnTheScreen();
    expect(screen.queryByText('o app')).not.toBeOnTheScreen();
    expect(screen.getByText(t('appUpdate.message'))).toBeOnTheScreen();
    expect(screen.getByText(t('appUpdate.installed', { version: '0.1.1' }))).toBeOnTheScreen();

    fireEvent.press(screen.getByRole('button', { name: t('appUpdate.action') }));
    // O Jest roda como iPhone.
    expect(openURL).toHaveBeenCalledWith(STORE_URLS.ios);
    openURL.mockRestore();
  });

  it('na versão mínima ou acima, o app segue', async () => {
    mockInstalled.version = '0.1.2';
    mockFetchMinimum.mockResolvedValue({ android: '0.1.2', ios: '0.1.2' });

    renderGate();

    await settled();
    expect(screen.getByText('o app')).toBeOnTheScreen();
    expect(screen.queryByText(t('appUpdate.title'))).not.toBeOnTheScreen();
  });

  it('só conta o mínimo do sistema que está rodando', async () => {
    mockFetchMinimum.mockResolvedValue({ android: '0.1.2', ios: null });

    renderGate();

    await settled();
    expect(screen.getByText('o app')).toBeOnTheScreen();
  });

  it('enquanto a resposta não chega, e quando ela falha, o app segue', async () => {
    let fail: (error: Error) => void = () => undefined;
    mockFetchMinimum.mockReturnValue(
      new Promise((_, reject) => {
        fail = reject;
      }),
    );

    renderGate();
    expect(screen.getByText('o app')).toBeOnTheScreen();

    fail(new Error('Network request failed'));
    await waitFor(() =>
      expect(client.getQueryState(appUpdateKeys.minimumVersion())?.status).toBe('error'),
    );
    expect(screen.getByText('o app')).toBeOnTheScreen();
  });

  it('o mínimo guardado da abertura anterior vale sem rede: a pergunta falha, e o aviso fica', async () => {
    client.setQueryData(
      appUpdateKeys.minimumVersion(),
      { android: '0.1.2', ios: '0.1.2' },
      { updatedAt: Date.now() - MINIMUM_VERSION_STALE_MS - 1 },
    );
    mockFetchMinimum.mockRejectedValue(new Error('Network request failed'));

    renderGate();

    expect(screen.getByRole('header', { name: t('appUpdate.title') })).toBeOnTheScreen();
    await settled();
    expect(mockFetchMinimum).toHaveBeenCalled();
    expect(client.getQueryState(appUpdateKeys.minimumVersion())?.status).toBe('error');
    expect(screen.getByRole('header', { name: t('appUpdate.title') })).toBeOnTheScreen();
    expect(screen.queryByText('o app')).not.toBeOnTheScreen();
  });

  it('com o aviso, pergunta de novo na abertura mesmo com o mínimo recém-guardado, e o mínimo corrigido solta o app', async () => {
    // Guardado agora: sem o aviso, só perguntaria de novo daqui a 30 min.
    client.setQueryData(appUpdateKeys.minimumVersion(), { android: '0.1.2', ios: '0.1.2' });
    mockFetchMinimum.mockResolvedValue({ android: '0.1.1', ios: '0.1.1' });

    renderGate();

    expect(await screen.findByText('o app')).toBeOnTheScreen();
    expect(mockFetchMinimum).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(t('appUpdate.title'))).not.toBeOnTheScreen();
  });

  it('com o aviso na tela, pergunta de novo a cada minuto', async () => {
    jest.useFakeTimers();
    try {
      mockFetchMinimum.mockResolvedValue({ android: '0.1.2', ios: '0.1.2' });
      renderGate();
      expect(await screen.findByRole('header', { name: t('appUpdate.title') })).toBeOnTheScreen();
      await settled();
      expect(mockFetchMinimum).toHaveBeenCalledTimes(1);

      mockFetchMinimum.mockResolvedValue({ android: null, ios: null });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(MINIMUM_VERSION_BLOCKED_REFETCH_MS);
      });

      expect(await screen.findByText('o app')).toBeOnTheScreen();
      expect(mockFetchMinimum).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('sem o aviso, o mínimo recém-guardado não pede outra pergunta na abertura', async () => {
    mockInstalled.version = '0.1.2';
    client.setQueryData(appUpdateKeys.minimumVersion(), { android: '0.1.2', ios: '0.1.2' });

    renderGate();

    expect(screen.getByText('o app')).toBeOnTheScreen();
    await settled();
    expect(mockFetchMinimum).not.toHaveBeenCalled();
  });
});
