import {
  notifyManager,
  onlineManager,
  useMutation,
  useMutationState,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

// As centrais pelo arquivo, fora do index: o `artists/queries` lê as chaves dos
// posts, e pelo index seria um ciclo.
import { artistKeys } from '@/domains/artists/queries';
// As chaves do fã-clube pelo arquivo sem dependências (o fã-clube importa os
// posts pelo index): bloquear e desbloquear zeram o que os fãs veem dele.
import { fanClubKeys } from '@/domains/fan-club/keys';
import { describeRewards, missionKeys, rewardsRefresh } from '@/domains/missions';
import { fanKeys, profileKeys, useFanIdentity, type FanPublicProfile } from '@/domains/profile';
// O "+N" das recompensas, os pontos na carteira e o festejo das ações pelos
// arquivos, fora do index.
import { rewardsToast } from '@/domains/profile/action-rewards';
import { applyEarnedPoints } from '@/domains/profile/earned-points';
import { noteActionCelebrated } from '@/domains/profile/level-celebrated';
import { refreshRanking } from '@/domains/ranking';
import { t, type TranslationKey } from '@/i18n';
import { ApiError } from '@/services/api/errors';
import { actionRefusal } from '@/services/api/refusal';
import { haptics, type HapticEvent } from '@/services/haptics';
import { queryOptionsFor } from '@/services/query/client';
import { useInfiniteQuery, useQuery } from '@/services/query/hooks';
import { alertActionRefusal, showRefusalAlert } from '@/services/refusal-alert';
import { createIdempotencyKey } from '@/utils/id';

import {
  addComment,
  blockFan,
  fetchArtistPosts,
  fetchBlockedFans,
  fetchComments,
  fetchFeed,
  fetchPost,
  reportComment,
  reportFan,
  setPostLike,
  unblockFan,
  type AddCommentResult,
  type AddCommentVariables,
  type BlockFanVariables,
  type ReportCommentVariables,
  type ReportFanVariables,
  type SetLikeVariables,
} from './api';
import {
  findCachedComment,
  insertComment,
  patchPostEverywhere,
  readPost,
  removeAuthorComments,
  withCommentDelta,
  withLike,
} from './cache';
import { moderationKeys, postKeys } from './keys';
import type {
  BlockedFansPage,
  BlockFanResult,
  CommentReportReason,
  CommentStatus,
  PointsAward,
  PostComment,
  ReportCommentResult,
  ReportFanResult,
} from './types';

export { moderationKeys, postKeys };

export const postMutationKeys = {
  like: ['posts', 'like'] as const,
  comment: ['posts', 'comment'] as const,
  report: ['posts', 'report'] as const,
  block: ['posts', 'block'] as const,
  /** A denúncia de perfil e o desbloqueio (seção 29). */
  reportFan: ['posts', 'report-fan'] as const,
  unblock: ['posts', 'unblock'] as const,
};

/**
 * O comentário que falhou fica na tela como "Não enviado" até o fã tentar de
 * novo. A mutação que ninguém observa (o fã mandou outro depois, ou fechou a
 * tela) sairia do cache em 5 min, e a linha sumiria com o texto dela. As que
 * dão certo saem na hora (`forgetComment`), e sair da conta limpa o resto.
 */
const COMMENT_MUTATION_GC_TIME = Infinity;

/**
 * O `meta` do comentário, no hook e na default da fila: a tela diz a recusa da
 * conta suspensa embaixo do compositor (sem o `Alert`), e o recusado pelo
 * filtro vai para o disco com o erro, para a linha "Não publicado" sobreviver
 * ao app fechado (o persister, seção 30).
 */
const COMMENT_MUTATION_META = { suspendedAlert: false, keepRefused: true };

function countComment(client: QueryClient, postId: string, delta: number): void {
  patchPostEverywhere(client, postId, (post) => withCommentDelta(post, delta));
}

function commentVariables(mutation: { state: { variables: unknown } }) {
  return mutation.state.variables as AddCommentVariables | undefined;
}

function forgetComment(client: QueryClient, localId: string): void {
  const cache = client.getMutationCache();
  cache
    .findAll({
      mutationKey: postMutationKeys.comment,
      predicate: (mutation) => commentVariables(mutation)?.localId === localId,
    })
    .forEach((mutation) => cache.remove(mutation));
}

/**
 * Falha de resultado incerto (rede, tempo esgotado, servidor): o comentário
 * pode ter sido gravado, e tentar de novo leva a mesma chave de idempotência.
 */
function isUncertain(error: unknown): boolean {
  return !(error instanceof ApiError) || error.isRetryable;
}

/**
 * O comentário fica com a tentativa (a linha "Não enviado" e a mesma chave na
 * nova tentativa): na falha incerta, que pode ter gravado, e no ritmo depois
 * das novas tentativas (429 `rate_limited`, 27.3), que não gravou nada. Sem o
 * ritmo aqui, o texto voltaria ao campo e a chave seria nova (29.1, decisão 20).
 * O `isRetryable` continua sendo só "resultado incerto".
 */
export function keepsAttempt(error: unknown): boolean {
  return isUncertain(error) || (error instanceof ApiError && error.isRateLimited);
}

/**
 * A lista de comentários não pode perder o que acabou de ser gravado: uma
 * busca que saiu antes da gravação (a primeira página ainda vindo, a página
 * seguinte, uma busca de novo) voltaria sem ele, por cima dele. Ela é
 * cancelada e sai de novo, já com ele.
 */
function refetchComments(client: QueryClient, postId: string): void {
  const queryKey = postKeys.comments(postId);
  void client
    .cancelQueries({ queryKey, exact: true })
    .then(() => client.invalidateQueries({ queryKey, exact: true }));
}

/**
 * Comentar e curtir podem andar uma missão (de comentário, de curtida), mesmo
 * sem render pontos: as missões buscam de novo quando a resposta diz que
 * alguma andou (`missionsChanged`, bloco 7), e sempre quando o campo não vem
 * (as fixtures). As conquistas da 1e buscam de novo com conquista nova ou
 * subida de nível. O saldo e o nível (1e, 1h) sobem pela própria resposta
 * (`applyEarnedPoints`), sem buscar. O extrato, o ranking (1f), a posição e
 * os pontos nas centrais ("você é #12" da 1b, "Suas centrais" da 1e) e o "PTS
 * DA CENTRAL" da 1d (os pontos vão para a central do post) só mudam quando
 * rendeu, e buscam de novo só onde estão à vista (as abas por trás ficam
 * marcadas, `services/query/hooks`).
 */
function refreshAfterPoints(client: QueryClient, result: PointsAward): void {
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

/**
 * O post (ou a central dele) saiu do ar entre a lista e o toque: o servidor
 * recusa curtir e comentar com 404. O mural, a grade, o detalhe e o "N posts"
 * da 1d buscam de novo, e a tela do post, com o detalhe ainda no cache, passa
 * a dizer "Este post não existe mais." (o molde é o `refreshAfterGoneEvent`
 * da agenda).
 */
function refreshAfterGonePost(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: postKeys.all });
  void client.invalidateQueries({ queryKey: artistKeys.details() });
}

