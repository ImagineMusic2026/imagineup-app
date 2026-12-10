import { initializeApp } from 'firebase-admin/app';
import { getAppCheck } from 'firebase-admin/app-check';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getFunctions } from 'firebase-admin/functions';
import { getStorage } from 'firebase-admin/storage';
import { onDocumentUpdated, onDocumentWritten } from 'firebase-functions/firestore';
import { onRequest } from 'firebase-functions/https';
import { onUserCreated, onUserDeleted } from 'firebase-functions/identity';
import * as logger from 'firebase-functions/logger';
import { setGlobalOptions } from 'firebase-functions/options';
import { onSchedule } from 'firebase-functions/scheduler';
import { onTaskDispatched } from 'firebase-functions/tasks';

import { onPanelCall } from './access-log';
import {
  addAchievement,
  changeAchievementStatus,
  editAchievement,
  reorderAchievementList,
} from './achievements';
import { addEvent, changeEventStatus, editEvent, removeEvent } from './agenda';
import {
  addArtist,
  bucketFiles,
  changeArtistStatus,
  checkHandle,
  editArtist,
  removeArtist,
  reorderArtistList,
  type ArtistDeps,
} from './artists';
import { APP_CHECK_MODE, createApiHandler, createRateLimiter } from './api';
import {
  FAN_COUNT_MAX_ATTEMPTS,
  FAN_COUNT_QUEUE,
  queueFanCountSync,
  runFanCountSync,
  type FanCountQueue,
} from './centrals';
import {
  decideFanClub as decideFanClubOfPanel,
  FAN_CLUB_COPY_BUDGET_MS,
  runFanClubCopyStep,
} from './fan-clubs';
import {
  deleteFanAccount as deleteAccountOfFan,
  exportFanData as exportDataOfFan,
  type FanDataDeps,
} from './fan-data';
import {
  clearFanPhoto as removeFanPhotoByStaff,
  clearFanProfileText as clearFanTextByStaff,
  FAN_PROFILE_MAX_ATTEMPTS,
  FAN_PROFILE_QUEUE,
  fanPhotoFiles,
  findFanByEmail as lookupFanByEmail,
  queueFanPhotoPurge,
  queueFanProfileSync as enqueueFanProfileSync,
  resetFanUsername as resetUsernameOfFan,
  runFanProfileSync,
  type FanPanelDeps,
  type FanProfileQueue,
} from './fan-profile';
import { handleUserCreated, type FindUser } from './handlers';
import { INVITE_KEY_SECRET } from './invites';
import {
  addMission,
  changeMissionStatus,
  changeSeasonGoal,
  editMission,
  reorderMissionList,
} from './missions';
import {
  hideFanComments as hideCommentsOfFan,
  moderate,
  resolveProfileReport as resolveReportOfFan,
  setFanSuspended as suspendFan,
} from './moderation';
import {
  changePointsConfig,
  changeSeason,
  createConfigSource,
  type ConfigPanelDeps,
  type ConfigSource,
} from './points';
import { adjustFanPoints as adjustPoints } from './points/adjust';
import { runStatsClose } from './points/close';
import { closeNow, endCurrent, readPanelRanking, runRankingTick, scheduleNext } from './ranking';
import {
  addPost,
  changePostStatus,
  editPost,
  POST_COUNTS_MAX_ATTEMPTS,
  POST_COUNTS_QUEUE,
  queuePostCountSync as enqueuePostCountSync,
  removePost,
  runPostCountSync,
  type ContentDeps,
  type PostCountsQueue,
} from './posts';
import {
  addReward,
  changeRedemptionStatus,
  changeRewardStatus,
  changeRewardStock,
  editReward,
  readRedemptionContacts,
  removeReward,
  reorderRewardList,
  type RewardsPanelDeps,
} from './rewards';
import {
  acceptInvite,
  cancelInvite,
  createInvite,
  emailConfig,
  EMAILJS_PRIVATE_KEY,
  getInvite,
  linkInvite,
  PANEL_ORIGINS,
  panelUrl,
  removeMember,
  resendInvite,
  sendInviteEmail,
  setMemberActive,
  updateMember,
  type StaffDeps,
} from './staff';
import { deleteUserData } from './store';
import { resolveSupportMessage as resolveMessageOfSupport } from './support';

// Mesma região do Firestore. Sem isso, o gatilho de Auth vai para os EUA. As
// funções abaixo leem esta opção quando são definidas: ela vem antes de todas.
//
// CPU fracionada (decisão do dono em 08/10/2026): a cota "Total CPU
// allocation, per project per region" do Cloud Run em southamerica-east1 é de
// 20 vCPU, e cada instância parada fica viva uns 15 min contando nela. Com 1
// vCPU por função, umas 20 funções acordadas enchiam a região, e as seguintes
// recebiam 429 ("Rate exceeded"). O `gcf_gen1` dá a CPU da 1ª geração pela
// memória: 1/6 de vCPU com 256 MiB e 1/3 com 512 MiB. Abaixo de 1 vCPU, o
// Cloud Run só aceita concorrência 1 (o firebase-tools 15.32 põe sozinho; fica
// escrita para não depender dele). Só a `api`, que atende os fãs, tem 1 vCPU e
// concorrência 80. Função nova herda o fracionado; cpu 1 só com o ok do dono,
// com o motivo e a função no FULL_CPU do `cpu.test.ts`, que confere a soma
// contra a cota. Com concorrência 1, o evento que chega com as 10 instâncias
// ocupadas recebe 429: gatilho de evento novo leva `retry: true`, que o traz
// de volta (o teste também confere).
setGlobalOptions({
  region: 'southamerica-east1',
  maxInstances: 10,
  cpu: 'gcf_gen1',
  concurrency: 1,
});

