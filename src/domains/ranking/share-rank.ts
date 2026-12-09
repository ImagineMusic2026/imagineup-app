import { requireOptionalNativeModule } from 'expo';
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
 * O caminho do link: o ranking (`/ranking`), com o chip da central no recorte
 * dela (`?artista=<id>`, que a tela abre mesmo para quem não segue a central).
 * Com o app instalado, a 0.1.3 abre o link direto nele (App Links e Universal
 * Links do `imagineup-painel.vercel.app`, no `app.config.ts`); sem o app, o
 * site manda o `/ranking/` para a Baixar com o `?ref=` e o "Abrir no app"
 * (`site/vercel.json`). Antes da 0.1.3, era o link do Convidar ou o da central.
 */
export function rankPath(scope: RankingScope): string {
  return scope.kind === 'artist'
    ? `/ranking?artista=${encodeURIComponent(scope.artistId)}`
    : '/ranking';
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
export function shareWhere(share: RankShare): string {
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
 * Devolve se a folha voltou compartilhada. É o caminho de quando a imagem
 * (`shareRankImage`) não sai.
 */
export async function shareRank(
  share: RankShare,
  inviteCode: string | null,
  linkBase?: string,
): Promise<boolean> {
  const url = buildInviteUrl(inviteCode, rankPath(share.scope), linkBase);
  const message = rankShareMessage(share, inviteCode);
  const result = await Share.share(
    Platform.OS === 'ios'
      ? { message, url }
      : {
          message: `${message}
${url}`,
        },
  );
  return result.action === Share.sharedAction;
}

/** O `expo-sharing`, que manda um arquivo no Android (o `Share` do React Native só manda texto). */
interface SharingModule {
  shareAsync: (url: string, options?: { mimeType?: string; dialogTitle?: string }) => Promise<void>;
}

let sharing: SharingModule | null | undefined;

/**
 * O `expo-sharing` só com o nativo presente (a partir da 0.1.3): num binário
 * sem ele, o `import` quebraria o app inteiro, e o ranking volta ao texto.
 */
function loadSharing(): SharingModule | null {
  if (sharing !== undefined) return sharing;
  sharing = requireOptionalNativeModule('ExpoSharing')
    ? // eslint-disable-next-line @typescript-eslint/no-require-imports -- só com o módulo nativo presente.
      (require('expo-sharing') as SharingModule)
    : null;
  return sharing;
}

/**
 * Se dá para compartilhar o cartão como imagem: no iOS, pelo `Share` do React
 * Native; no Android, só com o `expo-sharing` no binário.
 */
export function canShareRankImage(): boolean {
  return Platform.OS === 'ios' || (Platform.OS === 'android' && loadSharing() !== null);
}

/**
 * Compartilha o cartão da posição (fase 4, decisão do dono de 09/12/2026: um
 * toque, a imagem). No iPhone, a imagem vai com o texto e o link
 * (`rankShareMessage` e `rankPath`), e a folha diz se compartilhou. No
 * Android, o sistema só manda o arquivo, sem texto: o código vai escrito na
 * imagem, e a folha não diz se o fã compartilhou (conta como compartilhado,
 * como o `Share` do Android já contava).
 */
export async function shareRankImage(
  fileUri: string,
  share: RankShare,
  inviteCode: string | null,
  linkBase?: string,
): Promise<boolean> {
  if (Platform.OS === 'ios') {
    const url = buildInviteUrl(inviteCode, rankPath(share.scope), linkBase);
    const message = `${rankShareMessage(share, inviteCode)}
${url}`;
    const result = await Share.share({ message, url: fileUri });
    return result.action === Share.sharedAction;
  }
  const sharer = loadSharing();
  if (!sharer) throw new Error('expo-sharing indisponível');
  await sharer.shareAsync(fileUri, {
    mimeType: 'image/png',
    dialogTitle: t('ranking.share.label'),
  });
  return true;
}
