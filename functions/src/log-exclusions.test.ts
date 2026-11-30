import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { ACCESS_LOG_MESSAGE } from './access-log';

// As exclusões do sink _Default (31.15 da nota) ficam em docs/protecao/exclusoes,
// nos arquivos que o `gcloud logging sinks update _Default --flags-file=...`
// lê. Os testes prendem o filtro de cada uma: a da linha `acesso` tira do
// _Default exatamente o que o sink do registro de acesso guarda, e a dos
// pedidos só tira os da `api` abaixo de 500.

const PROTECAO = resolve(__dirname, '../../docs/protecao');

function read(path: string): string {
  return readFileSync(resolve(PROTECAO, path), 'utf8');
}

/** O nome e as linhas do filtro (o bloco `filter: |-`) de um arquivo de exclusão. */
function exclusion(path: string): { name: string | undefined; filter: string[] } {
  const lines = read(path).split(/\r?\n/);
  const start = lines.indexOf('  filter: |-');
  const filter: string[] = [];
  for (const line of start < 0 ? [] : lines.slice(start + 1)) {
    if (!line.startsWith('    ')) break;
    filter.push(line.slice(4));
  }
  const name = lines.find((line) => line.startsWith('  name: '))?.slice('  name: '.length);
  return { name, filter };
}

describe('as exclusões do _Default, no repositório (31.15)', () => {
  it('a da linha `acesso` tem o mesmo filtro do sink do registro de acesso', () => {
    const sink = read('registro-acesso/filtro-linha-acesso.txt').trim().split(/\r?\n/);
    const { name, filter } = exclusion('exclusoes/linha-acesso.yaml');
    expect(name).toBe('linha-acesso');
    expect(filter).toEqual(sink);
    expect(filter).toContain(`jsonPayload.message="${ACCESS_LOG_MESSAGE}"`);
  });

  it('a dos pedidos só tira o registro de pedido da `api` abaixo de 500', () => {
    expect(exclusion('exclusoes/pedidos-api.yaml')).toEqual({
      name: 'pedidos-da-api-abaixo-de-500',
      filter: [
        'resource.type="cloud_run_revision"',
        'resource.labels.service_name="api"',
        'log_id("run.googleapis.com/requests")',
        'httpRequest.status<500',
      ],
    });
  });
});
