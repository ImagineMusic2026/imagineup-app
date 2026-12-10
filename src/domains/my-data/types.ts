// A cópia dos dados pelo próprio fã (docs/arquitetura-api.md, seção 32, 32.20;
// UP-64): o espelho do contrato de `functions/src/api/contract.ts` (a parte "A
// cópia dos dados pelo próprio fã"). Mudou um, mude o outro.

/** Resposta de `POST /me/data-export`: o começo contou no teto do dia e vale até `expiresAt`. */
export interface MyDataStart {
  status: 'started';
  expiresAt: string;
}

/**
 * O começo do arquivo (`GET /me/data-export`), no formato do painel: o
 * cabeçalho, a conta, os documentos únicos, as listas curtas e `partes`, as
 * partes longas que vêm em páginas. O resto das chaves passa como veio.
 */
export type MyDataStartRecord = Record<string, unknown> & {
  formato: string;
  geradoEm: string;
  partes: string[];
};

/** Uma página de uma parte longa (`GET /me/data-export/:part`). */
export interface MyDataPage {
  part: string;
  items: unknown[];
  after: string | null;
}

/** O arquivo montado: o começo sem `partes`, mais cada parte com todos os itens. */
export type MyDataFile = Record<string, unknown>;

/** O arquivo salvo no cache do aparelho: o endereço local e o nome. */
export interface SavedMyDataFile {
  uri: string;
  name: string;
}

export interface DownloadMyDataVariables {
  idempotencyKey: string;
}
