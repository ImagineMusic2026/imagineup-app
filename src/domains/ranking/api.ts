import { sourceOf } from '@/config/data-source';
import { api } from '@/services/api';
import { fixtureDelay, fixtureNow } from '@/services/fixtures';

import { buildLeaderboardPageFixture, buildMyRankFixture, buildSeasonFixture } from './fixtures';
import { artistIdOf } from './scope';
import type { LeaderboardPage, MyRank, RankingPeriod, RankingScope, Season } from './types';

/** Chamadas cruas à API. Sem React: quem cacheia é o queries.ts. */

/**
 * O `period` da API: só a semana vai no pedido. O da temporada sai como
 * sempre saiu, e o servidor de antes da fase 3 responde igual.
 */
function periodParam(period: RankingPeriod): 'week' | undefined {
  return period === 'week' ? 'week' : undefined;
}

/** A temporada do ranking; `null` quando não há nenhuma em andamento. */
export async function fetchSeason(): Promise<Season | null> {
  if (sourceOf('ranking') === 'fixtures') {
    await fixtureDelay();
    return buildSeasonFixture(fixtureNow());
  }
  const { data } = await api.get<{ season: Season | null }>('/ranking/season');
  return data.season;
}

/** O ranking do recorte no período, uma página por vez, em ordem de posição. */
export async function fetchLeaderboard(
  scope: RankingScope,
  cursor: string | null,
  period: RankingPeriod = 'season',
): Promise<LeaderboardPage> {
  if (sourceOf('ranking') === 'fixtures') {
    await fixtureDelay();
    return buildLeaderboardPageFixture(scope, cursor, period);
  }
  const { data } = await api.get<LeaderboardPage>('/ranking', {
    params: { artistId: artistIdOf(scope), cursor, period: periodParam(period) },
  });
  return data;
}

/** A posição do fã no recorte e no período, e a próxima meta dele. */
export async function fetchMyRank(
  scope: RankingScope,
  period: RankingPeriod = 'season',
): Promise<MyRank> {
  if (sourceOf('ranking') === 'fixtures') {
    await fixtureDelay();
    return buildMyRankFixture(scope, period);
  }
  const { data } = await api.get<MyRank>('/me/rank', {
    params: { artistId: artistIdOf(scope), period: periodParam(period) },
  });
  return data;
}
