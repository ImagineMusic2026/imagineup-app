// A versão mínima do app e o aviso de atualizar (docs/arquitetura-api.md,
// seção 43): o `_layout` raiz põe o `UpdateGate` em volta da pilha, e abaixo
// da versão mínima do sistema o app inteiro vira o aviso, com o link da loja.
// O mínimo vem do `GET /app/version`, que fica fora do login e do App Check.
export { UpdateGate, type UpdateGateProps } from './components/update-gate';
export { useUpdateRequired } from './hooks/use-update-required';
export { appUpdateKeys } from './keys';
export type { MinimumVersion } from './types';
export {
  compareVersions,
  isBelowMinimum,
  minimumFor,
  parseMinimumVersion,
  versionParts,
} from './version';
export { UpdateRequiredScreen } from './views/update-required-screen';
