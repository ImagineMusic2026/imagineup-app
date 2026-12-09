import { useEffect, useEffectEvent, useRef, useState, type Ref } from 'react';
import { PixelRatio, StyleSheet, View } from 'react-native';

import { Avatar, type AvatarRing } from '@/components/avatar';
import { Logo } from '@/components/logo';
import { PageGlow } from '@/components/page-glow';
import { Text, type TextProps } from '@/components/text';
import { t } from '@/i18n';
import { mediaUrl } from '@/config/server';
import { borderWidths, colors, fonts, layout, radii, spacing } from '@/theme';
import { formatNumber } from '@/utils/number';

import { circlePhoto } from '../rank-card-image';
import { shareWhere, type RankShare } from '../share-rank';

/**
 * O cartão é um story (9:16), desenhado em 360 x 640 pontos e fotografado na
 * densidade da tela (1080 x 1920 num aparelho de 3x).
 */
export const RANK_CARD_WIDTH = 360;
export const RANK_CARD_HEIGHT = 640;
/** Quanto o cartão espera a foto do fã antes de sair com as iniciais. */
export const RANK_CARD_PHOTO_TIMEOUT_MS = 3000;

const LOGO_HEIGHT = 20;
const POSITION_SIZE = 104;
const LABEL_SIZE = 15;
const POINTS_SIZE = 20;
const CODE_SIZE = 30;
const CARD_PADDING_TOP = 36;
const CARD_PADDING_BOTTOM = 32;
const CARD_PADDING_X = 28;

export interface RankCardPerson {
  /** Uid, para a mesma cor de avatar do resto do app. */
  id: string;
  name: string | null;
  photoUrl: string | null;
}

/** O que o cartão mostra: a posição e o recorte, os pontos, o fã e o código de convite. */
export interface RankCardData {
  share: RankShare;
  points: number;
  person: RankCardPerson;
  code: string | null;
}

/** A cor da posição: ouro, prata e bronze no pódio (a exceção de 09/12/2026); branco no resto. */
export function placeColor(position: number): string {
  switch (position) {
    case 1:
      return colors.podiumGold;
    case 2:
      return colors.podiumSilver;
    case 3:
      return colors.podiumBronze;
    default:
      return colors.text;
  }
}

/** O anel do avatar: o do pódio na mesma cor da posição; fora dele, o da marca. */
function placeRing(position: number): AvatarRing {
  switch (position) {
    case 1:
      return 'gold';
    case 2:
      return 'silver';
    case 3:
      return 'bronze';
    default:
      return 'brand';
  }
}

const hiddenFromReader = {
  accessible: false,
  importantForAccessibility: 'no-hide-descendants',
  accessibilityElementsHidden: true,
} as const;

/** Texto de imagem: o tamanho é o do desenho, não cresce com a fonte do sistema. */
function CardText(props: TextProps) {
  return <Text maxFontSizeMultiplier={1} {...props} />;
}

export interface RankShareCardProps extends RankCardData {
  /** Avisa uma vez, quando o cartão pode ser fotografado: medido e com a foto (ou sem). */
  onReady: () => void;
  ref?: Ref<View>;
  testID?: string;
}

/**
 * O cartão da posição (fase 4 do ranking, decisão do dono de 09/12/2026, a
 * proposta A): a posição grande na cor do lugar, o avatar com o anel, o nome,
 * os pontos em lima, o recorte ("no ranking da Temporada de São João"), o
 * "Vem disputar comigo!" e o código de convite escrito, porque no Android a
 * imagem vai sozinha, sem texto nem link. Na temporada encerrada, "Terminei
 * em", sem o convite a disputar. É só imagem: fica fora do leitor de tela.
 */
