// Tipos das respostas da API, espelho dos types.ts do app
// (src/domains/*/types.ts). Mudou um, mude o outro. Campo novo na resposta é
// sempre opcional para o app: app instalado não pode quebrar.

/** `Wallet` de src/domains/profile/types.ts. */
export type Wallet = {
  /** Saldo para trocar por recompensas; cai no resgate. */
  balance: number;
  /** Pontos de nível, que nunca caem. */
  xp: number;
  /** Pontos da temporada, que contam no ranking. */
  seasonPoints: number;
  /**
   * ISO da última gravação da carteira, ou null sem carteira (bloco 10, 25.2):
   * o app compara com o `statusAt` de uma recusa da loja. Opcional no app.
   */
  updatedAt: string | null;
};

/** `Level` de src/domains/profile/types.ts. */
export type Level = { number: number; name: string; minXp: number };

/** `FanStats` de src/domains/profile/types.ts. */
export type FanStats = { linksCreated: number; peopleBrought: number; seasons: number };

/** `MyProgress` de src/domains/profile/types.ts. */
export type MyProgress = {
  xp: number;
  level: Level;
  /** null no nível máximo. */
  nextLevel: Level | null;
  /** Ganhos dos últimos 7 dias, sem descontar resgates. */
  weekEarned: number;
  stats: FanStats;
};

/** `Page<T>` do app: `nextCursor` null na última página; o cursor é texto opaco. */
export type Page<T> = { items: T[]; nextCursor: string | null };

/** Uma linha do extrato (/me/ledger). O app monta o texto a partir de `source` e `subject` (bloco 7). */
export type LedgerEntry = {
  id: string;
  /** `refund` é a devolução do resgate recusado (bloco 10). */
  kind: 'earn' | 'spend' | 'adjust' | 'refund';
  source: string;
  points: number;
  xpDelta: number;
  seasonDelta: number;
  artistId: string | null;
  centralSeasonDelta: number;
  centralTotalDelta: number;
  subject: { type: string; id: string } | null;
  /** ISO 8601 UTC. */
  createdAt: string;
  /** O `name` da central, em qualquer status; null sem central ou com ela apagada (bloco 7). */
  artistName: string | null;
  /**
   * O título da missão quando concluiu (bloco 7) ou o da recompensa no resgate
   * e na devolução (bloco 10), guardado no lançamento.
   */
  subjectTitle: string | null;
};

// --- Missões e conquistas (bloco 7), espelho de src/domains/missions/types.ts e
// de src/domains/profile/types.ts ------------------------------------------------

/** `MissionAction` do app: `join` é novo no bloco 7. */
export type MissionAction = 'like' | 'comment' | 'rsvp' | 'join' | 'share' | 'invite';

/** `MissionTarget` do app: só as chaves que existem. */
export type MissionTarget = { postId?: string; artistId?: string; eventId?: string };

/** `Mission` do app (`GET /missions` e `GET /missions/daily`, 22.2). */
export type Mission = {
  id: string;
  title: string;
  /** A do catálogo; na concluída que pagou, a paga. */
  rewardPoints: number;
  progress: { current: number; target: number };
  /** ISO: o menor entre o `endsAt` da missão e o fim do período. */
  endsAt: string;
  /** O servidor nunca manda `expired` nem `locked` (a relâmpago fica de fora). */
  status: 'active' | 'completed';
  action: MissionAction;
  target: MissionTarget | null;
  period: 'daily' | 'weekly';
  /** A primeira destacada visível de cada período. */
  featured: boolean;
  /** Só no `share`: os valores do convite da configuração. */
  pointsBreakdown: { perVisit: number; perSignup: number } | null;
  /** ISO, na concluída. */
  completedAt: string | null;
  /** Sempre null (a relâmpago fica de fora). */
  unlockHint: null;
  /** Só no `rsvp` com show alvo. */
  event: { name: string; startsAt: string } | null;
};

/** `SeasonGoal` do app: a meta da temporada da 1g. `metric` é novo (opcional no app). */
export type SeasonGoal = {
  id: string;
  title: string;
  description: string;
  completedCount: number;
  targetCount: number;
  /** ISO: o fim da temporada. */
  endsAt: string;
  metric: 'missions' | 'points';
};

/** `MissionsResponse` do app. */
export type MissionsResponse = { season: SeasonGoal | null; missions: Mission[] };

/** `DailyMissionResponse` do app. */
export type DailyMissionResponse = { mission: Mission | null };

/** `Achievement` do app. */
export type Achievement = {
  id: string;
  title: string;
  icon: string;
  tone: 'action' | 'points' | 'events';
  /** ISO; null bloqueada. */
  unlockedAt: string | null;
};

/** `MyAchievements` do app (`GET /me/achievements`). */
export type MyAchievements = {
  unlockedCount: number;
  totalCount: number;
  highlights: Achievement[];
};

/** Uma missão concluída e paga agora, na resposta da ação. */
export type CompletedMission = {
  id: string;
  title: string;
  rewardPoints: number;
  /** ISO. */
  completedAt: string;
};

/** Uma conquista desbloqueada agora, na resposta da ação. */
export type UnlockedAchievement = { id: string; title: string };

/**
 * As recompensas da ação para quem chama (22.2), nas respostas das rotas que
 * gravam curtir, comentar, "Eu vou", entrar e seguir, e na do check-in diário
 * (seção 40): os quatro campos vão sempre. Opcionais no app.
 */
export type ActionRewards = {
  completedMissions: CompletedMission[];
  /** O nível novo quando subiu (duas subidas de uma vez mandam o final), senão null. */
  levelUp: Level | null;
  unlockedAchievements: UnlockedAchievement[];
  /**
   * Alguma unidade contou no progresso de quem chama, ou a meta da temporada
   * mudou para ele (os pontos da temporada, na meta por pontos, ou a meta
   * cumprida agora): o app busca as missões de novo.
   */
  missionsChanged: boolean;
};

// --- Centrais (bloco 4), espelho de src/domains/artists/types.ts ---------------

