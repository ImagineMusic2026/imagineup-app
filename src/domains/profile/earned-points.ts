import type { QueryClient } from '@tanstack/react-query';

// Pelos arquivos, fora dos index: os domínios das ações (posts, agenda,
// check-in, centrais) importam daqui direto, como o `action-rewards`.
import type { ActionRewards } from '@/domains/missions/types';
import { rankingKeys } from '@/domains/ranking/queries';
import type { Season } from '@/domains/ranking/types';

import { profileKeys } from './keys';
import type { MyProgress, Wallet } from './types';

/** A temporada em cache está valendo agora: o ganho conta também nos pontos dela. */
function seasonCountsNow(client: QueryClient, now: number): boolean {
  const season = client.getQueryData<Season | null>(rankingKeys.season());
  if (!season || season.status !== 'active') return false;
  return Date.parse(season.startsAt) <= now && now < Date.parse(season.endsAt);
}

/**
 * Os pontos que uma ação rendeu (`pointsAwarded`, a curtida, o comentário, o
 * check-in, o "Eu vou", a entrada numa central) entram na carteira e no
 * progresso em cache pela própria resposta, sem buscar os dois de novo
 * (estudo de custo de 30/11/2026). No servidor, todo ganho soma o mesmo valor
 * no saldo, no XP de nível e nos ganhos da semana, e, com temporada ativa, nos
 * pontos dela. O `updatedAt` da carteira fica o do servidor: a loja compara
 * com ele as devoluções que chegam (`syncRefunds`).
 *
 * O que a resposta não diz busca de novo, como antes, só onde uma tela o
 * mostra agora (as consultas das abas fora de vista ficam marcadas): o nível,
 * quando o ganho passa do próximo (o seguinte só o servidor sabe), e o
 * extrato, com a linha nova. Uma busca da carteira que já ia sai antes, para
 * não voltar com o saldo de antes por cima da soma.
 */
export async function applyEarnedPoints(
  client: QueryClient,
  result: { pointsAwarded: number } & ActionRewards,
): Promise<void> {
  const points = result.pointsAwarded;
  if (points <= 0) return;
  await client.cancelQueries({ queryKey: profileKeys.wallet() });

  const season = seasonCountsNow(client, Date.now());
  client.setQueryData<Wallet>(profileKeys.wallet(), (wallet) =>
    wallet
      ? {
          ...wallet,
          balance: wallet.balance + points,
          xp: wallet.xp + points,
          seasonPoints: season ? wallet.seasonPoints + points : wallet.seasonPoints,
        }
      : wallet,
  );

  const progress = client.getQueryData<MyProgress>(profileKeys.progress());
  const levelChanged =
    !!result.levelUp || (!!progress?.nextLevel && progress.xp + points >= progress.nextLevel.minXp);
  if (levelChanged) {
    void client.invalidateQueries({ queryKey: profileKeys.progress(), exact: true });
  } else {
    client.setQueryData<MyProgress>(profileKeys.progress(), (current) =>
      current
        ? { ...current, xp: current.xp + points, weekEarned: current.weekEarned + points }
        : current,
    );
  }
  void client.invalidateQueries({ queryKey: profileKeys.ledger() });
}
