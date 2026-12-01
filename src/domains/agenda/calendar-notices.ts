import { startOfDay } from 'date-fns';

import type { CalendarShow } from '@/services/show-calendar';
import type { CalendarEntries } from '@/stores/show-calendar';

import { eventPlace } from './describe-event';
import type { AgendaEvent } from './types';

/**
 * Os avisos dos shows que o fã levou para a agenda do celular (seção 44):
 * - `changed`: a data do show mudou depois que ele abriu a tela. O aviso traz
 *   o show como está agora, para o botão abrir a tela de novo;
 * - `removed`: o show saiu da agenda do app antes de acontecer (a equipe tirou
 *   do ar). Só o fã apaga o evento da agenda do celular.
 */
export type CalendarNotice =
  | { kind: 'changed'; show: CalendarShow }
  | { kind: 'removed'; eventId: string; title: string };

export interface CalendarNoticesInput {
  entries: CalendarEntries;
  /** Os shows da agenda que já chegaram: as páginas carregadas e o destaque. */
  events: readonly AgendaEvent[];
  /** A agenda inteira chegou (não sobra "Ver agenda completa"). */
  complete: boolean;
  /** As presenças do fã; `null` enquanto não chegam. */
  going: readonly string[] | null;
  now: Date;
}

/** O show da agenda como vai para a agenda do celular: "Irará, BA" no local. */
export function calendarShowOf(event: AgendaEvent): CalendarShow {
  return { id: event.id, title: event.title, startsAt: event.startsAt, place: eventPlace(event) };
}

/**
 * Até onde a agenda carregada chega: um show guardado mais adiante pode só não
 * ter vindo ainda, e não sumiu.
 */
function coverageEnd(events: readonly AgendaEvent[], complete: boolean): number {
  if (complete) return Number.POSITIVE_INFINITY;
  return events.reduce(
    (latest, event) => Math.max(latest, Date.parse(event.startsAt)),
    Number.NEGATIVE_INFINITY,
  );
}

/**
 * Os avisos, do show mais próximo ao mais distante. Sem as presenças, nenhum:
 * um show em que o fã não vai mais (desmarcado em outro aparelho) não avisa.
 * A data compara instantes, e não o texto: o mesmo começo pode chegar escrito
 * de outro jeito.
 */
export function calendarNotices({
  entries,
  events,
  complete,
  going,
  now,
}: CalendarNoticesInput): CalendarNotice[] {
  if (going === null) return [];
  const byId = new Map(events.map((event) => [event.id, event]));
  const today = startOfDay(now).getTime();
  const covered = coverageEnd(events, complete);
  const found: { at: number; notice: CalendarNotice }[] = [];

  for (const [eventId, entry] of Object.entries(entries)) {
    if (!going.includes(eventId)) {
      const at = Date.parse(entry.startsAt);
      // O show saiu da agenda do app: não está nas presenças nem na agenda
      // carregada, que já chega à data guardada, e ainda não aconteceu.
      if (!byId.has(eventId) && at >= today && at <= covered) {
        found.push({ at, notice: { kind: 'removed', eventId, title: entry.title } });
      }
      continue;
    }
    const current = byId.get(eventId);
    if (current && Date.parse(current.startsAt) !== Date.parse(entry.startsAt)) {
      found.push({
        at: Date.parse(current.startsAt),
        notice: { kind: 'changed', show: calendarShowOf(current) },
      });
    }
  }
  return found.sort((a, b) => a.at - b.at).map(({ notice }) => notice);
}

/**
 * Os shows guardados que já passaram e que a agenda não traz mais: saem do
 * aparelho, sem aviso.
 */
export function pastCalendarEntries(
  entries: CalendarEntries,
  events: readonly AgendaEvent[],
  now: Date,
): string[] {
  const ids = new Set(events.map((event) => event.id));
  const today = startOfDay(now).getTime();
  return Object.entries(entries)
    .filter(([eventId, entry]) => !ids.has(eventId) && Date.parse(entry.startsAt) < today)
    .map(([eventId]) => eventId);
}