/**
 * Envios ao mesmo tempo de cada fila de cópia. Com a CPU fracionada, a função
 * da fila atende um pedido por instância, até 10 instâncias, e o padrão do
 * Cloud Tasks manda até 1.000 de uma vez: o que passa das instâncias pode
 * voltar 429, que gasta uma das 5 tentativas da tarefa. A janela de 10 s solta
 * as tarefas dela no mesmo segundo; 5 de cada vez (5/6 de vCPU) esvaziam
 * dezenas em poucos segundos e deixam a cota para o resto.
 */
const QUEUE_RATE_LIMITS = { maxConcurrentDispatches: 5 };

initializeApp();

/**
 * O perfil do fã nasce aqui, a cada conta nova (e-mail e senha, Apple, Google
 * ou criada pelo servidor). Nova tentativa no erro. O app espera users/{uid}
 * aparecer depois do cadastro: leva alguns segundos, e conta que nasce sem nome
 * espera mais um pouco por ele (NAME_WAIT_MS, em handlers.ts). Conta da equipe
 * do painel (staff/{uid}) fica sem perfil de fã.
 *
 * 512 MiB pela CPU, e não pela memória: com o `gcf_gen1`, dão 1/3 de vCPU em
 * vez de 1/6, ainda fracionada. A instância nova gasta cerca de 1 s de CPU só
 * para carregar o lib/index.js (medido com a CPU inteira); a 1/6 seriam uns
 * 6 s antes do primeiro trabalho, somados à espera do nome, e o cadastro do
 * app espera o perfil só 20 s (PROFILE_WAIT_MS). Com concorrência 1, cada
 * cadastro que chega com a instância ocupada abre outra fria; com picos de
 * cadastro, subir o `maxInstances` desta função.
 */
export const createUserProfile = onUserCreated({ retry: true, memory: '512MiB' }, async (event) => {
  const result = await handleUserCreated(getFirestore(), findUser, event.data);
  logger.info('Perfil do fã.', { uid: event.data.uid, ...result });
});

/**
 * Excluir a conta apaga o perfil, as subcoleções, libera o @, tira o acesso ao
 * painel e, desde o bloco 9, esvazia a pasta da foto no Storage, com a segunda
 * limpeza da pasta na fila 1 h depois (24.11).
 */
export const deleteUserProfile = onUserDeleted({ retry: true }, async (event) => {
  const uid = event.data.uid;
  await deleteUserData(getFirestore(), uid, { files: fanFiles() });
  await queueFanPhotoPurge(fanProfileQueue(), uid, { now: Date.now(), emulator: isEmulator() });
  logger.info('Dados do fã apagados.', { uid });
});

const isEmulator = () => process.env.FUNCTIONS_EMULATOR === 'true';

// Bucket padrão do projeto (imagine-up-app.firebasestorage.app; no emulador,
// demo-imagine-up-app.appspot.com), resolvido só quando alguém mexe em arquivo.
const fanFiles = () => fanPhotoFiles(() => getStorage().bucket());

let profileQueue: FanProfileQueue | null = null;
const fanProfileQueue = (): FanProfileQueue =>
  (profileQueue ??= getFunctions().taskQueue<{ uid: string }>(FAN_PROFILE_QUEUE));

const findUser: FindUser = async (uid) => {
  try {
    return await getAuth().getUser(uid);
  } catch (error) {
    if ((error as { code?: string }).code === 'auth/user-not-found') return null;
    throw error;
  }
};

// Equipe do painel: callables chamadas pelo painel web (getFunctions(app,
// 'southamerica-east1')). Quem é da equipe e o que pode ver moram em
// staff/{uid}, lido a cada chamada; nada vem de custom claims. Os logs levam
// ids, nunca o link do convite nem a chave do EmailJS.
//
// Toda callable do painel nasce pelo onPanelCall (access-log.ts), nunca pelo
// onCall puro: ele escreve a linha `acesso` do registro de acesso, com o IP e
// o uid de quem chamou (docs/arquitetura-api.md, 31.6), e passa as opções ao
// onCall sem mudança. O access-log.test.ts confere todas.

const staffDeps = (): StaffDeps => ({
  db: getFirestore(),
  auth: getAuth(),
  panelUrl: panelUrl(),
  // Só as funções com o secret no array `secrets` chegam a mandar e-mail.
  sendInviteEmail: (params) => sendInviteEmail(emailConfig(), params),
});

/** Admin convida alguém para a equipe: grava o convite e manda o e-mail pelo EmailJS. */
export const createStaffInvite = onPanelCall(
  { cors: PANEL_ORIGINS, secrets: [EMAILJS_PRIVATE_KEY] },
  async (request) => {
    const result = await createInvite(staffDeps(), request.auth, request.data);
    logger.info('Convite da equipe criado.', {
      actorUid: request.auth?.uid,
      inviteId: result.inviteId,
      emailStatus: result.emailStatus,
    });
    return result;
  },
);

/** Admin reenvia um convite pendente: link novo, o antigo para de valer. */
export const resendStaffInvite = onPanelCall(
  { cors: PANEL_ORIGINS, secrets: [EMAILJS_PRIVATE_KEY] },
  async (request) => {
    const result = await resendInvite(staffDeps(), request.auth, request.data);
    logger.info('Convite da equipe reenviado.', {
      actorUid: request.auth?.uid,
      inviteId: result.inviteId,
      emailStatus: result.emailStatus,
    });
    return result;
  },
);

/** Admin cancela um convite pendente. */
export const cancelStaffInvite = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await cancelInvite(staffDeps(), request.auth, request.data);
  logger.info('Convite da equipe cancelado.', { actorUid: request.auth?.uid });
  return result;
});

/** Página do convite (sem login): mostra o convite de quem tem o link. */
export const getStaffInvite = onPanelCall({ cors: PANEL_ORIGINS }, (request) =>
  getInvite(staffDeps(), request.data),
);

/** Página do convite (sem login): cria a conta nova e dá o acesso ao painel. */
export const acceptStaffInvite = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await acceptInvite(staffDeps(), request.data);
  logger.info('Convite da equipe aceito.', { uid: result.uid, accountCreatedByInvite: true });
  return result;
});

