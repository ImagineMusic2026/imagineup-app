import {
  focusManager,
  hashKey,
  useInfiniteQuery as useTanstackInfiniteQuery,
  useQuery as useTanstackQuery,
  useQueryClient,
  type DefaultError,
  type InfiniteData,
  type Query,
  type QueryKey,
  type UseInfiniteQueryOptions,
  type UseInfiniteQueryResult,
  type UseQueryOptions,
  type UseQueryResult,
} from '@tanstack/react-query';
import { useEffect, useRef, type RefObject } from 'react';

import { isStaleNow, refreshFirstPage } from './refresh';
import { useTabFocused } from './tab-focus';

/** A consulta já esteve à vista (`seen`) e saiu dela depois (`left`). */
interface TabHistory {
  seen: boolean;
  left: boolean;
}

/**
 * A aba da consulta está à vista (ou ela está fora das abas), e o que já
 * aconteceu com ela: o fã que foi a outra aba e voltou deixa `left` marcado.
 */
function useTabScope(): { focused: boolean; history: RefObject<TabHistory> } {
  const focused = useTabFocused();
  const history = useRef<TabHistory>({ seen: false, left: false });
  useEffect(() => {
    if (focused) history.current.seen = true;
    else if (history.current.seen) history.current.left = true;
  }, [focused]);
  return { focused, history };
}

/**
 * O `useQuery` do app (estudo de custo de 30/11/2026). Com a aba dela fora de
 * vista, a consulta não observa o cache (`subscribed: false`): não busca ao
 * montar por trás (a vizinha que o arraste pré-carrega), na volta do app para
 * a frente nem depois de uma ação que a invalida; mostra o que o cache tinha e
 * busca quando a aba aparecer. Na primeira vez à vista, busca o que venceu,
 * como ao montar. Nas voltas seguintes, só o que alguém invalidou (uma ação,
 * ou a volta do app que a achou vencida, `markHiddenStaleQueries`): trocar de
 * aba não pede de novo o que só passou do `staleTime`, como antes.
 */
export function useQuery<
  TQueryFnData = unknown,
  TError = DefaultError,
  TData = TQueryFnData,
  TQueryKey extends QueryKey = QueryKey,
>(options: UseQueryOptions<TQueryFnData, TError, TData, TQueryKey>): UseQueryResult<TData, TError> {
  const { focused, history } = useTabScope();
  return useTanstackQuery({
    subscribed: focused,
    refetchOnMount: (query) => !history.current.left || query.state.isInvalidated,
    ...options,
  });
}

/** A consulta está ligada pelo `enabled` do hook (um valor ou uma função dela). */
function isEnabled(query: Query, enabled: unknown): boolean {
  const value = typeof enabled === 'function' ? (enabled as (q: Query) => unknown)(query) : enabled;
  return value !== false;
}

/**
 * O `useInfiniteQuery` do app: o `useQuery` daqui, com as buscas automáticas
 * (ao montar com o cache vencido, ao voltar à aba com a lista invalidada e na
 * volta do app para a frente) só da primeira página (`refreshFirstPage`), como
 * o ranking já fazia. Buscar de novo todas as páginas carregadas custava um
 * pedido por página a cada volta. O puxar para atualizar, o "Tentar de novo" e
 * as invalidações com a tela à vista continuam como cada tela pede.
 */
export function useInfiniteQuery<
  TQueryFnData,
  TError = DefaultError,
  TData = InfiniteData<TQueryFnData>,
  TQueryKey extends QueryKey = QueryKey,
  TPageParam = unknown,
>(
  options: UseInfiniteQueryOptions<TQueryFnData, TError, TData, TQueryKey, TPageParam>,
): UseInfiniteQueryResult<TData, TError> {
  const client = useQueryClient();
  const { focused, history } = useTabScope();
  const result = useTanstackInfiniteQuery({
    subscribed: focused,
    // Sem dados, a primeira página vem como sempre; com dados, pelos efeitos abaixo.
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    ...options,
  });

  const queryHash = hashKey(options.queryKey);
  // As opções desta montagem, para os efeitos: o `enabled` pode ser uma função
  // da consulta. Ele vem das opções, e não do resultado: o React Query só
  // redesenha a tela pelos campos do resultado que foram lidos, e um campo
  // lido aqui entraria nessa lista por todas as telas que usam a lista.
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });
  const enabledKey = typeof options.enabled === 'function' ? 'function' : options.enabled !== false;

  // Montou à vista com a lista vencida, ou o fã voltou à aba com ela invalidada.
  useEffect(() => {
    if (!focused) return;
    const query = client.getQueryCache().get(queryHash);
    if (!query || query.state.data === undefined) return;
    if (!isEnabled(query, latest.current.enabled)) return;
    if (history.current.left ? query.state.isInvalidated : isStaleNow(query)) {
      refreshFirstPage(client, query);
    }
  }, [client, focused, enabledKey, queryHash, history]);

  // O app voltou para a frente com a aba à vista: só a primeira página, se venceu.
  useEffect(() => {
    if (!focused) return undefined;
    return focusManager.subscribe((appFocused) => {
      if (!appFocused) return;
      const query = client.getQueryCache().get(queryHash);
      if (!query || query.state.data === undefined) return;
      if (isEnabled(query, latest.current.enabled) && isStaleNow(query)) {
        refreshFirstPage(client, query);
      }
    });
  }, [client, focused, queryHash]);

  return result;
}