/**
 * O servidor gravou: o comentário entra no topo da lista com o id local de
 * quando ia, para a linha seguir a mesma na tela, e a contagem do post sobe
 * em todo cache, no mesmo aviso (a tela soma os que ainda vão, e não pode
 * contar este duas vezes nem por um quadro). A contagem só sobe aqui: o
 * comentário que volta do disco com o app reaberto não passa pelo
 * `onMutate`, e um +1 dado antes de fechar o app não estaria mais no post que
 * a tela buscou de novo.
 */
function commitComment(
  client: QueryClient,
  variables: AddCommentVariables,
  result: AddCommentResult,
): void {
  // A lista guarda só o comentário: os pontos e as recompensas ficam fora do cache.
  const {
    pointsAwarded: _points,
    completedMissions: _missions,
    levelUp: _level,
    unlockedAchievements: _achievements,
    missionsChanged: _changed,
    ...comment
  } = result;
  const { postId } = variables;
  notifyManager.batch(() => {
    const placed = insertComment(client, postKeys.comments(postId), {
      ...comment,
      localId: variables.localId,
    });
    countComment(client, postId, 1);
    const listQuery = client
      .getQueryCache()
      .find({ queryKey: postKeys.comments(postId), exact: true });
    if (listQuery && (!placed || listQuery.state.fetchStatus !== 'idle')) {
      refetchComments(client, postId);
    }
  });
  refreshAfterPoints(client, result);
}

/**
 * O comentário que deu certo já somou 1 na contagem de todo cache
 * (`commitComment`), e o post não busca de novo só para conferir (estudo de
 * custo de 30/11/2026). Na falha, a contagem certa vem do servidor, que pode
 * ter gravado; mas com outro comentário ainda indo ela voltaria sem ele: o
 * último a terminar busca o post de novo. Sem esperar a busca, para a linha
 * não ficar "enviando…" até ela chegar.
 */
function refreshPostAfterComment(
  client: QueryClient,
  variables: AddCommentVariables,
  error: unknown,
): void {
  if (!error) return;
  const othersGoing = client.getMutationCache().findAll({
    mutationKey: postMutationKeys.comment,
    status: 'pending',
    predicate: (mutation) => commentVariables(mutation)?.localId !== variables.localId,
  });
  if (othersGoing.length > 0) return;
  void client.invalidateQueries({ queryKey: postKeys.detail(variables.postId) });
}

/**
 * Mutações feitas offline ficam salvas e voltam a rodar quando o app reabre.
 * Para isso a função precisa estar registrada aqui, fora do componente, com o
 * que ela muda nas outras telas (a do componente só vale com ele montado). O
 * hook de comentar repete estes passos e soma os da tela (toque, anúncio,
 * "+N", texto de volta ao campo).
 */
