import { useRef, useState } from 'react';
import type { View } from 'react-native';

import { useMyInviteQuery, useRegisterInviteLinkMutation } from '@/domains/profile';
import { createIdempotencyKey } from '@/utils/id';

import type {
  RankCardData,
  RankCardPerson,
  RankShareCardProps,
} from '../components/rank-share-card';
import { captureRankCard, nextFrame } from '../rank-card-image';
import {
  canShareRankImage,
  rankLinkId,
  shareRank,
  shareRankImage,
  type RankShare,
} from '../share-rank';

/** O que a tela manda: a posição no recorte, os pontos dele e o fã. */
export interface RankShareRequest {
  share: RankShare;
  points: number;
  person: RankCardPerson;
}

export interface ShareRankControls {
  /** Um toque: monta o cartão, fotografa e abre a folha de compartilhar. */
  shareMyRank: (request: RankShareRequest) => void;
  /** O cartão a fotografar (`RankShareCapture`), só enquanto a imagem é feita. */
  capture: RankShareCardProps | null;
}

/**
 * Compartilhar a posição no ranking com o código de convite do fã (fase 1 do
 * ranking, 08/12/2026), no molde do compartilhar da central. Desde a fase 4
 * (0.1.3), sai o cartão da posição como imagem: a tela monta o cartão fora da
 * vista (`capture`), o Skia fotografa quando ele avisa que está pronto, e a
 * folha abre com o PNG (`shareRankImage`). Sem o módulo de compartilhar
 * arquivo (binário antigo) ou com a captura falhando, sai o texto com o link,
 * como antes. Um toque de cada vez: os outros, enquanto a imagem é feita, não
 * fazem nada.
 *
 * Sem o código (offline na primeira abertura), sai o link puro: compartilhar
 * funciona, só não rende pontos. Com o código e a folha voltando
 * compartilhada, o link conta nos "links criados" do fã (`rankLinkId`): o
 * Convidar no geral e o da central no recorte dela.
 */
export function useShareRank(): ShareRankControls {
  const invite = useMyInviteQuery();
  const register = useRegisterInviteLinkMutation();
  const code = invite.data?.code ?? null;
  const linkBase = invite.data?.linkBase;
  const cardRef = useRef<View>(null);
  const busy = useRef(false);
  const [card, setCard] = useState<RankCardData | null>(null);

  const registerShared = (share: RankShare, shared: boolean): void => {
    if (!shared || !code) return;
    register.mutate({
      linkId: rankLinkId(share.scope),
      idempotencyKey: createIdempotencyKey(),
    });
  };

  // Fechar a folha sem escolher ninguém também resolve; erro do sistema não tem o que mostrar.
  const shareText = async (share: RankShare): Promise<void> => {
    registerShared(share, await shareRank(share, code, linkBase));
  };

  const shareMyRank = (request: RankShareRequest): void => {
    if (busy.current) return;
    if (!canShareRankImage()) {
      shareText(request.share).catch(() => undefined);
      return;
    }
    busy.current = true;
    setCard({ ...request, code });
  };

  const shareCard = async (current: RankCardData): Promise<void> => {
    let fileUri: string | null = null;
    try {
      // O brilho do topo acerta a largura no quadro seguinte ao da medida.
      await nextFrame();
      await nextFrame();
      fileUri = await captureRankCard(cardRef);
    } catch {
      fileUri = null;
    }
    setCard(null);
    try {
      if (fileUri) {
        try {
          const shared = await shareRankImage(fileUri, current.share, current.code, linkBase);
          registerShared(current.share, shared);
          return;
        } catch {
          // A imagem não saiu na folha do sistema: vai o texto, como antes.
        }
      }
      await shareText(current.share);
    } catch {
      // Erro do sistema no texto também: não há o que mostrar.
    } finally {
      busy.current = false;
    }
  };

  const capture: RankShareCardProps | null = card
    ? {
        ...card,
        ref: cardRef,
        onReady: () => {
          shareCard(card).catch(() => {
            busy.current = false;
          });
        },
      }
    : null;

  return { shareMyRank, capture };
}
