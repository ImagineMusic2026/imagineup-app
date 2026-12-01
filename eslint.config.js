// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const prettierConfig = require('eslint-config-prettier');

// As decisões de stack do projeto viram erro de lint, para não depender de revisão.
const restrictedImports = {
  paths: [
    {
      name: 'react-native',
      importNames: ['Text'],
      message: 'Use o Text de @/components/text, que aplica as variantes do tema.',
    },
    {
      name: 'react-native',
      importNames: ['FlatList', 'SectionList', 'VirtualizedList'],
      message: 'Use FlashList de @shopify/flash-list.',
    },
    {
      name: 'expo-haptics',
      message: 'Use a camada semântica de @/services/haptics.',
    },
    { name: '@expo/vector-icons', message: 'Use lucide-react-native pelo @/components/icon.' },
    {
      name: 'phosphor-react-native',
      message:
        'Importe cada ícone pelo caminho (phosphor-react-native/src/icons/<Nome>): o índice leva os 1.500 ícones para o bundle.',
    },
    { name: 'moment', message: 'Use date-fns pelo @/utils/date.' },
    { name: 'dayjs', message: 'Use date-fns pelo @/utils/date.' },
    { name: 'yup', message: 'Use zod.' },
    { name: 'nativewind', message: 'O projeto usa StyleSheet puro.' },
    { name: 'styled-components', message: 'O projeto usa StyleSheet puro.' },
    { name: 'styled-components/native', message: 'O projeto usa StyleSheet puro.' },
    { name: 'react-native-unistyles', message: 'O projeto usa StyleSheet puro.' },
    { name: 'tamagui', message: 'O projeto usa StyleSheet puro.' },
  ],
  patterns: [
    {
      group: ['@react-navigation/*'],
      message: 'Desde a SDK 56 o Expo Router não aceita @react-navigation. Importe de expo-router.',
    },
  ],
};

// O SDK do Storage só em src/firebase (bloco 9): importado por um api.ts, o
// build ESM dele quebraria no Jest quase toda suíte, que só mocka o @/firebase.
// O mesmo vale para o App Check do SDK JS, e o React Native Firebase não roda
// no Expo Go (seção 42): os dois só em src/firebase/app-check.ts.
const firebaseOnlyImports = [
  { name: 'firebase/storage', message: 'Use @/firebase: fora dele, o Jest quebra.' },
  { name: 'firebase/app-check', message: 'Use @/firebase/app-check: fora dele, o Jest quebra.' },
  {
    name: '@react-native-firebase/app',
    message: 'Use @/firebase/app-check: o Expo Go não tem o módulo nativo.',
  },
  {
    name: '@react-native-firebase/app-check',
    message: 'Use @/firebase/app-check: o Expo Go não tem o módulo nativo.',
  },
];
const restrictedWithStorage = {
  ...restrictedImports,
  paths: [...restrictedImports.paths, ...firebaseOnlyImports],
};

// As consultas passam pelos hooks da casa (estudo de custo de 30/11/2026): eles
// as ligam ao cache só com a aba delas à vista e buscam só a primeira página
// das listas nas buscas automáticas.
const queryHooksImport = {
  name: '@tanstack/react-query',
  importNames: ['useQuery', 'useInfiniteQuery'],
  message: 'Use o useQuery e o useInfiniteQuery de @/services/query/hooks.',
};
const restrictedInApp = {
  ...restrictedWithStorage,
  paths: [...restrictedWithStorage.paths, queryHooksImport],
};

module.exports = defineConfig([
  expoConfig,
  prettierConfig,
  {
    // functions/ é outro pacote (Node), com tsc e testes próprios.
    ignores: ['dist/*', 'coverage/*', '.expo/*', 'functions/**'],
  },
  {
    rules: {
      'no-restricted-imports': ['error', restrictedInApp],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
    },
  },
  {
    // O único lugar do app que importa o SDK do Storage.
    files: ['src/firebase/**'],
    rules: { 'no-restricted-imports': ['error', restrictedImports] },
  },
  {
    // O único lugar que usa os hooks de consulta crus do TanStack.
    files: ['src/services/query/hooks.ts'],
    rules: { 'no-restricted-imports': ['error', restrictedWithStorage] },
  },
  {
    // Os únicos lugares que podem tocar nas APIs cruas que a regra acima bloqueia.
    files: [
      'src/components/text/**',
      'src/components/error-boundary/**',
      'src/services/haptics/**',
      '**/__tests__/**',
    ],
    rules: { 'no-restricted-imports': 'off' },
  },
  {
    files: ['**/__tests__/**', 'jest.setup.js', 'jest.after-env.js'],
    languageOptions: { globals: { jest: 'readonly' } },
  },
]);
