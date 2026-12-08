// Ranking e temporadas (bloco 8): a temporada mostrada, o ranking geral e de
// cada central por consulta com índice e posição por contagem, o retrato
// semanal e a virada pela função agendada `rankingTick`, as callables do
// painel e o seed. O nível na linha e o ranking da semana (fases 2 e 3,
// 23.21) passam pelos mesmos caminhos. A API (src/api/routes/ranking.ts) usa
// daqui; o seed dos emuladores carrega o build (functions/lib/ranking).
// docs/arquitetura-api.md, seção 23.
export {
  rankingJobRef,
  runRankingTick,
  runRankSnapshot,
  runSeasonClose,
  type CloseResult,
  type JobOptions,
  type RankingJob,
  type SnapshotResult,
} from './jobs';
export {
  CLOSE_GRACE_MS,
  CLOSE_LATE_MS,
  closeDue,
  closeJobId,
  decodeRankCursor,
  encodeRankCursor,
  GLOBAL_SCOPE,
  periodPoints,
  RANKING_JOB_PAGE,
  RANKING_PAGE_SIZE,
  RANKING_QUERY_SHAPES,
  rankChange,
  rankFields,
  rankPeriod,
  rankTarget,
  rankUnlocks,
  SEASON_PERIOD,
  seasonView,
  shownSeason,
  snapshotDue,
  snapshotJobId,
  type RankCursor,
  type RankKey,
  type RankPeriod,
  type RankPeriodKind,
  type RankScope,
  type ShownSeason,
} from './model';
export {
  CLOSE_NOW_BUDGET_MS,
  closeNow,
  endCurrent,
  readPanelRanking,
  scheduleNext,
  type SeasonPanelDeps,
} from './panel';
export { countAheadQueries, rankDocRef, rankingQuery } from './queries';
export {
  CAMILA_WEEK,
  GENERIC_COUNT,
  RANKING_SEED,
  rankingAccountKey,
  SEED_PAST_SEASONS,
  seedPastSeasons,
  seedRankingBase,
  seedRankingSnapshot,
  seedRankingWeek,
  seedRankingWeekPoints,
  type RankingSeedAccount,
  type SeedWeek,
} from './seed';
export {
  archivedCentralRanks,
  liveCentralRank,
  readLeaderboard,
  readMyRank,
  readSeason,
  seasonArchiveRef,
  standingsRef,
} from './service';