/** Página do convite (logado): liga o acesso ao painel numa conta que já existe. */
export const linkStaffInvite = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await linkInvite(staffDeps(), request.auth, request.data);
  logger.info('Convite da equipe aceito.', { uid: result.uid, accountCreatedByInvite: false });
  return result;
});

/** Admin muda papel e seções de alguém da equipe. */
export const updateStaffMember = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await updateMember(staffDeps(), request.auth, request.data);
  logger.info('Acesso da equipe alterado.', { actorUid: request.auth?.uid });
  return result;
});

/** Admin desativa ou reativa alguém da equipe (a conta do Auth continua). */
export const setStaffMemberActive = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await setMemberActive(staffDeps(), request.auth, request.data);
  logger.info('Acesso da equipe ligado ou desligado.', { actorUid: request.auth?.uid });
  return result;
});

/** Admin tira alguém da equipe; a conta sai junto só se nasceu no convite e não é de fã. */
export const removeStaffMember = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await removeMember(staffDeps(), request.auth, request.data);
  logger.info('Membro removido da equipe.', { actorUid: request.auth?.uid });
  return result;
});

// Artistas e centrais: callables do painel, para admin e editor com a seção
// artists (leitor só usa o checkArtistHandle). Tudo que o painel muda passa
// por aqui, com auditoria em staffAudit; as fotos sobem do navegador direto
// para o Storage (storage.rules), e a função confere o arquivo antes de gravar.

const artistDeps = (): ArtistDeps => ({
  db: getFirestore(),
  // Bucket padrão do projeto (imagine-up-app.firebasestorage.app; no emulador,
  // demo-imagine-up-app.appspot.com), vindo do FIREBASE_CONFIG.
  files: bucketFiles(() => getStorage().bucket()),
});

/** Formulário da central: o @ está livre? (formato, reservados, fãs e outras centrais). */
export const checkArtistHandle = onPanelCall({ cors: PANEL_ORIGINS }, (request) =>
  checkHandle(artistDeps(), request.auth, request.data),
);

/** Cria a central como rascunho e reserva o @ no mesmo espaço dos @ dos fãs. */
export const createArtist = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await addArtist(artistDeps(), request.auth, request.data);
  logger.info('Central criada.', { actorUid: request.auth?.uid, artistId: result.artistId });
  return result;
});

/** Edita a central: textos, gestor, contato, selo, autorização e fotos já enviadas. */
export const updateArtist = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await editArtist(artistDeps(), request.auth, request.data);
  logger.info('Central alterada.', { actorUid: request.auth?.uid });
  return result;
});

/** Publica ou tira do ar. Publicar exige foto e autorização de uso de imagem. */
export const setArtistStatus = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await changeArtistStatus(artistDeps(), request.auth, request.data);
  logger.info('Status da central alterado.', { actorUid: request.auth?.uid });
  return result;
});

/** Nova ordem das centrais (os 4 primeiros publicados são os destaques). */
export const reorderArtists = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await reorderArtistList(artistDeps(), request.auth, request.data);
  logger.info('Ordem das centrais alterada.', { actorUid: request.auth?.uid });
  return result;
});

/** Admin apaga uma central sem fãs, em qualquer status, com as fotos e a reserva do @. */
export const deleteArtist = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await removeArtist(artistDeps(), request.auth, request.data);
  logger.info('Central apagada.', { actorUid: request.auth?.uid });
  return result;
});

// Mural e agenda (bloco 6, docs/arquitetura-api.md, 21.9): a equipe publica
// posts e shows pelo painel, com a seção artists (o conteúdo é da central;
// provisório até a UP-9), e age nos comentários denunciados com a seção
// moderation. Mesmo molde das de artistas: auditoria em staffAudit, a mídia
// sobe do navegador para o Storage e a função confere o arquivo. As telas são
// do bloco 11 (imagineup-admin); o contrato está em 21.9.

const contentDeps = (): ContentDeps => ({
  db: getFirestore(),
  files: bucketFiles(() => getStorage().bucket()),
});

/** Cria o post como rascunho (texto, foto, vídeo ou show) numa central. */
export const createPost = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await addPost(contentDeps(), request.auth, request.data);
  logger.info('Post criado.', { actorUid: request.auth?.uid, postId: result.postId });
  return result;
});

/** Edita o texto, o show ou a mídia já enviada de um post. */
export const updatePost = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await editPost(contentDeps(), request.auth, request.data);
  logger.info('Post alterado.', { actorUid: request.auth?.uid });
  return result;
});

/** Publica ou tira do ar um post. Publicar exige a mídia e, no post de show, o show no ar. */
export const setPostStatus = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await changePostStatus(contentDeps(), request.auth, request.data);
  logger.info('Status do post alterado.', { actorUid: request.auth?.uid });
  return result;
});

/** Apaga o post que nunca foi ao ar (o rascunho criado por engano), com a mídia. */
export const deletePost = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await removePost(contentDeps(), request.auth, request.data);
  logger.info('Post apagado.', { actorUid: request.auth?.uid });
  return result;
});

/** Cadastra um show como rascunho, com a data local e o fuso do lugar. */
export const createEvent = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await addEvent(contentDeps(), request.auth, request.data);
  logger.info('Show criado.', { actorUid: request.auth?.uid, eventId: result.eventId });
  return result;
});

/** Edita um show: textos, centrais, data, fuso, destaque e foto já enviada. */
export const updateEvent = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await editEvent(contentDeps(), request.auth, request.data);
  logger.info('Show alterado.', { actorUid: request.auth?.uid });
  return result;
});

/** Publica ou tira do ar um show. */
export const setEventStatus = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await changeEventStatus(contentDeps(), request.auth, request.data);
  logger.info('Status do show alterado.', { actorUid: request.auth?.uid });
  return result;
});

