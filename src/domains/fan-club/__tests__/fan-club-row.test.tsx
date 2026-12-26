import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { FanClubRow } from '../components/fan-club-row';
import type { FanClubCard } from '../types';

const hidden = { includeHiddenElements: true } as const;

const card = (id: string, patch: Partial<FanClubCard> = {}): FanClubCard => ({
  id,
  name: `Fã-clube ${id}`,
  owner: { uid: 'thalita', name: 'Thalita Santos', username: 'thalitasan', photoURL: null },
  followers: 41,
  featured: false,
  official: false,
  postCount: 2,
  isFollowing: false,
  ...patch,
});

describe('FanClubRow, na aba "Fã-clubes" do artista (34.9, item 8)', () => {
  it('o oficial leva o selo, e o rótulo diz tudo numa vez só', () => {
    render(
      <FanClubRow
        club={card('a', { featured: true, isFollowing: true, followers: 4_800, official: true })}
        onPress={jest.fn()}
      />,
    );
    const row = screen.getByLabelText(
      'Fã-clube a, fã-clube oficial, feito por @thalitasan. 4,8 mil seguidores. 2 publicações. Em destaque. Você segue.',
    );
    expect(within(row).getByTestId('fan-club-official-badge', hidden)).toBeTruthy();
  });

  it('o sem selo não diz "não oficial", e o toque abre o fã-clube', () => {
    const onPress = jest.fn();
    const club = card('c', { followers: 1, postCount: 1 });
    render(<FanClubRow club={club} onPress={onPress} />);
    const row = screen.getByLabelText(
      'Fã-clube c, feito por @thalitasan. 1 seguidor. 1 publicação.',
    );
    expect(within(row).queryByTestId('fan-club-official-badge', hidden)).toBeNull();
    expect(screen.queryByText(/não oficia/iu, hidden)).toBeNull();

    fireEvent.press(row);
    expect(onPress).toHaveBeenCalledWith(club);
  });
});
