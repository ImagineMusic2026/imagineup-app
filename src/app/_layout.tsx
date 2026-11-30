import '@/config/zod';

import {
  Manrope_400Regular,
  Manrope_500Medium,
  Manrope_600SemiBold,
  Manrope_700Bold,
  Manrope_800ExtraBold,
} from '@expo-google-fonts/manrope';
import { Sora_700Bold, Sora_800ExtraBold } from '@expo-google-fonts/sora';
import { isRunningInExpoGo } from 'expo';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';

import { LaunchSplash, launchSplashPlayed } from '@/components/launch-splash';
import { preloadLogo } from '@/components/logo';
import { UpdateGate } from '@/domains/app-update';
import {
  preloadPhotoWall,
  releasePhotoWall,
  useAppleCredentialCheck,
  useAuthListener,
  useInviteSync,
} from '@/domains/auth';
import { usePrefersReducedMotion } from '@/hooks/use-prefers-reduced-motion';
import { useSessionGate } from '@/hooks/use-session-gate';
import { createStackEntrance } from '@/hooks/use-stack-fade';
import { useStackScreenOptions } from '@/hooks/use-stack-screen-options';
import { AppProviders } from '@/providers/app-providers';
import { colors, motion, radii } from '@/theme';

export { ErrorBoundary } from '@/components/error-boundary';

SplashScreen.preventAutoHideAsync().catch(() => undefined);
// O Expo Go não aceita opções de splash e avisa a cada abertura. O fade é o
// que a abertura da marca espera antes da batida (`motion.launch.handoff`).
if (!isRunningInExpoGo()) {
  SplashScreen.setOptions({ duration: motion.launch.handoff, fade: true });
}

