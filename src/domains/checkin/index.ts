// O check-in diário com sequência (docs/arquitetura-api.md, seção 40): o ícone
// do calendário no topo da Início e o card que ele abre, o estado e as
// fixtures. A sequência também é um dos números do topo da 1e desde 23/12/2026
// (seção 51; a pílula de antes saiu em 10/12/2026, 40.16). Fica atrás da chave do servidor
// (`config/points.checkin.enabled`, que nasce desligada): com ela desligada, ou
// com a `api` de antes (o 404), nada daqui aparece. O domínio de composição
// da Início e o perfil importam daqui; quem só invalida o estado pode ir pela
// chave, no `checkin/keys.ts`.
export {
  CheckinHeaderButton,
  type CheckinHeaderButtonProps,
} from './components/checkin-header-button';
export { CheckinSection, type CheckinSectionProps } from './components/checkin-section';
export { CHECKIN_FIXTURE_ENABLED, checkinFixture } from './fixtures';
export { useCheckin, type CheckinView } from './hooks/use-checkin';
export { useCheckinPanel, type CheckinPanel } from './hooks/use-checkin-panel';
export { checkinKeys } from './keys';
export { useCheckinMutation, useCheckinQuery, type CheckinAward } from './queries';
export type { CheckinResult, CheckinState, CheckinVariables } from './types';
