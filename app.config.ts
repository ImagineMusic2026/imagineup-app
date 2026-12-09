import type { ConfigContext, ExpoConfig } from 'expo/config';
import { withAndroidManifest } from 'expo/config-plugins';

/**
 * Projeto no expo.dev, na conta da cliente. O ID aparece na página do projeto
 * (Project ID). Enquanto estiver vazio, o EAS Update fica desligado e o
 * `eas build` pede para ligar o projeto.
 */
const EXPO_OWNER = 'imagineup-app';
const EXPO_SLUG = 'imagineup';
const EAS_PROJECT_ID = '6984e734-3efc-40bc-8b9b-4d65bffbe085';

const BUNDLE_ID = 'br.com.imaginegroup.imagineup';

/**
 * O domínio dos links compartilhados (o `SHARE_LINK_BASE` de
 * `src/domains/invites/consts.ts` e o `INVITE_LINK_BASE` da API). Desde a
 * 0.1.3 (decisão do dono de 09/12/2026, só o vercel.app), os links de
 * conteúdo dele abrem direto no app: App Links no Android e Universal Links
 * no iPhone, com os arquivos `site/.well-known/assetlinks.json` e
 * `site/.well-known/apple-app-site-association` do `imagineup-LP`. Outro
 * domínio (a UP-46, ou a saída da Vercel) pede build nova.
 */
const LINK_HOST = 'imagineup-painel.vercel.app';

/**
 * Os caminhos que o app abre: os de conteúdo que ele compartilha (o ranking,
 * a central, o post, a agenda e o fã-clube). A página inicial fica com o
 * site, até o link do Convidar (`/?ref=`), que leva à Baixar. O Android não
 * olha a busca (`?ref=`), só o caminho.
 */
const APP_LINK_PATHS = ['/ranking', '/artista/', '/post/', '/agenda', '/fa-clube/'];

const BACKGROUND_COLOR = '#0B0B10';

