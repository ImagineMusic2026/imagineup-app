import { blocksInstalledApp } from '../blocking';
import { useMinimumVersionQuery } from '../queries';

/** O app instalado está abaixo da versão mínima do sistema dele? (seção 43) */
export function useUpdateRequired(): boolean {
  const { data } = useMinimumVersionQuery();
  return blocksInstalledApp(data);
}
