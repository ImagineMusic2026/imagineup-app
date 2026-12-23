import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { ScrollView as GestureScrollView } from 'react-native-gesture-handler';

import { artistKeys } from '@/domains/artists';
import { buildFanCentralsFixture } from '@/domains/artists/fixtures';

import { CentralsSection } from '../components/centrals-carousel';

// O build do Firebase que o Jest resolve é ESM; a home não fala com ele aqui.
jest.mock('firebase/app', () => ({ FirebaseError: class FirebaseError extends Error {} }));
jest.mock('firebase/auth', () => ({}));
jest.mock('firebase/firestore', () => ({}));
jest.mock('@/firebase', () => ({
  getFirebaseAuth: () => ({}),
  getDb: () => ({}),
  isFirebaseConfigured: true,
}));
jest.mock('@/services/api', () => ({ api: { get: jest.fn(), request: jest.fn() } }));
jest.mock('@/config/data-source', () => ({
  sourceOf: () => 'api',
  usesFixtures: () => false,
}));

describe('"Suas centrais" da Início', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  // A FlashList monta a rolagem dela: sem o `renderScrollComponent`, o deslize
  // rápido na fileira trocava de aba no Android. Ela chama o `HorizontalScroll`
  // como função, e ele não aparece na árvore: o que se confere é a rolagem dele.
  it('no Android, a fileira é a rolagem que ganha do arraste das abas', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    client.setQueryData(artistKeys.centrals(), buildFanCentralsFixture());
    render(
      <QueryClientProvider client={client}>
        <CentralsSection />
      </QueryClientProvider>,
    );
    expect(screen.UNSAFE_getByType(GestureScrollView).props.horizontal).toBe(true);
    client.clear();
  });
});
