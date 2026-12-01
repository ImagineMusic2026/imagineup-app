import { useSyncExternalStore } from 'react';
import { AppState, type NativeEventSubscription } from 'react-native';

/**
 * Um número que sobe a cada volta do app para a frente (o `AppState` em
 * `active`), com um ouvinte só para o app inteiro. Serve de chave para
 * remontar o que o Reanimated desenha e que pode voltar errado de uma pausa:
 * no Android, a tela escondida na pilha é desenhada de novo pelas props que o
 * React gravou, e um valor animado aplicado direto no nativo, depois disso,
 * se perde (o "Eu vou" da seção 45).
 */
let epoch = 0;
const listeners = new Set<() => void>();
let subscription: NativeEventSubscription | null = null;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  subscription ??= AppState.addEventListener('change', (state) => {
    if (state !== 'active') return;
    epoch += 1;
    listeners.forEach((notify) => notify());
  });
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    subscription?.remove();
    subscription = null;
  };
}

const currentEpoch = (): number => epoch;

export function useForegroundEpoch(): number {
  return useSyncExternalStore(subscribe, currentEpoch);
}
