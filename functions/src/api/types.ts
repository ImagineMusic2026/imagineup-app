import type { Auth } from 'firebase-admin/auth';
import type { DocumentSnapshot, Firestore, Transaction } from 'firebase-admin/firestore';

import type { FanPhotoFiles, StorageWork } from '../fan-profile/files';

import type { AwardContext, AwardPlan, FanContext } from '../points/award';
import type { ConfigSource } from '../points/config';
import type { AppCheckConfig } from './app-check';
import type { MinimumVersionSource } from './app-version';
import type { TokenVerifier } from './auth';
import type { RateLimiter } from './rate-limit';
import type { Method } from './router';

/** O que o handler usa do pedido (o Request do Express cabe aqui; os testes usam objetos falsos). */
export interface ApiRequest {
  method: string;
  path: string;
  get(name: string): string | undefined;
  query: Record<string, unknown>;
  body: unknown;
  rawBody?: Buffer;
  /**
   * O `req.ip` do Express. Só vale sem o X-Forwarded-For: com ele, a linha
   * `acesso` usa o último item do cabeçalho (clientIp, em access-log.ts).
   */
  ip?: string;
}

/** O que o handler usa da resposta (o Response do Express cabe aqui). */
export interface ApiResponse {
  status(code: number): ApiResponse;
  set(field: string, value: string): ApiResponse;
  json(body: unknown): void;
}

export type ApiDeps = {
  db: Firestore;
  auth: TokenVerifier;
  /**
   * As contas do Authentication, para a conta do fã no arquivo dos dados dele
   * (`GET /me/data-export`, 32.20): a função api recebe o `getAuth()`; os
   * testes de emulador, o do emulador. Sem elas, só essa rota falha.
   */
  accounts?: Pick<Auth, 'getUser'>;
  /** Relógio em ms; os testes fixam. */
  now?: () => number;
  /** Sorteio do shard, a cada tentativa da transação; os testes fixam. */
  random?: () => number;
  /** Valores e régua com cache; a temporada do lançamento vem da transação. */
  config?: ConfigSource;
  /**
   * O segredo do HMAC da chave da pessoa do convite (bloco 5): a função api lê
   * o INVITE_KEY_SECRET a cada pedido; os testes fixam. Sem ele, só as rotas do
   * convite falham.
   */
  inviteKey?: () => string;
  /**
   * O Storage das fotos dos fãs (bloco 9): a função api recebe o bucket
   * padrão; os testes, o do emulador. Sem ele, só as rotas da foto falham.
   */
  files?: FanPhotoFiles;
  /**
   * O teto de pedidos por fã na instância (27.3): a função api recebe um; sem
   * ele (os testes e o emulador), nenhum pedido é barrado por ritmo.
   */
  rateLimiter?: RateLimiter | null;
  /** O App Check do pedido (27.5); sem ele, desligado. */
  appCheck?: AppCheckConfig;
  /**
   * A versão mínima do app (seção 43), com cache; sem ela, a lida do
   * `config/app` do `db`. Os testes trocam.
   */
  minimumVersion?: MinimumVersionSource;
  /**
   * O sorteio da amostra da linha `api` (31.15): `true` escreve a linha de um
   * pedido comum (abaixo de 400, rápido e sem repetição). Sem ele, 1 em cada
   * 100 (`API_LINE_SAMPLE_RATE`). Os testes fixam.
   */
  sampleApiLine?: () => boolean;
};

export type ResolvedDeps = Required<ApiDeps>;

export type RouteInput = {
  params: Record<string, string>;
  query: Record<string, unknown>;
  body: unknown;
};

export type ReadContext = RouteInput & {
  uid: string;
  /** O e-mail do ID token, ou null; nunca o do corpo. */
  email: string | null;
  now: number;
  deps: ResolvedDeps;
};

export type WriteContext = ReadContext & {
  tx: Transaction;
  /** O retrato do fã do requireFan, com a carteira e as marcas de atividade. */
  fan: FanContext;
  /** O contexto do planAwards: agora, valores, shard sorteado nesta tentativa e o fã como ator. */
  award: AwardContext;
  /** users/{uid} lido na transação pelo runIdempotent (o @, o prazo e a foto, bloco 9). */
  profile: DocumentSnapshot;
};

/**
 * O que a rota que grava devolve: a resposta e, se lançou pontos, o plano (com
 * quem chama). O `storageWork` é o que não cabe numa transação: os arquivos do
 * Storage a apagar e os tokens de download a trocar (as publicações do
 * fã-clube, seção 34). Ele fica guardado na chave de idempotência, junto da
 * resposta, e roda depois que a transação gravou, antes da resposta, e de novo
 * em toda repetição pela chave (apagar e trocar de novo não fazem mal). A
 * falha dele vai ao log e não muda a resposta.
 */
export type WorkResult = {
  status?: number;
  body: unknown;
  plan?: AwardPlan;
  storageWork?: StorageWork;
};

type RouteBase = {
  method: Method;
  pattern: string;
  /** Confere parâmetros, busca e corpo antes de tudo; recusa com invalid_request. */
  validate?: (input: RouteInput) => void;
};

export type ReadRoute = RouteBase & {
  writes: false;
  handle: (ctx: ReadContext) => Promise<unknown>;
};

/**
 * Rota que grava: roda dentro do runIdempotent, com a chave e o fã já lidos.
 * Ordem fixa: leituras do domínio, planAwards, gravações do domínio.
 */
export type WriteRoute = RouteBase & {
  writes: true;
  /**
   * true nas rotas que desfazem ou protegem o fã (sair da central, descurtir,
   * desfazer o "Eu vou", tirar a própria foto, bloquear e desbloquear): o fã
   * suspenso continua podendo (bloco 11, 26.5). As outras recusam o suspenso
   * com 403 `account_suspended`. Rota nova que cria ou soma não leva, com duas
   * exceções: a mensagem do Suporte (`POST /me/support`, seção 38, decisão 6),
   * um caminho do suspenso até a equipe, e o começo da cópia dos dados
   * (`POST /me/data-export`, 32.20), um direito do titular pela LGPD.
   */
  allowSuspended?: boolean;
  handle: (ctx: WriteContext) => Promise<WorkResult>;
};

export type ApiRoute = ReadRoute | WriteRoute;
