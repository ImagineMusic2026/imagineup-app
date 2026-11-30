import type * as InstalledVersionModule from '../installed-version';

/**
 * A versão instalada no aviso de atualizar (seção 43 de
 * docs/arquitetura-api.md): a do app.config embutido no binário, que o EAS
 * Update não troca, e a da config do JS só sem ele (o Expo Go).
 */

const mockState: { expoGo: boolean; manifest: unknown; config: string | undefined } = {
  expoGo: false,
  manifest: '{"name":"ImagineUP","version":"0.1.1"}',
  config: '0.1.2',
};

jest.mock('expo', () => ({
  isRunningInExpoGo: () => mockState.expoGo,
  requireOptionalNativeModule: (name: string) =>
    name === 'ExponentConstants' && mockState.manifest !== undefined
      ? { manifest: mockState.manifest }
      : null,
}));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return mockState.config ? { version: mockState.config } : null;
    },
  },
}));

function load(): typeof InstalledVersionModule {
  return jest.requireActual<typeof InstalledVersionModule>('../installed-version');
}

beforeEach(() => {
  jest.resetModules();
  Object.assign(mockState, {
    expoGo: false,
    manifest: '{"name":"ImagineUP","version":"0.1.1"}',
    config: '0.1.2',
  });
});

describe('a versão do app instalado', () => {
  it('no Android, a do app.config embutido (texto JSON), e não a de um update mais novo', () => {
    expect(load().installedVersion()).toBe('0.1.1');
  });

  it('no iPhone, a do app.config embutido (mapa)', () => {
    mockState.manifest = { name: 'ImagineUP', version: '0.1.1' };
    expect(load().installedVersion()).toBe('0.1.1');
  });

  it('no Expo Go, a da config do JS: a embutida seria a do próprio Expo Go', () => {
    mockState.expoGo = true;
    expect(load().installedVersion()).toBe('0.1.2');
  });

  it('sem o app.config embutido, ilegível ou sem a versão, a da config do JS', () => {
    mockState.manifest = undefined;
    expect(load().installedVersion()).toBe('0.1.2');

    jest.resetModules();
    mockState.manifest = '{não é json';
    expect(load().installedVersion()).toBe('0.1.2');

    jest.resetModules();
    mockState.manifest = { name: 'ImagineUP' };
    expect(load().installedVersion()).toBe('0.1.2');
  });

  it('sem nenhuma das duas, null', () => {
    mockState.manifest = undefined;
    mockState.config = undefined;
    expect(load().installedVersion()).toBeNull();
  });
});
