import {
  ClipOp,
  FilterMode,
  MipmapMode,
  Skia,
  makeImageFromView,
} from '@shopify/react-native-skia';
import { Directory, File, Paths } from 'expo-file-system';
import type { RefObject } from 'react';
import type { View } from 'react-native';

/** A pasta do cartão no cache do app: cada compartilhar troca a imagem de antes. */
const CARD_DIR = 'ranking-cartao';
/** A pasta da foto do fã já cortada em círculo, também trocada a cada cartão. */
const PHOTO_DIR = 'ranking-foto';

/** Grava o PNG numa pasta do cache, que perde o arquivo do cartão anterior. */
function writePng(dirName: string, bytes: Uint8Array): string {
  const dir = new Directory(Paths.cache, dirName);
  if (dir.exists) dir.delete();
  dir.create();
  const file = new File(dir, `${dirName}-${Date.now()}.png`);
  file.create();
  file.write(bytes);
  return file.uri;
}

/** Espera o próximo quadro desenhado (o brilho do topo mede a largura dele depois). */
export function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

/**
 * Fotografa o cartão da posição (`RankShareCard`, já medido e com a foto) pelo
 * Skia, que já estava no binário, e grava o PNG no cache do app pelo
 * `expo-file-system`. A imagem sai na densidade da tela (360 x 640 pontos).
 * Devolve a URI do arquivo, ou `null` se a captura não saiu.
 */
export async function captureRankCard(ref: RefObject<View | null>): Promise<string | null> {
  const image = await makeImageFromView(ref);
  if (!image) return null;
  try {
    return writePng(CARD_DIR, image.encodeToBytes());
  } finally {
    image.dispose();
  }
}

/**
 * A foto do fã cortada em círculo, num PNG de cantos transparentes, para o
 * cartão. No Android, o `makeImageFromView` não aplica o recorte redondo das
 * Views de cima (procura, por reflexão, um método que o React Native 0.86 não
 * tem mais), e a foto sairia quadrada sobre o anel. Cortada antes, ela sai
 * redonda sem depender desse recorte. `size` é o lado do PNG, em pixels.
 * Devolve a URI do arquivo, ou `null` se a foto não abriu.
 */
export async function circlePhoto(uri: string, size: number): Promise<string | null> {
  const data = await Skia.Data.fromURI(uri);
  const photo = Skia.Image.MakeImageFromEncoded(data);
  data.dispose();
  if (!photo) return null;
  const surface = Skia.Surface.Make(size, size);
  try {
    if (!surface) return null;
    const canvas = surface.getCanvas();
    const frame = Skia.XYWHRect(0, 0, size, size);
    canvas.clipRRect(Skia.RRectXY(frame, size / 2, size / 2), ClipOp.Intersect, true);
    // Como o contentFit "cover" do avatar: a escala que cobre o quadrado, ao centro.
    const scale = Math.max(size / photo.width(), size / photo.height());
    const width = photo.width() * scale;
    const height = photo.height() * scale;
    canvas.drawImageRectOptions(
      photo,
      Skia.XYWHRect(0, 0, photo.width(), photo.height()),
      Skia.XYWHRect((size - width) / 2, (size - height) / 2, width, height),
      FilterMode.Linear,
      MipmapMode.Linear,
    );
    surface.flush();
    const round = surface.makeImageSnapshot();
    try {
      return writePng(PHOTO_DIR, round.encodeToBytes());
    } finally {
      round.dispose();
    }
  } finally {
    photo.dispose();
    surface?.dispose();
  }
}