/** Apaga o show que nunca foi ao ar e para o qual nenhum post aponta. */
export const deleteEvent = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await removeEvent(contentDeps(), request.auth, request.data);
  logger.info('Show apagado.', { actorUid: request.auth?.uid });
  return result;
});

/** Oculta, mantém ou reexibe um comentário (seção Moderação, provisória até a UP-48). */
export const moderateComment = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await moderate({ db: getFirestore() }, request.auth, request.data);
  logger.info('Comentário moderado.', { actorUid: request.auth?.uid, status: result.status });
  return result;
});

// Régua, temporada, missões e conquistas (bloco 7, docs/arquitetura-api.md,
// 22.8): a equipe edita pelo painel os documentos versionados de config/, com
// a seção missions (régua, missões, meta da temporada e conquistas) ou
// ranking (temporada). Mesmo molde das de conteúdo: o acesso lido de
// staff/{uid} a cada chamada, a versão conferida (`config-changed`) e a
// auditoria em staffAudit. A mudança vale na API em até 60 s (o cache da
// configuração). As telas são do bloco 11 (imagineup-admin).

const gameDeps = (): ConfigPanelDeps => ({ db: getFirestore() });

/**
 * Valores, limites, tetos do dia e níveis (a régua) e, desde a seção 40, a
 * chave e o ciclo do check-in diário: é por aqui que o check-in liga e desliga.
 */
export const updatePointsConfig = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await changePointsConfig(gameDeps(), request.auth, request.data);
  logger.info('Régua alterada.', { actorUid: request.auth?.uid, version: result.version });
  return result;
});

/**
 * A temporada atual: o id não muda depois que ela começa, e a começada não
 * sai nem muda de início (bloco 8: sai pela virada, no fim ou pelo endSeason).
 */
export const updateSeason = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await changeSeason(gameDeps(), request.auth, request.data);
  logger.info('Temporada alterada.', { actorUid: request.auth?.uid, version: result.version });
  return result;
});

// Ranking e temporadas (bloco 8, docs/arquitetura-api.md, 23.10), com a
// seção ranking: a próxima temporada, o encerramento antes da hora e a virada
// na hora, quando a função agendada não roda. As telas são do bloco 11.

/** Cadastra (ou tira, com null) a próxima temporada, que a virada promove. */
export const scheduleNextSeason = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await scheduleNext(gameDeps(), request.auth, request.data);
  logger.info('Próxima temporada alterada.', {
    actorUid: request.auth?.uid,
    version: result.version,
  });
  return result;
});

/** Encerra agora a temporada em andamento; a virada fecha na rodada seguinte. */
export const endSeason = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await endCurrent(gameDeps(), request.auth, request.data);
  logger.info('Temporada encerrada antes da hora.', {
    actorUid: request.auth?.uid,
    version: result.version,
  });
  return result;
});

/**
 * Roda na hora a virada que já venceu (a saída da equipe se a função agendada
 * parar). Com a CPU fracionada, cada chamada fecha menos páginas no orçamento
 * de 90 s (CLOSE_NOW_BUDGET_MS), e o painel chama de novo enquanto vier
 * `running`; os 30 s até os 120 s cobrem a última página.
 */
export const closeSeasonNow = onPanelCall(
  { cors: PANEL_ORIGINS, timeoutSeconds: 120 },
  async (request) => {
    const result = await closeNow(gameDeps(), request.auth, request.data);
    logger.info('Virada pedida pelo painel.', {
      actorUid: request.auth?.uid,
      status: result.status,
      pages: result.pages,
    });
    return result;
  },
);

/**
 * A virada de temporada e o retrato semanal do ranking (bloco 8, 23.6): a
 * cada 10 min, fecha a temporada cujo fim (mais a folga) passou e, com tempo
 * sobrando, tira o retrato da semana. Os dois andam em páginas com o
 * andamento em rankingJobs, então a rodada seguinte continua de onde esta
 * parou. Sem nova tentativa: uma falha espera a próxima rodada. O emulador
 * não roda função agendada: os testes e o seed chamam o handler.
 *
 * CPU fracionada, sem cpu 1: os 512 MiB dão 1/3 de vCPU. Rodando a cada 10
 * min, com a instância parada viva uns 15 min, ela nunca dorme, e 1 vCPU
 * prenderia 1 dos 20 da cota o tempo todo. O trabalho anda em páginas, com o
 * orçamento de 7 min e o cursor em rankingJobs: CPU menor só quer dizer mais
 * rodadas para fechar a temporada.
 */
export const rankingTick = onSchedule(
  {
    schedule: 'every 10 minutes',
    timeZone: 'America/Sao_Paulo',
    timeoutSeconds: 540,
    memory: '512MiB',
    retryCount: 0,
  },
  async () => {
    await runRankingTick({ db: getFirestore(), now: Date.now, budgetMs: 7 * 60_000 });
  },
);

/**
 * O fechamento do dia (bloco 11, docs/arquitetura-api.md, 26.3), às 00:20 de
 * São Paulo: soma os shards de cada dia passado num statsDaily/{dia} fechado
 * (até 31 por rodada, só depois da folga de 10 min da meia-noite), com o
 * retrato da noite no dia de ontem e a rede de segurança do fanCount. Sem
 * statsMeta/close (a carga dos cadastros não rodou), registra um erro e não
 * fecha nada. Separada do rankingTick: falha isolada e prazo próprio. O
 * emulador não roda função agendada: o seed e os testes chamam o
 * runStatsClose.
 *
 * CPU fracionada (1/6 de vCPU): o peso fica no Firestore (os `count()` e a
 * soma do centralPoints rodam no servidor, e cada dia lê só os shards dele),
 * e cada dia fecha na própria transação, com `create`. O que não couber nos
 * 300 s fecha na nova tentativa ou na noite seguinte, sem refazer nada.
 *
 * Desde o fã-clube (seção 34, decisão 37), a cópia da noite dos fã-clubes é
 * um passo próprio, depois do fechamento: num `finally`, porque o
 * `runStatsClose` lança quando um dia falha, e fora dele, que volta antes sem
 * dia a fechar. O passo nunca lança (o `try/catch` do `runFanClubCopyStep`) e
 * para de começar fã-clubes perto dos 270 s do handler; o que sobrar fica
 * para a noite seguinte. Na nova tentativa, a cópia roda de novo sem mal: o
 * mês fechado não fecha outra vez.
 */