export default function RootLayout() {
  useAuthListener();
  // A Apple em cada sessão: a disponibilidade, o nome guardado e, no iPhone, a
  // credencial revogada que tira a sessão da Apple (seção 39).
  useAppleCredentialCheck();
  // Manda o convite amarrado à conta da sessão e a visita do link que abriu o app.
  useInviteSync();
  const [fontsLoaded, fontError] = useFonts({
    Sora_700Bold,
    Sora_800ExtraBold,
    Manrope_400Regular,
    Manrope_500Medium,
    Manrope_600SemiBold,
    Manrope_700Bold,
    Manrope_800ExtraBold,
  });
  const { ready: sessionReady, signedIn, onboarded } = useSessionGate();
  const stackScreenOptions = useStackScreenOptions();
  // A abertura da marca (`LaunchSplash`), uma vez por execução do app: a
  // primeira tela monta por baixo dela e só entra quando ela começa a sair.
  // Com reduzir movimento, a splash nativa sai direto para a tela, como antes.
  const reducedMotion = usePrefersReducedMotion();
  const [launch] = useState(() => !reducedMotion && !launchSplashPlayed());
  const [launchGate] = useState(() => createStackEntrance(!launch));
  const [launchDone, setLaunchDone] = useState(!launch);

  const fontsSettled = fontsLoaded || !!fontError;
  const ready = fontsSettled && sessionReady;

  // O logo da 1k e da 1d decodifica depois das fontes: junto com elas, no
  // Expo Go, as fontes chegavam depois da primeira tela (título cortado e
  // texto na fonte do sistema).
  useEffect(() => {
    if (fontsSettled) preloadLogo();
  }, [fontsSettled]);

  // As capas da parede são só da abertura: carregam logo depois das fontes,
  // ainda com a sessão por conhecer, para já estarem na memória quando a
  // abertura aparece, e saem dela quando se sabe que o fã está dentro da
  // conta. Quem abre o app com a sessão já conhecida e logada não as carrega.
  useEffect(() => {
    if (!fontsSettled) return;
    if (sessionReady && signedIn) releasePhotoWall();
    else preloadPhotoWall();
  }, [fontsSettled, sessionReady, signedIn]);

  // Com a abertura, quem tira a splash nativa é ela, quando o símbolo dela já
  // está na tela, no lugar do da splash.
  useEffect(() => {
    if (ready && !launch) SplashScreen.hideAsync().catch(() => undefined);
  }, [launch, ready]);

  if (!ready) return null;

  return (
    <AppProviders entranceGate={launchGate}>
      <StatusBar style="light" />
      {/* O aviso de atualizar (seção 43): abaixo da versão mínima, nenhuma tela
          monta nem chama a API; a abertura da marca segue por cima. */}
      <UpdateGate>
        <Stack screenOptions={stackScreenOptions}>
          <Stack.Protected guard={!signedIn}>
            <Stack.Screen name="(auth)" />
          </Stack.Protected>
          <Stack.Protected guard={signedIn && !onboarded}>
            <Stack.Screen name="(onboarding)" />
          </Stack.Protected>
          <Stack.Protected guard={signedIn && onboarded}>
            <Stack.Screen name="(tabs)" />
            {/* Post fica fora das abas: a tela de comentários tem teclado e não leva tab bar. */}
            <Stack.Screen name="post/[postId]" />
            {/* Perfil público de outro fã, aberto pelo ranking e pelos comentários:
              tela empilhada, sem tab bar, no modelo do post, com denunciar e
              bloquear (seção 29). */}
            <Stack.Screen name="fa/[fanId]" />
            {/* "Editar perfil" fora das abas, com o header fixo (X, título e ✓). Push
              padrão: o "sem animação" de reduzir movimento vem da pilha. */}
            <Stack.Screen name="editar-perfil" />
            {/* "Trocar senha" e "Trocar e-mail", abertas pelos Ajustes (seção 29):
              formulários com teclado, fora das abas e com push padrão, como o
              "Editar perfil". */}
            <Stack.Screen name="trocar-senha" />
            <Stack.Screen name="trocar-email" />
            {/* "Código de convite" (20.18), aberta pela linha "Tenho um código de
              convite" dos Ajustes nos 7 primeiros dias da conta: formulário
              com teclado, fora das abas e com push padrão, como as telas de
              conta. */}
            <Stack.Screen name="tenho-um-codigo" />
            {/* O Suporte dos Ajustes (seção 38): Reportar problema, Sugerir
              funcionalidade e Feedback geral, uma tela por tipo, com o campo
              grande e o teclado aberto. Fora das abas e com push padrão, como
              as telas de conta. */}
            <Stack.Screen name="suporte/[tipo]" />
            {/* "Excluir conta", a última opção do "Editar perfil" (26/10/2026):
              por cima dele, fora das abas e com push padrão (o campo de senha
              tem teclado), e o "Manter minha conta" volta para ele. */}
            <Stack.Screen name="excluir-conta" />
            {/* O fã-clube gerido pelo fã (seção 34): o estado do fã ou o "Meu
              fã-clube", a candidatura e a nova publicação, abertos pelos
              Ajustes, fora das abas e com push padrão (as duas últimas têm
              teclado). Sem o programa aberto no servidor, só dizem que o
              fã-clube não está disponível. */}
            <Stack.Screen name="meu-fa-clube/index" />
            <Stack.Screen name="meu-fa-clube/candidatura" />
            <Stack.Screen name="meu-fa-clube/nova-publicacao" />
            {/* A página pública do fã-clube (seção 34, etapa 8): fora das abas, no
              modelo do perfil público e do post, o destino do link de convite.
              Sem a resposta do servidor novo, só diz que não está disponível. */}
            <Stack.Screen name="fa-clube/[clubeId]" />
            {/* A tela da publicação do fã-clube (seção 37, etapa 6 de 37.13): os
              comentários, as respostas e o campo com teclado, fora das abas,
              no modelo do post. */}
            <Stack.Screen name="fa-clube/publicacao/[publicacaoId]" />
            {/* "Gerar meu link" na altura do conteúdo: o link, as regras e o botão
              aparecem sem o fã puxar a sheet. */}
            <Stack.Screen
              name="convidar"
              options={{
                presentation: 'formSheet',
                sheetAllowedDetents: 'fitToContents',
                sheetGrabberVisible: true,
                sheetCornerRadius: radii.sheet,
                contentStyle: { backgroundColor: colors.surface },
              }}
            />
            {/* "Sair da central" da 1d, provisória (UP-48), na altura do conteúdo,
              no visual do "Gerar meu link". */}
            <Stack.Screen
              name="sair-da-central/[artistaId]"
              options={{
                presentation: 'formSheet',
                sheetAllowedDetents: 'fitToContents',
                sheetGrabberVisible: true,
                sheetCornerRadius: radii.sheet,
                contentStyle: { backgroundColor: colors.surface },
              }}
            />
            {/* "Opções do comentário" do post (denunciar e bloquear), provisória
              (UP-48), na altura do conteúdo, no visual das outras sheets. */}
            <Stack.Screen
              name="comentario/[comentarioId]"
              options={{
                presentation: 'formSheet',
                sheetAllowedDetents: 'fitToContents',
                sheetGrabberVisible: true,
                sheetCornerRadius: radii.sheet,
                contentStyle: { backgroundColor: colors.surface },
              }}
            />
            {/* "Opções do comentário" do fã-clube (seção 37, etapa 7 de 37.13):
              denunciar e bloquear, no molde da do post. */}
            <Stack.Screen
              name="comentario-fa-clube/[comentarioId]"
              options={{
                presentation: 'formSheet',
                sheetAllowedDetents: 'fitToContents',
                sheetGrabberVisible: true,
                sheetCornerRadius: radii.sheet,
                contentStyle: { backgroundColor: colors.surface },
              }}
            />
            {/* "Denunciar perfil", aberta pelo perfil público (seção 29), na altura
              do conteúdo, no molde da "Opções do comentário". */}
            <Stack.Screen
              name="denunciar-perfil/[fanId]"
              options={{
                presentation: 'formSheet',
                sheetAllowedDetents: 'fitToContents',
                sheetGrabberVisible: true,
                sheetCornerRadius: radii.sheet,
                contentStyle: { backgroundColor: colors.surface },
              }}
            />
            {/* "Denunciar publicação" e "Deixar de seguir?" do fã-clube (seção 34),
              na altura do conteúdo, no molde da "Denunciar perfil". */}
            <Stack.Screen
              name="denunciar-publicacao/[publicacaoId]"
              options={{
                presentation: 'formSheet',
                sheetAllowedDetents: 'fitToContents',
                sheetGrabberVisible: true,
                sheetCornerRadius: radii.sheet,
                contentStyle: { backgroundColor: colors.surface },
              }}
            />
            <Stack.Screen
              name="deixar-de-seguir/[clubeId]"
              options={{
                presentation: 'formSheet',
                sheetAllowedDetents: 'fitToContents',
                sheetGrabberVisible: true,
                sheetCornerRadius: radii.sheet,
                contentStyle: { backgroundColor: colors.surface },
              }}
            />
            {/* "Regras do fã-clube", aberta pela apresentação: as condições e o
              texto do reconhecimento dentro do app (seção 34, decisão 47), na
              altura do conteúdo, no molde do "Gerar meu link". */}
            <Stack.Screen
              name="meu-fa-clube/regras"
              options={{
                presentation: 'formSheet',
                sheetAllowedDetents: 'fitToContents',
                sheetGrabberVisible: true,
                sheetCornerRadius: radii.sheet,
                contentStyle: { backgroundColor: colors.surface },
              }}
            />
            {/* Detalhe, confirmação e instruções do resgate (1h), em altura cheia:
              a foto, o quadro de pontos e o botão preso no pé. */}
            <Stack.Screen
              name="recompensa/[recompensaId]"
              options={{
                presentation: 'formSheet',
                sheetAllowedDetents: [1],
                sheetGrabberVisible: true,
                sheetCornerRadius: radii.sheet,
                contentStyle: { backgroundColor: colors.surface },
              }}
            />
          </Stack.Protected>
          {/* Fora dos guards: guarda o código do convite e segue para uma rota permitida. */}
          <Stack.Screen name="convite/[codigo]" options={{ animation: 'none' }} />
        </Stack>
      </UpdateGate>
      {launchDone ? null : (
        <LaunchSplash onLeave={() => launchGate.enter()} onDone={() => setLaunchDone(true)} />
      )}
    </AppProviders>
  );
}