/** `Artist` do app: uma central publicada da lista (1l, busca, chips do ranking). */
export type Artist = {
  id: string;
  name: string;
  /** Miniatura da foto (`thumb.url`); null sem foto. */
  photoURL: string | null;
  /** Membros da central no app. */
  fanCount: number;
  /** Ordem do painel: os primeiros são os destaques da 1l. */
  order: number;
};

/** `FanCentral` do app: uma central de "Suas centrais" (1b, 1e). */
export type FanCentral = {
  artistId: string;
  name: string;
  shortName: string | null;
  photoURL: string | null;
  fanCount: number;
  /**
   * A posição do fã no ranking da central (bloco 8): a do `/me/rank` da
   * central; null sem pontos na temporada mostrada ou fora dos membros.
   */
  fanRank: number | null;
  /** Pontos do fã na central, na temporada mostrada (bloco 8, 23.2). */
  seasonPoints: number;
};

/** `ArtistDetails` do app: a página da central (1d). */
export type ArtistDetails = {
  id: string;
  name: string;
  /** A capa em paisagem do painel, se existir; senão a foto 3:4 (a 1d recorta pelo topo). */
  coverUrl: string | null;
  photoURL: string | null;
  verified: boolean;
  managedByImagine: boolean;
  fanCount: number;
  /** Posts no ar da central, pelo `count()` (bloco 6). */
  postCount: number;
  /** Soma do total de pontos dos fãs na central ("PTS DA CENTRAL"). */
  centralPoints: number;
  isMember: boolean;
};

/** `FollowArtistsResult` do app (`POST /me/artists`). */
export type FollowArtistsResult = {
  /** Todas as centrais publicadas que o fã segue depois da ação, na ordem do /me/centrals. */
  followedArtistIds: string[];
  /** Pontos de entrada pagos agora (campo novo, opcional no app). */
  pointsAwarded: number;
};

/** `JoinCentralResult` do app (`PUT /me/centrals/:artistId`). */
export type JoinCentralResult = { artistId: string; pointsAwarded: number };

/** `LeaveCentralResult` do app (`DELETE /me/centrals/:artistId`). */
export type LeaveCentralResult = { artistId: string };

// --- Convite (bloco 5), espelho de src/domains/invites/types.ts e do MyInvite de
// src/domains/profile/types.ts -------------------------------------------------

/** `MyInvite` do app (`GET /me/invite`). `url` e `linkBase` são novos, opcionais no app. */
export type MyInvite = {
  code: string;
  /** O link do atalho Convidar: `linkBase` mais `/?ref=<code>`. */
  url: string;
  /** Base dos links que o fã compartilha (muda com o domínio, sem build nova). */
  linkBase: string;
  /** `values.invite_visit` da configuração. */
  pointsPerVisit: number;
  /** `values.invite_signup` da configuração. */
  pointsPerSignup: number;
};

/** Os `utm_*` que o app manda: só estes três; os outros são descartados. */
export type InviteUtm = { source?: string; medium?: string; campaign?: string };

/** `InviteClaimBody` do app (`POST /invites/claim`). */
export type InviteClaimBody = {
  code: string;
  via: 'link' | 'code';
  /** Com `via: 'link'`; null com `via: 'code'`. */
  link: { path: string } | null;
  utm?: InviteUtm;
  /** ISO; null com `via: 'code'`. */
  openedAt?: string | null;
};

/** `InviteClaimResult` do app. */
export type InviteClaimResult = { status: 'claimed' | 'already_claimed' };

/** `InviteVisitBody` do app (`POST /invites/visit`). */
export type InviteVisitBody = {
  code: string;
  link: { path: string };
  utm?: InviteUtm;
  openedAt?: string | null;
};

/**
 * `InviteVisitResult` do app: sempre o mesmo corpo, contando ou não (a
 * resposta não diz se a pessoa é dona do código nem se já passou por ele).
 */
export type InviteVisitResult = { status: 'received' };

/** `InviteLinkResult` do app (`PUT /me/invite/links/:linkId`). */
export type InviteLinkResult = { linkId: string; created: boolean };

// --- Mural e agenda (bloco 6), espelho de src/domains/posts/types.ts e
// src/domains/agenda/types.ts -------------------------------------------------

/** `PostKind` do app. */
export type PostKind = 'photo' | 'video' | 'text' | 'event';

/** `PostArtist` do app: a central do post. */
export type PostArtist = {
  id: string;
  name: string;
  verified: boolean;
  /** Miniatura da foto da central (`thumb.url`); null sem foto. */
  photoURL: string | null;
};

/**
 * `PostMedia` do app. Foto e vídeo sempre trazem a mídia, mesmo sem arquivo
 * (as URLs nulas e as medidas padrão): o app decide a miniatura por ela.
 */
export type PostMedia = {
  /** A foto inteira, ou o mp4 do vídeo; null sem arquivo. */
  url: string | null;
  /** A miniatura (da foto ou da capa do vídeo); null sem arquivo. */
  thumbnailUrl: string | null;
  /**
   * Só no vídeo: a capa grande (`media.photo.url`, até 1080), ou null sem
   * mídia gravada; a foto sai sem o campo. O contrato é o de 33.2, publicado
   * com a seção 32 (decisão 25).
   */
  posterUrl?: string | null;
  width: number | null;
  height: number | null;
};

/** `PostEvent` do app: o show do post de show, no ar e não encerrado. */
export type PostEvent = {
  id: string;
  title: string;
  /** ISO 8601 UTC. */
  startsAt: string;
  /** "Aracaju, SE". */
  city: string;
};

/** `Post` do app (`GET /feed`, `GET /artists/:id/posts`, `GET /posts/:id`). */
export type Post = {
  id: string;
  kind: PostKind;
  artist: PostArtist;
  text: string;
  media: PostMedia | null;
  event: PostEvent | null;
  /** A primeira publicação (o "há 2 h" do mural), ISO. */
  createdAt: string;
  /** A cópia das curtidas, com a de quem chama que a cópia ainda não viu (21.6). */
  likeCount: number;
  /** A cópia dos comentários visíveis (no detalhe, com os de quem chama mais novos que ela). */
  commentCount: number;
  likedByMe: boolean;
  /** `values.invite_visit` da configuração; null quando é 0. */
  sharePointsPerVisit: number | null;
};