export const closeStatsDays = onSchedule(
  {
    schedule: '20 0 * * *',
    timeZone: 'America/Sao_Paulo',
    timeoutSeconds: 300,
    retryCount: 3,
  },
  async () => {
    const start = Date.now();
    try {
      await runStatsClose(getFirestore(), { now: start });
    } finally {
      await runFanClubCopyStep(getFirestore(), {
        now: Date.now(),
        deadline: start + FAN_CLUB_COPY_BUDGET_MS,
      });
    }
  },
);

/** Cria uma missão como rascunho no catálogo, com o id gerado pelo servidor. */
export const createMission = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await addMission(gameDeps(), request.auth, request.data);
  logger.info('Missão criada.', { actorUid: request.auth?.uid, missionId: result.missionId });
  return result;
});

/** Edita uma missão (depois do início, só título, recompensa, destaque e fim). */
export const updateMission = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await editMission(gameDeps(), request.auth, request.data);
  logger.info('Missão alterada.', { actorUid: request.auth?.uid, version: result.version });
  return result;
});

/** Publica, arquiva ou traz de volta do arquivo uma missão. */
export const setMissionStatus = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await changeMissionStatus(gameDeps(), request.auth, request.data);
  logger.info('Status da missão alterado.', { actorUid: request.auth?.uid });
  return result;
});

/** Nova ordem das missões (a da 1g e da aba Missões da 1d). */
export const reorderMissions = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await reorderMissionList(gameDeps(), request.auth, request.data);
  logger.info('Ordem das missões alterada.', { actorUid: request.auth?.uid });
  return result;
});

/** A meta da temporada (missões concluídas ou pontos da temporada), ou null para tirar. */
export const updateSeasonGoal = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await changeSeasonGoal(gameDeps(), request.auth, request.data);
  logger.info('Meta da temporada alterada.', { actorUid: request.auth?.uid });
  return result;
});

/**
 * Cria uma conquista como rascunho (regra de nível, de primeira vez, de
 * ranking ou, desde a seção 40, de sequência de check-in).
 */
export const createAchievement = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await addAchievement(gameDeps(), request.auth, request.data);
  logger.info('Conquista criada.', {
    actorUid: request.auth?.uid,
    achievementId: result.achievementId,
  });
  return result;
});

/** Edita uma conquista (a regra não muda depois de publicada). */
export const updateAchievement = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await editAchievement(gameDeps(), request.auth, request.data);
  logger.info('Conquista alterada.', { actorUid: request.auth?.uid });
  return result;
});

/** Publica ou arquiva uma conquista. */
export const setAchievementStatus = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await changeAchievementStatus(gameDeps(), request.auth, request.data);
  logger.info('Status da conquista alterado.', { actorUid: request.auth?.uid });
  return result;
});

/** Nova ordem das conquistas. */
export const reorderAchievements = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await reorderAchievementList(gameDeps(), request.auth, request.data);
  logger.info('Ordem das conquistas alterada.', { actorUid: request.auth?.uid });
  return result;
});

// Loja e resgate (bloco 10, docs/arquitetura-api.md, 25.8), com a seção
// rewards: a equipe cadastra as recompensas (com a foto, que sobe do
// navegador para rewards/{rewardId}/ e a função confere), cuida do estoque e
// da ordem e acompanha os pedidos (aprovar, marcar entregue, recusar com
// motivo, que devolve os pontos e, por padrão, a vaga). O e-mail de quem
// resgatou só sai pelo getRedemptionContacts, dos pedidos abertos. Mesmo molde
// das de conteúdo: o acesso lido de staff/{uid} a cada chamada e de novo na
// transação, e a auditoria em staffAudit. As telas são do bloco 11.

let rewardsConfig: ConfigSource | null = null;

const rewardsDeps = (): RewardsPanelDeps => ({
  db: getFirestore(),
  files: bucketFiles(() => getStorage().bucket()),
  auth: getAuth(),
  config: (rewardsConfig ??= createConfigSource(getFirestore())),
});

/** Cria a recompensa como rascunho, no fim da ordem (o id pode vir do painel). */
export const createReward = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await addReward(rewardsDeps(), request.auth, request.data);
  logger.info('Recompensa criada.', { actorUid: request.auth?.uid, rewardId: result.rewardId });
  return result;
});

/** Edita os textos, o custo, o limite, o show, o destaque e a foto já enviada. */
export const updateReward = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await editReward(rewardsDeps(), request.auth, request.data);
  logger.info('Recompensa alterada.', { actorUid: request.auth?.uid });
  return result;
});

/** Publica (ou reabre, no fim da ordem) ou encerra uma recompensa. */
export const setRewardStatus = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await changeRewardStatus(rewardsDeps(), request.auth, request.data);
  logger.info('Status da recompensa alterado.', { actorUid: request.auth?.uid });
  return result;
});

/** Muda o total oferecido, nunca abaixo do já resgatado. */
export const setRewardStock = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await changeRewardStock(rewardsDeps(), request.auth, request.data);
  logger.info('Estoque da recompensa alterado.', { actorUid: request.auth?.uid });
  return result;
});

/** Nova ordem dos rascunhos e das recompensas no ar (a da loja). */
export const reorderRewards = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await reorderRewardList(rewardsDeps(), request.auth, request.data);
  logger.info('Ordem das recompensas alterada.', { actorUid: request.auth?.uid });
  return result;
});

/** Apaga o rascunho que nunca foi ao ar e não tem pedido, com a foto. */
export const deleteReward = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await removeReward(rewardsDeps(), request.auth, request.data);
  logger.info('Recompensa apagada.', { actorUid: request.auth?.uid });
  return result;
});

