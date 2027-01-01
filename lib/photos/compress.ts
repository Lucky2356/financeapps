// Сжатие фото чека на устройстве, до того как оно попадёт в хранилище.
//
// Снимок телефона — 3–6 МБ. Чеку столько не нужно: 1280 точек по длинной
// стороне читаются целиком, а JPEG 0.72 даёт 150–250 КБ. Если вышло крупнее
// (очень пёстрый снимок) — ещё раз, погрубее.

import { fitSize, PHOTO_MAX_SIDE, PHOTO_MAX_CHARS, PHOTO_QUALITY } from "@/lib/photos/receipt-photo";
import { apiText } from "@/lib/i18n/api-text";

export type CompressedPhoto = { data: string; width: number; height: number };

/** Целевой размер data-URL: примерно 330 КБ картинки. */
const TARGET_CHARS = 450_000;

// Read dimensions from the header before allocating a large output bitmap.
// Supplying a single size lets the decoder preserve the oriented aspect ratio.
export function bitmapOptions(bytes: Uint8Array): ImageBitmapOptions {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const options: ImageBitmapOptions = { imageOrientation: "from-image" };
  let width = 0, height = 0;
  if (bytes.length >= 24 && view.getUint32(0) === 0x89504e47) {
    width = view.getUint32(16);
    height = view.getUint32(20);
  } else if (bytes[0] === 255 && bytes[1] === 216) {
    for (let p = 2; p + 9 <= bytes.length && bytes[p] === 255;) {
      const marker = bytes[p + 1];
      if (marker === 0xda || marker === 0xd9) break;
      if ([0xc0, 0xc1, 0xc2].includes(marker)) {
        height = view.getUint16(p + 5);
        width = view.getUint16(p + 7);
        break;
      }
      const size = view.getUint16(p + 2);
      if (size < 2) break;
      p += 2 + size;
    }
  }
  if (width && height && Math.max(width, height) > PHOTO_MAX_SIDE) {
    // Limit the larger edge for PNG. JPEG may be rotated by EXIF, so
    // constrain width only if both axes are large enough.
    if (bytes[0] === 255 && Math.min(width, height) >= PHOTO_MAX_SIDE) {
      options.resizeWidth = PHOTO_MAX_SIDE;
    } else if (bytes[0] !== 255) {
      if (width > height) options.resizeWidth = PHOTO_MAX_SIDE;
      else options.resizeHeight = PHOTO_MAX_SIDE;
    }
  }
  return options;
}

async function decode(
  file: Blob
): Promise<{ source: CanvasImageSource; width: number; height: number }> {
  if (typeof createImageBitmap === "function") {
    try {
      // Повёрнутый телефоном снимок встаёт как снят, а не на бок.
      const bitmap = await createImageBitmap(file, bitmapOptions(new Uint8Array(await file.slice(0, 262144).arrayBuffer())));
      return { source: bitmap, width: bitmap.width, height: bitmap.height };
    } catch {
      /* старый движок без параметров — ниже через <img> */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return { source: image, width: image.naturalWidth, height: image.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function compressPhoto(file: Blob): Promise<CompressedPhoto> {
  if (file.size > 24 * 1024 * 1024) throw new Error(apiText("api.photo.tooLarge"));
  const { source, width, height } = await decode(file);
  const size = fitSize(width, height);
  if (!size.width) throw new Error(apiText("api.photo.unreadable"));
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error(apiText("api.photo.unreadable"));
  // Прозрачный PNG иначе станет чёрным.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, size.width, size.height);
  context.drawImage(source, 0, 0, size.width, size.height);
  if ("close" in source && typeof source.close === "function") source.close();

  // Async encoding yields to the WebView between attempts. Read only the chosen JPEG.
  const encode = (quality: number) => new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error(apiText("api.photo.unreadable"))), "image/jpeg", quality));
  let blob = await encode(PHOTO_QUALITY);
  for (const quality of [0.55, 0.4]) {
    if (blob.size * 4 / 3 <= TARGET_CHARS) break;
    blob = await encode(quality);
  }
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(apiText("api.photo.unreadable")));
    reader.readAsDataURL(blob);
  });
  if (data.length > PHOTO_MAX_CHARS) throw new Error(apiText("api.photo.tooLarge"));
  return { data, width: size.width, height: size.height };
}