/** `PostComment` do app, sem `status` e `localId`, que só existem no app. */
export type PostComment = {
  id: string;
  postId: string;
  /** O uid de quem escreveu ("Você", a semente do avatar e o bloqueio). */
  authorId: string;
  authorName: string;
  authorAvatarUrl: string | null;
  /** Sempre false neste bloco (a resposta do artista é pergunta, 21.16). */
  authorIsArtist: boolean;
  text: string;
  /** ISO. */
  createdAt: string;
};

/** `PointsAward` do app: o que curtir rendeu. */
export type PointsAward = { pointsAwarded: number };

/** `AddCommentResult` do app: o comentário gravado e o que ele rendeu. */
export type AddCommentResult = PostComment & PointsAward;

/** Motivo da denúncia de um comentário (lista fechada, provisória até a UP-48). */
export type CommentReportReason = 'spam' | 'offensive' | 'harassment' | 'other';

/** Corpo de `POST /posts/:postId/comments/:commentId/report`. */
export type ReportCommentBody = { reason: CommentReportReason | null };

/** Resposta da denúncia: a segunda do mesmo fã não muda nada. */
export type ReportCommentResult = {
  commentId: string;
  status: 'reported' | 'already_reported';
};

/** Resposta de `PUT` e `DELETE /me/blocks/:fanId`. */
export type BlockFanResult = { fanId: string; blocked: boolean };

/** Corpo de `POST /fans/:fanId/report` (seção 29): o mesmo motivo da denúncia de comentário. */
export type ReportFanBody = { reason: CommentReportReason | null };

/** Resposta da denúncia de perfil: a mesma frase no app para os dois status. */
export type ReportFanResult = {
  fanId: string;
  status: 'reported' | 'already_reported';
};

/**
 * Um fã da lista de bloqueados (`GET /me/blocks`, seção 29): os campos que a
 * visão fechada do perfil público já mostra a qualquer fã. Nunca a bio, as
 * redes, o gênero, a cidade, a conta privada nem a suspensão.
 */
export type BlockedFan = {
  uid: string;
  displayName: string | null;
  username: string | null;
  photoURL: string | null;
};

/** Uma página da lista de bloqueados, do mais novo ao mais antigo; o cursor é `<índice>:<uid>`. */
export type BlockedFansPage = Page<BlockedFan>;

/** `AgendaArtist` do app. */
export type AgendaArtist = { id: string; name: string };

/** `AgendaEvent` do app: um show da agenda. */
export type AgendaEvent = {
  id: string;
  title: string;
  /** Só as centrais no ar, na ordem do show. */
  artists: AgendaArtist[];
  city: string;
  /** UF. */
  state: string;
  /** ISO 8601 UTC. */
  startsAt: string;
  imageUrl: string | null;
  /** `values.invite_signup` da configuração; null quando é 0. */
  invitePointsPerSignup: number | null;
  /** O local (campo novo, opcional no app; guardado, ainda não mostrado). */
  venue: string | null;
};

/** `AgendaPage` do app: o destaque só na primeira página da agenda geral. */
export type AgendaPage = Page<AgendaEvent> & { featured: AgendaEvent | null };

/** `MyRsvps` do app: os shows abertos em que o fã confirmou presença. */
export type MyRsvps = { eventIds: string[] };

/** `RsvpResult` do app. */
export type RsvpResult = { eventId: string; going: boolean; pointsAwarded: number };

// --- Ranking e temporadas (bloco 8), espelho de src/domains/ranking/types.ts ---

/** `Season` do app: a temporada mostrada (`GET /ranking/season`, 23.2). */
export type Season = {
  id: string;
  /** "São João", lido como "Temporada de São João". */
  name: string;
  /** ISO. */
  startsAt: string;
  /** ISO: o fim de verdade (depois do `endSeason`, o instante do encerramento). */
  endsAt: string;
  status: 'active' | 'ended';
  /** O título do 1º lugar; null usa o "Líder da temporada" do app. */
  leaderTitle: string | null;
};

/** `LeaderboardEntry` do app: uma linha do ranking. */
export type LeaderboardEntry = {
  position: number;
  userId: string;
  displayName: string | null;
  photoURL: string | null;
  city: string | null;
  /**
   * O nível atual do fã, pelo XP da carteira e a régua de `config/points`
   * (fase 2, 23.21); null sem carteira. Também nas temporadas do arquivo (o
   * nível de agora, não o do fim delas).
   */
  level: number | null;
  /** Os pontos do período no recorte: os da temporada ou, com `period=week`, os da semana. */
  points: number;
  /** Posições ganhas (positivo) ou perdidas desde o retrato da semana; 0 sem retrato e no `period=week`. */
  change: number;
  isMe: boolean;
};

/** `LeaderboardPage` do app (`GET /ranking`). */
export type LeaderboardPage = Page<LeaderboardEntry>;

/** `RankTarget` do app: a próxima meta do fã. */
export type RankTarget = { kind: 'top' | 'position'; position: number; pointsLeft: number };

/** `MyRank` do app (`GET /me/rank`). */
export type MyRank = {
  /** null sem pontos no recorte e no período (ou fora dos membros, na central). */
  position: number | null;
  /** Os pontos do período: os da temporada ou, com `period=week`, os da semana atual. */
  points: number;
  /** null sem posição, no 1º lugar e na temporada encerrada. */
  target: RankTarget | null;
  /** Só no recorte de central da temporada lida ao vivo: o fã é membro? (campo novo, opcional no app). */
  member?: boolean;
};

// --- Perfil editável (bloco 9), espelho de src/domains/profile/types.ts ---

/**
 * `UsernameStatus` do app: livre, o @ de agora (também o automático), de outro
 * fã ou de uma central, fora do formato, ou reservado (inclusive o padrão do
 * automático, que só o gerador cria).
 */
export type UsernameStatus = 'available' | 'current' | 'taken' | 'invalid' | 'reserved';

/** `UsernameAvailability` do app (`GET /me/username/availability`): o @ normalizado. */
export type UsernameAvailability = { username: string; status: UsernameStatus };