export function registerPostMutationDefaults(client: QueryClient): void {
  client.setMutationDefaults<PointsAward, ApiError, SetLikeVariables>(postMutationKeys.like, {
    mutationFn: (variables) => setPostLike(variables),
    onSuccess: (result) => refreshAfterPoints(client, result),
    onError: (error, { postId, liked }) => {
      if (isNotFound(error)) {
        refreshAfterGonePost(client);
        return;
      }
      if (isUncertain(error)) return;
      // A curtida restaurada do disco foi recusada (o teto do dia, o suspenso,
      // o ritmo depois das novas tentativas): o coração aceso que veio com o
      // cache do disco apaga, e o post busca de novo (29.11, frente F).
      if (readPost(client, postId)?.likedByMe === liked) {
        patchPostEverywhere(client, postId, (post) => withLike(post, !liked));
      }
      void client.invalidateQueries({ queryKey: postKeys.detail(postId) });
      if (actionRefusal(error, 'like').type === 'dailyLimit') {
        showRefusalAlert('dailyLimit', 'like');
      }
    },
  });
  client.setMutationDefaults<AddCommentResult, ApiError, AddCommentVariables>(
    postMutationKeys.comment,
    {
      mutationFn: (variables) => addComment(variables),
      gcTime: COMMENT_MUTATION_GC_TIME,
      meta: COMMENT_MUTATION_META,
      onSuccess: (result, variables) => {
        commitComment(client, variables, result);
        forgetComment(client, variables.localId);
      },
      onError: (error) => {
        if (isNotFound(error)) refreshAfterGonePost(client);
      },
      onSettled: (_data, error, variables) => refreshPostAfterComment(client, variables, error),
    },
  );
}

