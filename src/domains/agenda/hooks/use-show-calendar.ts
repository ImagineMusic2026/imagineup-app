import { AccessibilityInfo } from 'react-native';

import { t } from '@/i18n';
import { haptics } from '@/services/haptics';
import { openShowInCalendar, type CalendarShow } from '@/services/show-calendar';
import { useSessionStore } from '@/stores/session';
import { useShowCalendarStore } from '@/stores/show-calendar';

/**
 * Pôr um show na agenda do celular (seção 44): abre a tela do sistema (ou o
 * link do Google Agenda) e, se o fã não cancelou, guarda no aparelho a data
 * que foi, para o aviso da Agenda (1m). Esquecer não mexe na agenda do
 * celular: o evento é do fã.
 */
export function useShowCalendar() {
  const uid = useSessionStore((state) => state.user?.uid ?? null);
  const remember = useShowCalendarStore((state) => state.remember);
  const forget = useShowCalendarStore((state) => state.forget);

  const add = async (show: CalendarShow): Promise<void> => {
    const outcome = await openShowInCalendar(show);
    if (outcome === 'failed') {
      haptics.trigger('error');
      AccessibilityInfo.announceForAccessibility(t('agenda.calendar.error'));
      return;
    }
    if (outcome !== 'canceled' && uid) remember(uid, show);
  };

  return {
    add,
    forget: (eventIds: readonly string[]) => {
      if (uid) forget(uid, eventIds);
    },
  };
}