/** `UsernameChange` do app (`PUT /me/username`): datas ISO, null se o fã nunca trocou. */
export type UsernameChange = {
  username: string;
  changedAt: string | null;
  changeableAt: string | null;
};

/** `PhotoChange` do app (`PUT` e `DELETE /me/photo`): a URL de download com token, ou null. */
export type PhotoChange = { photoURL: string | null };

/** A vaga de envio da foto (`POST /me/photo/upload`, 27.4): o caminho e o fim do prazo, em ISO. */
export type PhotoUploadSlot = { path: string; expiresAt: string };

// --- Perfil novo (seção 28), espelho de src/domains/profile/types.ts ---

/** `Gender` do app: só o próprio fã e a equipe veem; null é "Não informado". */
export type Gender = 'woman' | 'man' | 'nonbinary' | 'undisclosed';

/**
 * `SocialNetwork` do app, na ordem da tela, das respostas e do mapa gravado
 * (o LinkedIn saiu em 02/11/2026).
 */
export type SocialNetwork = 'instagram' | 'tiktok' | 'x';

/**
 * `FanSocials` do app: o usuário de cada rede, já normalizado (nunca o link;
 * quem mostra monta o link com o domínio fixo), ou null na rede vazia.
 */
export type FanSocials = Record<SocialNetwork, string | null>;

/**
 * `ProfileChanges` do app: o corpo do `PUT /me/profile`, só com o que mudou.
 * Uma rede null ou vazia limpa a rede; `socials` traz só as redes que mudaram.
 */
export type ProfileChanges = {
  displayName?: string;
  username?: string;
  bio?: string | null;
  city?: string | null;
  gender?: Gender | null;
  privateAccount?: boolean;
  socials?: Partial<FanSocials>;
};

/**
 * `UsernameLockReason` do app: quem pôs o prazo do @ (seção 32, decisão 2).
 * `moderation` é o `resetFanUsername` da equipe; o prazo da troca feita pelo
 * próprio fã, e o perfil sem prazo, vão como null.
 */
export type UsernameLockReason = 'moderation';

/** `EditableProfile` do app (`PUT /me/profile`): o perfil editável depois da mudança. */
export type EditableProfile = {
  displayName: string | null;
  username: string | null;
  /** ISO; null sem prazo. */
  usernameChangeableAt: string | null;
  /** Quem pôs o prazo: `moderation` (a equipe) ou null (o fã, ou sem prazo). Seção 32. */
  usernameLockReason: UsernameLockReason | null;
  bio: string | null;
  city: string | null;
  gender: Gender | null;
  privateAccount: boolean;
  /** Sempre com as quatro chaves (null na rede vazia). */
  socials: FanSocials;
};

/**
 * `FanPublicProfile` do app (`GET /fans/:fanId`). Fechado (`restricted`, sem
 * o motivo: conta privada, suspensa ou que bloqueou quem pede): só a foto, o
 * nome e o @, com `bio` e `socials` null. Completo sem nenhuma rede: `socials`
 * null. Nunca o gênero, a cidade, a conta privada nem a suspensão. Desde as
 * exigências das lojas (seção 29, decisão 7), `blockedByMe`: quem pede
 * bloqueou o alvo (depende só de quem pede; nunca conta nada ao bloqueado).
 * Desde 23/12/2026 (seção 52), `streak`: os dias seguidos de check-in que valem
 * agora, 0 sem sequência; null no fechado e com o check-in desligado.
 */
export type FanPublicProfile = {
  uid: string;
  displayName: string | null;
  username: string | null;
  photoURL: string | null;
  restricted: boolean;
  bio: string | null;
  socials: FanSocials | null;
  streak: number | null;
  blockedByMe: boolean;
};

// --- Loja e resgate (bloco 10), espelho de src/domains/rewards/types.ts ---

/**
 * `RewardKind` do app: decide o ícone e a cor do quadro. O `discount`
 * (Desconto, seção 34, decisão 42) é só dos prêmios de fã-clube e chega só no
 * `prizes`; o app ganha o ícone dele e o de reserva na etapa 8 de 34.14.
 */
export type RewardKind = 'ticket' | 'videocall' | 'merch' | 'screen' | 'meet' | 'discount';

/** Os tipos da loja (o `rewards`): sem o `discount`, que quebraria a tela do app de antes. */
export type StoreRewardKind = Exclude<RewardKind, 'discount'>;

/** `RewardStatus` do app: `soldOut` na encerrada, sem vaga ou com o show fechado. */
export type RewardStatus = 'available' | 'soldOut';

/** `RewardStock` do app: o total oferecido e o que sobra (nunca negativo). */
export type RewardStock = { remaining: number; total: number };

/** `RewardEvent` do app: o show aberto da recompensa, montado na hora. */
export type RewardEvent = { name: string; startsAt: string };

/** `RedemptionStatus` do app: o `canceled` nunca chega ao fã (o pedido cancelado não tem uid). */
export type RedemptionStatus = 'requested' | 'approved' | 'delivered' | 'refused';

/** `RewardRedemption` do app: um pedido do fã nesta recompensa (25.2). */
export type RewardRedemption = {
  /** O mesmo valor do `code`: a chave da lista no app. */
  id: string;
  code: string;
  status: RedemptionStatus;
  /** ISO: o instante do status de agora. */
  statusAt: string;
  /** O que o pedido gastou. */
  points: number;
  /** O que a recusa devolveu de fato; 0 fora do recusado. */
  refundedPoints: number;
  /** As da recompensa de agora no pedido aberto; a cópia da hora do resgate no fechado. */
  instructions: string;
  /** Só no recusado: o texto da equipe, ou null. */
  refusalReason: string | null;
  /** ISO. */
  redeemedAt: string;
};

/** `Reward` do app (`GET /rewards`, 25.2). */
export type Reward = {
  id: string;
  kind: StoreRewardKind;
  title: string;
  subtitle: string;
  description: string | null;
  cost: number;
  imageUrl: string | null;
  featured: boolean;
  scarcity: boolean;
  stock: RewardStock | null;
  event: RewardEvent | null;
  status: RewardStatus;
  /** O limite de pedidos por fã, ou null sem limite (campo novo, opcional no app). */
  perFanLimit: number | null;
  /** O fã já tem o limite de pedidos que contam (só para mostrar; campo novo). */
  limitReached: boolean;
  /** Os pedidos do fã, do mais novo ao mais antigo. */
  redemptions: RewardRedemption[];
};

