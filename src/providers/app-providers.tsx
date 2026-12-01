import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { ThemeProvider } from 'expo-router';
import { useEffect, type ReactNode } from 'react';
import { LogBox, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { ReduceMotion, ReducedMotionConfig } from 'react-native-reanimated';

import { registerAgendaMutationDefaults } from '@/domains/agenda';
import { registerArtistMutationDefaults } from '@/domains/artists';
import { registerPostMutationDefaults } from '@/domains/posts';
import { registerProfileQueryDefaults, SuspensionWatcher } from '@/domains/profile';
import { useAnnounceOffline } from '@/hooks/use-announce-offline';
import { usePrefersReducedMotion } from '@/hooks/use-prefers-reduced-motion';
import { ALREADY_ENTERED, StackEntranceGate, type StackEntrance } from '@/hooks/use-stack-fade';
import { persistOptions, queryClient, setupReactQueryForReactNative } from '@/services/query';
import { colors, navigationTheme } from '@/theme';

// As funções das mutações offline precisam existir antes do cache ser restaurado.
registerPostMutationDefaults(queryClient);
registerAgendaMutationDefaults(queryClient);
registerArtistMutationDefaults(queryClient);
// O contato do fã (seção 35) nunca vai ao disco, nem quando nasce fora da tela.
registerProfileQueryDefaults(queryClient);

// O `ReducedMotionConfig` abaixo é de propósito, mas o Reanimated avisa a cada
// abertura em desenvolvimento, e o aviso cobria a tab bar em toda conferência
// no aparelho.
LogBox.ignoreLogs(['[Reanimated] Reduced motion setting is overwritten']);

function resumeOfflineMutations(): void {
  queryClient.resumePausedMutations().catch(() => undefined);
}

interface AppProvidersProps {
  children: ReactNode;
  /**
   * O portão da entrada das pilhas (`StackEntranceGate`): o `_layout` raiz o
   * fecha enquanto a abertura da marca cobre a tela. Sem ele, não espera.
   */
  entranceGate?: StackEntrance;
}

export function AppProviders({ children, entranceGate = ALREADY_ENTERED }: AppProvidersProps) {
  useEffect(() => setupReactQueryForReactNative(queryClient), []);
  useAnnounceOffline();
  // O Reanimated lê "reduzir movimento" só na abertura do app. Espelhar o valor
  // atual aqui faz a mudança feita com o app aberto valer para todas as
  // animações. O Never é global e só reflete o sistema; não é o Never por
  // animação que o CLAUDE.md proíbe.
  const reducedMotion = usePrefersReducedMotion();

  return (
    <GestureHandlerRootView style={styles.root}>
      <ReducedMotionConfig mode={reducedMotion ? ReduceMotion.Always : ReduceMotion.Never} />
      <PersistQueryClientProvider
        client={queryClient}
        persistOptions={persistOptions}
        onSuccess={resumeOfflineMutations}
      >
        {/* As recusas de conta suspensa: o perfil busca de novo e, quando cabe, o Alert. */}
        <SuspensionWatcher />
        <ThemeProvider value={navigationTheme}>
          <StackEntranceGate value={entranceGate}>{children}</StackEntranceGate>
        </ThemeProvider>
      </PersistQueryClientProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
});
