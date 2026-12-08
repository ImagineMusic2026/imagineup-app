import { Platform, Share } from 'react-native';

import { buildInviteUrl, inviteLinkId } from '@/domains/invites';
import { t } from '@/i18n';

import { seasonTitle } from './describe-rank';
import type { RankingPeriod, RankingScope } from './types';

/** O que a mensagem conta: a posição no recorte e no período, e se a temporada já acabou. */
export interface RankShare {
  position: number;
  scope: RankingScope;
  /** Na semana (fase 3), "no ranking desta semana". Sem ele, a temporada. */
  period?: RankingPeriod;
  /** O nome da central no recorte de artista; sem ele, a mensagem fala do geral. */
  artistName: string | null;
  seasonName: string;
  seasonOver: boolean;
}

/**
 * O caminho do link: o app não tem App Links, então o `https` abre sempre o
 * site, e o site só manda para a Baixar (com o `?ref=`) os caminhos que
 * conhece (site/vercel.json): `/?ref=` e `/artista/...`. Um `/ranking` daria
 * 404 lá (conferido em 08/12/2026). No geral, sai o link do Convidar; no
 * recorte de uma central, o da central, o mesmo do compartilhar dela
 * (`artistPath`).
 */
export function rankPath(scope: RankingScope): string {
  return scope.kind === 'artist' ? `/artista/${encodeURIComponent(scope.artistId)}` : '/';
}

/**
 * O link nos "links criados" do fã, o mesmo do caminho: o atalho Convidar
 * (`invite`) no geral e o da central (`artist:<id>`) no recorte dela. O
 * servidor não tem um id de link para o ranking, e um novo pediria mudar a API.
 */
export function rankLinkId(scope: RankingScope): string {
  return scope.kind === 'artist'
    ? inviteLinkId({ kind: 'artist', artistId: scope.artistId })
    : inviteLinkId({ kind: 'invite' });
}

/** "da Temporada de São João", "da central de Netto Brito" ou, na semana, "desta semana". */
function shareWhere(share: RankShare): string {
  const central = share.scope.kind === 'artist' ? share.artistName : null;
  if (share.period === 'week' && !share.seasonOver) {
    return central ? t('ranking.share.weekCentral', { artist: central }) : t('ranking.share.week');
  }
  return central
    ? t('ranking.share.central', { artist: central })
    : t('ranking.share.season', { season: seasonTitle(share.seasonName) });
}

/**
 * "Estou em 12º no ranking da Temporada de São João no ImagineUP. Vem disputar
 * comigo!" (ou "da central de Netto Brito", e na semana "desta semana"); na
 * temporada encerrada, "Terminei em 12º...". Com o código, ele vai também
 * escrito, como no compartilhar da central: o link `https` abre o site, e quem
 * instala pela loja só fica atribuído se digitar o código no cadastro.
 */
export function rankShareMessage(share: RankShare, code: string | null): string {
  const where = shareWhere(share);
  const sentence = t(share.seasonOver ? 'ranking.share.finished' : 'ranking.share.current', {
    position: share.position,
    where,
  });
  return code ? `${sentence} ${t('ranking.share.code', { code })}` : sentence;
}

/**
 * Abre a folha de compartilhar do sistema com a posição do fã e o link
 * (`rankPath`) com o código de convite (`?ref=`), como o compartilhar da central.
 * Quem credita os pontos é a API, quando alguém abre o link ou se cadastra
 * por ele. No iOS o link vai no campo próprio; no Android, na mensagem.
 * Devolve se a folha voltou compartilhada.
 */
export async function shareRank(
  share: RankShare,
  inviteCode: string | null,
  linkBase?: string,
): Promise<boolean> {
  const url = buildInviteUrl(inviteCode, rankPath(share.scope), linkBase);
  const message = rankShareMessage(share, inviteCode);
  const result = await Share.share(
    Platform.OS === 'ios' ? { message, url } : { message: `${message}\n${url}` },
  );
  return result.action === Share.sharedAction;
}