/**
 * Um prêmio de fã-clube do gestor (seção 34, decisão 51): o pedido que a
 * equipe deu pelo Recompensar e a recompensa "Só para prêmios" resumida. A
 * fileira "Seus prêmios" da loja e o detalhe em modo prêmio (etapa 8 de
 * 34.14) leem daqui.
 */
export type FanClubPrize = {
  /** O mesmo valor do `code`: a chave da lista. */
  id: string;
  /** O código de retirada ("UP-4KD9TM"), o de sempre dos pedidos. */
  code: string;
  /** Nasce `approved` ou `delivered`; o recusado é o prêmio cancelado pela equipe. */
  status: RedemptionStatus;
  /** ISO: o instante do status de agora. */
  statusAt: string;
  /** ISO: quando a equipe deu o prêmio. */
  grantedAt: string;
  /** O cupom do parceiro (até 60), ou null; nunca no recusado. */
  coupon: string | null;
  /** A mensagem da equipe ao gestor (até 140), ou null. */
  message: string | null;
  /** Só no recusado: o texto da equipe, ou null. */
  refusalReason: string | null;
  reward: {
    id: string;
    kind: RewardKind;
    title: string;
    imageUrl: string | null;
    /** As de agora no prêmio aberto; a cópia da hora do prêmio no fechado. */
    instructions: string;
  };
};

/**
 * `RewardsResponse` do app: a loja na ordem do painel, o endereço do
 * regulamento e, desde a seção 34, os prêmios de fã-clube do fã (do mais novo
 * ao mais antigo, até 20, sem a recompensa deles em `rewards`). O app de
 * antes ignora o `prizes`.
 */
export type RewardsResponse = {
  rulesUrl: string | null;
  rewards: Reward[];
  prizes: FanClubPrize[];
};

/** `RedeemResult` do app (`POST /rewards/:rewardId/redeem`): o pedido nasce `requested`. */
export type RedeemResult = {
  redemptionId: string;
  rewardId: string;
  code: string;
  balance: number;
  instructions: string;
  /** ISO. */
  redeemedAt: string;
  status: 'requested';
};

/**
 * `FanContact` do app (`GET` e `PUT /me/contact`, seção 35): o WhatsApp que o
 * fã guardou no último resgate ou trocou pelo `PUT` (e, com a seção 34, na
 * candidatura), em E.164 (`+5575991234567`), ou null. Só o próprio fã recebe;
 * a equipe vê pelo `getRedemptionContacts`.
 */
export type FanContact = { whatsapp: string | null };

// --- Fã-clube gerido pelo fã (seção 34, 34.3) ---------------------------------------
// O espelho no app é src/domains/fan-club/types.ts (etapa 6 de 34.14): mudou
// um, mude o outro. Nenhuma tela do app chama estas rotas antes das etapas 7 e 8.

/** O status da candidatura. */
export type FanClubApplicationStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn';

/** O motivo da recusa da candidatura pela equipe (o app mostra um texto fixo por código). */
export type FanClubRejectReason =
  'incomplete' | 'not_fit' | 'artist_limit' | 'image_rights' | 'rules' | 'other';

/** Uma decisão da equipe na candidatura, para as rodadas. */
export type FanClubApplicationHistoryItem = {
  round: number;
  decision: 'approved' | 'rejected';
  reason: FanClubRejectReason | null;
  /** ISO. */
  at: string;
};

/** A candidatura do fã, no `GET /me/fan-club`. */
export type FanClubApplicationView = {
  status: FanClubApplicationStatus;
  artistId: string;
  artistName: string;
  proposedName: string;
  /** De 1 a 3; 0 depois do encerramento a pedido. */
  round: number;
  /** ISO. */
  submittedAt: string | null;
  rejectReason: FanClubRejectReason | null;
  /** ISO, ou null. */
  canReapplyAt: string | null;
  /** O fã pode mandar a candidatura de novo agora (false para sempre com o encerramento pela equipe). */
  canApply: boolean;
  history: FanClubApplicationHistoryItem[];
};

/** Por que o fã-clube não aparece para os fãs ou o gestor não publica. */
export type FanClubUnavailableReason =
  'paused' | 'artist_off' | 'program_closed' | 'not_member' | 'closed';

/** O fã-clube do gestor, no `GET /me/fan-club`. */
export type MyFanClubClub = {
  id: string;
  name: string;
  artistId: string;
  artistName: string;
  status: 'active' | 'paused' | 'closed';
  postCount: number;
  pendingPosts: number;
  /** O artista aceita fotos de fãs (a caixa e o fã-clube aberto para o artista). */
  photosAllowed: boolean;
  /** O fim do Destaque (`AAAA-MM-DD`), só dentro do prazo. */
  featuredUntil: string | null;
  /** Oficializado pela equipe: o selo do fã-clube oficial (34.23). */
  official: boolean;
  /**
   * A publicação vai ao ar sem a revisão antes (34.25): só no oficial, com a
   * chave do admin. Sem o limite de 3 em análise.
   */
  directPosts: boolean;
  /** O último reconhecimento, sem a nota da equipe. */
  lastReward: { at: string | null; points: number | null; prize: boolean } | null;
  available: boolean;
  unavailableReason: FanClubUnavailableReason | null;
  /** O regulamento aceito numa versão velha: o publicar espera o novo aceite. */
  rulesOutdated: boolean;
};

/** `GET /me/fan-club` (e a resposta da candidatura e da desistência). */
export type MyFanClub = {
  /** O programa aberto (`FAN_CLUB_OPEN`): sem ele e sem candidatura, os Ajustes escondem a linha. */
  open: boolean;
  /** O regulamento; null até ele existir, e o app usa os Termos de Uso. */
  rulesUrl: string | null;
  /** A versão que a candidatura manda no `rulesVersion`. */
  rulesVersion: string;
  /** O texto do reconhecimento (`FAN_CLUB_PRIZE_NOTICE`), ou null desligado. */
  notice: string | null;
  application: FanClubApplicationView | null;
  club: MyFanClubClub | null;
};

