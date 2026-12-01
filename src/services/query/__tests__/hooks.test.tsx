import {
  focusManager,
  QueryClient,
  QueryClientProvider,
  type InfiniteData,
} from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react-native';
import { useSyncExternalStore, type ReactNode } from 'react';

import { useInfiniteQuery, useQuery } from '../hooks';
import { markHiddenStaleQueries } from '../refresh';
import { TabFocusProvider } from '../tab-focus';

// As consultas ligadas à aba à vista e as listas que buscam só a primeira
// página (estudo de custo de 30/11/2026, seção 44 de docs/arquitetura-api.md).

const NOW = new Date(2026, 11, 1, 20, 0);
const MINUTE = 60_000;

interface Page {
  items: string[];
  nextCursor: number | null;
}

let client: QueryClient;

/** As respostas chegam, e os avisos do React Query saem. */
async function settle(): Promise<void> {
  for (let step = 0; step < 5; step += 1) {
    await act(async () => {
      jest.advanceTimersByTime(10);
    });
  }
}

/**
 * Uma aba para o hook: o `wrapper` dá o foco dela (`TabFocusProvider`), e o
 * `show` a põe à vista (`true`) ou por trás.
 */
function inTab(initial: boolean) {
  let focused = initial;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  const getFocused = () => focused;
  function TabWrapper({ children }: { children: ReactNode }) {
    const value = useSyncExternalStore(subscribe, getFocused);
    return (
      <QueryClientProvider client={client}>
        <TabFocusProvider value={value}>{children}</TabFocusProvider>
      </QueryClientProvider>
    );
  }
  const show = async (value: boolean): Promise<void> => {
    await act(async () => {
      focused = value;
      listeners.forEach((listener) => listener());
    });
    await settle();
  };
  return { wrapper: TabWrapper, show };
}

/** O hook fora das abas (a pilha raiz): sem o provedor. */
function outsideTabs({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/** O app sai da frente, o tempo passa e ele volta, como o `AppState` avisa. */
async function resumeAfter(ms: number): Promise<void> {
  await act(async () => focusManager.setFocused(false));
  jest.setSystemTime(Date.now() + ms);
  await act(async () => {
    markHiddenStaleQueries(client);
    focusManager.setFocused(true);
  });
  await settle();
}

/** Uma lista de três páginas de dois itens: o cursor é o número da página. */
const pageFn = jest.fn(async ({ pageParam }: { pageParam: number }): Promise<Page> => ({
  items: [`item-${pageParam}-a`, `item-${pageParam}-b`],
  nextCursor: pageParam < 2 ? pageParam + 1 : null,
}));

function useList() {
  return useInfiniteQuery({
    queryKey: ['lista'],
    queryFn: pageFn,
    initialPageParam: 0,
    getNextPageParam: (last: Page) => last.nextCursor,
  });
}

/**
 * As páginas da lista no cache. O `renderHook` com o relógio falso não desenha
 * de novo depois do `fetchNextPage` (nem com o hook cru do TanStack): o teste
 * lê o cache, que é o que a tela mostra.
 */
const pageParams = () => client.getQueryData<InfiniteData<Page, number>>(['lista'])?.pageParams;
const pages = () => client.getQueryData<InfiniteData<Page, number>>(['lista'])?.pages;

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  pageFn.mockClear();
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: MINUTE } },
  });
});

afterEach(() => {
  focusManager.setFocused(undefined);
  client.clear();
  jest.useRealTimers();
});

