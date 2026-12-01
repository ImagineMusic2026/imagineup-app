import { apiUrl } from '@/config/env';
import { useQuery } from '@/services/query/hooks';

import { fetchMinimumVersion } from './api';
import { blocksInstalledApp } from './blocking';
import { MINIMUM_VERSION_BLOCKED_REFETCH_MS, MINIMUM_VERSION_STALE_MS } from './consts';
import { appUpdateKeys } from './keys';

/**
 * A versão mínima (seção 43), guardada no aparelho com o resto do cache: na
 * abertura sem rede, o aviso que já valia continua. Sem o aviso, pergunta de
 * novo ao abrir e ao voltar para a frente, passados 30 min. Com ele, pergunta
 * a cada abertura, a cada volta e a cada minuto: o mínimo subido por engano,
 * e corrigido no console, solta o app em instantes, e não em meia hora. Sem a
 * `api` (as fixtures), não pergunta.
 */
export function useMinimumVersionQuery() {
  return useQuery({
    queryKey: appUpdateKeys.minimumVersion(),
    queryFn: () => fetchMinimumVersion(),
    enabled: !!apiUrl,
    staleTime: (query) => (blocksInstalledApp(query.state.data) ? 0 : MINIMUM_VERSION_STALE_MS),
    refetchInterval: (query) =>
      blocksInstalledApp(query.state.data) ? MINIMUM_VERSION_BLOCKED_REFETCH_MS : false,
    meta: { realData: true },
  });
}