/**
 * A taxa de engajamento de 30 dias do fã-clube (seção 37, 37.11): as reações
 * novas e os comentários dos fãs nos últimos 30 dias de São Paulo (hoje
 * incluído) e a taxa, a soma dos dois sobre os seguidores de agora, em
 * porcentagem com uma casa decimal. Sem seguidor, `rate30d` é null, e o app
 * diz "Sem seguidores ainda". O que o gestor faz no próprio fã-clube não
 * conta, e o oculto depois e a conta excluída não descontam.
 */
export type FanClubEngagement = {
  reactions30d: number;
  comments30d: number;
  rate30d: number | null;
};

/**
 * `GET /me/fan-club/numbers`: os números do fã-clube do gestor, só no "Meu
 * fã-clube" (etapa 3 de 34.14). Os seguidores pelo `count()` de quem segue
 * agora (o seguir é da etapa 4) e os do convite e da atribuição pela soma dos
 * 16 shards (decisão 24). Desde a Fase 2 (seção 37, 37.11), o `engagement`,
 * somado dos dias nos mesmos shards, sem leitura nova.
 */
export type FanClubNumbers = {
  followers: number;
  /** Quem segue agora e seguiu nos últimos 30 dias. */
  followers30d: number;
  /** Links do fã-clube registrados, por qualquer fã. */
  links: number;
  /**
   * Visitas pelo link do fã-clube: o marcador do convite que nasceu por ele,
   * uma vez por pessoa e convidante (20.1, decisão 3); a mesma pessoa conta de
   * novo pelo código de outro fã.
   */
  visits: number;
  /** Cadastros que chegaram pelo link do fã-clube. */
  signups: number;
  /** Entradas trazidas para a central oficial (decisão 23). */
  joins: number;
  /** A taxa de engajamento de 30 dias (seção 37, 37.11). */
  engagement?: FanClubEngagement;
};

/** Uma central do fã que aceita fã-clubes, no `GET /me/fan-club/artists`. */
export type FanClubArtist = {
  artistId: string;
  name: string;
  shortName: string | null;
  thumbUrl: string | null;
  photosAllowed: boolean;
};

/** `GET /me/fan-club/artists`. */
export type FanClubArtists = { items: FanClubArtist[] };

// --- As publicações do fã-clube (etapa 2 de 34.14) -----------------------------------

/** O status da publicação (34.4). */
export type FanClubPostStatus =
  'pending' | 'published' | 'rejected' | 'withdrawn' | 'hidden' | 'removed';

/** O motivo da recusa da publicação pela equipe (o app mostra um texto fixo por código). */
export type FanClubPostRejectReason = 'image_rights' | 'off_topic' | 'quality' | 'rules' | 'other';

/** Uma imagem da publicação: a URL com token e o tamanho lido no arquivo. */
export type FanClubPostImage = { url: string; width: number; height: number };

/**
 * A publicação como o gestor vê em "Minhas publicações" (`GET
 * /me/fan-club/posts`, e a resposta do `POST` e do `DELETE`). A foto e a
 * miniatura só vêm em análise e no ar: na recusada e na retirada os arquivos
 * saíram, e na oculta e na tirada do ar o token mudou.
 */
export type OwnFanClubPost = {
  id: string;
  clubId: string;
  artistId: string;
  kind: 'text' | 'photo';
  text: string;
  photo: FanClubPostImage | null;
  thumb: FanClubPostImage | null;
  status: FanClubPostStatus;
  rejectReason: FanClubPostRejectReason | null;
  /** ISO. */
  submittedAt: string;
  /** ISO, ou null antes de ir ao ar. */
  publishedAt: string | null;
  /** ISO da última decisão da equipe, ou null. */
  reviewedAt: string | null;
  /** As reações, o total e por emoji (seção 37, 37.3); só o servidor da Fase 2 manda. */
  reactionCount?: number;
  reactionCounts?: FanClubReactionCounts;
  /** Os comentários que aparecem (37.2). */
  commentCount?: number;
  /** As marcações do texto, resolvidas no envio (37.7). */
  mentions?: FanClubMention[];
};

/**
 * A vaga de envio da foto (`POST /me/fan-club/upload`): os dois caminhos que
 * o app sobe para o Storage (a foto e a miniatura) e o prazo, em ISO.
 */
export type FanClubUploadSlot = { photoPath: string; thumbPath: string; expiresAt: string };

/** O gestor, no fã-clube e nas publicações: as cópias do perfil dele. */
export type FanClubPerson = {
  uid: string;
  name: string | null;
  username: string | null;
  photoURL: string | null;
};

/** Uma publicação no ar (`GET /fan-clubs/:clubId/posts` e a Início, `GET /me/fan-club-feed`). */
export type FanClubPost = {
  id: string;
  clubId: string;
  clubName: string;
  /** O fã-clube oficializado pela equipe: o selo ao lado do nome (34.23). */
  clubOfficial: boolean;
  artistId: string;
  author: FanClubPerson;
  kind: 'text' | 'photo';
  text: string;
  photo: FanClubPostImage | null;
  thumb: FanClubPostImage | null;
  /** ISO. */
  publishedAt: string;
  /**
   * As reações, o total e por emoji (seção 37, 37.3, R8): a contagem é de
   * todos, e quem reagiu nunca aparece. Só o servidor da Fase 2 manda: o app
   * mostra a fileira só com o `reactionCount`.
   */
  reactionCount?: number;
  reactionCounts?: FanClubReactionCounts;
  /** Os comentários que aparecem: os de cima visíveis e as respostas visíveis deles (37.2). */
  commentCount?: number;
  /** A reação de quem pede, ou null. */
  myReaction?: FanClubReaction | null;
  /** As marcações do texto do gestor, resolvidas no envio (37.7). */
  mentions?: FanClubMention[];
};

/** O artista na página do fã-clube. */
export type FanClubPageArtist = {
  id: string;
  name: string;
  shortName: string | null;
  thumbUrl: string | null;
};

