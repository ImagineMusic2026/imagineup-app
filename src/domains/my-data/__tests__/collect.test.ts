import {
  buildMyDataFile,
  collectMyData,
  myDataFileName,
  myDataFileText,
  type MyDataReader,
} from '../collect';
import type { MyDataPage, MyDataStartRecord } from '../types';

// O arquivo dos dados do fã no app (32.20), puro: a mesma montagem do painel
// (`buildFanDataFile` e `fanDataFileText`), as leituras até o `after` null e o
// nome com o dia.

const START: MyDataStartRecord = {
  formato: 'imagineup-dados-do-fa',
  versao: 1,
  geradoEm: '2026-12-10T15:00:00.000Z',
  uid: 'uid-camila',
  avisos: ['aviso'],
  conta: { email: 'camila@teste.imagineup' },
  partes: ['extrato', 'comentarios'],
};

/** O leitor falso: as páginas de cada parte, na ordem, e as chamadas feitas. */
function fakeReader(pages: Record<string, MyDataPage[]>, start: MyDataStartRecord = START) {
  const calls: [string, string | null][] = [];
  const reader: MyDataReader = {
    start: async () => start,
    page: async (part, after) => {
      calls.push([part, after]);
      const list = pages[part] ?? [];
      const index = calls.filter(([called]) => called === part).length - 1;
      return list[index] ?? { part, items: [], after: null };
    },
  };
  return { reader, calls };
}

describe('collectMyData', () => {
  it('lê cada parte até o after null, devolvendo o after como veio', async () => {
    const { reader, calls } = fakeReader({
      extrato: [
        { part: 'extrato', items: [1, 2], after: 'like:p2' },
        { part: 'extrato', items: [3], after: null },
      ],
      comentarios: [{ part: 'comentarios', items: ['c1'], after: null }],
    });
    const { start, items } = await collectMyData(reader);
    expect(start).toBe(START);
    expect(items).toEqual({ extrato: [1, 2, 3], comentarios: ['c1'] });
    expect(calls).toEqual([
      ['extrato', null],
      ['extrato', 'like:p2'],
      ['comentarios', null],
    ]);
  });

  it('o começo fora do formato é erro, sem ler as partes', async () => {
    const { reader, calls } = fakeReader({}, { ...START, formato: 'outro' });
    await expect(collectMyData(reader)).rejects.toThrow('fora do formato');
    expect(calls).toEqual([]);
  });

  it('a página de outra parte ou o after repetido é erro: nada de arquivo pela metade nem laço', async () => {
    const other = fakeReader({ extrato: [{ part: 'curtidas', items: [], after: null }] });
    await expect(collectMyData(other.reader)).rejects.toThrow('fora do formato');

    const stuck = fakeReader({
      extrato: [
        { part: 'extrato', items: [1], after: 'x' },
        { part: 'extrato', items: [1], after: 'x' },
      ],
    });
    await expect(collectMyData(stuck.reader)).rejects.toThrow('não andou');
  });
});

describe('o arquivo', () => {
  it('é o começo sem `partes`, na ordem dele, e cada parte na ordem de `partes`, como o do painel', () => {
    const file = buildMyDataFile(START, { comentarios: ['c1'], extrato: [1] });
    expect(Object.keys(file)).toEqual([
      'formato',
      'versao',
      'geradoEm',
      'uid',
      'avisos',
      'conta',
      'extrato',
      'comentarios',
    ]);
    expect(file).not.toHaveProperty('partes');
    expect(file.extrato).toEqual([1]);
    // A parte que não veio fica vazia.
    expect(buildMyDataFile(START, {}).comentarios).toEqual([]);
  });

  it('o texto é o JSON com dois espaços e a quebra de linha no fim', () => {
    expect(myDataFileText({ a: 1, b: [true] })).toBe('{\n  "a": 1,\n  "b": [\n    true\n  ]\n}\n');
  });

  it('o nome leva o dia de geradoEm: imagineup-meus-dados-AAAA-MM-DD.json', () => {
    const at = new Date(2026, 11, 10, 12, 0, 0);
    expect(myDataFileName(at.toISOString())).toBe('imagineup-meus-dados-2026-12-10.json');
    const january = new Date(2027, 0, 5, 12, 0, 0);
    expect(myDataFileName(january.toISOString())).toBe('imagineup-meus-dados-2027-01-05.json');
    // Sem data que valha, o dia de agora.
    expect(myDataFileName('?', at.getTime())).toBe('imagineup-meus-dados-2026-12-10.json');
  });
});
