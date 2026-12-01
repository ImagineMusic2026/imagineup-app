import { isRunningInExpoGo } from 'expo';
import type { FirebaseApp } from 'firebase/app';

import { firebaseEmulatorHost } from '@/config/env';

// App Check (seção 42 da nota): o atestado do aparelho (Play Integrity no
// Android, App Attest no iPhone) vem do React Native Firebase, só para o
// token. O SDK JS do Firebase (login, banco e fotos) recebe o token por um
// CustomProvider, e os pedidos que não passam por ele (a API e a revogação da
// Apple) o levam no cabeçalho, pelo `getAppCheckToken`. Fica de fora no Expo
// Go, que não tem o módulo nativo (no Jest, o `isRunningInExpoGo()` também é
// verdadeiro), e com os emuladores, que usam o projeto demo. Sem o token, nada
// trava no app: o pedido sai sem ele, e quem decide é o servidor (27.5).
//
// Os módulos (o nativo e o `firebase/app-check`, cujo build ESM não roda no
// Jest) só carregam dentro do `startAppCheck`, fora do Expo Go.

type RnfbApp = typeof import('@react-native-firebase/app');
type RnfbAppCheck = typeof import('@react-native-firebase/app-check');
type JsAppCheck = typeof import('firebase/app-check');
type ExpoUpdates = typeof import('expo-updates');

/** O cabeçalho do token: o mesmo que o SDK JS manda ao Firebase e que a API lê. */
export const APP_CHECK_HEADER = 'X-Firebase-AppCheck';

/**
 * Quanto um pedido ao nativo pode demorar. Passado o prazo, o SDK JS segue
 * sem o token (o token de erro dele, que o Firebase não aceita no `enforce`)
 * e a API vai sem o cabeçalho; o atestado continua no nativo e serve depois.
 */
export const APP_CHECK_TOKEN_TIMEOUT_MS = 5_000;

/**
 * Depois de uma falha do nativo (o prazo ou o erro), o provedor falha na hora
 * durante este tempo: com o nativo travado, cada chamada do login, do banco e
 * da API esperaria o prazo inteiro de novo.
 */
export const APP_CHECK_FAILURE_COOLDOWN_MS = 30_000;

/**
 * O intervalo mínimo entre duas renovações forçadas no nativo (42.1). Segura
 * também o relógio do aparelho adiantado, que faria todo token parecer velho.
 */
export const APP_CHECK_FORCED_REFRESH_MIN_MS = 5 * 60_000;

/**
 * A validade do token sem o `exp` legível. A renovação do SDK JS roda antes
 * do fim (na metade da validade e mais 5 min, e no máximo 5 min antes do fim):
 * com uma validade de 5 min, ela rodaria na hora, sem parar.
 */
export const FALLBACK_TOKEN_LIFETIME_MS = 15 * 60_000;

/** O canal das builds internas (APK do perfil preview), que não passam no Play Integrity. */
const INTERNAL_CHANNEL = 'preview';

let readToken: (() => Promise<string>) | null = null;
let started = false;

/**
 * O provedor de depuração em desenvolvimento e nas builds internas: elas não
 * vêm da loja, e o Play Integrity e o App Attest as recusariam. O segredo de
 * cada instalação sai no log do aparelho e é registrado no console (42.6).
 */
export function usesDebugProvider(isDev: boolean, channel: string | null | undefined): boolean {
  return isDev || channel === INTERNAL_CHANNEL;
}

/** O fim da validade do token (o `exp` do JWT, em base64url), ou `now` mais a reserva. */
export function tokenExpiry(token: string, now: number): number {
  const payload = token.split('.')[1];
  if (payload) {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    try {
      const { exp } = JSON.parse(atob(padded)) as { exp?: unknown };
      if (typeof exp === 'number' && Number.isFinite(exp)) return exp * 1000;
    } catch {
      // Sem o `exp` legível: a reserva abaixo.
    }
  }
  return now + FALLBACK_TOKEN_LIFETIME_MS;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`App Check sem token em ${ms} ms`)), ms);
  });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

/**
 * O token do nativo para o CustomProvider do SDK JS (42.1). O SDK JS só chama
 * o provedor sem token, com o token vencido ou para renovar antes do fim. O
 * nativo devolve o token guardado enquanto ele vale, e receber de novo o
 * token que já tem faria a renovação do SDK JS repetir na hora, sem parar:
 * - o mesmo token de antes força a renovação no nativo, uma por intervalo;
 *   fora dele, o provedor falha, e o SDK JS espera (de 30 s a 16 min) com o
 *   token que tem, que ainda vale;
 * - depois de uma falha do nativo, o provedor falha na hora até o fim da espera.
 */
