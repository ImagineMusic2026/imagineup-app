import {
  type CollectionReference,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';
import * as logger from 'firebase-functions/logger';

import type { LeaderboardEntry, LeaderboardPage, MyRank, Season } from '../api/contract';
import { artistRecord, CentralError, isPublished } from '../centrals/model';
import { walletRef } from '../points/award';
import type { SeasonConfig } from '../points/config';
import { levelForXp, type Level } from '../points/model';
import {
  encodeRankCursor,
  periodPoints,
  RANKING_PAGE_SIZE,
  rankChange,
  rankPeriod,
  rankTarget,
  SEASON_PERIOD,
  seasonView,
  shownPoints,
  shownSeason,
  targetRead,
  type RankCursor,
  type RankKey,
  type RankPeriod,
  type RankPeriodKind,
  type RankScope,
  type ShownSeason,
} from './model';
import {
  countAheadQueries,
  keyOf,
  keyValues,
  rankDocRef,
  rankingQuery,
  rankRowOf,
  type RankRow,
} from './queries';

// As leituras do ranking para as rotas (bloco 8, 23.2): a temporada mostrada,
// a página do ranking, a posição do fã e a do "Suas centrais". A temporada da
// `season` (em andamento ou esperando a virada) é lida ao vivo, com a página,
// as contagens e o documento do fã numa transação só de leitura (o mesmo
// instante, sem trava e sem leitura a mais); a última fechada, do arquivo.
// Fase 2 e 3 (23.21): o nível em cada linha e o período da semana, que só
// existe com a temporada em andamento, lida ao vivo.

/** Código gRPC de índice que falta ou ainda monta (FAILED_PRECONDITION). */
const FAILED_PRECONDITION = 9;

type Log = Pick<typeof logger, 'error'>;

/** O resultado congelado de uma temporada: `seasons/{id}`. */
export function seasonArchiveRef(db: Firestore, seasonId: string): DocumentReference {
  return db.collection('seasons').doc(seasonId);
}

/** As linhas do arquivo: `seasons/{id}/standings/{uid}`. */
export function standingsRef(db: Firestore, seasonId: string): CollectionReference {
  return seasonArchiveRef(db, seasonId).collection('standings');
}

/** `GET /ranking/season`: a temporada mostrada, da configuração do cache. */
export function readSeason(config: SeasonConfig, now: number): { season: Season | null } {
  return { season: seasonView(shownSeason(config, now)) };
}

/** Quantos vêm antes de `key` na ordem da lista do período (com `inclusive`, também ele), na transação. */
export async function countAhead(
  tx: Transaction,
  db: Firestore,
  seasonId: string,
  scope: RankScope,
  key: RankKey,
  inclusive: boolean,
  period: RankPeriod = SEASON_PERIOD,
): Promise<number> {
  const snaps = await Promise.all(
    countAheadQueries(db, seasonId, scope, key, inclusive, period).map((query) => tx.get(query)),
  );
  return snaps.reduce((sum, snap) => sum + snap.data().count, 0);
}

/** O perfil de cada linha, num getAll fora da transação (perfil que sumiu: os três null). */
async function profilesOf(
  db: Firestore,
  uids: readonly string[],
): Promise<Map<string, Pick<LeaderboardEntry, 'displayName' | 'photoURL' | 'city'>>> {
  const unique = [...new Set(uids)];
  const out = new Map<string, Pick<LeaderboardEntry, 'displayName' | 'photoURL' | 'city'>>();
  if (unique.length === 0) return out;
  const snaps = await db.getAll(...unique.map((uid) => db.collection('users').doc(uid)));
  unique.forEach((uid, index) => out.set(uid, profileView(snaps[index])));
  return out;
}

const textOrNull = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null;

const numOrZero = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;

/** O número do nível de quem tem `xp` na régua; sem carteira (`xp` null), null (fase 2, 23.21). */
const levelOf = (xp: number | null, levels: readonly Level[]): number | null =>
  xp === null ? null : levelForXp(xp, levels).level.number;

/**
 * O nível de cada linha pela carteira, num getAll fora da transação (fase 2,
 * 23.21): a página da central e a do arquivo, que não leem a carteira (a do
 * geral ao vivo leva o XP na própria linha). Carteira que sumiu: null.
 */
async function levelsOf(
  db: Firestore,
  uids: readonly string[],
  levels: readonly Level[],
): Promise<Map<string, number | null>> {
  const unique = [...new Set(uids)];
  const out = new Map<string, number | null>();
  if (unique.length === 0) return out;
  const snaps = await db.getAll(...unique.map((uid) => walletRef(db, uid)));
  unique.forEach((uid, index) => {
    const snap = snaps[index];
    out.set(uid, snap?.exists ? levelOf(numOrZero(snap.get('xp')), levels) : null);
  });
  return out;
}

/** O nome, a foto e a cidade do perfil, como a linha mostra. */
export function profileView(
  snap: DocumentSnapshot | undefined,
): Pick<LeaderboardEntry, 'displayName' | 'photoURL' | 'city'> {
  if (!snap?.exists) return { displayName: null, photoURL: null, city: null };
  return {
    displayName: textOrNull(snap.get('displayName')),
    photoURL: textOrNull(snap.get('photoURL')),
    city: textOrNull(snap.get('city')),
  };
}

/**
 * A central do recorte, publicada (404 `artist_not_found`, como as rotas do
 * bloco 4), ou, no ranking do painel (`requirePublished: false`, bloco 11),
 * só existindo, em qualquer status. Lida em paralelo com a página.
 */
async function requireArtist(
  db: Firestore,
  artistId: string,
  requirePublished: boolean,
): Promise<void> {
  const snap = await db.collection('artists').doc(artistId).get();
  const artist = snap.exists ? artistRecord(snap.id, snap.data() ?? {}) : null;
  const ok = requirePublished ? isPublished(artist) : artist !== null;
  if (!ok) throw new CentralError('artist_not_found', { artistId });
}

const archivePositionField = (scope: RankScope) =>
  scope.kind === 'global' ? 'position' : `centrals.${scope.artistId}.position`;

const archivePointsField = (scope: RankScope) =>
  scope.kind === 'global' ? 'points' : `centrals.${scope.artistId}.points`;

/**
 * Uma página do ranking (`GET /ranking`, 23.2): 20 linhas, a 21ª só diz que há
 * página seguinte. Ao vivo, a página e (com cursor) as contagens até ele na
 * mesma transação só de leitura; a posição da primeira linha é a contagem
 * mais 1. A temporada fechada vem do arquivo, pela posição guardada. O
 * ranking do painel (`getPanelRanking`, bloco 11) passa `requirePublished:
 * false`: a central precisa só existir. A régua (`levels`) dá o nível de
 * cada linha; o `period` `week` (fase 3, 23.21) lê o ranking da semana, que
 * sem a temporada em andamento ao vivo é vazio.
 */
export async function readLeaderboard(
  db: Firestore,
  uid: string,
  config: SeasonConfig,
  now: number,
  scope: RankScope,
  cursor: RankCursor | null,
  options: { levels: readonly Level[]; period?: RankPeriodKind; requirePublished?: boolean },
): Promise<LeaderboardPage> {
  const shown = shownSeason(config, now);
  const artistCheck =
    scope.kind === 'artist'
      ? requireArtist(db, scope.artistId, options.requirePublished ?? true)
      : Promise.resolve();
  const period = rankPeriod(shown, options.period ?? 'season', now);
  if (!shown || !period) {
    await artistCheck;
    return { items: [], nextCursor: null };
  }
  const [page] = await Promise.all([
    shown.source === 'archive'
      ? readArchivePage(db, uid, shown, scope, cursor, options.levels)
      : readLivePage(db, uid, shown, scope, cursor, now, period, options.levels),
    artistCheck,
  ]);
  return page;
}

async function readLivePage(
  db: Firestore,
  uid: string,
  shown: ShownSeason,
  scope: RankScope,
  cursor: RankCursor | null,
  now: number,
  period: RankPeriod,
  levels: readonly Level[],
): Promise<LeaderboardPage> {
  const seasonId = shown.season.id;
  let query = rankingQuery(db, seasonId, scope, period);
  if (cursor) query = query.startAfter(...keyValues(db, scope, cursor));
  const { rows, ahead } = await db.runTransaction(
    async (tx) => {
      const [snap, before] = await Promise.all([
        tx.get(query.limit(RANKING_PAGE_SIZE + 1)),
        cursor ? countAhead(tx, db, seasonId, scope, cursor, true, period) : Promise.resolve(0),
      ]);
      return { rows: snap.docs.map((doc) => rankRowOf(doc, period)), ahead: before };
    },
    { readOnly: true },
  );
  const shownRows = rows.slice(0, RANKING_PAGE_SIZE);
  const uids = shownRows.map((row) => row.uid);
  // O geral lê o XP na própria carteira; a central lê as carteiras junto com os perfis.
  const [profiles, rowLevels] = await Promise.all([
    profilesOf(db, uids),
    scope.kind === 'global'
      ? new Map(shownRows.map((row) => [row.uid, levelOf(row.xp, levels)] as const))
      : levelsOf(db, uids, levels),
  ]);
  const first = ahead + 1;
  const items = shownRows.map((row, index): LeaderboardEntry => ({
    position: first + index,
    userId: row.uid,
    ...profiles.get(row.uid)!,
    level: rowLevels.get(row.uid) ?? null,
    points: row.points,
    // A seta compara com o retrato da temporada: na semana, sempre 0.
    change: period.kind === 'week' ? 0 : rankChange(row.rankWeek, first + index, shown, now),
    isMe: row.uid === uid,
  }));
  const last = shownRows.at(-1);
  return {
    items,
    nextCursor:
      rows.length > RANKING_PAGE_SIZE && last
        ? encodeRankCursor({ ...keyOf(last), position: first + shownRows.length - 1 })
        : null,
  };
}

async function readArchivePage(
  db: Firestore,
  uid: string,
  shown: ShownSeason,
  scope: RankScope,
  cursor: RankCursor | null,
  levels: readonly Level[],
): Promise<LeaderboardPage> {
  const positionField = archivePositionField(scope);
  let query = standingsRef(db, shown.season.id).orderBy(positionField);
  if (cursor) query = query.startAfter(cursor.position);
  const snap = await query.limit(RANKING_PAGE_SIZE + 1).get();
  const docs = snap.docs.slice(0, RANKING_PAGE_SIZE);
  const rowUid = (doc: (typeof docs)[number]): string =>
    typeof doc.get('uid') === 'string' ? (doc.get('uid') as string) : doc.id;
  // O nível é o de agora (a carteira), não o do fim da temporada: o arquivo não o guarda.
  const rowLevels = await levelsOf(db, docs.map(rowUid), levels);
  const items = docs.map((doc): LeaderboardEntry => {
    const userId = rowUid(doc);
    return {
      position: doc.get(positionField) as number,
      userId,
      displayName: textOrNull(doc.get('displayName')),
      photoURL: textOrNull(doc.get('photoURL')),
      city: textOrNull(doc.get('city')),
      level: rowLevels.get(userId) ?? null,
      points: (doc.get(archivePointsField(scope)) as number | undefined) ?? 0,
      change: 0,
      isMe: userId === uid,
    };
  });
  const last = items.at(-1);
  return {
    items,
    nextCursor:
      snap.docs.length > RANKING_PAGE_SIZE && last
        ? encodeRankCursor({
            points: Math.max(1, last.points),
            atMs: null,
            uid: last.userId,
            position: last.position,
          })
        : null,
  };
}

/** A linha do fã no recorte, lida ao vivo: os pontos do período na temporada mostrada e, na central, o `member`. */
type LiveSelf = { row: RankRow | null; points: number; member: boolean };

function liveSelf(
  snap: DocumentSnapshot,
  shown: ShownSeason,
  scope: RankScope,
  period: RankPeriod = SEASON_PERIOD,
): LiveSelf {
  if (!snap.exists) return { row: null, points: 0, member: false };
  const row = rankRowOf(snap, period);
  const points = periodPoints(
    {
      seasonId: textOrNull(snap.get('seasonId')),
      weekId: textOrNull(snap.get('weekId')),
      points: row.points,
    },
    shown,
    period,
  );
  return { row, points, member: scope.kind === 'global' || snap.get('member') === true };
}

/**
 * A posição ao vivo de um fã no recorte: 1 mais as contagens de quem vem
 * antes, com o documento dele, na transação. Sem pontos no período (ou fora
 * dos membros, na central), null.
 */
async function livePosition(
  tx: Transaction,
  db: Firestore,
  shown: ShownSeason,
  scope: RankScope,
  self: LiveSelf,
  period: RankPeriod = SEASON_PERIOD,
): Promise<number | null> {
  if (!self.row || self.points <= 0 || !self.member) return null;
  return 1 + (await countAhead(tx, db, shown.season.id, scope, keyOf(self.row), false, period));
}

/**
 * `GET /me/rank` (23.2): a posição, os pontos e a meta, ao vivo numa
 * transação só de leitura (a posição, a meta e a linha do fã na lista saem do
 * mesmo instante); na temporada fechada, a posição da linha do arquivo. No
 * `period` `week` (fase 3, 23.21), a posição, os pontos e a meta da semana;
 * sem a semana (temporada encerrada, do arquivo ou nenhuma), sem posição e
 * com 0, e na central o `member` como na temporada.
 */
export async function readMyRank(
  db: Firestore,
  uid: string,
  config: SeasonConfig,
  now: number,
  scope: RankScope,
  periodKind: RankPeriodKind = 'season',
): Promise<MyRank> {
  const shown = shownSeason(config, now);
  const artistCheck =
    scope.kind === 'artist' ? requireArtist(db, scope.artistId, true) : Promise.resolve();
  if (!shown) {
    await artistCheck;
    return { position: null, points: 0, target: null };
  }
  const period = rankPeriod(shown, periodKind, now);
  const [rank] = await Promise.all([
    shown.source === 'archive'
      ? period
        ? readArchiveRank(db, uid, shown, scope)
        : Promise.resolve<MyRank>({ position: null, points: 0, target: null })
      : period
        ? readLiveRank(db, uid, shown, scope, period)
        : readNoWeekRank(db, uid, scope),
    artistCheck,
  ]);
  return rank;
}

/**
 * A semana pedida com a temporada encerrada esperando a virada: sem posição,
 * com 0 e sem meta; na central, o `member` do documento, como na temporada.
 */
async function readNoWeekRank(db: Firestore, uid: string, scope: RankScope): Promise<MyRank> {
  const empty: MyRank = { position: null, points: 0, target: null };
  if (scope.kind === 'global') return empty;
  const snap = await rankDocRef(db, uid, scope).get();
  return { ...empty, member: snap.get('member') === true };
}

async function readLiveRank(
  db: Firestore,
  uid: string,
  shown: ShownSeason,
  scope: RankScope,
  period: RankPeriod,
): Promise<MyRank> {
  const ended = shown.status === 'ended';
  return db.runTransaction(
    async (tx): Promise<MyRank> => {
      const self = liveSelf(await tx.get(rankDocRef(db, uid, scope)), shown, scope, period);
      const position = await livePosition(tx, db, shown, scope, self, period);
      const read = targetRead(position, shown.season.topTarget, ended);
      let rowPoints: number | null = null;
      if (read && self.row && position !== null) {
        // A N-ésima (fora do top) ou a de cima (de 2 a N): o começo da lista,
        // pelo índice dela, até essa linha (no máximo `topTarget`, 50). Nada de
        // `endBefore` com `limitToLast`: o SDK inverte as direções, e a consulta
        // invertida pediria outro índice composto (23.19).
        const rowsToRead = read === 'top' ? shown.season.topTarget : position - 1;
        const snap = await tx.get(
          rankingQuery(db, shown.season.id, scope, period).limit(rowsToRead),
        );
        const row = snap.docs.at(rowsToRead - 1);
        rowPoints = row ? rankRowOf(row, period).points : null;
      }
      const target = rankTarget({
        position,
        points: self.points,
        topTarget: shown.season.topTarget,
        ended,
        rowPoints,
      });
      return {
        position,
        points: self.points,
        target,
        ...(scope.kind === 'artist' ? { member: self.member } : {}),
      };
    },
    { readOnly: true },
  );
}

async function readArchiveRank(
  db: Firestore,
  uid: string,
  shown: ShownSeason,
  scope: RankScope,
): Promise<MyRank> {
  const [doc, standing] = await db.getAll(
    rankDocRef(db, uid, scope),
    standingsRef(db, shown.season.id).doc(uid),
  );
  const seasonId = doc!.get('seasonId');
  const points = doc!.exists
    ? shownPoints(
        {
          seasonId: typeof seasonId === 'string' ? seasonId : null,
          seasonPoints: rankRowOf(doc!).points,
        },
        shown,
      )
    : 0;
  const position = standing!.exists ? standing!.get(archivePositionField(scope)) : undefined;
  return {
    position: typeof position === 'number' ? position : null,
    points,
    target: null,
  };
}

/**
 * A posição do fã numa central para "Suas centrais" (`fanRank`, 23.2): a
 * mesma conta do `/me/rank` da central, ao vivo, na transação só de leitura
 * dela. Contagem que falha com o código 9 (o índice que falta ou ainda monta)
 * vale null, com o erro no log, como o "PTS DA CENTRAL": "Suas centrais" não
 * cai pelo ranking. Outro erro sobe.
 */
export async function liveCentralRank(
  db: Firestore,
  uid: string,
  shown: ShownSeason,
  artistId: string,
  log: Log = logger,
): Promise<number | null> {
  const scope: RankScope = { kind: 'artist', artistId };
  try {
    return await db.runTransaction(
      async (tx) => {
        const self = liveSelf(await tx.get(rankDocRef(db, uid, scope)), shown, scope);
        return livePosition(tx, db, shown, scope, self);
      },
      { readOnly: true },
    );
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code !== FAILED_PRECONDITION) throw error;
    log.error('ranking: posição da central sem índice', {
      artistId,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

/** As posições finais do fã nas centrais de uma temporada fechada, pela linha dele no arquivo. */
export async function archivedCentralRanks(
  db: Firestore,
  uid: string,
  seasonId: string,
): Promise<Map<string, number>> {
  const snap = await standingsRef(db, seasonId).doc(uid).get();
  const centrals = snap.exists ? snap.get('centrals') : undefined;
  const out = new Map<string, number>();
  if (typeof centrals !== 'object' || centrals === null) return out;
  for (const [artistId, value] of Object.entries(centrals as Record<string, unknown>)) {
    const position = (value as { position?: unknown } | null)?.position;
    if (typeof position === 'number') out.set(artistId, position);
  }
  return out;
}
