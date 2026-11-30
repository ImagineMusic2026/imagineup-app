import type * as AppVersionModule from '../app-version';

/**
 * A versão do app nos pedidos (seção 42 de docs/arquitetura-api.md): a do
 * binário pelo `expo-application`, e a da config do JS no Expo Go e nos
 * binários de antes, que não têm o módulo nativo (e onde o pacote nem carrega).
 */

const mockState: {
  expoGo: boolean;
  nativeModule: boolean;
  native: string | null | Error;
  config: string | undefined;
  loaded: boolean;
} = { expoGo: false, nativeModule: true, native: '0.1.2', config: '0.1.3', loaded: false };

jest.mock('expo', () => ({
  isRunningInExpoGo: () => mockState.expoGo,
  requireOptionalNativeModule: (name: string) =>
    name === 'ExpoApplication' && mockState.nativeModule ? {} : null,
}));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return mockState.config ? { version: mockState.config } : null;
    },
  },
}));
jest.mock('expo-application', () => {
  mockState.loaded = true;
  if (mockState.native instanceof Error) throw mockState.native;
  return { nativeApplicationVersion: mockState.native };
});

function load(): typeof AppVersionModule {
  return jest.requireActual<typeof AppVersionModule>('../app-version');
}

beforeEach(() => {
  jest.resetModules();
  Object.assign(mockState, {
    expoGo: false,
    nativeModule: true,
    native: '0.1.2',
    config: '0.1.3',
    loaded: false,
  });
});

describe('a versão do app que está rodando', () => {
  it('é a do binário, e não a da config que um EAS Update trouxe', () => {
    expect(load().currentAppVersion()).toBe('0.1.2');
  });

  it('no Expo Go, a da config: a do binário seria a do próprio Expo Go', () => {
    mockState.expoGo = true;
    expect(load().currentAppVersion()).toBe('0.1.3');
    expect(mockState.loaded).toBe(false);
  });

  it('no binário sem o módulo nativo (os de antes da 0.1.2), a da config, sem carregar o pacote', () => {
    mockState.nativeModule = false;
    expect(load().currentAppVersion()).toBe('0.1.3');
    expect(mockState.loaded).toBe(false);
  });

  it('o pacote que falha mesmo com o módulo nativo também cai na config', () => {
    mockState.native = new Error('falhou ao carregar');
    expect(load().currentAppVersion()).toBe('0.1.3');
  });

  it('sem nenhuma das duas, null', () => {
    mockState.native = null;
    mockState.config = undefined;
    expect(load().currentAppVersion()).toBeNull();
  });
});
