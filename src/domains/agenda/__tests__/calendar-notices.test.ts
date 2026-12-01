import type { CalendarEntries } from '@/stores/show-calendar';

import {
  calendarNotices,
  calendarShowOf,
  pastCalendarEntries,
  type CalendarNoticesInput,
} from '../calendar-notices';
import type { AgendaEvent } from '../types';

// O relógio do teste: 15:00 de 30/11/2026 em Brasília.
const NOW = new Date('2026-11-30T18:00:00.000Z');

function event(id: string, startsAt: string, title = `Show ${id}`): AgendaEvent {
  return {
    id,
    title,
    artists: [{ id: 'nettobrito', name: 'Netto Brito' }],
    city: 'Irará',
    state: 'BA',
    startsAt,
    imageUrl: null,
    invitePointsPerSignup: null,
  };
}

function entry(startsAt: string, title = 'Show guardado') {
  return { title, startsAt, place: 'Irará, BA' };
}

function notices(input: Partial<CalendarNoticesInput>) {
  return calendarNotices({
    entries: {},
    events: [],
    complete: true,
    going: [],
    now: NOW,
    ...input,
  });
}

describe('avisos da agenda do celular (seção 45)', () => {
  it('a data do show mudou: avisa com o show como está agora', () => {
    const moved = event('a', '2026-12-12T23:00:00.000Z');
    expect(
      notices({
        entries: { a: entry('2026-12-05T23:00:00.000Z') },
        events: [moved],
        going: ['a'],
      }),
    ).toEqual([{ kind: 'changed', show: calendarShowOf(moved) }]);
    expect(calendarShowOf(moved)).toEqual({
      id: 'a',
      title: 'Show a',
      startsAt: '2026-12-12T23:00:00.000Z',
      place: 'Irará, BA',
    });
  });

  it('o mesmo começo escrito de outro jeito não é mudança', () => {
    expect(
      notices({
        entries: { a: entry('2026-12-05T20:00:00-03:00') },
        events: [event('a', '2026-12-05T23:00:00.000Z')],
        going: ['a'],
      }),
    ).toEqual([]);
  });

  it('o show saiu da agenda do app antes de acontecer: avisa com o nome guardado', () => {
    expect(
      notices({
        entries: { a: entry('2026-12-05T23:00:00.000Z', 'Arrocha na Praia') },
        events: [event('b', '2026-12-20T23:00:00.000Z')],
        complete: true,
        going: [],
      }),
    ).toEqual([{ kind: 'removed', eventId: 'a', title: 'Arrocha na Praia' }]);
  });

  it('o show de hoje que ainda está na agenda guardada não some antes de o dia virar', () => {
    expect(
      notices({
        entries: { a: entry('2026-11-30T23:00:00.000Z') },
        events: [],
        complete: true,
        going: [],
      }),
    ).toEqual([{ kind: 'removed', eventId: 'a', title: 'Show guardado' }]);
  });

  it('sem as presenças do fã, nenhum aviso', () => {
    expect(
      notices({
        entries: { a: entry('2026-12-05T23:00:00.000Z') },
        events: [event('a', '2026-12-12T23:00:00.000Z')],
        going: null,
      }),
    ).toEqual([]);
  });

  it('o show em que o fã não vai mais (desmarcado em outro aparelho) e ainda na agenda não avisa', () => {
    expect(
      notices({
        entries: { a: entry('2026-12-05T23:00:00.000Z') },
        events: [event('a', '2026-12-12T23:00:00.000Z')],
        going: [],
      }),
    ).toEqual([]);
  });

  it('o show mais adiante que a agenda carregada pode só não ter chegado: não avisa', () => {
    expect(
      notices({
        entries: { a: entry('2027-03-05T23:00:00.000Z') },
        events: [event('b', '2026-12-20T23:00:00.000Z')],
        complete: false,
        going: [],
      }),
    ).toEqual([]);
  });

  it('com a presença de pé e o show fora das páginas carregadas, nada a dizer', () => {
    expect(
      notices({
        entries: { a: entry('2027-03-05T23:00:00.000Z') },
        events: [event('b', '2026-12-20T23:00:00.000Z')],
        complete: false,
        going: ['a'],
      }),
    ).toEqual([]);
  });

  it('o show que já passou não avisa', () => {
    expect(
      notices({
        entries: { a: entry('2026-11-28T23:00:00.000Z') },
        events: [],
        complete: true,
        going: [],
      }),
    ).toEqual([]);
  });

  it('do show mais próximo ao mais distante', () => {
    const entries: CalendarEntries = {
      longe: entry('2027-01-10T23:00:00.000Z', 'Longe'),
      perto: entry('2026-12-02T23:00:00.000Z', 'Perto'),
      mudou: entry('2026-12-10T23:00:00.000Z', 'Mudou'),
    };
    const moved = event('mudou', '2026-12-04T23:00:00.000Z', 'Mudou');
    expect(
      notices({ entries, events: [moved], complete: true, going: ['mudou'] }).map((notice) =>
        notice.kind === 'changed' ? notice.show.id : notice.eventId,
      ),
    ).toEqual(['perto', 'mudou', 'longe']);
  });
});

describe('os shows guardados que já passaram', () => {
  it('saem do aparelho quando a agenda não os traz mais', () => {
    const entries: CalendarEntries = {
      ontem: entry('2026-11-29T23:00:00.000Z'),
      hoje: entry('2026-11-30T23:00:00.000Z'),
      adiado: entry('2026-11-28T23:00:00.000Z'),
    };
    expect(
      pastCalendarEntries(entries, [event('adiado', '2026-12-28T23:00:00.000Z')], NOW),
    ).toEqual(['ontem']);
  });
});
