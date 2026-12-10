import { MY_DATA_FORMAT } from './consts';
import type { MyDataFile, MyDataPage, MyDataStartRecord } from './types';

// O arquivo dos dados do fã, puro: as leituras do começo e das páginas, a
// montagem e o nome. A montagem é a do painel (`buildFanDataFile` e
// `fanDataFileText` do imagineup-admin): o mesmo arquivo, pedido pelo fã.

/** As leituras que a montagem usa: o começo e uma página, com o `after` da anterior. */
export interface MyDataReader {
  start: () => Promise<MyDataStartRecord>;
  page: (part: string, after: string | null) => Promise<MyDataPage>;
}

/** O começo no formato esperado; outro formato (uma `api` diferente) é erro, sem arquivo. */
function checkStart(start: MyDataStartRecord): void {
  if (start.formato !== MY_DATA_FORMAT || !Array.isArray(start.partes)) {
    throw new Error('O começo do arquivo veio fora do formato.');
  }
}

/**
 * Lê o começo e, para cada parte de `partes`, as páginas até o `after` null,
 * devolvendo o `after` como veio. A página de outra parte ou o `after`
 * repetido (o servidor que não anda) é erro: a cópia não fica pela metade nem
 * presa num laço.
 */
export async function collectMyData(
  reader: MyDataReader,
): Promise<{ start: MyDataStartRecord; items: Record<string, unknown[]> }> {
  const start = await reader.start();
  checkStart(start);
  const items: Record<string, unknown[]> = {};
  for (const part of start.partes) {
    const list: unknown[] = [];
    let after: string | null = null;
    for (;;) {
      const page: MyDataPage = await reader.page(part, after);
      if (page.part !== part || !Array.isArray(page.items)) {
        throw new Error(`A página de ${part} veio fora do formato.`);
      }
      list.push(...page.items);
      if (page.after === null) break;
      if (page.after === after) throw new Error(`A parte ${part} não andou.`);
      after = page.after;
    }
    items[part] = list;
  }
  return { start, items };
}

/** O arquivo: o começo sem `partes`, na ordem dele, e cada parte na ordem de `partes`. */
export function buildMyDataFile(
  start: MyDataStartRecord,
  items: Record<string, unknown[]>,
): MyDataFile {
  const file: MyDataFile = {};
  for (const [key, value] of Object.entries(start)) {
    if (key !== 'partes') file[key] = value;
  }
  for (const part of start.partes) file[part] = items[part] ?? [];
  return file;
}

/** O texto do arquivo: o JSON com dois espaços e a quebra de linha no fim, como o do painel. */
export function myDataFileText(file: MyDataFile): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}

const pad = (value: number) => String(value).padStart(2, '0');

/**
 * `imagineup-meus-dados-AAAA-MM-DD.json`, com o dia de `geradoEm` no fuso do
 * aparelho (o dia em que o fã pediu). Sem data válida, o dia de agora.
 */
export function myDataFileName(generatedAt: string, now: number = Date.now()): string {
  const parsed = Date.parse(generatedAt);
  const date = new Date(Number.isNaN(parsed) ? now : parsed);
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `imagineup-meus-dados-${day}.json`;
}
