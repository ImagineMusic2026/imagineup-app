import {
  infiniteQueryOptions,
  useMutation,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

// As centrais e as chaves dos posts pelos arquivos, fora dos index, como os
// posts fazem (pelo index seria um ciclo).
import { artistKeys } from '@/domains/artists/queries';
import { missionKeys, rewardsRefresh } from '@/domains/missions';
import { postKeys } from '@/domains/posts/keys';
import { profileKeys } from '@/domains/profile';
// O "+N" das recompensas e os pontos na carteira, pelos arquivos (fora do
// index), como os do curtir.
import { rewardsToast } from '@/domains/profile/action-rewards';
import { applyEarnedPoints } from '@/domains/profile/earned-points';
import { refreshRanking } from '@/domains/ranking';
import { t } from '@/i18n';
import { ApiError } from '@/services/api/errors';
import { actionRefusal } from '@/services/api/refusal';
import { haptics, type HapticEvent } from '@/services/haptics';
import { queryOptionsFor, STALE_TIME } from '@/services/query/client';
import { useInfiniteQuery, useQuery } from '@/services/query/hooks';
import { alertActionRefusal, showRefusalAlert } from '@/services/refusal-alert';
import { createIdempotencyKey } from '@/utils/id';

import { fetchAgenda, fetchArtistAgenda, fetchMyRsvps, setEventRsvp } from './api';
import type { AgendaEvent, AgendaPage, MyRsvps, RsvpResult, RsvpVariables } from './types';

/** A chave inclui tudo que muda o resultado. */
export const agendaKeys = {
  all: ['agenda'] as const,
  events: () => [...agendaKeys.all, 'events'] as const,
  /** Shows de uma central (1d), debaixo dos da agenda: invalidar a agenda leva estes junto. */
  byArtist: (artistId: string) => [...agendaKeys.events(), 'artist', artistId] as const,
  rsvps: () => [...agendaKeys.all, 'rsvps'] as const,
};

export const agendaMutationKeys = {
  rsvp: ['agenda', 'rsvp'] as const,
};

/**
 * A presença confirmada pode andar uma missão de presença, mesmo sem concluí-la
 * e sem render pontos: as missões buscam de novo quando a resposta diz que
 * alguma andou (`missionsChanged`, bloco 7), e sempre quando o campo não vem
 * (as fixtures e o desfazer, que pode esconder de novo a missão de um show).
 * As conquistas da 1e buscam de novo com conquista nova (a primeira presença
 * dá "Fã de show"). O saldo e o nível (1e, 1h) sobem pela própria resposta
 * (`applyEarnedPoints`), sem buscar. O ranking (1f, pontos da temporada), a
 * posição e os pontos nas centrais (1b, 1e) e o "PTS DA CENTRAL" da 1d (os
 * pontos vão para uma central do show) só mudam quando a presença rendeu
 * pontos, e buscam de novo só onde estão à vista.
 */
function refreshPointsAfterRsvp(client: QueryClient, result: RsvpResult): void {
  const refresh = rewardsRefresh(result);
  if (refresh.missions) void client.invalidateQueries({ queryKey: missionKeys.all });
  if (refresh.achievements) {
    void client.invalidateQueries({ queryKey: profileKeys.achievements() });
  }
  if (result.pointsAwarded <= 0) return;
  void applyEarnedPoints(client, result);
  refreshRanking(client);
  void client.invalidateQueries({ queryKey: artistKeys.centrals() });
  void client.invalidateQueries({ queryKey: artistKeys.details() });
}

const isNotFound = (error: unknown): boolean =>
  error instanceof ApiError && error.kind === 'notFound';

/** Falha de resultado incerto (rede, prazo, servidor): o servidor pode ter gravado. */
const isUncertain = (error: unknown): boolean => !(error instanceof ApiError) || error.isRetryable;

/**
 * O show saiu do ar ou encerrou entre a lista e o toque (o servidor recusa o
 * "Eu vou" com 404): a agenda e o mural buscam de novo, e o show some da
 * agenda e da linha do post de show.
 */
function refreshAfterGoneEvent(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: agendaKeys.events() });
  void client.invalidateQueries({ queryKey: postKeys.all });
}

