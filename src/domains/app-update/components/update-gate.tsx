import type { ReactNode } from 'react';

import { useUpdateRequired } from '../hooks/use-update-required';
import { UpdateRequiredScreen } from '../views/update-required-screen';

export interface UpdateGateProps {
  children: ReactNode;
}

/**
 * O app, ou o aviso de atualizar no lugar dele (seção 43). Fica no `_layout`
 * raiz, em volta da pilha: com o aviso, nenhuma tela monta nem chama a API.
 * Enquanto a resposta não chega, o app segue: o aviso só troca a tela quando
 * se sabe que a versão ficou para trás.
 */
export function UpdateGate({ children }: UpdateGateProps) {
  return useUpdateRequired() ? <UpdateRequiredScreen /> : <>{children}</>;
}
