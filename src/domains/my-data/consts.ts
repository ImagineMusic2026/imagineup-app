/** O `formato` do arquivo, o mesmo do painel (`EXPORT_FORMAT`, 32.3). */
export const MY_DATA_FORMAT = 'imagineup-dados-do-fa';

/** A pasta do arquivo no cache do app: limpa a cada arquivo novo. */
export const MY_DATA_DIR = 'meus-dados';

/** O tipo do arquivo para a folha de compartilhar. */
export const MY_DATA_MIME = 'application/json';

/** O tipo do arquivo para as opções da folha do iOS. */
export const MY_DATA_UTI = 'public.json';

/**
 * O prazo de cada leitura do arquivo: o começo lê todas as fontes do fã e
 * pode passar dos 15 s do cliente; a `api` corta em 30 s.
 */
export const MY_DATA_READ_TIMEOUT_MS = 30_000;