/**
 * A presença feita offline fica salva e volta a rodar quando o app reabre.
 * Para isso a função precisa estar registrada aqui, fora do componente, com o
 * que ela muda nas outras telas (a do componente só vale com ele montado).
 * Recusada sem dúvida (o teto do dia, o suspenso, o ritmo depois das novas
 * tentativas), o "Eu vou" que veio marcado com o cache do disco desfaz: a
 * lista de presenças busca de novo (29.11, frente F); o teto do dia abre o
 * "Limite de hoje".
 */
export function registerAgendaMutationDefaults(client: QueryClient): void {
  client.setMutationDefaults(agendaMutationKeys.rsvp, {
    mutationFn: (variables: RsvpVariables) => setEventRsvp(variables),
    onSuccess: (result: RsvpResult) => refreshPointsAfterRsvp(client, result),
    onError: (error: unknown) => {
      if (isNotFound(error)) refreshAfterGoneEvent(client);
      if (isUncertain(error)) return;
      void client.invalidateQueries({ queryKey: agendaKeys.rsvps() });
      if (actionRefusal(error, 'rsvp').type === 'dailyLimit') {
        showRefusalAlert('dailyLimit', 'rsvp');
      }
    },
  });
}

/**
 * Shows da agenda (1m), uma página por vez: a primeira traz os próximos meses
 * e o "Ver agenda completa" busca o resto. A presença não vem aqui: vem de
 * `useMyRsvpsQuery`, a mesma lista que o post de show da home lê.
 */
export function useAgendaQuery() {
  return useInfiniteQuery(agendaQueryOptions());
}

