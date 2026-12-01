import type { CalendarShow } from '@/services/show-calendar';

import type { PostEvent } from './types';

/**
 * O show do post de show para o "Eu vou" e a agenda do celular (seção 45). O
 * local já vem pronto da API ("Aracaju, SE").
 */
export function postEventShow(event: PostEvent): CalendarShow {
  return { id: event.id, title: event.title, startsAt: event.startsAt, place: event.city };
}
