import { t } from '@/i18n';
import { formatDayMonth, formatSeasonCountdown } from '@/utils/date';
import { formatNumber, formatPointsSpoken } from '@/utils/number';

import type { LeaderboardEntry, MyRank, RankingPeriod, RankTarget, Season } from './types';

/**
 * Textos do ranking (1f), visíveis e lidos, fora dos componentes para os
 * testes em tabela. Os números e as metas vêm do servidor; aqui só se escreve.
 */

/** A temporada acabou: pelo servidor (resultado congelado) ou porque o prazo passou. */
export function isSeasonOver(season: Season, now: Date): boolean {
  return season.status === 'ended' || Date.parse(season.endsAt) <= now.getTime();
}

// "Temporada", no começo do nome, seguida de espaço ou do fim.
const SEASON_PREFIX = /^temporada(\s|$)/iu;

/**
 * O nome da temporada como título: "São João" vira "Temporada de São João".
 * O nome que a equipe já cadastrou com a palavra ("Temporada de lançamento")
 * fica como veio, com a inicial maiúscula: o painel não barra, e a 1f dizia
 * "Temporada de Temporada de lançamento".
 */
export function seasonTitle(name: string): string {
  const trimmed = name.trim();
  if (!SEASON_PREFIX.test(trimmed)) return t('ranking.season.title', { name: trimmed });
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

/**
 * "Temporada de São João · encerra em 12 dias", "... encerra amanhã", "...
 * encerra hoje", "Temporada de São João encerrada" e, sem temporada,
 * "Nenhuma temporada em andamento".
 */
export function describeSeason(season: Season | null, now: Date): string {
  if (!season) return t('ranking.season.none');
  const title = seasonTitle(season.name);
  if (isSeasonOver(season, now)) return t('ranking.season.ended', { title });
  return t('ranking.season.active', {
    title,
    countdown: formatSeasonCountdown(season.endsAt, now),
  });
}

// Brasília não tem horário de verão desde 2019: a semana do ranking vira em UTC-3.
const BRASILIA_OFFSET_MS = -3 * 60 * 60 * 1000;
const WEEK_DAYS = 7;

/** A semana do ranking (fase 3): os dias de segunda e de domingo e quantos faltam. */
export interface RankingWeek {
  /** A segunda, à meia-noite do fuso do aparelho, só para escrever o dia. */
  start: Date;
  /** O domingo, idem. */
  end: Date;
  /** Dias até o domingo: 0 no domingo. */
  daysLeft: number;
}

/**
 * A semana em que `now` cai, contada como o servidor: de segunda 00:00 a
 * domingo 23:59 de Brasília (decisão do dono de 08/12/2026). Os dias saem
 * do calendário de Brasília, também num aparelho em outro fuso.
 */
export function rankingWeek(now: Date): RankingWeek {
  const brasilia = new Date(now.getTime() + BRASILIA_OFFSET_MS);
  const sinceMonday = (brasilia.getUTCDay() + WEEK_DAYS - 1) % WEEK_DAYS;
  const year = brasilia.getUTCFullYear();
  const month = brasilia.getUTCMonth();
  const monday = brasilia.getUTCDate() - sinceMonday;
  return {
    start: new Date(year, month, monday),
    end: new Date(year, month, monday + WEEK_DAYS - 1),
    daysLeft: WEEK_DAYS - 1 - sinceMonday,
  };
}

/** "7 a 13 dez" e, virando o mês, "29 dez a 4 jan". */
function weekRange({ start, end }: RankingWeek): string {
  const sameMonth = start.getMonth() === end.getMonth();
  return t('ranking.week.range', {
    start: sameMonth ? String(start.getDate()) : formatDayMonth(start),
    end: formatDayMonth(end),
  });
}

/** Quanto falta para a semana virar, com as palavras da linha da temporada. */
function weekCountdown(daysLeft: number): string {
  if (daysLeft === 0) return t('date.season.endsToday');
  if (daysLeft === 1) return t('date.season.endsTomorrow');
  return t('date.season.endsInDays', { count: daysLeft });
}

/** A linha do ranking da semana: "Semana de 7 a 13 dez · encerra em 6 dias". */
export function describeWeek(now: Date): string {
  const week = rankingWeek(now);
  return t('ranking.season.active', {
    title: t('ranking.week.title', { range: weekRange(week) }),
    countdown: weekCountdown(week.daysLeft),
  });
}

/** "Nível 7", embaixo do nome no pódio (fase 2); `null` sem nível. */
export function levelText(level: number | null | undefined): string | null {
  return level ? t('ranking.level', { level }) : null;
}

/**
 * Embaixo do nome na lista (fase 2): "Nível 7 · Salvador, BA", só o nível ou
 * só a cidade quando falta o outro, e nada sem os dois.
 */
export function rowMeta(entry: Pick<LeaderboardEntry, 'level' | 'city'>): string | undefined {
  const parts = [levelText(entry.level), entry.city].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

function levelSpoken(level: number | null | undefined): string | null {
  return level ? t('ranking.levelSpoken', { level }) : null;
}

/** Nome da linha: o do perfil ou, sem nome visível, "Fã". */
export function entryName(entry: Pick<LeaderboardEntry, 'displayName'>): string {
  return entry.displayName ?? t('ranking.fallbackName');
}

/** "subiu 3 posições", "caiu 1 posição"; vazio quando não mudou. */
export function describeChange(change: number): string {
  if (change === 0) return '';
  const count = Math.abs(change);
  if (change > 0)
    return count === 1 ? t('ranking.change.upOne') : t('ranking.change.up', { count });
  return count === 1 ? t('ranking.change.downOne') : t('ranking.change.down', { count });
}

/**
 * A linha da lista num rótulo só: "4º, Maria Clara Souza, nível 6, Salvador,
 * BA, 6.844 pontos, subiu 3 posições". Sem nível, sem cidade e sem mudança,
 * as partes somem.
 */
export function describeRow(entry: LeaderboardEntry, name: string): string {
  return [
    t('ranking.position', { position: entry.position }),
    name,
    levelSpoken(entry.level),
    entry.city,
    formatPointsSpoken(entry.points),
    describeChange(entry.change),
  ]
    .filter(Boolean)
    .join(', ');
}

/** Uma coluna do pódio: "1º lugar, Thalita S., nível 7, 9.140 pontos, líder da temporada". */
export function describePodium(
  position: number,
  entry: LeaderboardEntry | null,
  name: string,
  title: string | null,
): string {
  const place = t('ranking.a11y.place', { position });
  if (!entry) return t('ranking.a11y.vacant', { place });
  return [place, name, levelSpoken(entry.level), formatPointsSpoken(entry.points), title]
    .filter(Boolean)
    .join(', ');
}

/** O que o card "Você" diz, em cada situação, na tela e para o leitor. */
export interface MyRankStatus {
  /** Subtítulo do card. */
  text: string;
  /** O mesmo por extenso ("Faltam 840 pontos..."), para o rótulo. */
  spoken: string;
}

function same(text: string): MyRankStatus {
  return { text, spoken: text };
}

/** "840 pts para entrar no top 10" ou "312 pts para o 6º lugar", e 1 ponto no singular. */
function describeTarget({ kind, position, pointsLeft }: RankTarget): MyRankStatus {
  if (pointsLeft === 1) {
    return kind === 'top'
      ? {
          text: t('ranking.me.toTopOne', { top: position }),
          spoken: t('ranking.me.spoken.toTopOne', { top: position }),
        }
      : {
          text: t('ranking.me.toPositionOne', { position }),
          spoken: t('ranking.me.spoken.toPositionOne', { position }),
        };
  }
  const shown = formatNumber(pointsLeft);
  const spoken = formatPointsSpoken(pointsLeft);
  return kind === 'top'
    ? {
        text: t('ranking.me.toTop', { points: shown, top: position }),
        spoken: t('ranking.me.spoken.toTop', { points: spoken, top: position }),
      }
    : {
        text: t('ranking.me.toPosition', { points: shown, position }),
        spoken: t('ranking.me.spoken.toPosition', { points: spoken, position }),
      };
}

/**
 * - temporada encerrada: "Terminou em 12º" (ou não pontuou), antes de tudo: a
 *   temporada fechada nunca chama o fã para um resultado que já acabou,
 *   também com um `member` velho no cache;
 * - numa central de que o fã não é membro: "Entre na central para aparecer
 *   no ranking" (o ranking da central é só dos membros, bloco 8);
 * - sem pontos no recorte: "Ganhe pontos para entrar no ranking";
 * - no pódio: "No pódio da temporada";
 * - fora do top: "840 pts para entrar no top 10";
 * - dentro do top: "312 pts para o 6º lugar".
 *
 * Na semana (fase 3), o pódio, a posição sem meta e o sem pontos falam da
 * semana; as metas são as mesmas, com os pontos dela.
 */
export function describeMyRankStatus(
  myRank: MyRank,
  seasonOver: boolean,
  period: RankingPeriod = 'season',
): MyRankStatus {
  const { position, target } = myRank;
  const week = period === 'week';
  if (seasonOver) {
    return same(
      position === null ? t('ranking.me.finishedUnranked') : t('ranking.me.finished', { position }),
    );
  }
  if (myRank.member === false) return same(t('ranking.me.notMember'));
  if (position === null) return same(t(week ? 'ranking.me.unrankedWeek' : 'ranking.me.unranked'));
  if (position <= 3) return same(t(week ? 'ranking.me.podiumWeek' : 'ranking.me.podium'));
  if (!target) return same(t(week ? 'ranking.me.rankedWeek' : 'ranking.me.ranked'));
  return describeTarget(target);
}

/**
 * Quanto do caminho até a meta o fã já fez, de 0 a 1, para a barra do card
 * "Você" (fase 1 do ranking, 08/12/2026): os pontos dele sobre os pontos que a
 * meta pede (os dele mais os que faltam). Só quando o card mostra uma meta
 * ("840 pts para entrar no top 10"); no pódio, sem posição, fora da central e
 * na temporada encerrada, `null` (sem barra).
 */
export function targetProgress(myRank: MyRank, seasonOver: boolean): number | null {
  const { position, points, target } = myRank;
  if (seasonOver || myRank.member === false || position === null || position <= 3) return null;
  if (!target) return null;
  const goal = points + target.pointsLeft;
  return goal > 0 ? points / goal : 0;
}

/**
 * O card "Você" num rótulo só: "Você, 12º lugar, 4.120 pontos. Faltam 840
 * pontos para entrar no top 10." (na semana, "12º lugar na semana"). Sem
 * posição (sem pontos, ou fora dos membros da central), só o que o card diz:
 * "Você. Entre na central para aparecer no ranking."
 */
export function describeMyRank(
  myRank: MyRank,
  seasonOver: boolean,
  period: RankingPeriod = 'season',
): string {
  const status = describeMyRankStatus(myRank, seasonOver, period).spoken;
  if (myRank.position === null) return t('ranking.me.labelUnranked', { status });
  return t(period === 'week' && !seasonOver ? 'ranking.me.labelWeek' : 'ranking.me.label', {
    position: myRank.position,
    points: formatPointsSpoken(myRank.points),
    status,
  });
}
