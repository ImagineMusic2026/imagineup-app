import {
  describeChange,
  describeMyRank,
  describeMyRankStatus,
  describePodium,
  describeRow,
  describeSeason,
  describeWeek,
  entryName,
  isSeasonOver,
  levelText,
  rankingWeek,
  rowMeta,
  seasonTitle,
  targetProgress,
} from '../describe-rank';
import type { LeaderboardEntry, MyRank, Season } from '../types';

// Terça, 29 de setembro de 2026, 20 h.
const NOW = new Date(2026, 8, 29, 20, 0);

function season(overrides: Partial<Season> = {}): Season {
  return {
    id: 'temporada-sao-joao',
    name: 'São João',
    startsAt: new Date(2026, 8, 1).toISOString(),
    endsAt: new Date(2026, 9, 11, 20, 0).toISOString(),
    status: 'active',
    leaderTitle: null,
    ...overrides,
  };
}

function entry(overrides: Partial<LeaderboardEntry> = {}): LeaderboardEntry {
  return {
    position: 4,
    userId: 'fa-maria-clara',
    displayName: 'Maria Clara Souza',
    photoURL: null,
    city: 'Salvador, BA',
    points: 6_844,
    change: 3,
    isMe: false,
    ...overrides,
  };
}

describe('linha da temporada', () => {
  it.each([
    ['daqui a 12 dias', new Date(2026, 9, 11, 20, 0), 'Temporada de São João · encerra em 12 dias'],
    ['amanhã cedo', new Date(2026, 8, 30, 8, 0), 'Temporada de São João · encerra amanhã'],
    ['hoje à noite', new Date(2026, 8, 29, 23, 0), 'Temporada de São João · encerra hoje'],
    ['uma hora atrás', new Date(2026, 8, 29, 19, 0), 'Temporada de São João encerrada'],
  ])('com o fim %s', (_when, endsAt, expected) => {
    expect(describeSeason(season({ endsAt: endsAt.toISOString() }), NOW)).toBe(expected);
  });

  it('encerrada pelo servidor, mesmo antes do prazo', () => {
    const ended = season({ status: 'ended' });
    expect(isSeasonOver(ended, NOW)).toBe(true);
    expect(describeSeason(ended, NOW)).toBe('Temporada de São João encerrada');
  });

  it('sem temporada em andamento', () => {
    expect(describeSeason(null, NOW)).toBe('Nenhuma temporada em andamento');
  });

  it('nome já com "Temporada" não repete a palavra', () => {
    const named = season({ name: 'Temporada de lançamento' });
    expect(describeSeason(named, NOW)).toBe('Temporada de lançamento · encerra em 12 dias');
    expect(describeSeason({ ...named, status: 'ended' }, NOW)).toBe(
      'Temporada de lançamento encerrada',
    );
  });
});

describe('título da temporada', () => {
  it.each([
    ['São João', 'Temporada de São João'],
    ['Temporada de lançamento', 'Temporada de lançamento'],
    ['  temporada de verão ', 'Temporada de verão'],
    ['TEMPORADA 2', 'TEMPORADA 2'],
    ['Temporadas Unidas', 'Temporada de Temporadas Unidas'],
  ])('"%s" vira "%s"', (name, expected) => {
    expect(seasonTitle(name)).toBe(expected);
  });
});

describe('variação de posição', () => {
  it.each([
    [3, 'subiu 3 posições'],
    [1, 'subiu 1 posição'],
    [-1, 'caiu 1 posição'],
    [-4, 'caiu 4 posições'],
    [0, ''],
  ])('%i vira "%s"', (change, expected) => {
    expect(describeChange(change)).toBe(expected);
  });
});

