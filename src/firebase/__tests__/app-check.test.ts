import type * as AppCheckModule from '../app-check';

/**
 * O App Check do app (seção 42 de docs/arquitetura-api.md): o token do
 * aparelho pelo React Native Firebase, entregue ao SDK JS por um
 * CustomProvider e aos pedidos que passam por fora dele; fora do Expo Go e dos
 * emuladores, sem nunca travar o app; e as travas da configuração da build.
 */

// O que o módulo lê a cada `startAppCheck`: o Expo Go, o host dos emuladores e o canal.
const mockState: { expoGo: boolean; emulatorHost: string | undefined; channel: string | null } = {
  expoGo: false,
  emulatorHost: undefined,
  channel: 'production',
};
jest.mock('expo', () => ({ isRunningInExpoGo: () => mockState.expoGo }));
jest.mock('@/config/env', () => ({
  get firebaseEmulatorHost() {
    return mockState.emulatorHost;
  },
}));
jest.mock('expo-updates', () => ({
  get channel() {
    return mockState.channel;
  },
}));

// O React Native Firebase (o nativo) e o App Check do SDK JS, trocados por registros.
const NATIVE_APP_CHECK = { nativo: true };
const mockConfigure = jest.fn();
const mockNativeInit = jest.fn((..._args: unknown[]) => NATIVE_APP_CHECK);
const mockNativeGetToken = jest.fn();
jest.mock('@react-native-firebase/app', () => ({ getApp: () => ({ name: '[DEFAULT]' }) }));
jest.mock('@react-native-firebase/app-check', () => ({
  ReactNativeFirebaseAppCheckProvider: class {
    configure = mockConfigure;
  },
  initializeAppCheck: (...args: unknown[]) => mockNativeInit(...args),
  getToken: (...args: unknown[]) => mockNativeGetToken(...args),
}));

type ProviderOptions = { getToken: () => Promise<{ token: string; expireTimeMillis: number }> };
const JS_APP_CHECK = { js: true };
const mockJsInit = jest.fn((..._args: unknown[]) => JS_APP_CHECK);
const mockJsGetToken = jest.fn();
jest.mock('firebase/app-check', () => ({
  CustomProvider: class {
    options: ProviderOptions;
    constructor(options: ProviderOptions) {
      this.options = options;
    }
  },
  initializeAppCheck: (...args: unknown[]) => mockJsInit(...args),
  getToken: (...args: unknown[]) => mockJsGetToken(...args),
}));

// O app.config.ts carregado de verdade: o plugin do manifesto do Android não importa aqui.
jest.mock('expo/config-plugins', () => ({ withAndroidManifest: (config: unknown) => config }));

const FIREBASE_APP = { name: 'app-do-sdk-js' } as never;
const EXP_SECONDS = 1_800_000_000;

