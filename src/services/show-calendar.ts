import { requireOptionalNativeModule } from 'expo';
import { Linking, Platform } from 'react-native';

import { DOWNLOAD_URL } from '@/config/links';
import { t } from '@/i18n';

/**
 * O show na agenda do celular (seção 44 de docs/arquitetura-api.md): a tela de
 * novo evento do próprio sistema, já preenchida, e o fã toca em Salvar. Nada
 * sai do aparelho e nenhuma permissão é pedida:
 * - Android: o Intent de inserir abre o app de agenda padrão (o Google Agenda
 *   na maioria dos aparelhos). O `READ_CALENDAR` e o `WRITE_CALENDAR` que o
 *   plugin do `expo-calendar` põe no manifesto saem pelo `blockedPermissions`.
 * - iPhone com iOS 17 ou mais: a folha "Novo evento" roda em outro processo e
 *   não pede acesso ao calendário. Só a função legada faz assim: a
 *   `createEventInCalendarAsync` de `expo-calendar/legacy` confere a permissão
 *   só abaixo do iOS 17, e a `addEventWithForm` nova exige o acesso só de
 *   escrita (um pedido a mais).
 * - iOS 16 (o app aceita desde o 16.4) e qualquer aparelho sem o módulo
 *   nativo: o link do Google Agenda com o evento preenchido, em vez de pedir
 *   acesso ao calendário.
 */

type CalendarModule = typeof import('expo-calendar/legacy');

/** O show que vai para a agenda do celular. */
export interface CalendarShow {
  id: string;
  /** O nome do show: o título do evento. */
  title: string;
  /** ISO com fuso: o começo. */
  startsAt: string;
  /** "Irará, BA": o local do evento. */
  place: string;
}

/** O show não tem hora de término: o evento dura 3 h (decisão do dono de 30/11/2026). */
export const SHOW_DURATION_MS = 3 * 60 * 60 * 1000;

/** A primeira versão do iOS em que a tela de novo evento não pede acesso ao calendário. */
const IOS_FORM_WITHOUT_ACCESS = 17;

const GOOGLE_CALENDAR_URL = 'https://calendar.google.com/calendar/r/eventedit';

export interface ShowEventDetails {
  title: string;
  startDate: Date;
  endDate: Date;
  location: string;
  notes: string;
}

/** O evento como vai para a tela: título, local, início, 3 h e a observação com o link do app. */
export function showEventDetails(show: CalendarShow): ShowEventDetails {
  const startDate = new Date(show.startsAt);
  return {
    title: show.title,
    startDate,
    endDate: new Date(startDate.getTime() + SHOW_DURATION_MS),
    location: show.place,
    notes: t('agenda.calendar.notes', { url: DOWNLOAD_URL }),
  };
}

/** "20261121T010000Z": o instante em UTC, no formato básico do ISO 8601. */
function googleDate(date: Date): string {
  return date
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z')
    .replace(/[-:]/g, '');
}

/**
 * O link do Google Agenda com o evento preenchido, o que a doc da Calendar API
 * indica para pôr um evento avulso. Ele cria um evento à parte, que o app não
 * atualiza depois (como a tela do sistema).
 */
export function googleCalendarUrl(show: CalendarShow): string {
  const details = showEventDetails(show);
  const params: [string, string][] = [
    ['action', 'TEMPLATE'],
    ['text', details.title],
    ['dates', `${googleDate(details.startDate)}/${googleDate(details.endDate)}`],
    ['location', details.location],
    ['details', details.notes],
  ];
  const query = params
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join('&');
  return `${GOOGLE_CALENDAR_URL}?${query}`;
}

export type CalendarRoute = 'form' | 'google';

/** A versão principal do sistema: "17.4" e 17 dão 17. */
function majorVersion(version: string | number): number {
  return typeof version === 'number' ? version : Number.parseInt(version, 10) || 0;
}

/** A tela do sistema no Android e no iOS 17 ou mais; o link do Google no resto. */
export function calendarRoute(options: {
  os: string;
  version: string | number;
  formAvailable: boolean;
}): CalendarRoute {
  if (!options.formAvailable) return 'google';
  if (options.os === 'android') return 'form';
  if (options.os === 'ios' && majorVersion(options.version) >= IOS_FORM_WITHOUT_ACCESS) {
    return 'form';
  }
  return 'google';
}

let loaded: CalendarModule | null | undefined;

/**
 * O módulo legado do `expo-calendar`, só com o nativo presente: sem ele (uma
 * build sem o pacote), o import quebraria o app inteiro.
 */
function loadCalendar(): CalendarModule | null {
  if (loaded !== undefined) return loaded;
  loaded = requireOptionalNativeModule('ExpoCalendar')
    ? // eslint-disable-next-line @typescript-eslint/no-require-imports -- só com o módulo nativo presente.
      (require('expo-calendar/legacy') as CalendarModule)
    : null;
  return loaded;
}

/**
 * O que aconteceu na tela: `saved` e `canceled` só o iPhone diz; `opened` é o
 * Android (o sistema não conta se o fã salvou) e o link do Google; `failed`,
 * nada abriu.
 */
export type CalendarOutcome = 'saved' | 'canceled' | 'opened' | 'failed';

function outcomeOf(action: string | undefined): CalendarOutcome {
  switch (action) {
    case 'saved':
      return 'saved';
    case 'canceled':
    case 'deleted':
      return 'canceled';
    default:
      return 'opened';
  }
}

/** O sistema e a versão dele; o padrão é o do aparelho (o teste passa outro). */
export type CalendarPlatform = Pick<typeof Platform, 'OS' | 'Version'>;

/**
 * Abre a tela de novo evento do sistema com o show, ou o link do Google
 * Agenda. Sem app de agenda no Android (nada atende o Intent), cai no link.
 */
export async function openShowInCalendar(
  show: CalendarShow,
  platform: CalendarPlatform = Platform,
): Promise<CalendarOutcome> {
  const calendar = loadCalendar();
  const route = calendarRoute({
    os: platform.OS,
    version: platform.Version,
    formAvailable: calendar !== null,
  });
  if (route === 'form' && calendar) {
    try {
      const result = await calendar.createEventInCalendarAsync(showEventDetails(show));
      return outcomeOf(result?.action);
    } catch {
      // Sem app de agenda: o link do Google, embaixo.
    }
  }
  try {
    await Linking.openURL(googleCalendarUrl(show));
    return 'opened';
  } catch {
    return 'failed';
  }
}