export function useFeedQuery() {
  return useInfiniteQuery({
    ...queryOptionsFor('posts'),
    queryKey: postKeys.feed(),
    queryFn: ({ pageParam }) => fetchFeed(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

/**
 * Posts de uma central (grade da 1d), uma página por vez. A lista mora debaixo
 * de `postKeys.all`: curtir e comentar no detalhe chegam a ela.
 */
export function useArtistPostsQuery(artistId: string) {
  return useInfiniteQuery({
    ...queryOptionsFor('posts'),
    queryKey: postKeys.byArtist(artistId),
    queryFn: ({ pageParam }) => fetchArtistPosts(artistId, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    enabled: !!artistId,
  });
}

export function usePostQuery(postId: string) {
  return useQuery({
    ...queryOptionsFor('posts'),
    queryKey: postKeys.detail(postId),
    queryFn: () => fetchPost(postId),
    enabled: !!postId,
  });
}

/** Comentários do servidor, do mais novo ao mais antigo, uma página por vez. */
export function useCommentsQuery(postId: string) {
  return useInfiniteQuery({
    ...queryOptionsFor('posts'),
    queryKey: postKeys.comments(postId),
    queryFn: ({ pageParam }) => fetchComments(postId, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    enabled: !!postId,
  });
}

/**
 * Os pontos de uma curtida, para o "+N" do botão, com a frase e o toque do
 * que ela rendeu (`describeRewards`). Muda a cada ganho.
 */
export interface LikeAward {
  id: string;
  points: number;
  announcement?: string;
  haptic?: HapticEvent;
}

/**
 * Curtir aparece na hora (otimista), no detalhe e em toda lista com o post
 * (home, grade da central), e desfaz se a API recusar. O toque de "like"
 * acompanha só o curtir, não o descurtir.
 *
 * A curtida pode andar uma missão de curtida: as missões buscam de novo, e a
 * que concluiu rende pontos, que sobem no "+N" do botão (`award`, para o
 * `PointsToast`, que dá o toque `pointsEarned` e o anúncio) e mudam o saldo, o
 * ranking e as centrais.
 */
export function useToggleLikeMutation() {
  const queryClient = useQueryClient();
  const [award, setAward] = useState<LikeAward | null>(null);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const mutation = useMutation({
    mutationKey: postMutationKeys.like,
    // Mutações pausadas voltam todas juntas quando a rede volta. O scope põe as
    // curtidas em fila (inclusive as restauradas do disco), para o servidor
    // receber curtir e descurtir na ordem em que o fã tocou.
    scope: { id: 'posts-like' },
    mutationFn: (variables: SetLikeVariables) => setPostLike(variables),
    onMutate: async ({ postId, liked }) => {
      await queryClient.cancelQueries({ queryKey: postKeys.detail(postId) });
      patchPostEverywhere(queryClient, postId, (post) => withLike(post, liked));
      if (liked) haptics.trigger('like');
    },
    onSuccess: (result, { idempotencyKey }) => {
      refreshAfterPoints(queryClient, result);
      // Chegou com a tela fechada (a rede voltou depois): sem o "+N".
      if (!mounted.current) return;
      const toast = rewardsToast(result.pointsAwarded, result);
      if (toast) setAward({ id: idempotencyKey, points: result.pointsAwarded, ...toast });
    },
    onError: (error, { postId, liked }) => {
      // Volta só se nada mudou depois: com curtir e descurtir em fila, o toque
      // seguinte já deixou o post como o fã quer.
      if (readPost(queryClient, postId)?.likedByMe === liked) {
        patchPostEverywhere(queryClient, postId, (post) => withLike(post, !liked));
      }
      if (isNotFound(error)) refreshAfterGonePost(queryClient);
      haptics.trigger('error');
      // O teto do dia abre o "Limite de hoje", e a conta suspensa, o "Conta
      // suspensa" (pelo `MutationCache`): com o `Alert`, sem anúncio. Com a
      // trava de 30 s segurando o `Alert`, anuncia a frase da recusa (sem ela,
      // a curtida recusada ficava só com o toque de erro). O ritmo que esgotou
      // as tentativas diz a frase dele.
      const refusal = actionRefusal(error, 'like');
      if (alertActionRefusal(refusal.type, 'like')) return;
      AccessibilityInfo.announceForAccessibility(t(refusal.key));
    },
    onSettled: (_data, error, { postId }) => {
      // Deu certo: o coração e a contagem já estão em todo cache desde o toque,
      // e buscar o post só para conferir custava um pedido por curtida (estudo
      // de custo de 30/11/2026). Na falha, o post volta ao que o servidor tem.
      if (!error) return undefined;
      // Com outra curtida na fila, a busca traria o post sem ela, e o coração piscaria.
      if (queryClient.isMutating({ mutationKey: postMutationKeys.like }) > 1) return undefined;
      return queryClient.invalidateQueries({ queryKey: postKeys.detail(postId) });
    },
  });

  return {
    ...mutation,
    award,
    toggle: (postId: string, liked: boolean) =>
      mutation.mutate({ postId, liked, idempotencyKey: createIdempotencyKey() }),
  };
}

/** A linha do comentário do fã enquanto ele não está na lista do servidor. */
function localComment(variables: AddCommentVariables, status: CommentStatus): PostComment {
  return {
    id: variables.localId,
    postId: variables.postId,
    authorId: variables.author.id,
    authorName: variables.author.name,
    authorAvatarUrl: variables.author.photoURL,
    authorIsArtist: false,
    text: variables.text,
    createdAt: variables.sentAt,
    status,
  };
}

/**
 * O estado da linha pelo da mutação: o erro de conteúdo (o filtro, seção 30)
 * é "Não publicado", e o resto dos erros, "Não enviado". Pelo `actionRefusal`,
 * que lê também o erro que volta do disco (um objeto do JSON).
 */
function localCommentStatus(state: { status: string; error: unknown }): CommentStatus {
  if (state.status !== 'error') return 'pending';
  return actionRefusal(state.error, 'comment').type === 'content' ? 'refused' : 'failed';
}

export interface LocalComments {
  /** Indo, esperando a rede ou recusados, do mais novo ao mais antigo. */
  comments: PostComment[];
  /** Algum está indo agora (não só esperando a rede). */
  sending: boolean;
}

/**
 * Os comentários do fã que ainda não estão na lista do servidor saem das
 * próprias mutações: aparecem na hora, continuam na tela se a lista buscar de
 * novo (puxar, voltar ao app) e voltam do disco com o app reaberto sem rede. O
 * que o servidor gravou sai daqui e entra na lista.
 */
export function useLocalComments(postId: string): LocalComments {
  const entries = useMutationState({
    filters: {
      mutationKey: postMutationKeys.comment,
      predicate: (mutation) =>
        commentVariables(mutation)?.postId === postId &&
        (mutation.state.status === 'pending' || mutation.state.status === 'error'),
    },
    select: (mutation) => ({
      variables: commentVariables(mutation) as AddCommentVariables,
      status: localCommentStatus(mutation.state),
      sending: mutation.state.status === 'pending' && !mutation.state.isPaused,
    }),
  });

  return {
    // A fila guarda do mais antigo ao mais novo; a lista é ao contrário.
    comments: entries.map((entry) => localComment(entry.variables, entry.status)).reverse(),
    sending: entries.some((entry) => entry.sending),
  };
}

export interface CommentAward {
  /** Muda a cada ganho: dispara o "+N". */
  id: string;
  points: number;
  /** A frase do que o comentário rendeu além dos pontos (missões, nível, conquistas). */
  rewards?: string;
  haptic?: HapticEvent;
}

export interface AddCommentOptions {
  /**
   * O servidor recusou o comentário com a tela aberta: devolve o texto ao
   * campo se o fã não começou outro. `true` quando devolveu (a linha some);
   * senão ela fica como "Não enviado" ou "Não publicado".
   */
  restoreDraft?: (text: string) => boolean;
  /**
   * Leva o foco ao campo (e o do leitor de tela junto): o texto recusado pelo
   * filtro volta para o fã revisar (seção 30).
   */
  focusDraft?: () => void;
  /**
   * A conta suspensa: o compositor não tem campo, e o texto recusado pelo
   * filtro não tem para onde voltar. O anúncio só diz o motivo.
   */
  suspended?: boolean;
}

/**
 * Por que o último comentário foi recusado, para a frase embaixo do
 * compositor: o teto do dia, a conta suspensa ou o texto fora dos Termos de
 * uso (seção 30). A tela tira do tipo o link "Escrever para a equipe" e o
 * assunto dele. Sai no envio seguinte; a de conteúdo sai também quando o fã
 * digita (`dismissContentRefusal`).
 */
export interface CommentRefusal {
  key: TranslationKey;
  type: 'suspended' | 'dailyLimit' | 'content';
}

/**
 * Sem rede, o comentário espera na fila calado: o campo limpa e o "enviando…"
 * fica longe do foco. O leitor de tela ouve que ele vai quando a rede voltar.
 */
function announceIfQueued(): void {
  if (onlineManager.isOnline()) return;
  AccessibilityInfo.announceForAccessibilityWithOptions(t('post.composer.queued'), {
    queue: true,
  });
}

/**
 * Comentar num post. A linha aparece na hora (`useLocalComments`), e a tela
 * soma à contagem os que ainda vão; o que o servidor devolve entra no topo da
 * lista e na contagem, com toque, anúncio e o "+N" dos pontos. Sem rede, o
 * comentário espera na fila (com um aviso ao leitor de tela) e sobrevive ao
 * app fechado (`mutationKey` registrada no `AppProviders`); o `scope` por post
 * manda os comentários na ordem em que o fã escreveu.
 *
 * Recusado pelo servidor, com o campo vazio, o texto volta para ele (a linha
 * some) e o próximo envio leva chave nova. Falha de resultado incerto (rede,
 * servidor) e o ritmo depois das novas tentativas (`keepsAttempt`), ou recusa
 * com outro texto no campo, deixam a linha "Não enviado", e tocar tenta de
 * novo: com a mesma chave de idempotência depois da falha incerta e do ritmo
 * (o servidor pode ter gravado, e mandar de novo com chave nova duplicaria o
 * comentário e os pontos), com chave nova depois de recusa. O teto do dia e a
 * conta suspensa têm a frase embaixo do compositor (`refusal`), anunciada;
 * sem `Alert` (`meta: { suspendedAlert: false }`).
 *
 * Recusado pelo filtro do que o fã publica (seção 30), o comentário é
 * definitivo: com o campo vazio, o texto volta para ele, com a frase e o link
 * embaixo do compositor, o toque de erro, o anúncio e o foco no campo; com o
 * campo ocupado, a linha fica "Não publicado", sem frase embaixo de outro
 * texto. Tocar nela nunca manda de novo: devolve o texto ao campo vazio, do
 * mesmo jeito, ou pede para esvaziar o campo.
 */
export function useAddCommentMutation(
  postId: string,
  { restoreDraft, focusDraft, suspended = false }: AddCommentOptions = {},
) {
  const queryClient = useQueryClient();
  const identity = useFanIdentity();
  const [award, setAward] = useState<CommentAward | null>(null);
  const [refusal, setRefusal] = useState<CommentRefusal | null>(null);
  const restoreRef = useRef(restoreDraft);
  const focusRef = useRef(focusDraft);
  const suspendedRef = useRef(suspended);
  const mounted = useRef(false);

  useEffect(() => {
    restoreRef.current = restoreDraft;
    focusRef.current = focusDraft;
    suspendedRef.current = suspended;
  }, [restoreDraft, focusDraft, suspended]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /**
   * O texto recusado pelo filtro, no `onError` e no toque da linha "Não
   * publicado" (`retrying`). Com o campo vazio, o texto volta para ele: a
   * linha sai, e a frase fica embaixo do compositor, com o toque de erro, o
   * anúncio e o foco no campo. Com o campo ocupado, a linha fica: no
   * `onError`, o anúncio fala da linha; no toque, pede para esvaziar o campo,
   * com o toque de aviso. Com a conta suspensa não há campo: a linha fica sem
   * toque (`refusedLocked`), e o anúncio só diz o motivo.
   */
  const refuseContent = (
    variables: AddCommentVariables,
    key: TranslationKey,
    retrying: boolean,
  ): void => {
    if (suspendedRef.current) {
      haptics.trigger('error');
      AccessibilityInfo.announceForAccessibility(t('post.comments.refusedLockedAnnouncement'));
      return;
    }
    if (restoreRef.current?.(variables.text)) {
      forgetComment(queryClient, variables.localId);
      setRefusal({ key, type: 'content' });
      haptics.trigger('error');
      AccessibilityInfo.announceForAccessibility(t(key));
      focusRef.current?.();
      return;
    }
    haptics.trigger(retrying ? 'warning' : 'error');
    AccessibilityInfo.announceForAccessibility(
      t(retrying ? 'post.comments.refusedBusy' : 'post.comments.refusedAnnouncement'),
    );
  };

  const mutation = useMutation({
    mutationKey: postMutationKeys.comment,
    scope: { id: `posts-comment-${postId}` },
    gcTime: COMMENT_MUTATION_GC_TIME,
    meta: COMMENT_MUTATION_META,
    mutationFn: (variables: AddCommentVariables) => addComment(variables),
    onSuccess: (result, variables) => {
      commitComment(queryClient, variables, result);
      forgetComment(queryClient, variables.localId);
      // Chegou com a tela fechada (a rede voltou depois): nada de toque nem anúncio.
      if (!mounted.current) return;
      haptics.trigger('commentSent');
      // Com pontos, o "+N" anuncia tudo numa frase só ("Comentário enviado. Mais 2 pontos.").
      const { announcement, haptic } = describeRewards(result.pointsAwarded, result);
      noteActionCelebrated(result, identity.uid);
      if (result.pointsAwarded > 0) {
        setAward({
          id: result.id,
          points: result.pointsAwarded,
          rewards: announcement ?? undefined,
          haptic,
        });
      } else {
        AccessibilityInfo.announceForAccessibility(
          announcement ? `${t('post.composer.sent')} ${announcement}` : t('post.composer.sent'),
        );
      }
    },
    onError: (error, variables) => {
      if (isNotFound(error)) refreshAfterGonePost(queryClient);
      if (!mounted.current) return;
      const refused = actionRefusal(error, 'comment');
      if (refused.type === 'content') {
        refuseContent(variables, refused.key, false);
        return;
      }
      haptics.trigger('error');
      const { type } = refused;
      const told = type === 'dailyLimit' || type === 'suspended';
      if (told) setRefusal({ key: refused.key, type });
      if (!keepsAttempt(error) && restoreRef.current?.(variables.text)) {
        forgetComment(queryClient, variables.localId);
        AccessibilityInfo.announceForAccessibility(t(told ? refused.key : 'post.composer.error'));
      } else {
        AccessibilityInfo.announceForAccessibility(
          t(told ? refused.key : 'post.comments.failedAnnouncement'),
        );
      }
    },
    onSettled: (_data, error, variables) =>
      refreshPostAfterComment(queryClient, variables, error),
  });

  /** Manda o texto (já validado); devolve o id local da linha nova. */
  const send = (text: string): string => {
    setRefusal(null);
    const localId = createIdempotencyKey();
    mutation.mutate({
      postId,
      text,
      idempotencyKey: createIdempotencyKey(),
      localId,
      sentAt: new Date().toISOString(),
      author: {
        id: identity.uid ?? '',
        name: identity.name ?? t('post.comments.fallbackName'),
        photoURL: identity.photoURL,
      },
    });
    announceIfQueued();
    return localId;
  };

  /**
   * Toque na linha "Não enviado" ou "Não publicado". A recusa de conteúdo
   * nunca manda de novo (a mesma recusa voltaria em laço): decide pelo
   * `actionRefusal`, que lê também o erro que voltou do disco.
   */
  const retry = (localId: string): void => {
    const failed = queryClient.getMutationCache().findAll({
      mutationKey: postMutationKeys.comment,
      status: 'error',
      predicate: (item) => commentVariables(item)?.localId === localId,
    });
    const last = failed.at(-1);
    const variables = last && commentVariables(last);
    if (!last || !variables) return;
    const refused = actionRefusal(last.state.error, 'comment');
    if (refused.type === 'content') {
      refuseContent(variables, refused.key, true);
      return;
    }
    forgetComment(queryClient, localId);
    setRefusal(null);
    mutation.mutate({
      ...variables,
      idempotencyKey: keepsAttempt(last.state.error)
        ? variables.idempotencyKey
        : createIdempotencyKey(),
    });
    announceIfQueued();
  };

  /** O fã digitou: a frase de conteúdo sai (a do teto e a do suspenso ficam até o próximo envio). */
  const dismissContentRefusal = (): void => {
    setRefusal((current) => (current?.type === 'content' ? null : current));
  };

  return { send, retry, award, refusal, dismissContentRefusal };
}

/**
 * O comentário que a sheet "Opções do comentário" mostra, lido do cache da
 * lista do post na abertura (o conteúdo fica fixo, para a altura da sheet não
 * mudar). Aberta a frio, sem a lista no cache: `undefined`, e a sheet fecha.
 */
export function useCachedComment(postId: string, commentId: string): PostComment | undefined {
  const client = useQueryClient();
  const [comment] = useState(() =>
    postId && commentId
      ? findCachedComment(client, postKeys.comments(postId), commentId)
      : undefined,
  );
  return comment;
}

/** Os retornos da sheet: só rodam com o hook montado. */
export interface ModerationCallbacks<T> {
  /** O servidor confirmou: a sheet fecha e avisa. */
  onDone?: (result: T) => void;
  /** Recusa ou falha: a sheet fica, com o erro acima dos botões. */
  onError?: (error: Error) => void;
}

function useMounted() {
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}

const holdsCommentLists = (query: { queryKey: readonly unknown[] }) =>
  query.queryKey[0] === postKeys.all[0] && query.queryKey[1] === 'comments';

/**
 * Bloquear e desbloquear mudam o perfil público em cache na hora (o botão vira
 * "Desbloquear" ou "Bloquear" sem esperar a busca), e os perfis buscam de novo:
 * o prefixo inteiro, e não só o deste id, porque nas fixtures a mesma pessoa
 * abre por dois ids (`fa-thalita` e `fa-rank-01`, 29.10). Só o perfil na tela
 * busca; os outros ficam velhos e buscam quando abrirem. As listas de
 * comentários também buscam de novo: os do bloqueado saem, os do desbloqueado
 * voltam.
 */
function settleBlock(client: QueryClient, fanId: string, blocked: boolean): void {
  client.setQueryData<FanPublicProfile>(fanKeys.profile(fanId), (profile) =>
    profile ? { ...profile, blockedByMe: blocked } : profile,
  );
  void client.invalidateQueries({ queryKey: fanKeys.all });
  void client.invalidateQueries({ predicate: holdsCommentLists });
}

/**
 * O desbloqueado sai das páginas carregadas da lista, sem buscar de novo: o
 * cursor do servidor é o uid do último visto, com o índice dele como reserva, e
 * tirar quem já foi visto não pula ninguém (29.1, decisão 8). Sem a linha dele
 * nas páginas carregadas (nas fixtures, a mesma pessoa desbloqueada pelo id do
 * comentário, `fa-thalita`, e listada pelo do ranking, `fa-rank-01`; no
 * servidor, um fã de página ainda não lida), a lista volta à primeira página,
 * como no bloqueio: tirar só pelo id da resposta deixaria a linha velha.
 */
function dropBlockedFan(client: QueryClient, fanId: string): void {
  const data = client.getQueryData<InfiniteData<BlockedFansPage>>(moderationKeys.blocked());
  if (!data) return;
  const listed = data.pages.some((page) => page.items.some((item) => item.uid === fanId));
  if (!listed) {
    void client.resetQueries({ queryKey: moderationKeys.blocked() });
    return;
  }
  client.setQueryData<InfiniteData<BlockedFansPage>>(moderationKeys.blocked(), (current) =>
    current
      ? {
          ...current,
          pages: current.pages.map((page) => ({
            ...page,
            items: page.items.filter((item) => item.uid !== fanId),
          })),
        }
      : current,
  );
}

/**
 * Denunciar o comentário de outro fã (a sheet "Opções do comentário",
 * provisória até a UP-48). Não é otimista e não entra na fila offline
 * (`networkMode: 'always'`, sem tentar de novo sozinha), como o sair da
 * central: o fã confirma na sheet e espera. A chave é da tentativa: a mesma
 * depois de uma falha incerta com o mesmo motivo, nova depois de uma recusa
 * (ou com outro motivo, que o servidor recusaria com a chave de antes).
 * Denunciar não muda cache nenhum: a denúncia não esconde o comentário.
 * `onDone` e `onError` só rodam com a sheet montada; a resposta que chega com
 * ela fechada só avisa.
 */
export function useReportCommentMutation(
  postId: string,
  commentId: string,
  { onDone, onError }: ModerationCallbacks<ReportCommentResult> = {},
) {
  const mounted = useMounted();
  const mutation = useMutation<ReportCommentResult, Error, ReportCommentVariables>({
    mutationKey: postMutationKeys.report,
    mutationFn: (variables) => reportComment(variables),
    networkMode: 'always',
    retry: false,
    // A sheet diz a frase do suspenso, com o link: sem o `Alert` por cima.
    meta: { suspendedAlert: false },
    onSuccess: (result) => {
      if (mounted.current) {
        onDone?.(result);
        return;
      }
      AccessibilityInfo.announceForAccessibility(t('post.moderation.reported'));
    },
    onError: (error) => {
      if (mounted.current) {
        onError?.(error);
        return;
      }
      haptics.trigger('error');
      AccessibilityInfo.announceForAccessibility(t(actionRefusal(error, 'report').key));
    },
  });

  const report = (reason: CommentReportReason | null): void => {
    if (mutation.isPending) return;
    const failed = mutation.isError ? mutation.variables : undefined;
    const idempotencyKey =
      failed &&
      failed.commentId === commentId &&
      failed.reason === reason &&
      isUncertain(mutation.error)
        ? failed.idempotencyKey
        : createIdempotencyKey();
    mutation.mutate({ postId, commentId, reason, idempotencyKey });
  };

  return {
    report,
    isPending: mutation.isPending,
    isError: mutation.isError,
    reset: mutation.reset,
  };
}

/**
 * Bloquear um fã (a sheet do comentário e o perfil público, seção 29). Como a
 * denúncia: não é otimista, não entra na fila, a chave é da tentativa. No
 * sucesso, os comentários do bloqueado saem de todo cache de comentários na
 * hora, e as listas buscam de novo (já sem ele, do servidor); o perfil público
 * em cache passa a `blockedByMe`; e a lista de bloqueados volta à primeira
 * página (`resetQueries`: buscar de novo cada página já carregada custaria até
 * 50 leituras com a lista cheia). O que os fãs veem dos fã-clubes busca de
 * novo (seção 34, decisões 19 e 32): o do bloqueado some, e o seguir dele sai.
 * Com a sheet montada ou não.
 */
export function useBlockFanMutation(
  fanId: string,
  { onDone, onError }: ModerationCallbacks<BlockFanResult> = {},
) {
  const queryClient = useQueryClient();
  const mounted = useMounted();
  const mutation = useMutation<BlockFanResult, Error, BlockFanVariables>({
    mutationKey: postMutationKeys.block,
    mutationFn: (variables) => blockFan(variables),
    networkMode: 'always',
    retry: false,
    onSuccess: (result) => {
      removeAuthorComments(queryClient, result.fanId);
      settleBlock(queryClient, result.fanId, true);
      void queryClient.resetQueries({ queryKey: moderationKeys.blocked() });
      void queryClient.invalidateQueries({ queryKey: fanClubKeys.public() });
      if (mounted.current) {
        onDone?.(result);
        return;
      }
      AccessibilityInfo.announceForAccessibility(t('post.moderation.blockedShort'));
    },
    onError: (error) => {
      if (mounted.current) {
        onError?.(error);
        return;
      }
      haptics.trigger('error');
      AccessibilityInfo.announceForAccessibility(t(actionRefusal(error, 'block').key));
    },
  });

  const block = (): void => {
    if (mutation.isPending) return;
    const failed = mutation.isError ? mutation.variables : undefined;
    const idempotencyKey =
      failed && failed.fanId === fanId && isUncertain(mutation.error)
        ? failed.idempotencyKey
        : createIdempotencyKey();
    mutation.mutate({ fanId, idempotencyKey });
  };

  return {
    block,
    isPending: mutation.isPending,
    isError: mutation.isError,
    reset: mutation.reset,
  };
}

/**
 * Desbloquear um fã (o perfil público e a tela "Fãs bloqueados", seção 29).
 * Como o bloqueio: não é otimista, não entra na fila, a chave é da tentativa
 * (`unblock-<fanId>-<id>`). No sucesso, o perfil em cache volta a "Bloquear",
 * o fã sai das páginas carregadas da lista sem buscar de novo, e as listas de
 * comentários buscam de novo (os dele voltam), como o que os fãs veem dos
 * fã-clubes (o fã-clube dele volta a aparecer; o seguir, não). Livre para o
 * suspenso.
 */
export function useUnblockFanMutation(
  fanId: string,
  { onDone, onError }: ModerationCallbacks<BlockFanResult> = {},
) {
  const queryClient = useQueryClient();
  const mounted = useMounted();
  const mutation = useMutation<BlockFanResult, Error, BlockFanVariables>({
    mutationKey: postMutationKeys.unblock,
    mutationFn: (variables) => unblockFan(variables),
    networkMode: 'always',
    retry: false,
    onSuccess: (result) => {
      settleBlock(queryClient, result.fanId, false);
      dropBlockedFan(queryClient, result.fanId);
      void queryClient.invalidateQueries({ queryKey: fanClubKeys.public() });
      if (mounted.current) {
        onDone?.(result);
        return;
      }
      AccessibilityInfo.announceForAccessibility(t('fanPage.unblockedShort'));
    },
    onError: (error) => {
      if (mounted.current) {
        onError?.(error);
        return;
      }
      haptics.trigger('error');
      AccessibilityInfo.announceForAccessibility(t(actionRefusal(error, 'unblock').key));
    },
  });

  const unblock = (): void => {
    if (mutation.isPending) return;
    const failed = mutation.isError ? mutation.variables : undefined;
    const idempotencyKey =
      failed && failed.fanId === fanId && isUncertain(mutation.error)
        ? failed.idempotencyKey
        : `unblock-${fanId}-${createIdempotencyKey()}`;
    mutation.mutate({ fanId, idempotencyKey });
  };

  return {
    unblock,
    isPending: mutation.isPending,
    isError: mutation.isError,
    reset: mutation.reset,
  };
}

/**
 * Denunciar o perfil de outro fã (a sheet "Denunciar perfil", seção 29), no
 * molde da denúncia de comentário: não é otimista, não entra na fila
 * (`networkMode: 'always'`, sem tentar de novo sozinha) e a chave é da
 * tentativa (`report-fan-<fanId>-<id>`: a mesma depois de uma falha incerta
 * com o mesmo motivo, nova depois de uma recusa ou com outro motivo). Não muda
 * cache nenhum. A sheet diz a frase da conta suspensa, com o link: sem o
 * `Alert` por cima (`suspendedAlert: false`). A resposta que chega com a sheet
 * fechada só avisa.
 */
export function useReportFanMutation(
  fanId: string,
  { onDone, onError }: ModerationCallbacks<ReportFanResult> = {},
) {
  const mounted = useMounted();
  const mutation = useMutation<ReportFanResult, Error, ReportFanVariables>({
    mutationKey: postMutationKeys.reportFan,
    mutationFn: (variables) => reportFan(variables),
    networkMode: 'always',
    retry: false,
    meta: { suspendedAlert: false },
    onSuccess: (result) => {
      if (mounted.current) {
        onDone?.(result);
        return;
      }
      AccessibilityInfo.announceForAccessibility(t('fanPage.reportSheet.sent'));
    },
    onError: (error) => {
      if (mounted.current) {
        onError?.(error);
        return;
      }
      haptics.trigger('error');
      AccessibilityInfo.announceForAccessibility(t(actionRefusal(error, 'reportFan').key));
    },
  });

  const report = (reason: CommentReportReason | null): void => {
    if (mutation.isPending) return;
    const failed = mutation.isError ? mutation.variables : undefined;
    const idempotencyKey =
      failed && failed.fanId === fanId && failed.reason === reason && isUncertain(mutation.error)
        ? failed.idempotencyKey
        : `report-fan-${fanId}-${createIdempotencyKey()}`;
    mutation.mutate({ fanId, reason, idempotencyKey });
  };

  return {
    report,
    isPending: mutation.isPending,
    isError: mutation.isError,
    reset: mutation.reset,
  };
}

/**
 * Quem o fã bloqueou (`GET /me/blocks`, seção 29), do mais novo ao mais
 * antigo, uma página por vez, para a tela "Fãs bloqueados". Fora do disco
 * (`persist: false`): a lista traz nome, @ e foto de outros fãs, como o perfil
 * público no `useFanProfileQuery`.
 */
export function useBlockedFansInfiniteQuery() {
  const options = queryOptionsFor('posts');
  return useInfiniteQuery({
    ...options,
    queryKey: moderationKeys.blocked(),
    queryFn: ({ pageParam }) => fetchBlockedFans(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    meta: { ...options.meta, persist: false },
  });
}