export function nativeTokenSource(
  read: (forceRefresh: boolean) => Promise<string>,
  now: () => number = Date.now,
): () => Promise<string> {
  let last: string | null = null;
  let forcedAt = Number.NEGATIVE_INFINITY;
  let failedAt = Number.NEGATIVE_INFINITY;

  async function fromNative(forceRefresh: boolean): Promise<string> {
    if (now() - failedAt < APP_CHECK_FAILURE_COOLDOWN_MS) {
      throw new Error('App Check em espera depois de uma falha do nativo');
    }
    try {
      return await withTimeout(read(forceRefresh), APP_CHECK_TOKEN_TIMEOUT_MS);
    } catch (error) {
      failedAt = now();
      throw error;
    }
  }

  return async () => {
    let token = await fromNative(false);
    if (token === last) {
      if (now() - forcedAt < APP_CHECK_FORCED_REFRESH_MIN_MS) {
        throw new Error('App Check: o nativo segue com o mesmo token');
      }
      forcedAt = now();
      token = await fromNative(true);
      if (token === last) throw new Error('App Check: a renovação devolveu o mesmo token');
    }
    last = token;
    return token;
  };
}

/**
 * Liga o App Check no app do SDK JS, uma vez, logo depois do `initializeApp`
 * (o `getFirebaseApp`): o login, o banco e as fotos já nascem com ele. Nunca
 * lança; se o nativo falhar, o app segue sem o token.
 */
export function startAppCheck(app: FirebaseApp): void {
  if (started) return;
  started = true;
  if (isRunningInExpoGo() || firebaseEmulatorHost) return;
  try {
    /* eslint-disable @typescript-eslint/no-require-imports -- o Expo Go e o Jest não carregam estes módulos. */
    const { getApp } = require('@react-native-firebase/app') as RnfbApp;
    const native = require('@react-native-firebase/app-check') as RnfbAppCheck;
    const js = require('firebase/app-check') as JsAppCheck;
    const { channel } = require('expo-updates') as ExpoUpdates;
    /* eslint-enable @typescript-eslint/no-require-imports */

    const debug = usesDebugProvider(__DEV__, channel);
    const provider = new native.ReactNativeFirebaseAppCheckProvider();
    provider.configure({
      android: { provider: debug ? 'debug' : 'playIntegrity' },
      apple: { provider: debug ? 'debug' : 'appAttest' },
    });
    const nativeAppCheck = native.initializeAppCheck(getApp(), {
      provider,
      isTokenAutoRefreshEnabled: true,
    });
    const nextToken = nativeTokenSource(
      async (forceRefresh) => (await native.getToken(nativeAppCheck, forceRefresh)).token,
    );

    const appCheck = js.initializeAppCheck(app, {
      provider: new js.CustomProvider({
        getToken: async () => {
          const token = await nextToken();
          return { token, expireTimeMillis: tokenExpiry(token, Date.now()) };
        },
      }),
      isTokenAutoRefreshEnabled: true,
    });
    readToken = async () => (await js.getToken(appCheck)).token;
  } catch (error) {
    readToken = null;
    console.warn('[app-check] não ligou:', error);
  }
}

/**
 * O token do App Check para um pedido que não passa pelo SDK JS, ou `null`
 * sem App Check (Expo Go, emuladores, Jest), quando o atestado falha ou, com
 * `maxWaitMs`, quando ele demora mais que isso. Nunca lança.
 */
export async function getAppCheckToken(maxWaitMs?: number): Promise<string | null> {
  if (!readToken) return null;
  const token = readToken().catch(() => null);
  if (maxWaitMs === undefined) return token;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const giveUp = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), maxWaitMs);
  });
  return Promise.race([token, giveUp]).finally(() => clearTimeout(timer));
}

/** O cabeçalho do App Check, ou nada, para espalhar nos cabeçalhos de um `fetch`. */
export async function appCheckHeaders(maxWaitMs?: number): Promise<Record<string, string>> {
  const token = await getAppCheckToken(maxWaitMs);
  return token ? { [APP_CHECK_HEADER]: token } : {};
}