/** Aprova, marca entregue ou recusa um pedido (a recusa devolve os pontos). */
export const setRedemptionStatus = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await changeRedemptionStatus(rewardsDeps(), request.auth, request.data);
  logger.info('Status do pedido alterado.', {
    actorUid: request.auth?.uid,
    status: result.status,
  });
  return result;
});

/** O nome, o @ e o e-mail de quem fez os pedidos abertos, para a entrega. */
export const getRedemptionContacts = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await readRedemptionContacts(rewardsDeps(), request.auth, request.data);
  logger.info('Contatos de pedidos consultados.', {
    actorUid: request.auth?.uid,
    count: result.contacts.length,
  });
  return result;
});

// Telas do painel (bloco 11, docs/arquitetura-api.md, 26.4): o ajuste de
// pontos e a busca por e-mail da seção Fãs, o ranking ao vivo da seção
// Ranking e as ferramentas da Moderação sobre a conta de um fã (trocar o @,
// tirar a foto, apagar a bio e as redes desde o perfil novo, 28.6, suspender
// e ocultar os comentários). Mesmo molde das outras:
// o acesso lido de staff/{uid} a cada chamada e de novo na transação, a
// auditoria em staffAudit com o uid do fã e nunca o e-mail, e a recusa da
// própria conta de fã de quem chama (`self`). Os logs levam ids, nunca o
// e-mail buscado nem o motivo escrito pela equipe.

let fansConfig: ConfigSource | null = null;

const fanPanelDeps = (): FanPanelDeps => ({ db: getFirestore(), auth: getAuth() });

/**
 * Ajusta o saldo, o XP, os pontos da temporada ou os de uma central de um fã,
 * com o motivo (no extrato e na auditoria), o teto do papel e o orçamento do
 * dia do editor. 30 s: dentro da folga da virada (23.6).
 */
export const adjustFanPoints = onPanelCall(
  { cors: PANEL_ORIGINS, timeoutSeconds: 30 },
  async (request) => {
    const result = await adjustPoints(
      { db: getFirestore(), config: (fansConfig ??= createConfigSource(getFirestore())) },
      request.auth,
      request.data,
    );
    logger.info('Pontos de um fã ajustados.', {
      actorUid: request.auth?.uid,
      status: result.status,
    });
    return result;
  },
);

/** Acha o uid do fã pelo e-mail (só quem edita Fãs, até 50 por dia, auditado sem o e-mail). */
export const findFanByEmail = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await lookupFanByEmail(fanPanelDeps(), request.auth, request.data);
  logger.info('Fã buscado por e-mail.', {
    actorUid: request.auth?.uid,
    found: result.uid !== null,
  });
  return result;
});

/** O ranking ao vivo (geral ou de uma central em qualquer status), para a seção Ranking. */
export const getPanelRanking = onPanelCall({ cors: PANEL_ORIGINS }, (request) =>
  readPanelRanking(gameDeps(), request.auth, request.data),
);

/** Troca o @ de um fã por um automático novo; o antigo fica livre na hora. */
export const resetFanUsername = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await resetUsernameOfFan(fanPanelDeps(), request.auth, request.data);
  logger.info('@ de um fã trocado pela equipe.', { actorUid: request.auth?.uid });
  return result;
});

/** Tira a foto do perfil de um fã (o arquivo sai pelo gatilho do perfil). */
export const clearFanPhoto = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await removeFanPhotoByStaff(fanPanelDeps(), request.auth, request.data);
  logger.info('Foto de um fã removida pela equipe.', { actorUid: request.auth?.uid });
  return result;
});

/**
 * Apaga a bio, as redes ou as duas do perfil de um fã (28.6). A auditoria
 * guarda os campos que saíram, nunca o texto.
 */
export const clearFanProfileText = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await clearFanTextByStaff(fanPanelDeps(), request.auth, request.data);
  logger.info('Bio e redes de um fã apagadas pela equipe.', { actorUid: request.auth?.uid });
  return result;
});

/**
 * Fecha a denúncia de perfil de um fã (29.6): "Manter" (`kept`) ou "Resolver"
 * (`actioned`), com a rodada que o card mostrou. O item mora na
 * `profileReportQueue`, separada da fila de comentários; a auditoria leva a
 * resolução, a contagem e a rodada, nunca o texto do perfil.
 */
export const resolveProfileReport = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await resolveReportOfFan({ db: getFirestore() }, request.auth, request.data);
  logger.info('Denúncia de perfil resolvida pela equipe.', { actorUid: request.auth?.uid });
  return result;
});

/**
 * As decisões da seção Fã-clubes (seção 34, 34.3), numa callable só (decisão
 * 6): aprovar ou recusar a candidatura; pausar, reativar, encerrar (só
 * admin), destacar, tirar o destaque e recompensar o fã-clube (os pontos só
 * no saldo, com a seção Fãs, e o prêmio, que vira pedido da loja, com a seção
 * Recompensas); aprovar, recusar, ocultar e reexibir a publicação; manter ou
 * ocultar a denunciada; e, desde a Fase 2 (seção 37, 37.6), manter, ocultar e
 * reexibir um comentário de fã-clube (o assunto `comment`, com a fila dos
 * comentários), com o estado que a tela mostrou e a auditoria na mesma
 * transação. Depois dela, os arquivos da publicação recusada saem e os tokens
 * da ocultada mudam, no Storage. 256 MiB (1/6 de vCPU), o padrão:
 * a sobra da cota cai de uns 0,51 para uns 0,34 vCPU (decisão 55). O log leva
 * só quem chamou, o assunto e o status que ficou: nunca o texto do fã (a
 * decisão exata vai na auditoria, na mesma transação).
 */
export const decideFanClub = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await decideFanClubOfPanel(
    {
      db: getFirestore(),
      files: fanFiles(),
      config: (fansConfig ??= createConfigSource(getFirestore())),
    },
    request.auth,
    request.data,
  );
  logger.info('Decisão da equipe num fã-clube.', {
    actorUid: request.auth?.uid,
    subject: result.subject,
    status: result.status,
  });
  return result;
});

