/**
 * Mede o log que cada pedido de fã à `api` deixa no imagine-up-app (31.15 da
 * nota), numa janela de tempo:
 *
 *   node scripts/medir-logs-api.mjs [início] [fim]
 *
 * As datas em ISO, em UTC (2026-11-23T03:00:00Z); sem elas, os 7 últimos dias
 * inteiros de São Paulo (de 03:00Z a 03:00Z). Prefira dias inteiros: a
 * métrica de cobrança do bucket chega com atraso, e uma janela que acaba
 * agora divide mal o tamanho da `acesso` e o da `api`. A janela cabe nos
 * últimos 29 dias: o _Default guarda 30, e as contagens dele perderiam o
 * começo. Só leitura, pelo gcloud logado na conta do projeto (as Application
 * Default Credentials não servem).
 *
 * - Conta as entradas de cada tipo pela API do Logging, pedindo só o
 *   `insertId` de cada uma: nada de IP, uid nem URL.
 * - O tamanho da linha `acesso` sai do bucket `registros-de-acesso`, que só
 *   guarda ela (`billing/log_bucket_bytes_ingested` pelo número de linhas); o
 *   do registro de pedido e o da linha `api`, das métricas do sistema da `api`
 *   (`logging.googleapis.com/byte_count` e `log_entry_count`), que só contam o
 *   que algum bucket recebeu.
 * - Pedido de fã é o que chega ao handler: um por linha `acesso` da `api` no
 *   bucket. A sonda do `/health` e o `/app/version` não chegam a ele e saem à
 *   parte.
 *
 * Conta página a página (60 leituras por minuto no projeto): serve para
 * janelas de dias com o uso de hoje; com muitos fãs, use só as métricas. Fora
 * do package.json de propósito (os scripts entram no fingerprint da EAS).
 */
import { execSync } from 'node:child_process';

const PROJECT = 'imagine-up-app';
const ACCESS_BUCKET = 'registros-de-acesso';
const VIEW = {
  default: `projects/${PROJECT}/locations/global/buckets/_Default/views/_AllLogs`,
  access: `projects/${PROJECT}/locations/southamerica-east1/buckets/${ACCESS_BUCKET}/views/_AllLogs`,
};
const REQUESTS_LOG = 'run.googleapis.com/requests';
const STDOUT_LOG = 'run.googleapis.com/stdout';
const DAY_MS = 86_400_000;

/** A última meia-noite de São Paulo (03:00Z) antes de agora. */
function lastSaoPauloMidnight() {
  const midnight = new Date();
  midnight.setUTCHours(3, 0, 0, 0);
  if (midnight > new Date()) midnight.setTime(midnight.getTime() - DAY_MS);
  return midnight;
}

const [startArg, endArg] = process.argv.slice(2);
const end = endArg ? new Date(endArg) : lastSaoPauloMidnight();
const start = startArg ? new Date(startArg) : new Date(end.getTime() - 7 * DAY_MS);
if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start >= end) {
  console.error(
    'Uso: node scripts/medir-logs-api.mjs [início] [fim], em ISO UTC, início antes do fim.',
  );
  process.exit(1);
}

const token = execSync('gcloud auth print-access-token', {
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'pipe'],
}).trim();

/** Um pedido às APIs do Google; o 429 da cota de leitura espera e tenta de novo. */
async function google(url, init = {}) {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    });
    const body = await response.json();
    if (response.ok) return body;
    if (response.status !== 429 || attempt === 8) {
      throw new Error(`${response.status} ${body.error?.message ?? ''}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 15_000));
  }
}

/** A soma de uma métrica na janela, por um rótulo. */
async function metric(filter, label) {
  const params = new URLSearchParams({
    filter,
    'interval.startTime': start.toISOString(),
    'interval.endTime': end.toISOString(),
    'aggregation.alignmentPeriod': `${Math.round((end - start) / 1000)}s`,
    'aggregation.perSeriesAligner': 'ALIGN_DELTA',
    'aggregation.crossSeriesReducer': 'REDUCE_SUM',
    'aggregation.groupByFields': `metric.label.${label}`,
  });
  const sums = new Map();
  let pageToken = '';
  do {
    if (pageToken) params.set('pageToken', pageToken);
    const page = await google(
      `https://monitoring.googleapis.com/v3/projects/${PROJECT}/timeSeries?${params}`,
    );
    for (const series of page.timeSeries ?? []) {
      const key = series.metric.labels?.[label] ?? '?';
      const value = series.points.reduce((sum, point) => sum + Number(point.value.int64Value), 0);
      sums.set(key, (sums.get(key) ?? 0) + value);
    }
    pageToken = page.nextPageToken ?? '';
  } while (pageToken);
  return sums;
}

