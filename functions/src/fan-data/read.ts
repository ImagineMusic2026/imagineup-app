import type { Auth, UserRecord } from 'firebase-admin/auth';
import {
  FieldPath,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type Query,
  type QueryDocumentSnapshot,
} from 'firebase-admin/firestore';

import {
  EXPORT_PAGE_SIZE,
  exportAccount,
  exportFields,
  exportHeader,
  exportList,
  type ExportDoc,
  type ExportRecord,
  type ExportValue,
} from './model';
import {
  FAN_DATA_FIRST_KEYS,
  FAN_DATA_PARTS,
  firstKeySource,
  partSource,
  type FanDataPart,
  type FanDataSource,
} from './sources';

// As leituras do arquivo dos dados do fã (seção 32, 32.3 e 32.4 de
// docs/arquitetura-api.md), divididas pelos dois caminhos da exportação: a
// callable `exportFanData`, do admin no painel (export.ts), e as rotas
// `/me/data-export` da `api`, do próprio fã no app (seção 32.20, UP-64). As
// duas montam o mesmo arquivo pela `FAN_DATA_SOURCES`, com o `omit` de cada
// fonte: o começo (a conta, os documentos únicos, as listas curtas e as
// denúncias inteiras) e as partes longas em páginas de até 500, com `part` e
// `after`. Quem chama confere o acesso, o teto do dia e a auditoria; aqui só
// se lê, e nada fica guardado no servidor.

/** O erro do Admin SDK de Auth para a conta que não existe. */
export const isUserNotFound = (error: unknown): boolean =>
  (error as { code?: string } | null)?.code === 'auth/user-not-found';

/** A conta do Authentication do fã, ou null quando ela não existe. */
export async function fanAccount(
  auth: Pick<Auth, 'getUser'>,
  uid: string,
): Promise<UserRecord | null> {
  try {
    return await auth.getUser(uid);
  } catch (error) {
    if (isUserNotFound(error)) return null;
    throw error;
  }
}

/** Uma página de uma parte longa (32.2). */
export type ExportPage = { part: FanDataPart; items: ExportValue[]; after: string | null };

const toDoc = (snap: QueryDocumentSnapshot): ExportDoc => ({
  id: snap.id,
  path: snap.ref.path,
  data: snap.data(),
});

/** A consulta de uma fonte lida em lista, pelo uid do fã (sem a ordem). */
function listQuery(db: Firestore, source: FanDataSource, uid: string): Query {
  const { read } = source;
  if (read.kind === 'sub') return db.collection(read.parent).doc(uid).collection(read.name);
  if (read.kind === 'equal') return db.collection(read.collection).where(read.field, '==', uid);
  if (read.kind === 'group') return db.collectionGroup(read.group).where(read.field, '==', uid);
  throw new Error(`A fonte ${source.id} não é lida em lista.`);
}

/**
 * O cursor de uma lista: o id de verdade do documento, ou o caminho no grupo
 * (o id sozinho não serve de `startAfter` no grupo `postComments`, 32.17).
 */
const cursorOf = (source: FanDataSource, snap: QueryDocumentSnapshot): string =>
  source.read.kind === 'group' ? snap.ref.path : snap.id;

/** Até 500 documentos da fonte, pela ordem do id, depois do `after`. */
async function readListPage(
  db: Firestore,
  source: FanDataSource,
  uid: string,
  after: string | null,
): Promise<QueryDocumentSnapshot[]> {
  let query = listQuery(db, source, uid).orderBy(FieldPath.documentId());
  if (after !== null) {
    query = query.startAfter(source.read.kind === 'group' ? db.doc(after) : after);
  }
  return (await query.limit(EXPORT_PAGE_SIZE).get()).docs;
}

/**
 * A lista inteira de uma fonte da primeira chamada, em páginas internas de
 * 500 até o fim, sem corte: as denúncias não têm teto de tamanho (o teto do
 * dia não limita o histórico, 32.17), e um `limit` cortaria a resposta ao
 * titular sem aviso.
 */
async function readWholeList(
  db: Firestore,
  source: FanDataSource,
  uid: string,
): Promise<ExportDoc[]> {
  const docs: ExportDoc[] = [];
  let after: string | null = null;
  for (;;) {
    const page = await readListPage(db, source, uid, after);
    docs.push(...page.map(toDoc));
    if (page.length < EXPORT_PAGE_SIZE) return docs;
    after = cursorOf(source, page[page.length - 1]!);
  }
}