function agendaQueryOptions() {
  return infiniteQueryOptions({
    ...queryOptionsFor('agenda'),
    queryKey: agendaKeys.events(),
    queryFn: ({ pageParam }) => fetchAgenda(pageParam),
    staleTime: STALE_TIME.slow,
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

function findEvent(data: InfiniteData<AgendaPage>, eventId: string): AgendaEvent | null {
  for (const page of data.pages) {
    if (page.featured?.id === eventId) return page.featured;
    const event = page.items.find((item) => item.id === eventId);
    if (event) return event;
  }
  return null;
}

/**
 * Um show da agenda, procurado nas páginas que o fã já carregou (o "Chamar
 * amigos" da 1m abre o convite com ele). Não há página de um show só: fora das
 * páginas carregadas, ou sem `eventId`, devolve `null`.
 */
export function useAgendaEvent(eventId: string | null): AgendaEvent | null {
  const query = useInfiniteQuery({
    ...agendaQueryOptions(),
    enabled: eventId !== null,
    select: (data) => (eventId === null ? null : findEvent(data, eventId)),
  });
  return query.data ?? null;
}

/**
 * Shows de uma central (aba Agenda da 1d), uma página por vez. A presença vem
 * de `useMyRsvpsQuery`, como na agenda.
 */
export function useArtistAgendaQuery(artistId: string) {
  return useInfiniteQuery({
    ...queryOptionsFor('agenda'),
    queryKey: agendaKeys.byArtist(artistId),
    queryFn: ({ pageParam }) => fetchArtistAgenda(artistId, pageParam),
    staleTime: STALE_TIME.slow,
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    enabled: !!artistId,
  });
}

/** Shows em que o fã confirmou presença. O feed e a agenda leem daqui. */
export function useMyRsvpsQuery() {
  return useQuery({
    ...queryOptionsFor('agenda'),
    queryKey: agendaKeys.rsvps(),
    queryFn: fetchMyRsvps,
    staleTime: STALE_TIME.slow,
  });
}

/** O fã vai a este show? `undefined` enquanto a lista não chegou. */
export function useIsGoing(eventId: string): boolean | undefined {
  const { data } = useQuery({
    ...queryOptionsFor('agenda'),
    queryKey: agendaKeys.rsvps(),
    queryFn: fetchMyRsvps,
    staleTime: STALE_TIME.slow,
    select: (rsvps) => rsvps.eventIds.includes(eventId),
  });
  return data;
}

function withRsvp(rsvps: MyRsvps | undefined, eventId: string, going: boolean): MyRsvps {
  const others = (rsvps?.eventIds ?? []).filter((id) => id !== eventId);
  return { eventIds: going ? [...others, eventId] : others };
}

/**
 * "Eu vou" num show (post de show da 1b, agenda da 1m). Aparece na hora
 * (otimista), anunciado ao leitor de tela, e desfaz se a API recusar.
 *
 * Sem rede, a presença espera na fila e sobrevive ao app fechado
 * (`mutationKey` registrada no `AppProviders`). O `scope` é por show:
 * confirmar e desfazer o mesmo show chegam ao servidor na ordem do toque, e
 * shows diferentes não esperam um pelo outro. Show que saiu do ar ou encerrou
 * (404): além de desfazer, a agenda e o mural buscam de novo.
 */
/** Os pontos de uma presença, para o "+N" do botão, com a frase e o toque. */
export interface RsvpAward {
  /** Muda a cada ganho: dispara o "+N". */
  id: number;
  points: number;
  announcement?: string;
  haptic?: HapticEvent;
}

export function useRsvpMutation(eventId: string) {
  const queryClient = useQueryClient();
  const [award, setAward] = useState<RsvpAward | null>(null);
  const awards = useRef(0);
  const mounted = useRef(false);
  // O show que o botão mostra agora: a FlashList reaproveita a célula de um
  // show para outro, com o hook montado, e o "+N" que chega depois iria para o
  // botão do outro show.
  const shownEvent = useRef(eventId);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    shownEvent.current = eventId;
  }, [eventId]);

  const mutation = useMutation({
    mutationKey: agendaMutationKeys.rsvp,
    scope: { id: `agenda-rsvp-${eventId}` },
    mutationFn: (variables: RsvpVariables) => setEventRsvp(variables),
    onMutate: async ({ eventId: id, going }) => {
      await queryClient.cancelQueries({ queryKey: agendaKeys.rsvps() });
      const wasGoing =
        queryClient.getQueryData<MyRsvps>(agendaKeys.rsvps())?.eventIds.includes(id) ?? false;
      queryClient.setQueryData<MyRsvps>(agendaKeys.rsvps(), (current) =>
        withRsvp(current, id, going),
      );
      AccessibilityInfo.announceForAccessibility(
        t(going ? 'agenda.rsvp.confirmed' : 'agenda.rsvp.canceled'),
      );
      return { wasGoing };
    },
    onSuccess: (result) => {
      refreshPointsAfterRsvp(queryClient, result);
      // Chegou com o botão fora da tela (a rede voltou depois) ou mostrando
      // outro show (célula reaproveitada): sem o "+N", e nada fica marcado como
      // festejado, para a 1g festejar quando o fã voltar a ela.
      if (!mounted.current || !result.going || result.eventId !== shownEvent.current) return;
      const toast = rewardsToast(result.pointsAwarded, result);
      if (!toast) return;
      awards.current += 1;
      setAward({ id: awards.current, points: result.pointsAwarded, ...toast });
    },
    onError: (error, { eventId: id }, context) => {
      if (isNotFound(error)) refreshAfterGoneEvent(queryClient);
      // Volta só este show: a lista pode ter mudado em outro no meio.
      if (context) {
        queryClient.setQueryData<MyRsvps>(agendaKeys.rsvps(), (current) =>
          withRsvp(current, id, context.wasGoing),
        );
      }
      haptics.trigger('error');
      // O teto do dia abre o "Limite de hoje", e a conta suspensa, o "Conta
      // suspensa" (pelo `MutationCache`): com o `Alert`, sem anúncio. Com a
      // trava de 30 s segurando o `Alert`, anuncia a frase da recusa, que
      // desmente o "Presença confirmada" do `onMutate`. O ritmo que esgotou as
      // tentativas diz a frase dele.
      const refusal = actionRefusal(error, 'rsvp');
      if (alertActionRefusal(refusal.type, 'rsvp')) return;
      AccessibilityInfo.announceForAccessibility(t(refusal.key));
    },
    onSettled: () => {
      // Com outra presença ainda indo, a busca traria a lista sem ela, e o
      // "Eu vou" dela piscaria; a última a terminar busca por todas.
      if (queryClient.isMutating({ mutationKey: agendaMutationKeys.rsvp }) > 1) return undefined;
      return queryClient.invalidateQueries({ queryKey: agendaKeys.rsvps() });
    },
  });

  return {
    ...mutation,
    award,
    setGoing: (going: boolean) =>
      mutation.mutate({ eventId, going, idempotencyKey: createIdempotencyKey() }),
  };
}