describe('useQuery ligado à aba', () => {
  const fetcher = jest.fn(async () => 'dado');
  const useData = () => useQuery({ queryKey: ['dado'], queryFn: fetcher });

  beforeEach(() => fetcher.mockClear());

  it('com a aba por trás, não busca ao montar; busca quando ela aparece', async () => {
    const tab = inTab(false);
    const { result } = renderHook(useData, { wrapper: tab.wrapper });
    await settle();
    expect(fetcher).not.toHaveBeenCalled();
    expect(result.current.data).toBeUndefined();

    await tab.show(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(result.current.data).toBe('dado');
  });

  it('a aba que aparece pela primeira vez busca o que o cache tinha vencido', async () => {
    client.setQueryData(['dado'], 'do disco', { updatedAt: NOW.getTime() - 10 * MINUTE });
    const tab = inTab(false);
    const { result } = renderHook(useData, { wrapper: tab.wrapper });
    await settle();
    // Por trás, mostra o cache e não busca.
    expect(result.current.data).toBe('do disco');
    expect(fetcher).not.toHaveBeenCalled();

    await tab.show(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('na volta à aba, não busca o que só passou do tempo; busca o que foi invalidado', async () => {
    const tab = inTab(true);
    renderHook(useData, { wrapper: tab.wrapper });
    await settle();
    expect(fetcher).toHaveBeenCalledTimes(1);

    await tab.show(false);
    jest.setSystemTime(Date.now() + 2 * MINUTE);
    await tab.show(true);
    expect(fetcher).toHaveBeenCalledTimes(1);

    // Uma ação invalida com a aba por trás: só marca, e a aba busca quando volta.
    await tab.show(false);
    await act(async () => client.invalidateQueries({ queryKey: ['dado'] }));
    await settle();
    expect(fetcher).toHaveBeenCalledTimes(1);
    await tab.show(true);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('com a aba à vista, a invalidação busca na hora, como antes', async () => {
    renderHook(useData, { wrapper: inTab(true).wrapper });
    await settle();
    await act(async () => client.invalidateQueries({ queryKey: ['dado'] }));
    await settle();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('na volta do app, só a aba à vista busca; a de trás busca quando aparece', async () => {
    const hidden = jest.fn(async () => 'de trás');
    const behind = inTab(true);
    renderHook(useData, { wrapper: inTab(true).wrapper });
    renderHook(() => useQuery({ queryKey: ['de-tras'], queryFn: hidden }), {
      wrapper: behind.wrapper,
    });
    await settle();
    await behind.show(false);

    await resumeAfter(2 * MINUTE);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(hidden).toHaveBeenCalledTimes(1);

    // A volta do app a deixou marcada: ela busca quando aparece.
    await behind.show(true);
    expect(hidden).toHaveBeenCalledTimes(2);
  });

  it('na volta do app dentro do tempo, nada busca', async () => {
    renderHook(useData, { wrapper: inTab(true).wrapper });
    await settle();
    await resumeAfter(30_000);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('fora das abas, busca como sempre: ao montar e na volta do app', async () => {
    renderHook(useData, { wrapper: outsideTabs });
    await settle();
    expect(fetcher).toHaveBeenCalledTimes(1);
    await resumeAfter(2 * MINUTE);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});

describe('useInfiniteQuery: as buscas automáticas só da primeira página', () => {
  /** Monta a lista à vista e rola até a terceira página. */
  async function listWithThreePages() {
    const tab = inTab(true);
    const hook = renderHook(useList, { wrapper: tab.wrapper });
    await settle();
    await act(async () => {
      await hook.result.current.fetchNextPage();
    });
    await act(async () => {
      await hook.result.current.fetchNextPage();
    });
    await settle();
    expect(pageParams()).toEqual([0, 1, 2]);
    pageFn.mockClear();
    return { ...hook, tab };
  }

  it('na volta do app com a lista vencida, busca só a primeira página', async () => {
    await listWithThreePages();

    await resumeAfter(2 * MINUTE);
    expect(pageFn).toHaveBeenCalledTimes(1);
    expect(pageFn.mock.calls[0]?.[0].pageParam).toBe(0);
    expect(pageParams()).toEqual([0]);
    // O resto volta ao rolar: a página nova diz onde continuar.
    expect(pages()?.[0]?.nextCursor).toBe(1);
  });

  it('as outras páginas ficam na tela até a primeira chegar', async () => {
    await listWithThreePages();
    let answer: (page: Page) => void = () => undefined;
    pageFn.mockImplementationOnce(
      () =>
        new Promise<Page>((resolve) => {
          answer = resolve;
        }),
    );

    await resumeAfter(2 * MINUTE);
    expect(client.getQueryState(['lista'])?.fetchStatus).toBe('fetching');
    expect(pageParams()).toEqual([0, 1, 2]);

    await act(async () => answer({ items: ['novo'], nextCursor: 1 }));
    await settle();
    expect(pages()).toEqual([{ items: ['novo'], nextCursor: 1 }]);
  });

  it('na volta do app dentro do tempo, a lista não busca', async () => {
    await listWithThreePages();
    await resumeAfter(30_000);
    expect(pageFn).not.toHaveBeenCalled();
  });

  it('na volta à aba com a lista invalidada, busca só a primeira página', async () => {
    const { tab } = await listWithThreePages();
    await tab.show(false);
    await act(async () => client.invalidateQueries({ queryKey: ['lista'] }));
    await settle();
    expect(pageFn).not.toHaveBeenCalled();

    await tab.show(true);
    expect(pageFn).toHaveBeenCalledTimes(1);
    expect(pageParams()).toEqual([0]);
  });

  it('na volta à aba com a lista só vencida pelo tempo, não busca', async () => {
    const { tab } = await listWithThreePages();
    await tab.show(false);
    jest.setSystemTime(Date.now() + 10 * MINUTE);
    await tab.show(true);
    expect(pageFn).not.toHaveBeenCalled();
  });

  it('montada com o cache vencido, busca só a primeira página', async () => {
    client.setQueryData<InfiniteData<Page, number>>(
      ['lista'],
      {
        pages: [
          { items: ['velho-0'], nextCursor: 1 },
          { items: ['velho-1'], nextCursor: 2 },
        ],
        pageParams: [0, 1],
      },
      { updatedAt: NOW.getTime() - 10 * MINUTE },
    );
    renderHook(useList, { wrapper: inTab(true).wrapper });
    await settle();
    expect(pageFn).toHaveBeenCalledTimes(1);
    expect(pageParams()).toEqual([0]);
  });

  it('a lista sem nada no cache busca a primeira página ao montar, como sempre', async () => {
    renderHook(useList, { wrapper: inTab(true).wrapper });
    await settle();
    expect(pageFn).toHaveBeenCalledTimes(1);
    expect(pageParams()).toEqual([0]);
  });

  it('o puxar para atualizar (`refetch`) continua buscando todas as páginas', async () => {
    const { result } = await listWithThreePages();
    await act(async () => {
      await result.current.refetch();
    });
    expect(pageFn).toHaveBeenCalledTimes(3);
  });
});

describe('markHiddenStaleQueries', () => {
  it('marca só o que venceu e ninguém observa', async () => {
    const old = NOW.getTime() - 10 * MINUTE;
    client.setQueryData(['venceu'], 'a', { updatedAt: old });
    client.setQueryData(['em-dia'], 'b');
    client.setQueryDefaults(['nunca-vence'], { staleTime: Infinity });
    client.setQueryData(['nunca-vence'], 'c', { updatedAt: old });
    // Com quem observa, a volta do app (o `focusManager`) decide: aqui não marca.
    renderHook(
      () => useQuery({ queryKey: ['observada'], queryFn: async () => 'd', enabled: false }),
      { wrapper: outsideTabs },
    );
    client.setQueryData(['observada'], 'd', { updatedAt: old });

    markHiddenStaleQueries(client);

    const invalidated = (key: string) => client.getQueryState([key])?.isInvalidated;
    expect(invalidated('venceu')).toBe(true);
    expect(invalidated('em-dia')).toBe(false);
    expect(invalidated('nunca-vence')).toBe(false);
    expect(invalidated('observada')).toBe(false);
  });
});