/**
 * Marca como resolvida, ou reabre, uma mensagem do Suporte dos Ajustes (seção
 * 38, 38.3), com a seção `support` e edição: a 70ª função.
 */
export const resolveSupportMessage = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await resolveMessageOfSupport({ db: getFirestore() }, request.auth, request.data);
  logger.info('Mensagem do Suporte alterada pela equipe.', {
    actorUid: request.auth?.uid,
    status: result.status,
  });
  return result;
});

/** Suspende (ou tira a suspensão de) um fã: as rotas do app que gravam passam a recusar. */
export const setFanSuspended = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await suspendFan({ db: getFirestore() }, request.auth, request.data);
  logger.info('Suspensão de um fã alterada.', {
    actorUid: request.auth?.uid,
    suspended: result.suspended,
  });
  return result;
});

/**
 * Oculta até 24 comentários visíveis de um fã por chamada
 * (HIDE_FAN_COMMENTS_PAGE; o painel chama de novo enquanto vier `more`), com
 * uma auditoria por chamada: primeiro os do Mural e, desde a Fase 2 do
 * fã-clube (seção 37, 37.6), depois os dos fã-clubes (também os ocultos pelo
 * gestor). O painel espera até 130 s.
 */
export const hideFanComments = onPanelCall(
  { cors: PANEL_ORIGINS, timeoutSeconds: 120 },
  async (request) => {
    const result = await hideCommentsOfFan({ db: getFirestore() }, request.auth, request.data);
    logger.info('Comentários de um fã ocultados.', { actorUid: request.auth?.uid, ...result });
    return result;
  },
);

// Os pedidos de dados de um fã pela LGPD (seção 32): exportar e excluir, só
// para admin, sem seção, com o e-mail da conta digitado e o login de até 10
// minutos. 256 MiB (1/6 de vCPU) e o prazo padrão: a exportação vem em
// partes, e nenhuma resposta chega perto do teto da callable. Os logs levam
// só o uid de quem chamou: nunca o e-mail, o uid do fã nem o conteúdo.

const fanDataDeps = (): FanDataDeps => ({ db: getFirestore(), auth: getAuth() });

/**
 * Exporta os dados de um fã (32.2): a primeira chamada, auditada e com o teto
 * de 20 por dia, traz o começo do arquivo; as páginas trazem as partes
 * longas, de 500 em 500. O painel junta e baixa o arquivo.
 */
export const exportFanData = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await exportDataOfFan(fanDataDeps(), request.auth, request.data);
  logger.info('part' in result ? 'Página dos dados de um fã lida.' : 'Dados de um fã exportados.', {
    actorUid: request.auth?.uid,
  });
  return result;
});

/**
 * Exclui a conta de um fã (32.2): a auditoria e o teto de 5 por dia antes do
 * `deleteUser`; o gatilho `deleteUserProfile` apaga os dados em seguida.
 */
export const deleteFanAccount = onPanelCall({ cors: PANEL_ORIGINS }, async (request) => {
  const result = await deleteAccountOfFan(fanDataDeps(), request.auth, request.data);
  logger.info('Conta de um fã excluída pela equipe.', {
    actorUid: request.auth?.uid,
    status: result.status,
  });
  return result;
});

// API HTTP do app (docs/arquitetura-api.md): carteira, progresso e extrato no
// bloco 1, centrais no bloco 4, convite no bloco 5, mural e agenda no bloco 6,
// missões e conquistas no bloco 7, ranking e temporada no bloco 8, o perfil
// editável no bloco 9 (e, na seção 28, a edição inteira e o perfil público)
// e a loja no bloco 10; os blocos seguintes acrescentam
// as rotas deles em src/api. Quem protege é o ID token do Firebase
// em toda rota, por isso o invoker público. Sem CORS: o app nativo não faz
// preflight, e o painel usa as callables. A visita ao link de convite conta
// no app, de conta logada, por esta mesma função (20.1, decisão 3).

let apiHandler: ReturnType<typeof createApiHandler> | null = null;

/**
 * Carteira, progresso e extrato (bloco 1), as centrais (bloco 4: lista,
 * página, "Suas centrais", seguir, entrar e sair), o convite (bloco 5: o
 * código do fã, o claim, a visita e os links) e o mural e a agenda (bloco 6:
 * posts, comentários, curtidas, shows, "Eu vou", denúncias e bloqueios), as
 * missões e conquistas (bloco 7: a 1g, a missão do dia e as conquistas da
 * 1e), o ranking (bloco 8: a temporada, o ranking geral e das centrais e a
 * posição do fã) e o perfil editável (bloco 9: o @ escolhido pelo fã e a foto
 * do perfil, conferida no Storage) e a loja (bloco 10: as recompensas e o
 * resgate, com o débito, o estoque e o pedido numa transação só); os pontos,
 * as missões, os níveis, as posições e os resgates são sempre calculados no
 * servidor. O segredo do HMAC da chave da pessoa (INVITE_KEY_SECRET) só
 * chega a esta função, lido a cada pedido. Desde a proteção contra abuso
 * (27.3 e 27.5), cada instância limita o ritmo de cada fã, e o App Check
 * confere o token do aparelho em `monitor`: registra no log o pedido sem token
 * e deixa seguir (APP_CHECK_MODE, 42.11).
 *
 * A única com 1 vCPU e concorrência 80 (o resto é fracionado, no
 * setGlobalOptions): ela atende os fãs, e uma instância serve 80 pedidos de
 * uma vez. Com a CPU fracionada seria uma instância por pedido, 10 pedidos ao
 * mesmo tempo no máximo. O `minInstances: 1`, se um dia entrar, prende 1 dos
 * 20 vCPU da cota o tempo todo.
 */
