import { useEffect, useState } from 'react';
import { getState } from '../store';

/**
 * A bible's logo, stored in bible.yaml as one string:
 *   initials (the default) · symbol:<key> · emoji:<emoji> · image:<path relative to the bible folder>
 */
export type LogoKind = 'initials' | 'symbol' | 'emoji' | 'image';

export function parseLogo(logo: string | undefined): { kind: LogoKind; value: string } {
  const m = /^(symbol|emoji|image):(.+)$/s.exec(logo ?? '');
  return m ? { kind: m[1] as LogoKind, value: m[2] } : { kind: 'initials', value: '' };
}

export function initialsOf(name: string): string {
  const words = name.trim().split(/[\s\-_]+/).filter(Boolean);
  if (!words.length) return '?';
  const letters = words.length === 1 ? [...words[0]].slice(0, 1) : words.slice(0, 2).map((w) => [...w][0]);
  return letters.join('').toUpperCase();
}

/** Line symbols on a 24px grid, drawn in the current colour. */
export const SYMBOLS: Record<string, JSX.Element> = {
  lighthouse: <><path d="M9 21 10.4 9h3.2L15 21Z" /><path d="M8.5 9h7M10 9V6h4v3M12 3.5V6M10.2 15h3.6" /><path d="M16.5 5.5 21 3.5M16.5 7.5H21M7.5 5.5 3 3.5M7.5 7.5H3" /><path d="M5 21h14" /></>,
  moon: <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" /></>,
  star: <path d="m12 3 2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 16.9l-5.4 2.9 1.1-6.1-4.5-4.3 6.1-.8Z" />,
  eye: <><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>,
  key: <><circle cx="8" cy="15" r="4.5" /><path d="m11.3 11.7 8.7-8.7M16.5 6.5l3 3M14 9l2 2" /></>,
  compass: <><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5Z" /></>,
  sword: <><path d="M20.5 3.5 9 15M15 3.5h5.5V9" /><path d="m5.5 12.5 6 6M3 21l4-4" /></>,
  shield: <path d="M12 3 20 6v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6Z" />,
  crown: <path d="m3 8 4.5 4L12 5l4.5 7L21 8l-2 11H5Z" />,
  flame: <path d="M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-4.5 3-6.5 1 2 2 2.5 3 2.5-1-3 0-5 0-7Z" />,
  leaf: <><path d="M5 19C5 10 11 4 20 4c0 9-6 15-15 15Z" /><path d="m5 19 8-8" /></>,
  wave: <><path d="M2 10c2.5-3 5-3 7.5 0s5 3 7.5 0 3.5-2 5-1.5" /><path d="M2 16c2.5-3 5-3 7.5 0s5 3 7.5 0 3.5-2 5-1.5" /></>,
  mountain: <><path d="m2 20 7-12 4 6 3-4 6 10Z" /><path d="m7.2 11 1.8 1.5 1.5-1.2" /></>,
  skull: <><path d="M12 3a8 8 0 0 0-8 8c0 3 2 4.5 2 6.5V21h12v-3.5c0-2 2-3.5 2-6.5a8 8 0 0 0-8-8Z" /><circle cx="9" cy="11.5" r="1.7" /><circle cx="15" cy="11.5" r="1.7" /><path d="M10.5 21v-2.5M13.5 21v-2.5" /></>,
  book: <><path d="M4 19.5V5a2 2 0 0 1 2-2h14v15H6a2 2 0 0 0-2 2Z" /><path d="M4 19.5A1.5 1.5 0 0 0 5.5 21H20" /></>,
  gem: <><path d="M6 3h12l4 6-10 12L2 9Z" /><path d="M2 9h20M9.5 3 12 21M14.5 3 12 21" /></>,
  anchor: <><circle cx="12" cy="5" r="2" /><path d="M12 7v14M8 10.5h8M4 13a8 8 0 0 0 16 0" /></>,
  planet: <><circle cx="12" cy="12" r="6" /><ellipse cx="12" cy="12" rx="11" ry="3.5" transform="rotate(-20 12 12)" /></>,
  rune: <path d="M8 3v18M8 7l8-4M8 12l8 4v5" />,
};

export const EMOJIS = ['🌙', '☀️', '⭐', '🔥', '🌊', '🌲', '🍄', '🗝️', '⚔️', '🛡️', '👑', '💎', '🔮', '📜', '🕯️', '🧭', '🗺️', '🐉', '👁️', '💀', '🎲', '🧩', '🚀', '🏰'];

/** Resolves an uploaded logo's file to a URL the browser can show. */
function useImageUrl(slug: string | undefined, rel: string | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setUrl(null);
    const b = getState().backend;
    if (!rel || !slug || !b) return;
    b.binaryUrl(`bibles/${slug}/${rel}`).then((u) => { if (live) setUrl(u); }).catch(() => { /* fall back to initials */ });
    return () => { live = false; };
  }, [slug, rel]);
  return url;
}

/**
 * The logo itself. `preview` shows an image that hasn't been saved yet (from the settings dialog).
 */
export function BibleLogo({ name, slug, logo, size = 28, preview }: { name: string; slug?: string; logo?: string; size?: number; preview?: string | null }) {
  const { kind, value } = parseLogo(logo);
  const url = useImageUrl(slug, kind === 'image' && !preview ? value : null);
  const style = { width: size, height: size, fontSize: Math.round(size * (kind === 'emoji' ? 0.72 : 0.42)) };
  const img = preview ?? url;
  if (kind === 'image' && img) return <img className="bible-logo img" src={img} alt="" style={style} />;
  if (kind === 'emoji') return <span className="bible-logo emoji" style={style} aria-hidden="true">{value}</span>;
  if (kind === 'symbol' && SYMBOLS[value]) {
    return (
      <span className="bible-logo symbol" style={style} aria-hidden="true">
        <svg width={size * 0.7} height={size * 0.7} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{SYMBOLS[value]}</svg>
      </span>
    );
  }
  return <span className="bible-logo initials" style={style} aria-hidden="true">{initialsOf(name)}</span>;
}

/** Shrinks an uploaded raster logo to at most 256px (SVGs and GIFs are kept as they are). */
export async function prepareLogo(file: File): Promise<{ blob: Blob; ext: string }> {
  if (/svg/.test(file.type)) return { blob: file, ext: 'svg' };
  if (/gif/.test(file.type)) return { blob: file, ext: 'gif' };
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 256 / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/webp', 0.9));
  if (blob && blob.type === 'image/webp') return { blob, ext: 'webp' };
  const png = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
  return { blob: png ?? file, ext: 'png' };
}
