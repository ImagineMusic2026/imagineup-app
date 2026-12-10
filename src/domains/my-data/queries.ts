import { useMutation } from '@tanstack/react-query';

import { ApiError } from '@/services/api/errors';
import { createIdempotencyKey } from '@/utils/id';

import { myDataReader, startMyDataExport } from './api';
import { buildMyDataFile, collectMyData, myDataFileName, myDataFileText } from './collect';
import { saveMyDataFile, shareMyDataFile } from './file';
import type { DownloadMyDataVariables, SavedMyDataFile } from './types';

export const myDataMutationKeys = {
  download: ['myData', 'download'] as const,
};

/**
 * A falha que pode ter contado o começo (rede, prazo, 5xx) ou que veio depois
 * dele (as páginas, o arquivo, a folha): a nova tentativa usa a mesma chave, e
 * o servidor repete o começo sem contar de novo (dentro da hora dele).
 */
function isUncertain(error: unknown): boolean {
  return !(error instanceof ApiError) || error.isRetryable;
}

/**
 * O arquivo inteiro com a chave: o começo (`POST`, que conta no teto do dia),
 * as leituras de todas as partes, o JSON no cache e a folha de compartilhar.
 */
export async function downloadMyData({
  idempotencyKey,
}: DownloadMyDataVariables): Promise<SavedMyDataFile> {
  await startMyDataExport(idempotencyKey);
  const { start, items } = await collectMyData(myDataReader(idempotencyKey));
  const saved = saveMyDataFile(
    myDataFileText(buildMyDataFile(start, items)),
    myDataFileName(start.geradoEm),
  );
  await shareMyDataFile(saved);
  return saved;
}

/**
 * Baixar meus dados (32.20, UP-64). Sem fila offline nem nova tentativa
 * sozinha: a tela só deixa pedir com rede e mostra a recusa. A nova tentativa
 * depois de uma falha incerta repete a chave. O suspenso também baixa (a rota
 * tem `allowSuspended`), então o alerta global da suspensão fica desligado.
 * O arquivo pronto fica em `file`, para a folha abrir de novo sem outro pedido.
 */
export function useDownloadMyDataMutation() {
  const mutation = useMutation<SavedMyDataFile, Error, DownloadMyDataVariables>({
    mutationKey: myDataMutationKeys.download,
    mutationFn: (variables) => downloadMyData(variables),
    networkMode: 'always',
    retry: false,
    meta: { suspendedAlert: false },
  });

  const download = (): void => {
    if (mutation.isPending) return;
    const failed = mutation.isError ? mutation.variables : undefined;
    const idempotencyKey =
      failed && isUncertain(mutation.error)
        ? failed.idempotencyKey
        : `my-data-${createIdempotencyKey()}`;
    mutation.mutate({ idempotencyKey });
  };

  return {
    download,
    file: mutation.data ?? null,
    isPending: mutation.isPending,
    isSuccess: mutation.isSuccess,
    error: mutation.error,
  };
}
