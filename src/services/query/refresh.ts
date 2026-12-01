import type { Query, QueryClient } from '@tanstack/react-query';

/**
 * O `staleTime` com que a consulta foi observada por último (o do hook dela,
 * ou o padrão do cliente), em ms; `Infinity` no que nunca vence. Ele mora nas
 * opções do observador, que a consulta guarda inteiras (o tipo da consulta
 * não o declara).
 */
function staleTimeOf(query: Query): number {
  const value = (query.options as { staleTime?: unknown }).staleTime;
  const resolved = typeof value === 'function' ? (value as (q: Query) => unknown)(query) : value;
  if (resolved === 'static') return Infinity;
  return typeof resolved === 'number' ? resolved : 0;
}

/** A consulta venceu: pelo tempo do hook dela ou porque alguém a invalidou. */
export function isStaleNow(query: Query): boolean {
  return query.isStaleByTime(staleTimeOf(query));
}

/**
 * Na volta do app para a frente, o React Query busca de novo só o que alguma
 * tela observa, e as abas que não estão à vista não observam nada
 * (`subscribed`, em `services/query/hooks`). O que venceu nelas fica marcado
 * aqui, sem buscar: quando o fã voltar a uma delas, ela busca, e só ela.
 * Roda antes do `focusManager` saber que o app voltou.
 */
export function markHiddenStaleQueries(client: QueryClient): void {
  for (const query of client.getQueryCache().getAll()) {
    if (query.getObserversCount() > 0 || query.state.data === undefined) continue;
    if (!query.state.isInvalidated && isStaleNow(query)) query.invalidate();
  }
}

/**
 * Busca de novo só a primeira página de uma lista infinita, como o
 * `refreshRanking` faz no ranking: a resposta fica no lugar de todas as
 * páginas carregadas, e o resto chega de novo ao rolar. As outras páginas
 * ficam na tela até ela chegar, e ficam também se a busca falhar ou esperar a
 * rede. Com uma busca já indo, não pede outra.
 */
export function refreshFirstPage(client: QueryClient, query: Query): void {
  if (query.state.fetchStatus !== 'idle') return;
  client.infiniteQuery({ ...query.options, pages: 1 } as never).catch(() => undefined);
}