/** Um token no formato do App Check; o `note` faz o base64url ter `-` e `_` e pedir preenchimento. */
function jwt(payload: object): string {
  const encode = (value: object) =>
    btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${encode({ alg: 'RS256', kid: 'chave' })}.${encode(payload)}.assinatura`;
}
const TOKEN = jwt({ exp: EXP_SECONDS, sub: '1:1086341207703:android:abc', note: '???>>>' });

function load(): typeof AppCheckModule {
  return jest.requireActual<typeof AppCheckModule>('../app-check');
}

/** O CustomProvider que o SDK JS recebeu no `initializeAppCheck`. */
function jsProvider(): ProviderOptions {
  const options = mockJsInit.mock.calls[0]?.[1] as { provider: { options: ProviderOptions } };
  return options.provider.options;
}

beforeEach(() => {
  jest.resetModules();
  jest.clearAllMocks();
  mockState.expoGo = false;
  mockState.emulatorHost = undefined;
  mockState.channel = 'production';
});

describe('o provedor e a validade do token', () => {
  it('a depuração vale no desenvolvimento e nas builds internas (canal preview), e só nelas', () => {
    const { usesDebugProvider } = load();
    expect(usesDebugProvider(true, 'production')).toBe(true);
    expect(usesDebugProvider(false, 'preview')).toBe(true);
    expect(usesDebugProvider(false, 'production')).toBe(false);
    expect(usesDebugProvider(false, null)).toBe(false);
    expect(usesDebugProvider(false, undefined)).toBe(false);
  });

  it('a validade é o exp do token, lido em base64url', () => {
    const { tokenExpiry } = load();
    expect(TOKEN.split('.')[1]).toMatch(/[-_]/);
    expect(tokenExpiry(TOKEN, 0)).toBe(EXP_SECONDS * 1000);
  });

  it('sem o exp legível, a validade é a reserva curta, a contar de agora', () => {
    const { FALLBACK_TOKEN_LIFETIME_MS, tokenExpiry } = load();
    const now = 1_000;
    expect(tokenExpiry(jwt({ sub: 'sem-exp' }), now)).toBe(now + FALLBACK_TOKEN_LIFETIME_MS);
    expect(tokenExpiry('nao-e-um-token', now)).toBe(now + FALLBACK_TOKEN_LIFETIME_MS);
    expect(tokenExpiry('a.%%%.c', now)).toBe(now + FALLBACK_TOKEN_LIFETIME_MS);
  });
});

describe('o App Check no app', () => {
  it('no Expo Go, que não tem o módulo nativo, não liga nada e o pedido sai sem o token', async () => {
    mockState.expoGo = true;
    const { appCheckHeaders, getAppCheckToken, startAppCheck } = load();

    startAppCheck(FIREBASE_APP);

    expect(mockNativeInit).not.toHaveBeenCalled();
    expect(mockJsInit).not.toHaveBeenCalled();
    await expect(getAppCheckToken()).resolves.toBeNull();
    await expect(appCheckHeaders()).resolves.toEqual({});
  });

  it('com os emuladores (projeto demo), também fica de fora', async () => {
    mockState.emulatorHost = '10.0.2.2';
    const { getAppCheckToken, startAppCheck } = load();

    startAppCheck(FIREBASE_APP);

    expect(mockNativeInit).not.toHaveBeenCalled();
    await expect(getAppCheckToken()).resolves.toBeNull();
  });

  it('em desenvolvimento, liga o nativo com a depuração e entrega o token dele ao SDK JS, com a validade', async () => {
    const { startAppCheck } = load();
    mockNativeGetToken.mockResolvedValue({ token: TOKEN });

    startAppCheck(FIREBASE_APP);

    expect(mockConfigure).toHaveBeenCalledWith({
      android: { provider: 'debug' },
      apple: { provider: 'debug' },
    });
    expect(mockNativeInit).toHaveBeenCalledWith(
      { name: '[DEFAULT]' },
      expect.objectContaining({ isTokenAutoRefreshEnabled: true }),
    );
    expect(mockJsInit).toHaveBeenCalledWith(
      FIREBASE_APP,
      expect.objectContaining({ isTokenAutoRefreshEnabled: true }),
    );
    await expect(jsProvider().getToken()).resolves.toEqual({
      token: TOKEN,
      expireTimeMillis: EXP_SECONDS * 1000,
    });
    expect(mockNativeGetToken).toHaveBeenCalledWith(NATIVE_APP_CHECK, false);
  });

  it('a renovação do SDK JS que receberia o mesmo token força o nativo a buscar outro', async () => {
    const { startAppCheck } = load();
    const fresh = jwt({ exp: EXP_SECONDS + 3600 });
    mockNativeGetToken.mockImplementation(async (_appCheck: unknown, force?: boolean) => ({
      token: force ? fresh : TOKEN,
    }));
    startAppCheck(FIREBASE_APP);

    await expect(jsProvider().getToken()).resolves.toMatchObject({ token: TOKEN });
    await expect(jsProvider().getToken()).resolves.toMatchObject({ token: fresh });
    expect(mockNativeGetToken).toHaveBeenLastCalledWith(NATIVE_APP_CHECK, true);
  });

  it('na build da loja, o Play Integrity e o App Attest; na build interna (preview), a depuração', () => {
    const globals = globalThis as { __DEV__?: boolean };
    const dev = globals.__DEV__;
    globals.__DEV__ = false;
    try {
      load().startAppCheck(FIREBASE_APP);
      expect(mockConfigure).toHaveBeenLastCalledWith({
        android: { provider: 'playIntegrity' },
        apple: { provider: 'appAttest' },
      });

      jest.resetModules();
      mockState.channel = 'preview';
      load().startAppCheck(FIREBASE_APP);
      expect(mockConfigure).toHaveBeenLastCalledWith({
        android: { provider: 'debug' },
        apple: { provider: 'debug' },
      });
    } finally {
      globals.__DEV__ = dev;
    }
  });

  it('liga uma vez só, mesmo chamado de novo', () => {
    const { startAppCheck } = load();
    startAppCheck(FIREBASE_APP);
    startAppCheck(FIREBASE_APP);
    expect(mockNativeInit).toHaveBeenCalledTimes(1);
    expect(mockJsInit).toHaveBeenCalledTimes(1);
  });

  it('os pedidos por fora do SDK JS levam o token dele, e a falha do atestado vira pedido sem o token', async () => {
    const { APP_CHECK_HEADER, appCheckHeaders, getAppCheckToken, startAppCheck } = load();
    startAppCheck(FIREBASE_APP);

    mockJsGetToken.mockResolvedValueOnce({ token: 'token-do-aparelho' });
    await expect(getAppCheckToken()).resolves.toBe('token-do-aparelho');
    expect(mockJsGetToken).toHaveBeenCalledWith(JS_APP_CHECK);

    mockJsGetToken.mockResolvedValueOnce({ token: 'token-do-aparelho' });
    await expect(appCheckHeaders()).resolves.toEqual({ [APP_CHECK_HEADER]: 'token-do-aparelho' });

    mockJsGetToken.mockRejectedValueOnce(new Error('appCheck/fetch-status-error'));
    await expect(getAppCheckToken()).resolves.toBeNull();
    mockJsGetToken.mockRejectedValueOnce(new Error('appCheck/fetch-status-error'));
    await expect(appCheckHeaders()).resolves.toEqual({});
  });

  it('o módulo nativo que falha ao ligar não derruba o app: segue sem o token', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockNativeInit.mockImplementationOnce(() => {
      throw new Error('Native module RNFBAppCheckModule not found');
    });
    const { getAppCheckToken, startAppCheck } = load();

    expect(() => startAppCheck(FIREBASE_APP)).not.toThrow();

    expect(mockJsInit).not.toHaveBeenCalled();
    await expect(getAppCheckToken()).resolves.toBeNull();
    expect(warn).toHaveBeenCalledWith('[app-check] não ligou:', expect.any(Error));
    warn.mockRestore();
  });

  it('com prazo de espera, o pedido segue sem o token quando o atestado demora mais', async () => {
    jest.useFakeTimers();
    try {
      const { getAppCheckToken, startAppCheck } = load();
      startAppCheck(FIREBASE_APP);
      mockJsGetToken.mockReturnValueOnce(new Promise(() => undefined));

      const answer = getAppCheckToken(2_000);
      await jest.advanceTimersByTimeAsync(2_000);
      await expect(answer).resolves.toBeNull();

      mockJsGetToken.mockResolvedValueOnce({ token: 'token-do-aparelho' });
      await expect(getAppCheckToken(2_000)).resolves.toBe('token-do-aparelho');
    } finally {
      jest.useRealTimers();
    }
  });

  it('o token do aparelho que não chega no prazo faz o SDK JS seguir sem ele', async () => {
    jest.useFakeTimers();
    try {
      const { APP_CHECK_TOKEN_TIMEOUT_MS, startAppCheck } = load();
      mockNativeGetToken.mockReturnValue(new Promise(() => undefined));
      startAppCheck(FIREBASE_APP);

      const answer = jsProvider().getToken();
      const settled = expect(answer).rejects.toThrow(`${APP_CHECK_TOKEN_TIMEOUT_MS} ms`);
      await jest.advanceTimersByTimeAsync(APP_CHECK_TOKEN_TIMEOUT_MS);
      await settled;
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('a fonte do token do nativo (42.1)', () => {
  // O relógio do teste, que só anda quando o teste manda.
  let clock = 0;
  const now = () => clock;

  /** Um nativo de mentira: devolve o guardado e, forçado, um token novo. */
  function fakeNative(initial = 'T1') {
    let stored = initial;
    let minted = 1;
    const read = jest.fn(async (forceRefresh: boolean) => {
      if (forceRefresh) {
        minted += 1;
        stored = `T${minted}`;
      }
      return stored;
    });
    return read;
  }

  beforeEach(() => {
    clock = 1_000_000;
  });

  it('o primeiro pedido leva o token guardado no nativo, sem forçar', async () => {
    const { nativeTokenSource } = load();
    const read = fakeNative();
    await expect(nativeTokenSource(read, now)()).resolves.toBe('T1');
    expect(read.mock.calls).toEqual([[false]]);
  });

  it('o mesmo token de novo (a renovação do SDK JS) força o nativo, e o seguinte é o novo', async () => {
    const { nativeTokenSource } = load();
    const read = fakeNative();
    const next = nativeTokenSource(read, now);
    await next();
    await expect(next()).resolves.toBe('T2');
    expect(read.mock.calls).toEqual([[false], [false], [true]]);
  });

  it('outra renovação forçada antes do intervalo falha sem chamar o nativo, e o SDK JS espera', async () => {
    const { APP_CHECK_FORCED_REFRESH_MIN_MS, nativeTokenSource } = load();
    const read = fakeNative();
    const next = nativeTokenSource(read, now);
    await next();
    await next(); // força: T2

    clock += APP_CHECK_FORCED_REFRESH_MIN_MS - 1;
    await expect(next()).rejects.toThrow('o mesmo token');
    expect(read).toHaveBeenCalledTimes(4); // a leitura sem forçar, e nada forçado

    clock += 1;
    await expect(next()).resolves.toBe('T3');
  });

  it('a renovação forçada que devolve o mesmo token falha', async () => {
    const { nativeTokenSource } = load();
    const read = jest.fn(async () => 'T1');
    const next = nativeTokenSource(read, now);
    await next();
    await expect(next()).rejects.toThrow('a renovação devolveu o mesmo token');
  });

  it('o token que o nativo trocou sozinho passa sem forçar', async () => {
    const { nativeTokenSource } = load();
    const read = jest.fn<Promise<string>, [boolean]>();
    read.mockResolvedValueOnce('T1').mockResolvedValueOnce('T9');
    const next = nativeTokenSource(read, now);
    await next();
    await expect(next()).resolves.toBe('T9');
    expect(read.mock.calls).toEqual([[false], [false]]);
  });

  it('depois de uma falha do nativo, falha na hora até o fim da espera', async () => {
    const { APP_CHECK_FAILURE_COOLDOWN_MS, nativeTokenSource } = load();
    const read = jest.fn<Promise<string>, [boolean]>();
    read.mockRejectedValueOnce(new Error('Too many attempts.')).mockResolvedValue('T1');
    const next = nativeTokenSource(read, now);

    await expect(next()).rejects.toThrow('Too many attempts.');
    clock += APP_CHECK_FAILURE_COOLDOWN_MS - 1;
    await expect(next()).rejects.toThrow('em espera');
    expect(read).toHaveBeenCalledTimes(1);

    clock += 1;
    await expect(next()).resolves.toBe('T1');
  });

  it('o nativo que não responde no prazo vira falha, e a espera vale para os pedidos seguintes', async () => {
    jest.useFakeTimers();
    try {
      const { APP_CHECK_TOKEN_TIMEOUT_MS, nativeTokenSource } = load();
      const read = jest.fn(() => new Promise<string>(() => undefined));
      const next = nativeTokenSource(read, now);

      const answer = expect(next()).rejects.toThrow(`${APP_CHECK_TOKEN_TIMEOUT_MS} ms`);
      await jest.advanceTimersByTimeAsync(APP_CHECK_TOKEN_TIMEOUT_MS);
      await answer;

      await expect(next()).rejects.toThrow('em espera');
      expect(read).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('a configuração da build para o App Check', () => {
  type Config = {
    plugins?: (string | [string, unknown])[];
    ios?: { googleServicesFile?: string; entitlements?: Record<string, unknown> };
    android?: { googleServicesFile?: string };
  };
  const appConfig = (): Config =>
    jest
      .requireActual<{ default: (context: { config: object }) => Config }>('../../../app.config')
      .default({ config: {} });

  const env = process.env;
  afterEach(() => {
    process.env = env;
  });

  it('os arquivos do Firebase nativo vêm das variáveis da EAS, e nunca de um caminho do repositório', () => {
    process.env = {
      ...env,
      GOOGLE_SERVICES_JSON: '/eas/google-services.json',
      GOOGLE_SERVICE_INFO_PLIST: '/eas/GoogleService-Info.plist',
    };
    expect(appConfig().android?.googleServicesFile).toBe('/eas/google-services.json');
    expect(appConfig().ios?.googleServicesFile).toBe('/eas/GoogleService-Info.plist');

    process.env = { ...env };
    delete process.env.GOOGLE_SERVICES_JSON;
    delete process.env.GOOGLE_SERVICE_INFO_PLIST;
    expect(appConfig().android?.googleServicesFile).toBeUndefined();
    expect(appConfig().ios?.googleServicesFile).toBeUndefined();
  });

  it('o .gitignore deixa os dois arquivos fora do repositório público', () => {
    // Sem os tipos do Node no app: o fs tipado à mão, e a raiz pelo caminho deste teste.
    const { readFileSync } = jest.requireActual<{
      readFileSync: (file: string, encoding: 'utf8') => string;
    }>('fs');
    const root = String(expect.getState().testPath).replace(
      /[\\/]src[\\/]firebase[\\/]__tests__[\\/][^\\/]+$/,
      '',
    );
    const lines = readFileSync(`${root}/.gitignore`, 'utf8')
      .split(/\r?\n/)
      .map((line: string) => line.trim());
    expect(lines).toEqual(
      expect.arrayContaining(['google-services.json', 'GoogleService-Info.plist']),
    );
  });

  it('os plugins do React Native Firebase, os frameworks dinâmicos e o App Attest de produção', () => {
    const config = appConfig();
    expect(config.plugins).toEqual(
      expect.arrayContaining([
        '@react-native-firebase/app',
        '@react-native-firebase/app-check',
        ['expo-build-properties', { ios: { useFrameworks: 'dynamic' } }],
      ]),
    );
    expect(config.ios?.entitlements).toEqual({
      'com.apple.developer.devicecheck.appattest-environment': 'production',
    });
  });
});
