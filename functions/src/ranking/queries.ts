import {
  FieldPath,
  Timestamp,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type Query,
  type QueryDocumentSnapshot,
} from 'firebase-admin/firestore';

import { centralPointsRef, walletRef } from '../points/award';
import {
  parseRankWeek,
  rankFields,
  SEASON_PERIOD,
  type RankKey,
  type RankPeriod,
  type RankScope,
  type RankWeek,
} from './model';

// As consultas do ranking (bloco 8, 23.4), num lugar só para as rotas, o
// retrato e a virada: a lista na ordem do ranking (pontos da temporada
// decrescentes, quem chegou primeiro, o id do documento) e as três contagens
// que dão a posição na mesma ordem. Mudou a ordem aqui, muda em todo lugar, no
// RANKING_QUERY_SHAPES e no índice. O período (fase 3, 23.21) troca só os
// campos: a semana filtra também o `weekId` e ordena pelos pontos e pelo
// instante da semana; sem ele, a temporada, como antes.

/** O documento do ranking de um fã no recorte: a carteira ou o `centralPoints` da central. */
export function rankDocRef(db: Firestore, uid: string, scope: RankScope): DocumentReference {
  return scope.kind === 'global' ? walletRef(db, uid) : centralPointsRef(db, uid, scope.artistId);
}

/**
 * Os filtros do recorte, da temporada e da semana (só no período da semana),
 * sem o de pontos (a lista e as contagens partem daqui).
 */
function scopeBase(db: Firestore, seasonId: string, scope: RankScope, period: RankPeriod): Query {
  const base: Query =
    scope.kind === 'global'
      ? db.collection('wallets')
      : db
          .collectionGroup('centralPoints')
          .where('artistId', '==', scope.artistId)
          .where('member', '==', true);
  const season = base.where('seasonId', '==', seasonId);
  return period.kind === 'week' ? season.where('weekId', '==', period.week) : season;
}

/** A lista do ranking: quem tem pontos no período, na ordem (23.4). */
export function rankingQuery(
  db: Firestore,
  seasonId: string,
  scope: RankScope,
  period: RankPeriod = SEASON_PERIOD,
): Query {
  const fields = rankFields(period);
  return scopeBase(db, seasonId, scope, period)
    .where(fields.points, '>', 0)
    .orderBy(fields.points, 'desc')
    .orderBy(fields.at, 'asc')
    .orderBy(FieldPath.documentId(), 'asc');
}

/** Os valores da chave para o `startAfter` e o `endBefore` da lista. */
export function keyValues(
  db: Firestore,
  scope: RankScope,
  key: RankKey,
): [number, Timestamp | null, DocumentReference] {
  return [
    key.points,
    key.atMs === null ? null : Timestamp.fromMillis(key.atMs),
    rankDocRef(db, key.uid, scope),
  ];
}

/** A agregação `count()` de uma consulta. */
export type CountQuery = ReturnType<Query['count']>;

/**
 * As contagens de quem vem antes de `key` na ordem da lista (com `inclusive`,
 * também ele), cada uma com os filtros do recorte e da temporada (23.4):
 * A, mais pontos; B, os mesmos pontos e chegada antes; C, os mesmos pontos, o
 * mesmo instante e o id antes. Sem cursor dentro do `count()`: os filtros
 * fazem o papel dele. Com o instante nulo na chave (não acontece pelo núcleo,
 * que grava o instante em todo ponto de temporada), nada vem antes dele pela
 * chegada: B sai, e C compara os nulos.
 */
export function countAheadQueries(
  db: Firestore,
  seasonId: string,
  scope: RankScope,
  key: RankKey,
  inclusive: boolean,
  period: RankPeriod = SEASON_PERIOD,
): CountQuery[] {
  const base = scopeBase(db, seasonId, scope, period);
  const fields = rankFields(period);
  const ref = rankDocRef(db, key.uid, scope);
  const idOp = inclusive ? '<=' : '<';
  const same = base.where(fields.points, '==', key.points);
  const queries = [base.where(fields.points, '>', key.points).count()];
  if (key.atMs === null) {
    queries.push(
      same.where(fields.at, '==', null).where(FieldPath.documentId(), idOp, ref).count(),
    );
  } else {
    const at = Timestamp.fromMillis(key.atMs);
    queries.push(same.where(fields.at, '<', at).count());
    queries.push(same.where(fields.at, '==', at).where(FieldPath.documentId(), idOp, ref).count());
  }
  return queries;
}

/** Uma linha do ranking lida (da carteira ou do `centralPoints`). */
export type RankRow = {
  uid: string;
  ref: DocumentReference;
  points: number;
  atMs: number | null;
  rankWeek: RankWeek | null;
  /**
   * O XP da carteira, para o nível da linha (fase 2, 23.21): só no geral, que
   * lê a própria carteira; no `centralPoints`, null (a página lê as carteiras).
   */
  xp: number | null;
  /** As conquistas da carteira (só no geral): quem já tem a de posição sai na própria página. */
  achievements: Record<string, unknown>;
};

const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

/**
 * A linha de um documento do ranking, com os pontos e o instante do período.
 * O uid dono: a carteira é `wallets/{uid}`, a central, `wallets/{uid}/centralPoints/{id}`.
 */
export function rankRowOf(
  doc: QueryDocumentSnapshot | DocumentSnapshot,
  period: RankPeriod = SEASON_PERIOD,
): RankRow {
  const data = doc.data() ?? {};
  const wallet = doc.ref.parent.id === 'wallets';
  const uid = wallet ? doc.id : (doc.ref.parent.parent?.id ?? String(data.uid));
  const fields = rankFields(period);
  const at = data[fields.at];
  return {
    uid,
    ref: doc.ref,
    points: num(data[fields.points]),
    atMs: at instanceof Timestamp ? at.toMillis() : null,
    rankWeek: parseRankWeek(data.rankWeek),
    xp: wallet ? num(data.xp) : null,
    achievements:
      typeof data.achievements === 'object' && data.achievements !== null
        ? (data.achievements as Record<string, unknown>)
        : {},
  };
}

/** A chave de uma linha lida. */
export const keyOf = (row: Pick<RankRow, 'points' | 'atMs' | 'uid'>): RankKey => ({
  points: row.points,
  atMs: row.atMs,
  uid: row.uid,
});