export function RankShareCard({
  share,
  points,
  person,
  code,
  onReady,
  ref,
  testID,
}: RankShareCardProps) {
  const [measured, setMeasured] = useState(false);
  const [photoSettled, setPhotoSettled] = useState(!person.photoUrl);
  // A foto entra já cortada em círculo: no Android, a captura não recorta.
  const [photo, setPhoto] = useState<string | null>(null);
  const notified = useRef(false);
  const notifyReady = useEffectEvent(onReady);

  useEffect(() => {
    if (!person.photoUrl) return undefined;
    let live = true;
    const side = Math.round(layout.avatar.profile.size * PixelRatio.get());
    circlePhoto(mediaUrl(person.photoUrl), side)
      .then((uri) => {
        if (!live) return;
        if (uri) setPhoto(uri);
        else setPhotoSettled(true);
      })
      .catch(() => {
        if (live) setPhotoSettled(true);
      });
    return () => {
      live = false;
    };
  }, [person.photoUrl]);

  // A foto que não chega a tempo fica de fora: as iniciais estão por baixo dela.
  useEffect(() => {
    if (photoSettled) return undefined;
    const timer = setTimeout(() => setPhotoSettled(true), RANK_CARD_PHOTO_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [photoSettled]);

  useEffect(() => {
    if (!measured || !photoSettled || notified.current) return;
    notified.current = true;
    notifyReady();
  }, [measured, photoSettled]);

  const name = person.name?.trim() || t('ranking.fallbackName');

  return (
    <View
      ref={ref}
      // Sem isto, o React Native pode tirar a View da árvore nativa, e a foto sai errada.
      collapsable={false}
      onLayout={() => setMeasured(true)}
      {...hiddenFromReader}
      testID={testID}
      style={styles.card}
    >
      <PageGlow preset="ranking" />
      <Logo height={LOGO_HEIGHT} style={styles.logo} />
      <View style={styles.middle}>
        <CardText color={colors.textSecondary} style={styles.label}>
          {t(share.seasonOver ? 'ranking.share.image.finished' : 'ranking.share.image.current')}
        </CardText>
        <CardText
          color={placeColor(share.position)}
          numberOfLines={1}
          adjustsFontSizeToFit
          style={styles.position}
        >
          {t('ranking.position', { position: share.position })}
        </CardText>
        <Avatar
          name={person.name}
          id={person.id}
          photoUrl={photo}
          size="profile"
          ring={placeRing(share.position)}
          onPhotoSettled={() => setPhotoSettled(true)}
        />
        <CardText variant="titleCard" numberOfLines={1} style={styles.name}>
          {name}
        </CardText>
        <CardText color={colors.points} style={styles.points}>
          {t('ranking.share.image.points', { points: formatNumber(points) })}
        </CardText>
        <CardText
          variant="bodyLead"
          color={colors.textSecondary}
          numberOfLines={2}
          style={styles.centered}
        >
          {t('ranking.share.image.where', { where: shareWhere(share) })}
        </CardText>
      </View>
      <View style={styles.bottom}>
        {share.seasonOver ? null : (
          <CardText variant="titleCard" style={styles.centered}>
            {t('ranking.share.image.invite')}
          </CardText>
        )}
        {code ? (
          <View style={styles.codeBox}>
            <CardText variant="overline" color={colors.textMuted}>
              {t('ranking.share.image.codeLabel')}
            </CardText>
            <CardText color={colors.points} style={styles.code}>
              {code}
            </CardText>
          </View>
        ) : null}
        <CardText variant="caption" color={colors.textMuted} style={styles.download}>
          {t('ranking.share.image.download')}
        </CardText>
      </View>
    </View>
  );
}

/**
 * O cartão fora da tela, só para a foto: desenhado à esquerda da janela, sem
 * toque e fora do leitor de tela. A View de fora é que sai do lugar: a
 * opacidade do próprio cartão entraria na imagem.
 */
export function RankShareCapture(props: RankShareCardProps) {
  return (
    <View pointerEvents="none" {...hiddenFromReader} style={styles.offscreen}>
      <RankShareCard {...props} />
    </View>
  );
}

const styles = StyleSheet.create({
  offscreen: {
    position: 'absolute',
    top: 0,
    left: -RANK_CARD_WIDTH * 2,
    width: RANK_CARD_WIDTH,
    height: RANK_CARD_HEIGHT,
  },
  card: {
    width: RANK_CARD_WIDTH,
    height: RANK_CARD_HEIGHT,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'space-between',
    // A folga mínima entre o logo, o meio e o rodapé: com o recorte em duas
    // linhas ("desta semana da central de..."), o espaço que sobra quase zera.
    rowGap: spacing.lg,
    paddingTop: CARD_PADDING_TOP,
    paddingBottom: CARD_PADDING_BOTTOM,
    paddingHorizontal: CARD_PADDING_X,
    backgroundColor: colors.background,
  },
  logo: {
    alignSelf: 'center',
  },
  middle: {
    alignItems: 'center',
    alignSelf: 'stretch',
  },
  label: {
    fontFamily: fonts.manropeBold,
    fontSize: LABEL_SIZE,
    lineHeight: LABEL_SIZE + spacing.xs,
    letterSpacing: 3,
    textTransform: 'uppercase',
  },
  position: {
    alignSelf: 'stretch',
    marginBottom: spacing.md,
    fontFamily: fonts.soraExtraBold,
    fontSize: POSITION_SIZE,
    lineHeight: POSITION_SIZE + spacing.sm,
    letterSpacing: -4,
    textAlign: 'center',
  },
  name: {
    marginTop: spacing.cardPadding,
    textAlign: 'center',
  },
  points: {
    marginTop: spacing.xs,
    marginBottom: spacing.md,
    fontFamily: fonts.soraExtraBold,
    fontSize: POINTS_SIZE,
    lineHeight: POINTS_SIZE + spacing.xs,
  },
  centered: {
    textAlign: 'center',
  },
  bottom: {
    alignItems: 'center',
    alignSelf: 'stretch',
  },
  codeBox: {
    alignItems: 'center',
    alignSelf: 'stretch',
    marginTop: spacing.cardPadding,
    paddingVertical: spacing.cardPadding,
    borderRadius: radii.xl,
    borderWidth: borderWidths.default,
    borderColor: colors.borderGlass,
    backgroundColor: colors.surface,
  },
  code: {
    marginTop: spacing.xs,
    fontFamily: fonts.soraExtraBold,
    fontSize: CODE_SIZE,
    lineHeight: CODE_SIZE + spacing.xs,
    letterSpacing: 3,
  },
  download: {
    marginTop: spacing.md,
    textAlign: 'center',
  },
});