/** A linha do fã em cada temporada fechada: os ids das temporadas e um `getAll`. */
async function readStandings(db: Firestore, uid: string): Promise<ExportDoc[]> {
  const seasons = await db.collection('seasons').select().get();
  if (seasons.empty) return [];
  const rows = await db.getAll(
    ...seasons.docs.map((season) => season.ref.collection('standings').doc(uid)),
  );
  return rows.flatMap((row) =>
    row.exists ? [{ id: row.id, path: row.ref.path, data: row.data()! }] : [],
  );
}

/**
 * O documento de uma fonte lida pelo documento: `<collection>/{uid}`, ou o
 * único da subcoleção (`<parent>/{uid}/<name>/<id>`, o contato do fã).
 */
function docRef(db: Firestore, source: FanDataSource, uid: string): DocumentReference {
  const { read } = source;
  if (read.kind === 'doc') return db.collection(read.collection).doc(uid);
  if (read.kind === 'subdoc') {
    return db.collection(read.parent).doc(uid).collection(read.name).doc(read.id);
  }
  throw new Error(`A fonte ${source.id} não é um documento.`);
}

/**
 * As chaves da primeira chamada, na ordem do arquivo (32.3), cada uma pelo
 * leitor da fonte dela: a conta, os documentos únicos num `getAll` (o
 * ausente é null), as listas por igualdade e as subcoleções inteiras (os
 * fã-clubes seguidos, até 50), a contagem e as temporadas.
 */
async function readFirstKeys(db: Firestore, uid: string, user: UserRecord): Promise<ExportRecord> {
  const sources = FAN_DATA_FIRST_KEYS.map((key) => ({ key, source: firstKeySource(key) }));
  const single = sources.filter(
    ({ source }) => source.read.kind === 'doc' || source.read.kind === 'subdoc',
  );
  const snaps = await db.getAll(...single.map(({ source }) => docRef(db, source, uid)));
  const docs = new Map<string, DocumentSnapshot>(
    single.map(({ key }, index) => [key, snaps[index]!]),
  );

  const values = await Promise.all(
    sources.map(async ({ key, source }): Promise<ExportValue> => {
      const { read } = source;
      switch (read.kind) {
        case 'auth':
          return exportAccount(user);
        case 'doc':
        case 'subdoc': {
          const snap = docs.get(key);
          return snap?.exists ? exportFields(source, snap.data()!) : null;
        }
        case 'equal':
        case 'sub':
          return exportList(source, await readWholeList(db, source, uid));
        case 'count': {
          const counted = await db
            .collection(read.collection)
            .where(read.field, '==', uid)
            .count()
            .get();
          return counted.data().count;
        }
        case 'standings':
          return exportList(source, await readStandings(db, uid));
        default:
          throw new Error(`A fonte ${source.id} não tem leitor na primeira chamada.`);
      }
    }),
  );
  const out: ExportRecord = {};
  sources.forEach(({ key }, index) => {
    out[key] = values[index]!;
  });
  return out;
}

/**
 * O começo do arquivo (32.3): o cabeçalho (`formato`, `versao`, `geradoEm`,
 * `uid` e `avisos`), as chaves da primeira chamada e `partes`, a lista das
 * partes longas que faltam. Fora de transação; quem chama já conferiu o
 * acesso e leu a conta do Auth.
 */
export async function readExportStart(
  db: Firestore,
  uid: string,
  user: UserRecord,
  now: number,
): Promise<ExportRecord> {
  const first = await readFirstKeys(db, uid, user);
  return { ...exportHeader(uid, now), ...first, partes: [...FAN_DATA_PARTS] };
}

/**
 * Uma página de uma parte longa (32.4): até 500 documentos pela ordem do id,
 * depois do `after`, com o `omit` da fonte (no extrato, também a máscara do
 * id dos `invite_*`). O `after` da resposta é o id de verdade do último
 * documento (o caminho, nos comentários), ou null quando a página vem com
 * menos de 500.
 */
export async function readExportPage(
  db: Firestore,
  uid: string,
  part: FanDataPart,
  after: string | null,
): Promise<ExportPage> {
  const source = partSource(part);
  const page = await readListPage(db, source, uid, after);
  return {
    part,
    items: exportList(source, page.map(toDoc)),
    after: page.length === EXPORT_PAGE_SIZE ? cursorOf(source, page[page.length - 1]!) : null,
  };
}
