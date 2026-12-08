import { useMyInviteQuery, useRegisterInviteLinkMutation } from '@/domains/profile';
import { createIdempotencyKey } from '@/utils/id';

import { rankLinkId, shareRank, type RankShare } from '../share-rank';

/**
 * Compartilhar a posição no ranking com o código de convite do fã (fase 1 do
 * ranking, 08/12/2026), no molde do compartilhar da central. Sem o código
 * (offline na primeira abertura), sai o link puro: compartilhar funciona, só
 * não rende pontos. Com o código e a folha voltando compartilhada, o link
 * conta nos "links criados" do fã (`rankLinkId`): o Convidar no geral e o da
 * central no recorte dela.
 */
export function useShareRank(): (share: RankShare) => void {
  const invite = useMyInviteQuery();
  const register = useRegisterInviteLinkMutation();
  const code = invite.data?.code ?? null;
  const linkBase = invite.data?.linkBase;
  return (share) => {
    // Fechar a folha sem escolher ninguém também resolve; erro do sistema não tem o que mostrar.
    shareRank(share, code, linkBase)
      .then((shared) => {
        if (!shared || !code) return;
        register.mutate({
          linkId: rankLinkId(share.scope),
          idempotencyKey: createIdempotencyKey(),
        });
      })
      .catch(() => undefined);
  };
}
