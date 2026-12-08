/**
 * Contrato com a API do ranking (bloco 8, docs/arquitetura-api.md, 23.2;
 * espelho em functions/src/api/contract.ts).
 *
 * O ranking conta os pontos da temporada, o terceiro contador aprovado em
 * 2026-09-28 (o saldo e o nível ficam de fora). Posição, pontos, metas e a
 * seta da semana são calculados no servidor; o app só lê.
 */

/** Recorte do ranking: o geral da temporada ou o da central de um artista. */
export type RankingScope = { kind: 'global' } | { kind: 'artist'; artistId: string };

/**
 * O período do ranking (fase 3 do ranking, decisão do dono de 08/12/2026):
 * os pontos da temporada inteira ou só os da semana, de segunda 00:00 de
 * Brasília até agora. A semana vale só na temporada em andamento.
 */
export type RankingPeriod = 'season' | 'week';

/**
 * A temporada mostrada: a em andamento, a encerrada esperando a virada ou,
 * antes de a próxima começar, a última fechada, com o resultado congelado
 * (`ended`).
 */
export interface Season {
  id: string;
  /** "São João", lido como "Temporada de São João". */
  name: string;
  /** ISO. */
  startsAt: string;
  /** ISO. A linha da temporada conta os dias até aqui. */
  endsAt: string;
  status: 'active' | 'ended';
  /**
   * Título do 1º lugar, configurado no painel ("Rainha do São João"). `null`
   * usa o neutro do app, "Líder da temporada".
   */
  leaderTitle: string | null;
}

/** Uma posição do ranking, no recorte pedido. */
export interface LeaderboardEntry {
  position: number;
  userId: string;
  /**
   * O nome do perfil, inteiro: a lista mostra assim (com reticências) e o
   * pódio encurta para o primeiro nome e a inicial do último. `null` quando o
   * fã ainda não tem nome visível.
   */
  displayName: string | null;
  photoURL: string | null;
  /** Opcional no perfil: sem ela, a linha mostra só o nome. */
  city: string | null;
  /**
   * O número do nível do fã pelo XP (fase 2 do ranking), "Nível 7" embaixo
   * do nome. `null` sem carteira; ausente na API de antes da fase 2, e a linha
   * mostra só a cidade.
   */
  level?: number | null;
  /** Pontos do período no recorte: os da temporada ou os da semana. */
  points: number;
  /**
   * Posições ganhas (positivo) ou perdidas (negativo) desde o retrato da
   * semana; 0 quando não mudou, sem retrato, na temporada encerrada e no
   * ranking da semana (que começou na segunda, junto com o retrato).
   */
  change: number;
  /** A linha do fã que pede, marcada pelo servidor. */
  isMe: boolean;
}

/** Uma página do ranking (20 linhas), em ordem de posição. */
export interface LeaderboardPage {
  items: LeaderboardEntry[];
  nextCursor: string | null;
}

/**
 * A próxima meta do fã:
 * - `top`: entrar no top N ("840 pts para entrar no top 10");
 * - `position`: alcançar a posição de cima, já dentro do top.
 */
export interface RankTarget {
  kind: 'top' | 'position';
  position: number;
  pointsLeft: number;
}

/** O fã no recorte pedido (card "Você"). */
export interface MyRank {
  /**
   * `null` sem pontos no recorte (ele ainda não entrou no ranking) ou, numa
   * central, fora dos membros.
   */
  position: number | null;
  /** Pontos do período no recorte (na semana, os desde segunda). */
  points: number;
  /** `null` no 1º lugar, sem pontos e com a temporada encerrada. */
  target: RankTarget | null;
  /**
   * Só no recorte de central da temporada lida ao vivo: `false` quando o fã
   * não é membro (o ranking da central é só dos membros), e o card diz "Entre
   * na central para aparecer no ranking". A temporada fechada não manda.
   */
  member?: boolean;
}
