import type { ReactNode, Ref } from 'react';
import { StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';

import { Avatar } from '@/components/avatar';
import { PressableScale } from '@/components/pressable-scale';
import { SectionHeader } from '@/components/section-header';
import { Skeleton, SkeletonGroup } from '@/components/skeleton';
import { Text } from '@/components/text';
import {
  crownRoom,
  entryName,
  PLACE_COLOR,
  PLACE_RING,
  PodiumCrown,
  type LeaderboardEntry,
  type PodiumPlace,
  type RankingSelf,
} from '@/domains/ranking';
import { t } from '@/i18n';
import {
  borderWidths,
  colors,
  isLargeText,
  layout,
  spacing,
  typography,
  type TypographyVariant,
} from '@/theme';
import { formatNumber, formatPointsSpoken } from '@/utils/number';
import { firstNameAndInitial } from '@/utils/text';

import { FanHalo } from './fan-halo';

const PLACES: readonly PodiumPlace[] = [1, 2, 3];
// Na ordem da tela, a do pódio: o 1º no meio.
const SCREEN_ORDER: readonly PodiumPlace[] = [2, 1, 3];
/**
 * O leitor de tela lê 1º, 2º e 3º: as colunas ficam nessa ordem na árvore, e o
 * 1º e o 2º trocam de lugar só no desenho. As três têm a mesma largura e nenhum
 * vão entre elas, então a troca é de uma coluna inteira.
 */
const SHIFT: Record<PodiumPlace, ViewStyle | undefined> = {
  1: { transform: [{ translateX: '100%' }] },
  2: { transform: [{ translateX: '-100%' }] },
  3: undefined,
};

const PHOTO = { 1: 'topFanFirst', 2: 'topFan', 3: 'topFan' } as const;
// A coroa cresce com a foto do 1º, que aqui é maior que a do pódio do Ranking.
const CROWN_WIDTH = 54;
// As três fotos terminam na mesma linha, e a do 1º sobe acima das outras.
const PHOTO_ROOM = crownRoom(CROWN_WIDTH) + layout.avatar.topFanFirst.size;
const BADGE_SIZE = 22;
// Quanto do selo do lugar fica por cima da foto.
const BADGE_OVERLAP = 14;

const NAME_VARIANT = { 1: 'label', 2: 'labelSmall', 3: 'labelSmall' } as const satisfies Record<
  PodiumPlace,
  TypographyVariant
>;
// A mesma linha nos três, para os nomes ficarem alinhados, e mais alta que a das
// variantes: nelas, o Android corta a perna do "p", do "q" e do "g".
const NAME_LINE_HEIGHT = 18;
const NAME_SKELETON_WIDTH = 56;
const POINTS_SKELETON_WIDTH = 32;

export type TopFansState = 'loading' | 'ready';

export interface TopFansProps {
  /** As três primeiras posições do ranking da temporada na central (as mesmas da aba Ranking). */
  entries: readonly LeaderboardEntry[];
  state: TopFansState;
  /** O fã que está vendo: na posição dele, o avatar e o "você" são os dele. */
  self: RankingSelf;
  /** "Ver ranking": escolhe a aba Ranking desta página e rola até as abas. */
  onSeeRanking: () => void;
  /**
   * Abre o perfil público do fã de um lugar (seção 28). Não vale no lugar do
   * próprio fã nem na vaga, que ficam estáticos.
   */
  onOpenFan?: (entry: LeaderboardEntry) => void;
  /** O título, para levar o foco do leitor de tela até ele (o Mural escolhido pela barra grudada). */
  titleRef?: Ref<View>;
}

function placeLabel(position: number): string {
  return t('ranking.a11y.place', { position });
}

/** O lugar da foto, com a coroa e o respiro dela no 1º. */
function PhotoSlot({ children }: { children: ReactNode }) {
  return <View style={styles.photoSlot}>{children}</View>;
}

interface FanPlaceProps {
  place: PodiumPlace;
  entry: LeaderboardEntry;
  self: RankingSelf;
  onOpen?: (entry: LeaderboardEntry) => void;
}

/**
 * Um lugar: a foto com o anel e o brilho na cor dele, o selo com o número, o
 * nome e os pontos. É um elemento só para o leitor; o de outro fã, com
 * `onOpen`, é um botão só, que abre o perfil dele, com a dica.
 */
function FanPlace({ place, entry, self, onOpen }: FanPlaceProps) {
  // Com a fonte grande, o nome quebra em duas linhas em vez de sair cortado.
  const largeText = isLargeText(useWindowDimensions().fontScale);
  const person = entry.isMe
    ? self
    : { id: entry.userId, name: entry.displayName, photoUrl: entry.photoURL };
  const name = entry.isMe ? t('ranking.you') : firstNameAndInitial(entryName(entry));
  const points = formatPointsSpoken(entry.points);
  const label = entry.isMe
    ? t('artist.topFans.cellMe', { place: placeLabel(place), points })
    : t('artist.topFans.cell', { place: placeLabel(place), name, points });
  const testID = `artist-top-fan-${place}`;

  const body = (
    <>
      <PhotoSlot>
        <View>
          <FanHalo
            color={PLACE_COLOR[place]}
            size={layout.avatar[PHOTO[place]].size}
            testID={`${testID}-halo`}
          />
          <Avatar
            name={person.name}
            id={person.id}
            photoUrl={person.photoUrl}
            size={PHOTO[place]}
            ring={entry.isMe ? 'self' : PLACE_RING[place]}
          />
        </View>
        {place === 1 ? <PodiumCrown width={CROWN_WIDTH} testID={`${testID}-crown`} /> : null}
      </PhotoSlot>
      <View style={[styles.badge, { backgroundColor: PLACE_COLOR[place] }]}>
        {/* Parte da figura: o selo não cresce com a fonte do sistema. Com o
            `maxFontSizeMultiplier`, o Android ainda aumentaria a altura da
            linha, e o número descia no selo. */}
        <Text variant="chip" color={colors.onInverse} allowFontScaling={false}>
          {place}
        </Text>
      </View>
      <Text variant={NAME_VARIANT[place]} numberOfLines={largeText ? 2 : 1} style={styles.name}>
        {name}
      </Text>
      <Text variant="chip" color={colors.points} tabular style={styles.points}>
        {formatNumber(entry.points)}
      </Text>
    </>
  );

  return !entry.isMe && onOpen ? (
    <PressableScale
      onPress={() => onOpen(entry)}
      accessibilityLabel={label}
      accessibilityHint={t('fanProfile.openHint', { name })}
      testID={testID}
      style={styles.column}
    >
      {body}
    </PressableScale>
  ) : (
    <View accessible accessibilityLabel={label} testID={testID} style={styles.column}>
      {body}
    </View>
  );
}

/** Menos de três fãs pontuaram: a foto vira um círculo tracejado, "Vaga aberta". */
function VacantPlace({ place }: { place: PodiumPlace }) {
  const { size } = layout.avatar[PHOTO[place]];
  return (
    <View
      accessible
      accessibilityLabel={t('artist.topFans.vacantLabel', { place: placeLabel(place) })}
      testID={`artist-top-fan-${place}`}
      style={styles.column}
    >
      <PhotoSlot>
        <View style={[styles.vacant, { width: size, height: size, borderRadius: size / 2 }]}>
          <Text variant="titleEvent" color={colors.textMuted} allowFontScaling={false}>
            {place}
          </Text>
        </View>
      </PhotoSlot>
      <Text variant="labelSmall" color={colors.textMuted} style={styles.vacantText}>
        {t('artist.topFans.vacant')}
      </Text>
    </View>
  );
}

function LoadingPlaces() {
  return (
    <SkeletonGroup accessibilityLabel={t('artist.topFans.loading')} style={styles.row}>
      {SCREEN_ORDER.map((place) => (
        <View key={place} style={styles.column}>
          <PhotoSlot>
            <Skeleton circle height={layout.avatar[PHOTO[place]].size} tone="raised" />
          </PhotoSlot>
          <View style={[styles.skeletonLine, styles.skeletonName]}>
            <Skeleton
              tone="line"
              width={NAME_SKELETON_WIDTH}
              height={typography.labelSmall.fontSize}
            />
          </View>
          <View style={[styles.skeletonLine, styles.points]}>
            <Skeleton tone="line" width={POINTS_SKELETON_WIDTH} height={typography.chip.fontSize} />
          </View>
        </View>
      ))}
    </SkeletonGroup>
  );
}

/**
 * "Top fãs da temporada" da página do artista (1d): os três primeiros do
 * ranking da temporada na central, a mesma fonte da aba Ranking e da 1f. Soltos
 * sobre o fundo, na ordem do pódio (2º, 1º e 3º), cada um com o brilho na cor do
 * lugar atrás da foto; o 1º é maior e leva a coroa do Ranking (pedido do dono
 * de 26/12/2026, seção 54 da nota). Cada lugar é um elemento só para o leitor;
 * com `onOpenFan`, o de outro fã abre o perfil público dele (seção 28). Com
 * erro ou sem nenhum fã com pontos, quem chama não mostra a seção; o resto da
 * página continua.
 */
export function TopFans({ entries, state, self, onSeeRanking, onOpenFan, titleRef }: TopFansProps) {
  const byPlace = new Map(entries.map((entry) => [entry.position, entry]));

  return (
    <View style={styles.section} testID="artist-top-fans">
      <SectionHeader
        title={t('artist.topFans.title')}
        accessibilityLabel={t('artist.topFans.title')}
        headingRef={titleRef}
        spacing="tight"
        action={{
          label: t('artist.topFans.seeRanking'),
          onPress: onSeeRanking,
          accessibilityLabel: t('artist.topFans.seeRankingLabel'),
          accessibilityHint: t('artist.topFans.seeRankingHint'),
        }}
        testID="artist-top-fans-header"
      />
      {state === 'loading' ? (
        <LoadingPlaces />
      ) : (
        <View style={styles.row}>
          {PLACES.map((place) => {
            const entry = byPlace.get(place);
            return (
              <View key={place} style={[styles.slot, SHIFT[place]]}>
                {entry ? (
                  <FanPlace place={place} entry={entry} self={self} onOpen={onOpenFan} />
                ) : (
                  <VacantPlace place={place} />
                )}
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    paddingHorizontal: spacing.gutter,
  },
  row: {
    flexDirection: 'row',
  },
  slot: {
    flex: 1,
  },
  column: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: spacing.xs,
  },
  photoSlot: {
    height: PHOTO_ROOM,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  // O aro da cor do fundo recorta o selo da foto e do anel.
  badge: {
    width: BADGE_SIZE,
    height: BADGE_SIZE,
    borderRadius: BADGE_SIZE / 2,
    borderWidth: borderWidths.strong,
    borderColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -BADGE_OVERLAP,
  },
  name: {
    alignSelf: 'stretch',
    textAlign: 'center',
    lineHeight: NAME_LINE_HEIGHT,
    marginTop: spacing.xs,
  },
  points: {
    marginTop: spacing.xxs,
  },
  vacant: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: borderWidths.default,
    borderStyle: 'dashed',
    borderColor: colors.borderDashed,
  },
  // Onde o nome fica nas outras colunas: embaixo da sobra do selo.
  vacantText: {
    textAlign: 'center',
    lineHeight: NAME_LINE_HEIGHT,
    marginTop: BADGE_SIZE - BADGE_OVERLAP + spacing.xs,
  },
  skeletonLine: {
    height: typography.chip.lineHeight,
    justifyContent: 'center',
  },
  skeletonName: {
    height: NAME_LINE_HEIGHT,
    marginTop: BADGE_SIZE - BADGE_OVERLAP + spacing.xs,
  },
});
