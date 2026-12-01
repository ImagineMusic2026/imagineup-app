import { useEffect } from 'react';

import { useSessionStore } from '@/stores/session';
import { useShowCalendarStore, type CalendarEntries } from '@/stores/show-calendar';

import { calendarNotices, pastCalendarEntries, type CalendarNotice } from '../calendar-notices';
import { useMyRsvpsQuery } from '../queries';
import type { AgendaEvent } from '../types';
import { useShowCalendar } from './use-show-calendar';

const NO_ENTRIES: CalendarEntries = {};

/**
 * Os avisos da agenda do celular para a 1m (seção 44), da agenda carregada e
 * das presenças do fã. Os shows guardados que já passaram saem do aparelho.
 * Antes de o disco responder, nenhum aviso.
 */
export function useCalendarNotices({
  events,
  complete,
  now,
}: {
  events: readonly AgendaEvent[];
  complete: boolean;
  now: Date;
}) {
  const uid = useSessionStore((state) => state.user?.uid ?? null);
  const hydrated = useShowCalendarStore((state) => state.hydrated);
  const entries =
    useShowCalendarStore((state) => (uid ? state.entries[uid] : undefined)) ?? NO_ENTRIES;
  const forget = useShowCalendarStore((state) => state.forget);
  const going = useMyRsvpsQuery().data?.eventIds ?? null;
  const calendar = useShowCalendar();

  const notices: CalendarNotice[] = hydrated
    ? calendarNotices({ entries, events, complete, going, now })
    : [];
  const past = hydrated ? pastCalendarEntries(entries, events, now).join('\n') : '';

  useEffect(() => {
    if (uid && past) forget(uid, past.split('\n'));
  }, [uid, past, forget]);

  return {
    notices,
    update: (notice: Extract<CalendarNotice, { kind: 'changed' }>) => {
      void calendar.add(notice.show);
    },
    dismiss: (eventId: string) => calendar.forget([eventId]),
  };
}