describe('rótulos das posições', () => {
  it('a linha diz posição, nome, cidade, pontos e variação', () => {
    expect(describeRow(entry(), 'Maria Clara Souza')).toBe(
      '4º, Maria Clara Souza, Salvador, BA, 6.844 pontos, subiu 3 posições',
    );
  });

  it('sem cidade e sem variação, as partes somem', () => {
    expect(describeRow(entry({ city: null, change: 0, position: 10 }), 'Júlia Ramos')).toBe(
      '10º, Júlia Ramos, 6.844 pontos',
    );
  });

  it('sem nome visível, a linha diz "Fã"', () => {
    expect(entryName(entry({ displayName: null }))).toBe('Fã');
  });

  it('o pódio diz o lugar e, no 1º, o título', () => {
    const first = entry({ position: 1, points: 9_140 });
    expect(describePodium(1, first, 'Thalita S.', 'Líder da temporada')).toBe(
      '1º lugar, Thalita S., 9.140 pontos, Líder da temporada',
    );
    expect(describePodium(2, entry({ position: 2, points: 7_902 }), 'Davi L.', null)).toBe(
      '2º lugar, Davi L., 7.902 pontos',
    );
    expect(describePodium(3, null, '', null)).toBe('3º lugar, vago');
  });
});

describe('card "Você" por situação', () => {
  const cases: [string, MyRank, boolean, string, string][] = [
    [
      'fora do top 10',
      { position: 12, points: 4_120, target: { kind: 'top', position: 10, pointsLeft: 840 } },
      false,
      '840 pts para entrar no top 10',
      'Você, 12º lugar, 4.120 pontos. Faltam 840 pontos para entrar no top 10.',
    ],
    [
      'no top 10, fora do pódio',
      { position: 7, points: 5_412, target: { kind: 'position', position: 6, pointsLeft: 518 } },
      false,
      '518 pts para o 6º lugar',
      'Você, 7º lugar, 5.412 pontos. Faltam 518 pontos para o 6º lugar.',
    ],
    [
      'a 1 ponto do de cima',
      { position: 5, points: 6_200, target: { kind: 'position', position: 4, pointsLeft: 1 } },
      false,
      '1 pt para o 4º lugar',
      'Você, 5º lugar, 6.200 pontos. Falta 1 ponto para o 4º lugar.',
    ],
    [
      'a 1 ponto do top 10',
      { position: 11, points: 4_959, target: { kind: 'top', position: 10, pointsLeft: 1 } },
      false,
      '1 pt para entrar no top 10',
      'Você, 11º lugar, 4.959 pontos. Falta 1 ponto para entrar no top 10.',
    ],
    [
      'no pódio',
      { position: 2, points: 7_902, target: { kind: 'position', position: 1, pointsLeft: 1_238 } },
      false,
      'No pódio da temporada',
      'Você, 2º lugar, 7.902 pontos. No pódio da temporada.',
    ],
    [
      'em 1º',
      { position: 1, points: 9_140, target: null },
      false,
      'No pódio da temporada',
      'Você, 1º lugar, 9.140 pontos. No pódio da temporada.',
    ],
    [
      'sem pontos',
      { position: null, points: 0, target: null },
      false,
      'Ganhe pontos para entrar no ranking',
      'Você. Ganhe pontos para entrar no ranking.',
    ],
    [
      'temporada encerrada',
      { position: 12, points: 4_120, target: null },
      true,
      'Terminou em 12º',
      'Você, 12º lugar, 4.120 pontos. Terminou em 12º.',
    ],
    [
      'temporada encerrada sem pontos',
      { position: null, points: 0, target: null },
      true,
      'Não pontuou nesta temporada',
      'Você. Não pontuou nesta temporada.',
    ],
    [
      'central de que o fã não é membro (bloco 8), com pontos de antes',
      { position: null, points: 750, target: null, member: false },
      false,
      'Entre na central para aparecer no ranking',
      'Você. Entre na central para aparecer no ranking.',
    ],
    [
      'membro da central sem pontos',
      { position: null, points: 0, target: null, member: true },
      false,
      'Ganhe pontos para entrar no ranking',
      'Você. Ganhe pontos para entrar no ranking.',
    ],
    [
      'temporada encerrada vem antes do member: sem posição, não chama para a central',
      { position: null, points: 750, target: null, member: false },
      true,
      'Não pontuou nesta temporada',
      'Você. Não pontuou nesta temporada.',
    ],
    [
      'temporada encerrada com um member velho no cache: o resultado, não o convite',
      { position: 12, points: 4_120, target: null, member: false },
      true,
      'Terminou em 12º',
      'Você, 12º lugar, 4.120 pontos. Terminou em 12º.',
    ],
  ];

  it.each(cases)('%s', (_situation, myRank, seasonOver, text, label) => {
    expect(describeMyRankStatus(myRank, seasonOver).text).toBe(text);
    expect(describeMyRank(myRank, seasonOver)).toBe(label);
  });
});