export const api = onRequest(
  {
    invoker: 'public',
    cors: false,
    timeoutSeconds: 30,
    memory: '512MiB',
    cpu: 1,
    concurrency: 80,
    // 8 instâncias (até 640 pedidos ao mesmo tempo), e não as 10 do padrão:
    // com 10 instâncias de 1 vCPU e uma de cada outra função, a soma passaria
    // da cota de 20 vCPU da região (decisão do dono em 08/10/2026).
    maxInstances: 8,
    secrets: [INVITE_KEY_SECRET],
  },
  (req, res) => {
    apiHandler ??= createApiHandler({
      db: getFirestore(),
      auth: getAuth(),
      accounts: getAuth(),
      inviteKey: () => INVITE_KEY_SECRET.value(),
      files: fanFiles(),
      // No emulador, sem teto de ritmo: os testes e o seed fazem centenas de
      // pedidos seguidos com a mesma conta (27.3).
      rateLimiter: isEmulator() ? null : createRateLimiter(),
      appCheck: { mode: APP_CHECK_MODE, verify: (token) => getAppCheck().verifyToken(token) },
    });
    return apiHandler(req, res);
  },
);

// fanCount das centrais (bloco 4, docs/arquitetura-api.md, seção 19.6): a
// entrada e a saída somam +1 ou -1 num shard (artistStats/{id}/fanShards), o
// gatilho põe na fila uma tarefa por central e por janela de 10 s, e a tarefa
// copia a soma para artists/{id}.fanCount, que o app e o painel leem.

let fanCountQueue: FanCountQueue | null = null;

/** Põe na fila a cópia do fanCount da central da gravação (sem ler nada). */
export const queueArtistFanCountSync = onDocumentWritten(
  { document: 'artistStats/{artistId}/fanShards/{shard}', retry: true },
  async (event) => {
    fanCountQueue ??= getFunctions().taskQueue<{ artistId: string }>(FAN_COUNT_QUEUE);
    await queueFanCountSync(fanCountQueue, event.params.artistId, Date.parse(event.time), {
      emulator: process.env.FUNCTIONS_EMULATOR === 'true',
    });
  },
);

/** Soma os shards do fanCount de uma central e copia para artists/{id}. */
export const syncArtistFanCount = onTaskDispatched<{ artistId: string }>(
  {
    retryConfig: { maxAttempts: FAN_COUNT_MAX_ATTEMPTS, minBackoffSeconds: 10 },
    rateLimits: QUEUE_RATE_LIMITS,
  },
  async (request) => {
    const result = await runFanCountSync(getFirestore(), request.data, {
      retryCount: request.retryCount,
    });
    if (result) logger.info('fanCount copiado.', { artistId: request.data.artistId, ...result });
  },
);

// Contagens dos posts (bloco 6, docs/arquitetura-api.md, 21.6): curtir,
// descurtir, comentar e a moderação somam +1 ou -1 num shard
// (postStats/{id}/countShards), o gatilho põe na fila uma tarefa por post e
// por janela de 10 s, e a tarefa copia likeCount e commentCount para o post.

let postCountsQueue: PostCountsQueue | null = null;

/** Põe na fila a cópia das contagens do post da gravação (sem ler nada). */
export const queuePostCountSync = onDocumentWritten(
  { document: 'postStats/{postId}/countShards/{shard}', retry: true },
  async (event) => {
    postCountsQueue ??= getFunctions().taskQueue<{ postId: string }>(POST_COUNTS_QUEUE);
    await enqueuePostCountSync(postCountsQueue, event.params.postId, Date.parse(event.time), {
      emulator: process.env.FUNCTIONS_EMULATOR === 'true',
    });
  },
);

/** Soma as curtidas e os comentários dos shards de um post e copia para posts/{id}. */
export const syncPostCounts = onTaskDispatched<{ postId: string }>(
  {
    retryConfig: { maxAttempts: POST_COUNTS_MAX_ATTEMPTS, minBackoffSeconds: 10 },
    rateLimits: QUEUE_RATE_LIMITS,
  },
  async (request) => {
    const result = await runPostCountSync(getFirestore(), request.data, {
      retryCount: request.retryCount,
    });
    if (result)
      logger.info('Contagens do post copiadas.', { postId: request.data.postId, ...result });
  },
);

// Perfil editável (bloco 9, docs/arquitetura-api.md, 24.7): o fã troca o nome
// direto no Firestore e a foto pela API. O gatilho do perfil apaga a foto
// trocada e, quando o nome ou a foto mudam, põe na fila uma tarefa por fã e
// janela (5 min; passado o orçamento do dia, 1 h), que regrava as cópias do
// nome e da foto nos comentários do fã e varre a pasta da foto.

/** Apaga a foto trocada e põe na fila as cópias do nome e da foto (sem ler os comentários). */
export const queueFanProfileSync = onDocumentUpdated(
  { document: 'users/{uid}', retry: true },
  async (event) => {
    if (!event.data) return;
    const result = await enqueueFanProfileSync(
      getFirestore(),
      fanProfileQueue(),
      fanFiles(),
      {
        uid: event.params.uid,
        before: event.data.before.data(),
        after: event.data.after.data(),
        eventTime: Date.parse(event.time),
      },
      { emulator: isEmulator() },
    );
    if (result.photo || result.task === 'queued' || result.searchKeys === 'written') {
      logger.info('Perfil do fã alterado.', { uid: event.params.uid, ...result });
    }
  },
);

/** Acerta as cópias do nome e da foto nos comentários do fã e varre a pasta da foto dele. */
export const syncFanProfile = onTaskDispatched<{ uid: string }>(
  {
    retryConfig: { maxAttempts: FAN_PROFILE_MAX_ATTEMPTS, minBackoffSeconds: 10 },
    rateLimits: QUEUE_RATE_LIMITS,
    timeoutSeconds: 300,
  },
  async (request) => {
    await runFanProfileSync(getFirestore(), fanFiles(), request.data, {
      retryCount: request.retryCount,
    });
  },
);