/**
 * A página pública (`GET /fan-clubs/:clubId`): o fã-clube ativo, de artista no
 * ar e com o fã-clube aberto, de gestor que quem pede não bloqueou. Nunca
 * prêmio nem pontos (decisão 48).
 */
export type FanClubPage = {
  id: string;
  name: string;
  artist: FanClubPageArtist;
  owner: FanClubPerson;
  /** O número exato, pelo `count()` de quem segue agora (decisão 28). */
  followerCount: number;
  postCount: number;
  /** O Destaque, com o prazo conferido. */
  featured: boolean;
  /** Oficializado pela equipe: o selo do fã-clube oficial (34.23). */
  official: boolean;
  isFollowing: boolean;
  isOwner: boolean;
  /** Quem pede é da central oficial do artista. */
  isMember: boolean;
};

/** Um fã-clube na lista do artista (`GET /artists/:artistId/fan-clubs`). */
export type FanClubCard = {
  id: string;
  name: string;
  owner: FanClubPerson;
  /** Os seguidores da cópia da noite (o app arredonda). */
  followers: number;
  featured: boolean;
  /** Oficializado pela equipe: o selo do fã-clube oficial (34.23). */
  official: boolean;
  postCount: number;
  isFollowing: boolean;
};

/** A denúncia de uma publicação (`POST /fan-club-posts/:postId/report`). */
export type ReportFanClubPostResult = { postId: string; status: 'reported' | 'already_reported' };

// --- Os seguidores (etapa 4 de 34.14) ------------------------------------------------

/**
 * Corpo de `PUT /me/fan-club-follows/:clubId` (seção 37, "Estado"): a versão
 * do aviso "o gestor vê que você é membro" que o fã viu no botão de seguir
 * (decisão 5 de 36.1), igual à do servidor. Opcional: o app de antes segue sem
 * corpo, e o vínculo fica sem a marca.
 */
export type FollowFanClubBody = { memberNoticeVersion?: string };

/**
 * Seguir (`PUT /me/fan-club-follows/:clubId`), no molde do `JoinCentralResult`
 * (a resposta leva também as recompensas da entrada, `ActionRewards`): o
 * `joined` diz se o seguir fez a entrada na central oficial agora (a
 * comemoração da entrada), e o `pointsAwarded`, os pontos dela. Já seguindo:
 * `joined: false` e 0, sem gravar.
 */
export type FollowFanClubResult = {
  clubId: string;
  following: true;
  joined: boolean;
  pointsAwarded: number;
};

/** Deixar de seguir (`DELETE /me/fan-club-follows/:clubId`): nunca recusa. */
export type UnfollowFanClubResult = { clubId: string; following: false };

/**
 * Um fã-clube seguido, em "Fã-clubes que sigo" (`GET /me/fan-club-follows`).
 * Disponível: o fã-clube ativo, de artista no ar e com o fã-clube aberto, de
 * gestor que o fã não bloqueou. Indisponível, o nome só quando ele ainda
 * existe e o gestor não está bloqueado (a lápide fica sem nome), e sem o
 * gestor: a linha mostra "Indisponível" e o Deixar de seguir.
 */
export type FollowedFanClub = {
  id: string;
  name: string | null;
  artistId: string;
  artistName: string;
  owner: FanClubPerson | null;
  /** ISO. */
  followedAt: string;
  available: boolean;
  /** Oficializado pela equipe, só no disponível (34.23). */
  official: boolean;
};

/** `GET /me/fan-club-follows`: até 50, do mais novo ao mais antigo (os indisponíveis contam nos 50). */
export type FollowedFanClubs = { items: FollowedFanClub[] };

// --- A Fase 2: reações e comentários (seção 37, 37.3) --------------------------------

/** As reações (R1), pela chave: coração, fogo, risada, espanto e aplauso. */
export type FanClubReaction = 'heart' | 'fire' | 'laugh' | 'wow' | 'clap';

/** As reações de uma publicação por emoji. */
export type FanClubReactionCounts = Record<FanClubReaction, number>;

/**
 * Uma marcação resolvida no texto (37.7): o @ como foi escrito, o tipo, o uid
 * do fã ou o id da central e as posições no texto, em unidades UTF-16. O app
 * confere o trecho antes de ligar o link.
 */
export type FanClubMention = {
  handle: string;
  kind: 'fan' | 'artist';
  id: string;
  start: number;
  end: number;
};

/**
 * A publicação no ar (`GET /fan-club-posts/:postId`): a tela da publicação,
 * com o que ela pede da página (seguir, ser o gestor e ser da central) e o
 * nome do artista.
 */
export type FanClubPostDetails = FanClubPost & {
  isOwner: boolean;
  isFollowing: boolean;
  isMember: boolean;
  artistName: string;
};

/**
 * Um comentário de publicação de fã-clube. O `isManager` é calculado na
 * leitura (o autor é o gestor de agora). O `hidden` sai só para o autor e para
 * o gestor, e o `review`, só para o autor (o ocultar e o pedido de revisão,
 * 37.6); o `hiddenReplyCount`, só para o gestor no próprio fã-clube.
 */
export type FanClubComment = {
  id: string;
  postId: string;
  clubId: string;
  author: FanClubPerson;
  isManager: boolean;
  text: string;
  mentions: FanClubMention[];
  /** Null no comentário de cima; na resposta, o id do comentário de cima. */
  replyToId: string | null;
  /** No comentário de cima: as respostas visíveis. */
  replyCount: number;
  hiddenReplyCount?: number;
  /** ISO. */
  createdAt: string;
  hidden: 'manager' | null;
  review: 'requested' | 'kept' | null;
};

/**
 * `GET /fan-club-posts/:postId/comments`: os comentários de cima, do mais novo,
 * ou, com o `?replyTo=`, as respostas de um deles, da mais antiga. O
 * `ownHidden` vem só na primeira página dos de cima, com os do próprio fã
 * ocultos pelo gestor (até 10, de cima e respostas; vazio sem nenhum), para
 * quem não é o gestor: ele vê os que ocultou na própria lista, com o
 * `hidden: 'manager'`.
 */
export type FanClubCommentPage = Page<FanClubComment> & { ownHidden?: FanClubComment[] };

