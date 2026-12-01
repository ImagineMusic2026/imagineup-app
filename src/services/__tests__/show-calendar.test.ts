import { CalendarDialogResultActions, createEventInCalendarAsync } from 'expo-calendar/legacy';
import { Linking } from 'react-native';

import { DOWNLOAD_URL } from '@/config/links';
import { t } from '@/i18n';

import {
  calendarRoute,
  googleCalendarUrl,
  openShowInCalendar,
  SHOW_DURATION_MS,
  showEventDetails,
  type CalendarShow,
} from '../show-calendar';

// O `expo-calendar/legacy` responde como o Android (`done`, sem id) pelo
// jest.setup.js; cada teste troca a resposta com o `mockResolvedValueOnce`.
const createEvent = jest.mocked(createEventInCalendarAsync);

const SHOW: CalendarShow = {
  id: 'sao-joao-irara',
  title: 'São João de Irará',
  // 22:00 de 21/11/2026 em Brasília.
  startsAt: '2026-11-22T01:00:00.000Z',
  place: 'Irará, BA',
};

const ANDROID = { OS: 'android', Version: 36 } as const;
const IOS_17 = { OS: 'ios', Version: '17.4' } as const;
const IOS_16 = { OS: 'ios', Version: '16.7' } as const;

let openURL: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
});

afterEach(() => {
  openURL.mockRestore();
});

describe('o evento do show', () => {
  it('leva o título, o local, o começo, 3 h de duração e o link do app na observação', () => {
    expect(showEventDetails(SHOW)).toEqual({
      title: 'São João de Irará',
      startDate: new Date('2026-11-22T01:00:00.000Z'),
      endDate: new Date('2026-11-22T04:00:00.000Z'),
      location: 'Irará, BA',
      notes: t('agenda.calendar.notes', { url: DOWNLOAD_URL }),
    });
    expect(SHOW_DURATION_MS).toBe(3 * 60 * 60 * 1000);
    expect(showEventDetails(SHOW).notes).toContain('https://imagineup-painel.vercel.app/baixar/');
  });

  it('o mesmo começo escrito com fuso vira o mesmo instante', () => {
    const local = { ...SHOW, startsAt: '2026-11-21T22:00:00-03:00' };
    expect(showEventDetails(local).startDate).toEqual(showEventDetails(SHOW).startDate);
  });

  it('o link do Google Agenda leva o evento preenchido, com as datas em UTC', () => {
    const url = googleCalendarUrl(SHOW);
    expect(url.startsWith('https://calendar.google.com/calendar/r/eventedit?')).toBe(true);
    const params = Object.fromEntries(
      url
        .split('?')[1]!
        .split('&')
        .map((pair) => pair.split('=').map(decodeURIComponent)),
    );
    expect(params).toEqual({
      action: 'TEMPLATE',
      text: 'São João de Irará',
      dates: '20261122T010000Z/20261122T040000Z',
      location: 'Irará, BA',
      details: t('agenda.calendar.notes', { url: DOWNLOAD_URL }),
    });
  });
});

describe('o caminho de cada aparelho', () => {
  it.each([
    ['Android', 'android', 36, true, 'form'],
    ['iPhone com iOS 17', 'ios', '17.0', true, 'form'],
    ['iPhone com iOS 26', 'ios', '26.1', true, 'form'],
    ['iPhone com iOS 16, que pediria acesso ao calendário', 'ios', '16.7', true, 'google'],
    ['aparelho sem o módulo nativo', 'android', 36, false, 'google'],
    ['iPhone com iOS 17 sem o módulo nativo', 'ios', '17.4', false, 'google'],
  ] as const)('%s: %s', (_, os, version, formAvailable, route) => {
    expect(calendarRoute({ os, version, formAvailable })).toBe(route);
  });
});

describe('abrir o show na agenda do celular', () => {
  it('no Android, abre a tela de novo evento sem permissão, e o sistema não diz se salvou', async () => {
    await expect(openShowInCalendar(SHOW, ANDROID)).resolves.toBe('opened');
    expect(createEvent).toHaveBeenCalledWith(showEventDetails(SHOW));
    expect(openURL).not.toHaveBeenCalled();
  });

  it('no iPhone com iOS 17, diz se o fã salvou ou cancelou', async () => {
    createEvent.mockResolvedValueOnce({ action: CalendarDialogResultActions.saved, id: null });
    await expect(openShowInCalendar(SHOW, IOS_17)).resolves.toBe('saved');
    createEvent.mockResolvedValueOnce({ action: CalendarDialogResultActions.canceled, id: null });
    await expect(openShowInCalendar(SHOW, IOS_17)).resolves.toBe('canceled');
    expect(openURL).not.toHaveBeenCalled();
  });

  it('no iOS 16, abre o link do Google Agenda em vez de pedir acesso ao calendário', async () => {
    await expect(openShowInCalendar(SHOW, IOS_16)).resolves.toBe('opened');
    expect(createEvent).not.toHaveBeenCalled();
    expect(openURL).toHaveBeenCalledWith(googleCalendarUrl(SHOW));
  });

  it('sem app de agenda no Android, cai no link do Google Agenda', async () => {
    createEvent.mockRejectedValueOnce(new Error('No Activity found to handle Intent'));
    await expect(openShowInCalendar(SHOW, ANDROID)).resolves.toBe('opened');
    expect(openURL).toHaveBeenCalledWith(googleCalendarUrl(SHOW));
  });

  it('sem nada que abra o link, diz que falhou', async () => {
    openURL.mockRejectedValueOnce(new Error('sem navegador'));
    await expect(openShowInCalendar(SHOW, IOS_16)).resolves.toBe('failed');
  });
});
