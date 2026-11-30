/** A rota da versão mínima, fora do login e do App Check (seção 43). */
export const MINIMUM_VERSION_PATH = '/app/version';

/** O prazo do pedido; passado ele, fica o que o app já sabia. */
export const MINIMUM_VERSION_TIMEOUT_MS = 10_000;

/** O app pergunta de novo ao abrir e ao voltar para a frente, passado este tempo. */
export const MINIMUM_VERSION_STALE_MS = 30 * 60_000;

/** Com o aviso na tela, o app pergunta de novo a cada minuto, enquanto está na frente. */
export const MINIMUM_VERSION_BLOCKED_REFETCH_MS = 60_000;