/** Comentar (`POST /fan-club-posts/:postId/comments`): o comentário e as recompensas. */
export type AddFanClubCommentResult = FanClubComment & ActionRewards;

/**
 * Reagir e tirar a reação (`PUT` e `DELETE /fan-club-posts/:postId/reaction`):
 * a reação de agora e os contadores depois da gravação, com que o app acerta o
 * otimista.
 */
export type FanClubReactionResult = {
  postId: string;
  reaction: FanClubReaction | null;
  reactionCount: number;
  reactionCounts: FanClubReactionCounts;
} & ActionRewards;

/**
 * Uma sugestão do @ (`GET /fan-clubs/:clubId/mentions`, seção 37, 37.7): o
 * fã ou a central, com o @ (o da central é o id), o nome e a foto. O `role` é
 * o papel no fã-clube (o gestor ou o artista dele); o `inConversation`, que a
 * pessoa está na conversa da publicação (o gestor e o artista sempre estão).
 * Nada diz quem segue (R5).
 */
export type MentionSuggestion = {
  kind: 'fan' | 'artist';
  id: string;
  username: string;
  name: string | null;
  photoURL: string | null;
  role: 'manager' | 'artist' | null;
  inConversation: boolean;
};

/**
 * `GET /fan-clubs/:clubId/mentions`: até 8. Sem o `q`, a conversa (o gestor,
 * o artista e quem comentou na publicação do `postId`); com o `q`, a busca
 * pelo começo do @.
 */
export type MentionSuggestions = { items: MentionSuggestion[] };

// --- A moderação dos comentários (seção 37, 37.3 e 37.6; a etapa 3 de 37.13) ----------------

/**
 * A denúncia de um comentário de fã-clube (`POST
 * /fan-club-comments/:commentId/report`): de quem vê, uma por rodada do item.
 */
export type ReportFanClubCommentResult = {
  commentId: string;
  status: 'reported' | 'already_reported';
};

/**
 * O pedido de revisão do autor do comentário oculto pelo gestor (`POST
 * /fan-club-comments/:commentId/review`): um por ocultar do gestor.
 */
export type FanClubCommentReviewResult = {
  commentId: string;
  status: 'requested' | 'already_requested';
};

/**
 * O ocultar e o reexibir do gestor no próprio fã-clube (`PUT` e `DELETE
 * /me/fan-club/hidden-comments/:commentId`): `hidden: true` depois do ocultar
 * (também no já oculto por ele) e `hidden: false` depois do reexibir.
 */
export type FanClubCommentHiddenResult = { commentId: string; hidden: boolean };

// --- Suporte dos Ajustes (seção 38, 38.2) --------------------------------------------
// O espelho no app é src/domains/support/types.ts: mudou um, mude o outro.

/** O tipo da mensagem: Reportar problema, Sugerir funcionalidade e Feedback geral. */
export type SupportKind = 'problem' | 'idea' | 'feedback';

/** O aparelho de quem reporta o problema: o sistema e as versões, nada da pessoa. */
export type SupportDevice = {
  platform: 'android' | 'ios';
  osVersion: string | null;
  appVersion: string | null;
  updateId: string | null;
};

/**
 * Corpo de `POST /me/support`: o texto de 1 a 2.000 e, só no `problem`, o
 * aparelho (obrigatório nele; nos outros, ausente ou null).
 */
export type SupportMessageBody = {
  kind: SupportKind;
  text: string;
  device?: SupportDevice | null;
};

/** Resposta de `POST /me/support`: o id da mensagem gravada. */
export type SupportMessageResult = { id: string; status: 'sent' };

// --- Check-in diário com sequência (seção 40) ---------------------------------------
// O espelho no app é src/domains/checkin/types.ts: mudou um, mude o outro.

/**
 * O check-in do fã (`GET /me/checkin` e o `checkin` da resposta do POST).
 * Todas as chaves vão sempre. Com a chave desligada: `enabled` false, os
 * números em 0 e o ciclo vazio. O aparelho não calcula o dia de São Paulo, a
 * sequência nem os pontos: tudo vem daqui.
 */
export type CheckinState = {
  /** A chave do check-in (`config/points.checkin.enabled`). */
  enabled: boolean;
  /** O fã já fez o check-in de hoje. */
  checkedInToday: boolean;
  /** Os dias seguidos que valem agora: 0 sem sequência ou depois de um dia perdido. */
  streak: number;
  /** A melhor sequência de todas. */
  best: number;
  /** Os pontos de cada dia do ciclo (7 valores); vazio com a chave desligada. */
  cycle: number[];
  /**
   * O lugar de hoje no ciclo, de 1 ao tamanho dele: o do check-in feito hoje
   * ou o que o de hoje vai ocupar; 0 com a chave desligada.
   */
  cycleDay: number;
  /** Quanto vale o check-in de hoje pelo ciclo de agora; 0 com a chave desligada. */
  todayPoints: number;
  /** ISO da próxima meia-noite de São Paulo: quando o check-in de hoje termina. */
  resetsAt: string;
};

/**
 * Resposta de `POST /me/checkin`: o que o check-in rendeu, as recompensas da
 * ação e o estado depois dele. O segundo toque no mesmo dia responde 200 com
 * `pointsAwarded` 0 e o mesmo estado.
 */
export type CheckinResult = PointsAward & ActionRewards & { checkin: CheckinState };

// --- A cópia dos dados pelo próprio fã (seção 32, 32.20; UP-64) -----------------------
// O espelho no app é src/domains/my-data/types.ts: mudou um, mude o outro. O
// arquivo tem o formato do painel (`exportFanData`, 32.2 e 32.3): o começo e as
// partes longas em páginas.

/**
 * Resposta de `POST /me/data-export`: o começo contou no teto do dia e foi
 * auditado. `expiresAt` é o ISO até quando o começo e as páginas valem, com a
 * mesma chave de idempotência no `key` das leituras.
 */
export type DataExportStart = { status: 'started'; expiresAt: string };

/**
 * Resposta de `GET /me/data-export/:part`: uma página de até 500 itens de uma
 * parte longa, e o `after` da próxima (null na última).
 */
export type DataExportPage = { part: string; items: unknown[]; after: string | null };