const getAppConfig = ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'ImagineUP',
  slug: EXPO_SLUG,
  owner: EXPO_OWNER,
  version: '0.1.3',
  platforms: ['ios', 'android'],
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  scheme: 'imagineup',
  userInterfaceStyle: 'dark',
  backgroundColor: BACKGROUND_COLOR,
  // Cada mudança nativa gera um fingerprint novo, e um update só chega ao binário
  // com o mesmo fingerprint. Evita mandar JS para um nativo incompatível.
  runtimeVersion: { policy: 'fingerprint' },
  updates: EAS_PROJECT_ID
    ? {
        url: `https://u.expo.dev/${EAS_PROJECT_ID}`,
        checkAutomatically: 'ON_LOAD',
        fallbackToCacheTimeout: 0,
      }
    : { enabled: false },
  ios: {
    bundleIdentifier: BUNDLE_ID,
    supportsTablet: false,
    // Com o pacote instalado, o entitlement vem do plugin; esta chave só avisa
    // no prebuild se o pacote faltar.
    usesAppleSignIn: true,
    // App Check (seção 42 da nota): o arquivo do Firebase nativo vem da
    // variável de arquivo da EAS (na máquina, do caminho na mesma variável),
    // nunca do repositório público. Sem ele, o prebuild para com erro.
    googleServicesFile: process.env.GOOGLE_SERVICE_INFO_PLIST,
    // O App Attest pede a capacidade no App ID, que o eas build sincroniza
    // pelo entitlement: o primeiro build iOS com ela roda interativo (42.8).
    entitlements: {
      'com.apple.developer.devicecheck.appattest-environment': 'production',
    },
    // Universal Links (0.1.3): a capacidade Associated Domains entra no App ID
    // pela sincronização do eas build, no primeiro build iOS interativo.
    associatedDomains: [`applinks:${LINK_HOST}`],
    infoPlist: {
      CFBundleDevelopmentRegion: 'pt-BR',
      ITSAppUsesNonExemptEncryption: false,
      // Escrita como false de propósito (decisão do dono de 24/11/2026, 39.9 da
      // nota). O build 0.1.0 da loja não tem a chave, o que vale como false: a
      // interface do sistema dentro do app (o botão da Apple, o menu de editar
      // texto, as folhas do sistema) segue o idioma do app, o pt-BR do
      // CFBundleDevelopmentRegion, como o resto do app. Sem a chave, o plugin da
      // Apple a poria como true, e essa interface passaria ao idioma do aparelho
      // num iPhone fora do pt-BR. Vale para o app inteiro, e não só para a Apple.
      CFBundleAllowMixedLocalizations: false,
      // O cartão da posição (47.12 da nota) vai à folha do sistema como
      // imagem, e a folha oferece "Salvar imagem". Sem esta chave, o iOS fecha
      // o app nesse toque. Só pede acesso para gravar, e só quando o fã toca.
      NSPhotoLibraryAddUsageDescription:
        'O ImagineUP salva na sua galeria as imagens que você escolhe guardar, como o cartão da sua posição no ranking.',
    },
  },
  android: {
    package: BUNDLE_ID,
    // App Check (seção 42 da nota): como o do iOS, da variável de arquivo da EAS.
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON,
    adaptiveIcon: {
      backgroundColor: BACKGROUND_COLOR,
      foregroundImage: './assets/images/android-icon-foreground.png',
      monochromeImage: './assets/images/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
    // A foto do perfil sai do seletor do sistema, que não pede permissão de
    // mídia. A política de fotos e vídeos do Google Play recusa app com
    // READ_MEDIA_IMAGES ou READ_MEDIA_VIDEO sem ser de galeria: o bloqueio
    // tira as duas do manifesto final, venham de onde vierem (24.12 da nota).
    // O show vai para a agenda do celular pelo Intent de inserir, que não pede
    // permissão (seção 45): o READ_CALENDAR e o WRITE_CALENDAR que o plugin do
    // expo-calendar põe também saem.
    blockedPermissions: [
      'android.permission.READ_MEDIA_IMAGES',
      'android.permission.READ_MEDIA_VIDEO',
      'android.permission.READ_CALENDAR',
      'android.permission.WRITE_CALENDAR',
    ],
    // App Links (0.1.3): o Android confere o `assetlinks.json` do site na
    // instalação, com os certificados da Play; sem ele no ar, o link abre o site.
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: true,
        data: APP_LINK_PATHS.map((pathPrefix) => ({
          scheme: 'https',
          host: LINK_HOST,
          pathPrefix,
        })),
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ],
  },
  plugins: [
    'expo-router',
    [
      'expo-splash-screen',
      {
        backgroundColor: BACKGROUND_COLOR,
        image: './assets/images/splash-icon.png',
        imageWidth: 96,
      },
    ],
    // Foto do perfil (bloco 9): galeria ou câmera, sem microfone (sem RECORD_AUDIO
    // no Android). Na primeira build, conferir o manifesto final (24.12 da nota).
    [
      'expo-image-picker',
      {
        photosPermission: 'O ImagineUP usa suas fotos para a foto do seu perfil.',
        cameraPermission: 'O ImagineUP usa a câmera para a foto do seu perfil.',
        microphonePermission: false,
      },
    ],
    // Entrar com a Apple (seção 39 da nota): o entitlement e o
    // CFBundleAllowMixedLocalizations, que aqui fica no false escrito acima. O
    // prebuild já o aplica sozinho com o pacote instalado; listado, fica
    // explícito. Tirar a Apple é tirar o pacote: um build iOS sem o entitlement
    // desligaria a capacidade no App ID (sincronização do eas build).
    'expo-apple-authentication',
    // App Check (seção 42 da nota): o React Native Firebase só para o token do
    // aparelho (Play Integrity e App Attest), que o SDK JS e a API recebem. O
    // v27 só usa SPM no iOS, que exige frameworks dinâmicos (a opção estática
    // quebra o prebuild).
    '@react-native-firebase/app',
    '@react-native-firebase/app-check',
    ['expo-build-properties', { ios: { useFrameworks: 'dynamic' } }],
    // O show na agenda do celular (seção 45): a tela de novo evento do sistema,
    // que não pede acesso no iOS 17 ou mais (no iOS 16 o app abre o link do
    // Google Agenda). Os textos de uso só aparecem se um dia o app pedir o
    // acesso; a Apple quer as chaves no Info.plist porque o módulo usa o
    // EventKit.
    [
      'expo-calendar',
      {
        calendarPermission:
          'O ImagineUP usa o calendário para salvar os shows em que você marcou Eu vou.',
        remindersPermission: 'O ImagineUP não usa os seus lembretes.',
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
  extra: {
    eas: EAS_PROJECT_ID ? { projectId: EAS_PROJECT_ID } : {},
  },
});

export default (context: ConfigContext): ExpoConfig =>
  withAndroidManifest(getAppConfig(context), (config) => {
    const features = (config.modResults.manifest['uses-feature'] ??= []);
    const optionalFeatures = ['android.hardware.screen.portrait', 'android.hardware.wifi'];

    // O Google Play infere esses requisitos pela orientação e por ACCESS_WIFI_STATE.
    for (const name of optionalFeatures) {
      const declaration = features.find((feature) => feature.$['android:name'] === name);
      if (declaration) {
        declaration.$['android:required'] = 'false';
      } else {
        features.push({ $: { 'android:name': name, 'android:required': 'false' } });
      }
    }

    return config;
  });
