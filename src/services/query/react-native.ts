import NetInfo from '@react-native-community/netinfo';
import { focusManager, onlineManager, type QueryClient } from '@tanstack/react-query';
import { AppState, Platform, type AppStateStatus } from 'react-native';

import { markHiddenStaleQueries } from './refresh';

let configured = false;

/**
 * Liga o React Query ao aparelho: sem internet, consultas e mutações ficam
 * pausadas (e o cache salvo continua na tela); ao voltar para o app, o que
 * estiver velho e à vista é buscado de novo, e o que venceu nas abas por trás
 * fica marcado para buscar quando o fã chegar a elas (`markHiddenStaleQueries`).
 */
export function setupReactQueryForReactNative(client: QueryClient): () => void {
  if (configured) return () => undefined;
  configured = true;

  onlineManager.setEventListener((setOnline) =>
    NetInfo.addEventListener((state) => {
      setOnline(state.isConnected !== false);
    }),
  );

  const subscription = AppState.addEventListener('change', (status: AppStateStatus) => {
    if (Platform.OS === 'web') return;
    const active = status === 'active';
    if (active) markHiddenStaleQueries(client);
    focusManager.setFocused(active);
  });

  return () => {
    subscription.remove();
    configured = false;
  };
}