const ofApi = (type) =>
  metric(
    `metric.type="${type}" AND resource.type="cloud_run_revision" AND resource.labels.service_name="api"`,
    'log',
  );

/** Quantas entradas casam com o filtro, na janela, no bucket dado (só o insertId). */
async function count(view, filter) {
  const full = [filter, `timestamp>="${start.toISOString()}"`, `timestamp<"${end.toISOString()}"`];
  let total = 0;
  let pageToken;
  do {
    const page = await google(
      'https://logging.googleapis.com/v2/entries:list?fields=entries(insertId),nextPageToken',
      {
        method: 'POST',
        body: JSON.stringify({
          resourceNames: [view],
          filter: full.join(' AND '),
          pageSize: 1000,
          pageToken,
        }),
      },
    );
    total += page.entries?.length ?? 0;
    pageToken = page.nextPageToken;
  } while (pageToken);
  return total;
}

const API = 'resource.type="cloud_run_revision" AND resource.labels.service_name="api"';
const REQUESTS = `${API} AND log_id("${REQUESTS_LOG}")`;
const STDOUT = `log_id("${STDOUT_LOG}")`;
const PROBES =
  '(httpRequest.requestUrl:"/api/health" OR httpRequest.requestUrl:"/api/app/version")';

const [bytes, entries, buckets] = await Promise.all([
  ofApi('logging.googleapis.com/byte_count'),
  ofApi('logging.googleapis.com/log_entry_count'),
  metric('metric.type="logging.googleapis.com/billing/log_bucket_bytes_ingested"', 'log_bucket_id'),
]);

const counts = {
  requests: await count(VIEW.default, REQUESTS),
  probes: await count(VIEW.default, `${REQUESTS} AND ${PROBES}`),
  requests5xx: await count(VIEW.default, `${REQUESTS} AND httpRequest.status>=500`),
  accessDefault: await count(VIEW.default, `${API} AND ${STDOUT} AND jsonPayload.message="acesso"`),
  apiLines: await count(VIEW.default, `${API} AND ${STDOUT} AND jsonPayload.message="api"`),
  // O bucket só guarda a linha `acesso`, de todas as funções.
  bucketAll: await count(VIEW.access, `${STDOUT} AND jsonPayload.message="acesso"`),
  fans: await count(VIEW.access, `${API} AND ${STDOUT} AND jsonPayload.message="acesso"`),
};

const accessSize = counts.bucketAll ? (buckets.get(ACCESS_BUCKET) ?? 0) / counts.bucketAll : 0;
const requestSize = entries.get(REQUESTS_LOG)
  ? bytes.get(REQUESTS_LOG) / entries.get(REQUESTS_LOG)
  : 0;
// O stdout da `api` no _Default tem só a `acesso` e a `api`: a `api` é o resto.
const accessInStdout = (entries.get(STDOUT_LOG) ?? 0) - counts.apiLines;
const apiLineSize = counts.apiLines
  ? ((bytes.get(STDOUT_LOG) ?? 0) - accessInStdout * accessSize) / counts.apiLines
  : 0;

const kb = (value) =>
  (value / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (part) =>
  ((100 * part) / counts.fans).toLocaleString('pt-BR', { maximumFractionDigits: 1 });

console.log(`Janela: ${start.toISOString()} a ${end.toISOString()}`);
console.log(`Pedidos de fã (linhas acesso da api no ${ACCESS_BUCKET}): ${counts.fans}`);
console.log(
  `Tamanho médio: registro de pedido ${kb(requestSize)} KB; acesso ${kb(accessSize)} KB; api ${kb(apiLineSize)} KB`,
);
if (!counts.fans) {
  console.log('Nenhum pedido de fã na janela.');
  process.exit(0);
}
const fanRequests = counts.requests - counts.probes;
const rows = [
  ['registro de pedido no _Default', fanRequests, requestSize],
  ['acesso no _Default', counts.accessDefault, accessSize],
  ['api no _Default', counts.apiLines, apiLineSize],
  [`acesso no ${ACCESS_BUCKET}`, counts.fans, accessSize],
];
let perFan = 0;
console.log('Por pedido de fã:');
for (const [name, n, size] of rows) {
  perFan += (n * size) / counts.fans;
  console.log(`  ${name}: ${n} (${pct(n)}% dos pedidos), ${kb((n * size) / counts.fans)} KB`);
}
console.log(`  total: ${kb(perFan)} KB`);
console.log(`Registros de pedido 5xx da api no _Default: ${counts.requests5xx}`);
console.log(
  `Fora da conta: ${counts.probes} registros de pedido das sondas (${kb(counts.probes * requestSize)} KB)`,
);
