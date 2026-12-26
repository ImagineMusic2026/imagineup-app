import type { Ref } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';

import { Avatar } from '@/components/avatar';
import { ListRow } from '@/components/list-row';
import { Pill } from '@/components/pill';
import { t } from '@/i18n';
import { isLargeText, spacing } from '@/theme';

import { clubNameLabel, personName, postsCountText, roundFollowersText } from '../format';
import type { FanClubCard } from '../types';
import { OfficialBadge } from './official-badge';

export interface FanClubRowProps {
  club: FanClubCard;
  onPress: (club: FanClubCard) => void;
  /** Para levar o foco do leitor de tela até o primeiro, quando a aba abre. */
  ref?: Ref<View>;
  testID?: string;
}

/**
 * Um fã-clube da aba "Fã-clubes" do artista (34.9, item 8): o gestor, o nome (com o selo
 * do fã-clube oficial, 34.23), "por @x · N publicações · N seguidores" (os
 * seguidores da cópia da noite, arredondados) e as pílulas "Destaque" e
 * "Seguindo". Um botão só, que abre a página; o leitor ouve o "fã-clube
 * oficial" logo depois do nome, e as pílulas no rótulo. Com a fonte grande, as
 * pílulas descem para baixo do nome.
 */
export function FanClubRow({ club, onPress, ref, testID }: FanClubRowProps) {
  const { fontScale } = useWindowDimensions();
  const owner = personName(club.owner);
  const posts = postsCountText(club.postCount);
  const followers = roundFollowersText(club.followers);
  const label = [
    t('fanClub.row.label', {
      name: clubNameLabel(club.name, club.official),
      owner,
      followers,
      posts,
    }),
    club.featured ? t('fanClub.row.featuredLabel') : null,
    club.isFollowing ? t('fanClub.row.followingLabel') : null,
  ]
    .filter(Boolean)
    .join(' ');
  const pills =
    club.featured || club.isFollowing ? (
      <View style={styles.pills}>
        {club.featured ? (
          <Pill label={t('fanClub.page.featured')} tone="accentStrong" size="xs" />
        ) : null}
        {club.isFollowing ? (
          <Pill label={t('fanClub.page.following')} tone="neutral" size="xs" />
        ) : null}
      </View>
    ) : undefined;

  const common = {
    ref,
    variant: 'card',
    leading: (
      <Avatar name={club.owner.name} id={club.owner.uid} photoUrl={club.owner.photoURL} size="sm" />
    ),
    title: club.name,
    titleBadge: club.official ? <OfficialBadge /> : undefined,
    meta: t('fanClub.row.meta', { owner, posts, followers }),
    onPress: () => onPress(club),
    accessibilityHint: t('fanClub.row.hint'),
    testID,
  } as const;

  return pills ? (
    <ListRow
      {...common}
      trailing={pills}
      trailingPlacement={isLargeText(fontScale) ? 'below' : 'end'}
      accessibilityLabel={label}
    />
  ) : (
    <ListRow {...common} accessibilityLabel={label} />
  );
}

const styles = StyleSheet.create({
  pills: {
    alignItems: 'flex-end',
    gap: spacing.xs,
  },
});
