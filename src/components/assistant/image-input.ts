/**
 * Client-side image prep: decode, resize to a max long edge, re-encode as JPEG.
 * Re-encoding also strips EXIF (location and so on). Keeps a 4 image message well under
 * Vercel's 4.5 MB request body limit.
 */
const MAX_EDGE = 1600;
const START_QUALITY = 0.8;
const MAX_DATA_URL_CHARS = 900_000; // about 675 KB of JPEG per image

export const HEIC_ERROR = "Could not read that image. Use a JPEG or PNG (HEIC is not supported on this browser).";

async function decode(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      // fall through to <img>
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new Error(HEIC_ERROR);
  }
}

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error(HEIC_ERROR));
    r.readAsDataURL(blob);
  });
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(HEIC_ERROR))), "image/jpeg", quality),
  );
}

/** Returns a `data:image/jpeg;base64,...` URL. Throws an Error with a short user-facing message. */
export async function prepareImage(file: File): Promise<string> {
  if (file.type && !file.type.startsWith("image/")) throw new Error("That file is not an image.");
  const img = await decode(file);
  try {
    if (!img.width || !img.height) throw new Error(HEIC_ERROR);
    const scale = Math.min(1, MAX_EDGE / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error(HEIC_ERROR);
    ctx.fillStyle = "#fff"; // transparent PNG screenshots would turn black in JPEG
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img.source, 0, 0, canvas.width, canvas.height);
    let quality = START_QUALITY;
    let url = await toDataUrl(await toBlob(canvas, quality));
    while (url.length > MAX_DATA_URL_CHARS && quality > 0.45) {
      quality -= 0.15;
      url = await toDataUrl(await toBlob(canvas, quality));
    }
    return url;
  } finally {
    img.close();
  }
}
