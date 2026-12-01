import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { CalendarShow } from '@/services/show-calendar';
import { StorageKeys } from '@/storage/storage/keys';

/** O show como estava quando o fã abriu a tela da agenda do celular. */
export interface CalendarEntry {
  title: string;
  /** ISO: o começo que foi para a agenda do celular. */
  startsAt: string;
  place: string;
}

export type CalendarEntries = Readonly<Record<string, CalendarEntry>>;

interface ShowCalendarState {
  /** Por uid e por show. */
  entries: Record<string, CalendarEntries>;
  hydrated: boolean;
  remember: (uid: string, show: CalendarShow) => void;
  forget: (uid: string, eventIds: readonly string[]) => void;
}

/**
 * Os shows que o fã levou para a agenda do celular, só no aparelho (seção 44):
 * a data guardada aqui é a que foi para a agenda, e a Agenda (1m) avisa quando
 * a do show muda ou o show sai do ar. Desmarcar o "Eu vou" esquece o show, e o
 * evento continua na agenda do celular, que é do fã. Antes de o disco
 * responder (`hydrated`), nenhum aviso aparece.
 */
export const useShowCalendarStore = create<ShowCalendarState>()(
  persist(
    (set) => ({
      entries: {},
      hydrated: false,
      remember: (uid, show) =>
        set((state) => ({
          entries: {
            ...state.entries,
            [uid]: {
              ...state.entries[uid],
              [show.id]: { title: show.title, startsAt: show.startsAt, place: show.place },
            },
          },
        })),
      forget: (uid, eventIds) =>
        set((state) => {
          const mine = state.entries[uid];
          if (!mine || !eventIds.some((id) => id in mine)) return state;
          const kept = Object.entries(mine).filter(([id]) => !eventIds.includes(id));
          return { entries: { ...state.entries, [uid]: Object.fromEntries(kept) } };
        }),
    }),
    {
      name: StorageKeys.ShowCalendar,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ entries }) => ({ entries }),
      onRehydrateStorage: () => () => {
        useShowCalendarStore.setState({ hydrated: true });
      },
    },
  ),
);
