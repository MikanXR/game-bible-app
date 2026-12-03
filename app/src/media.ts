import { b64FromBytes } from './backend/types';
import { addBinary, getState } from './store';

export const SMALL_MEDIA_LIMIT = 10 * 1024 * 1024; // up to this size, media goes in git
export const LARGE_MEDIA_WARN = 50 * 1024 * 1024;
const MAX_EDGE = 2000;

export type MediaKind = 'image' | 'video' | 'audio';

export function kindOf(nameOrType: string): MediaKind | null {
  const s = nameOrType.toLowerCase();
  if (/^image\/|\.(png|jpe?g|gif|webp|svg)$/.test(s)) return 'image';
  if (/^video\/|\.(mp4|webm|mov)$/.test(s)) return 'video';
  if (/^audio\/|\.(mp3|ogg|wav|m4a|opus)$/.test(s)) return 'audio';
  return null;
}

/** Resize to a 2000px long edge and re-encode as WebP. GIFs and SVGs are kept as they are. */
export async function compressImage(file: File): Promise<{ blob: Blob; name: string }> {
  if (/gif|svg/.test(file.type)) return { blob: file, name: file.name };
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const canvas = new OffscreenCanvas(w, h);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
  const webp = await canvas.convertToBlob({ type: 'image/webp', quality: 0.85 });
  const base = file.name.replace(/\.[^.]+$/, '');
  // Flat graphics can come out smaller as PNG; keep whichever is smallest.
  const options: { blob: Blob; name: string }[] = [{ blob: webp, name: `${base}.webp` }];
  if (scale === 1) options.push({ blob: file, name: file.name });
  else options.push({ blob: await canvas.convertToBlob({ type: 'image/png' }), name: `${base}.png` });
  return options.reduce((a, b) => (b.blob.size < a.blob.size ? b : a));
}

export interface InsertResult { markdown: string; warning?: string }

/**
 * Store a dropped or pasted file and return the markdown that shows it.
 * Small files are committed to the repo next to the doc on the next Save;
 * large ones are uploaded to media storage now and referenced by content hash.
 */
export async function insertMedia(nodeId: string, file: File, opts: { fullResolution?: boolean } = {}): Promise<InsertResult> {
  const kind = kindOf(file.type || file.name);
  if (!kind) throw new Error(`Unsupported file type: ${file.name}`);
  let blob: Blob = file, name = file.name;
  if (kind === 'image' && !opts.fullResolution) ({ blob, name } = await compressImage(file));
  const alt = file.name.replace(/\.[^.]+$/, '');

  if (blob.size <= SMALL_MEDIA_LIMIT) {
    const b64 = b64FromBytes(new Uint8Array(await blob.arrayBuffer()));
    const rel = addBinary(nodeId, name, b64, blob.type || file.type);
    return { markdown: `![${alt}](${rel})` };
  }
  const backend = getState().backend!;
  if (!backend.mediaEnabled) throw new Error('Large media storage is not set up (see docs/SETUP.md, R2).');
  const { key } = await backend.uploadMedia(blob);
  const ext = name.split('.').pop();
  return {
    markdown: `![${alt}](media:${key}.${ext})`,
    warning: blob.size > LARGE_MEDIA_WARN ? `${(blob.size / 1048576).toFixed(0)} MB is large; consider exporting a smaller version.` : undefined,
  };
}