describe('barra da meta no card "Você"', () => {
  const toTop: MyRank = {
    position: 12,
    points: 4_120,
    target: { kind: 'top', position: 10, pointsLeft: 840 },
  };

  it('os pontos do fã sobre os que a meta pede', () => {
    expect(targetProgress(toTop, false)).toBeCloseTo(4_120 / 4_960);
    const toSixth: MyRank = {
      position: 7,
      points: 5_412,
      target: { kind: 'position', position: 6, pointsLeft: 518 },
    };
    expect(targetProgress(toSixth, false)).toBeCloseTo(5_412 / 5_930);
  });

  it.each<[string, MyRank, boolean]>([
    ['na temporada encerrada', toTop, true],
    ['no pódio', { position: 2, points: 7_902, target: toTop.target }, false],
    ['sem posição', { position: null, points: 0, target: null }, false],
    ['fora da central', { ...toTop, member: false }, false],
    ['sem meta do servidor', { ...toTop, target: null }, false],
  ])('sem barra %s', (_situation, myRank, seasonOver) => {
    expect(targetProgress(myRank, seasonOver)).toBeNull();
  });
});

describe('semana do ranking (fase 3)', () => {
  // Os instantes em UTC: a semana vira na segunda 00:00 de Brasília (03:00 UTC).
  it.each<[string, string, string, number]>([
    ['terça à noite', '2026-12-08T23:00:00.000Z', 'Semana de 7 a 13 dez · encerra em 5 dias', 5],
    [
      'domingo 23:59 de Brasília',
      '2026-12-14T02:59:00.000Z',
      'Semana de 7 a 13 dez · encerra hoje',
      0,
    ],
    [
      'segunda 00:00 de Brasília',
      '2026-12-14T03:00:00.000Z',
      'Semana de 14 a 20 dez · encerra em 6 dias',
      6,
    ],
    ['sábado', '2026-12-12T15:00:00.000Z', 'Semana de 7 a 13 dez · encerra amanhã', 1],
    [
      'virando o mês',
      '2026-12-01T12:00:00.000Z',
      'Semana de 30 nov a 6 dez · encerra em 5 dias',
      5,
    ],
  ])('%s', (_when, iso, line, daysLeft) => {
    const now = new Date(iso);
    expect(rankingWeek(now).daysLeft).toBe(daysLeft);
    expect(describeWeek(now)).toBe(line);
  });
});

describe('nível na linha e no pódio (fase 2)', () => {
  it('"Nível 7 · Salvador, BA", só o nível, só a cidade ou nada', () => {
    expect(rowMeta({ level: 7, city: 'Salvador, BA' })).toBe('Nível 7 · Salvador, BA');
    expect(rowMeta({ level: 7, city: null })).toBe('Nível 7');
    expect(rowMeta({ level: null, city: 'Salvador, BA' })).toBe('Salvador, BA');
    expect(rowMeta({ city: null })).toBeUndefined();
    expect(levelText(10)).toBe('Nível 10');
    expect(levelText(undefined)).toBeNull();
  });

  it('o leitor ouve o nível depois do nome, na linha e no pódio', () => {
    expect(describeRow(entry({ level: 6 }), 'Maria Clara Souza')).toBe(
      '4º, Maria Clara Souza, nível 6, Salvador, BA, 6.844 pontos, subiu 3 posições',
    );
    expect(
      describePodium(1, entry({ position: 1, level: 7 }), 'Thalita S.', 'Líder da semana'),
    ).toBe('1º lugar, Thalita S., nível 7, 6.844 pontos, Líder da semana');
  });
});
