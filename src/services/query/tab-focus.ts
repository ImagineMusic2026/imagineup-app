import { createContext, useContext } from 'react';

/**
 * A aba à vista, para as consultas (`useQuery` e `useInfiniteQuery` de
 * `services/query/hooks`). Quem dá o valor é a página de cada aba
 * (`TabSwipeArea`, na tab bar): `true` na aba em foco, com as telas da pilha
 * dela, e `false` nas outras, que ficam montadas por trás para o arraste. Fora
 * das abas (a pilha raiz, as telas de conta, os testes que montam um hook
 * sozinho), vale `true`.
 */
const TabFocusContext = createContext(true);

export const TabFocusProvider = TabFocusContext.Provider;

export function useTabFocused(): boolean {
  return useContext(TabFocusContext);
}
