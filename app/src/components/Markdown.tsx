import { useEffect, useMemo, useRef } from 'react';
import { Marked } from 'marked';
import DOMPurify from 'dompurify';
import type { Tree } from '../model';
import { behaviorOf, isParked, statusInfo } from '../schema';
import { assetUrl, getState } from '../store';
import { kindOf } from '../media';

export interface TermIndex {
  /** lower-case phrase -> node id */
  terms: Map<string, { id: string; title: string; definition: string }>;
  /** lower-case discouraged word -> preferred term title */
  avoid: Map<string, string>;
  pattern: RegExp | null;
  avoidPattern: RegExp | null;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function buildTermIndex(tree: Tree): TermIndex {
  const terms = new Map<string, { id: string; title: string; definition: string }>();
  const avoid = new Map<string, string>();
  for (const n of tree.byId.values()) {
    if (behaviorOf(n.meta.type) !== 'term' || isParked(n.meta.status)) continue;
    const definition = n.body.split(/\n\s*\n/)[0].replace(/[#*_`>[\]]/g, '').trim();
    for (const phrase of [n.meta.title, ...(n.meta.aliases ?? [])]) {
      if (phrase.trim().length >= 3) terms.set(phrase.toLowerCase(), { id: n.meta.id, title: n.meta.title, definition });
    }
    for (const a of n.meta.avoid ?? []) avoid.set(a.toLowerCase(), n.meta.title);
  }
  const mk = (keys: string[]) => keys.length
    ? new RegExp(`\\b(${keys.sort((a, b) => b.length - a.length).map(escapeRe).join('|')})\\b`, 'gi') : null;
  return { terms, avoid, pattern: mk([...terms.keys()]), avoidPattern: mk([...avoid.keys()]) };
}

const md = new Marked({ gfm: true, breaks: false });
md.use({
  renderer: {
    image({ href, text }) {
      const src = href ?? '';
      const kind = kindOf(src) ?? 'image';
      const alt = DOMPurify.sanitize(text ?? '');
      const local = src.startsWith('assets/') || src.startsWith('media:');
      if (!local) return kind === 'image' ? `<img alt="${alt}" src="${encodeURI(src)}">` : '';
      if (kind === 'video') return `<video controls preload="metadata" data-asset="${src}" title="${alt}"></video>`;
      if (kind === 'audio') return `<span class="audio"><span class="audio-label">${alt}</span><audio controls preload="metadata" data-asset="${src}"></audio></span>`;
      return `<img alt="${alt}" data-asset="${src}">`;
    },
  },
});

/** [[Title]] or [[id]] or [[id|label]] become links to nodes. */
export function expandWikiLinks(src: string, tree: Tree): string {
  const byTitle = new Map<string, string>();
  for (const n of tree.byId.values()) byTitle.set(n.meta.title.toLowerCase(), n.meta.id);
  return src.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_whole, target: string, label?: string) => {
    const t = target.trim();
    const id = tree.get(t) ? t : byTitle.get(t.toLowerCase());
    if (!id) return `<span class="broken-link" title="No node called “${t}”">${label ?? t}</span>`;
    // A token: a pill with a dot in the linked node's status colour.
    const n = tree.get(id)!;
    const cls = `node-link st-${n.meta.status.replace(/[^a-z0-9_-]/gi, '')}${isParked(n.meta.status) ? ' parked' : ''}`;
    return `<a data-node="${id}" class="${cls}" title="${statusInfo(n.meta.status).label.replace(/"/g, '&quot;')}">${label ?? n.meta.title}</a>`;
  });
}

function linkTerms(root: HTMLElement, idx: TermIndex, selfId?: string) {
  if (!idx.pattern && !idx.avoidPattern) return;
  const seen = new Set<string>();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest('a, code, pre, .term, .drift, h1, h2, h3') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const texts: Text[] = [];
  while (walker.nextNode()) texts.push(walker.currentNode as Text);
  for (const t of texts) {
    const s = t.data;
    const hits: { start: number; end: number; el: HTMLElement }[] = [];
    if (idx.avoidPattern) for (const m of s.matchAll(idx.avoidPattern)) {
      const el = document.createElement('mark');
      el.className = 'drift';
      el.title = `Glossary term: use “${idx.avoid.get(m[0].toLowerCase())}”`;
      el.textContent = m[0];
      hits.push({ start: m.index!, end: m.index! + m[0].length, el });
    }
    if (idx.pattern) for (const m of s.matchAll(idx.pattern)) {
      const info = idx.terms.get(m[0].toLowerCase());
      if (!info || info.id === selfId || seen.has(info.id)) continue;
      if (hits.some((h) => m.index! < h.end && m.index! + m[0].length > h.start)) continue;
      seen.add(info.id);
      const el = document.createElement('a');
      el.className = 'term';
      el.dataset.node = info.id;
      el.title = `${info.title}: ${info.definition}`;
      el.textContent = m[0];
      hits.push({ start: m.index!, end: m.index! + m[0].length, el });
    }
    if (!hits.length) continue;
    hits.sort((a, b) => a.start - b.start);
    const frag = document.createDocumentFragment();
    let pos = 0;
    for (const h of hits) {
      if (h.start < pos) continue;
      frag.append(s.slice(pos, h.start), h.el);
      pos = h.end;
    }
    frag.append(s.slice(pos));
    t.replaceWith(frag);
  }
}

/** The YouTube video id in a watch, short, shorts, embed or live URL; null otherwise. */
export function youTubeId(url: string): string | null {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^(www\.|m\.|music\.)/, '');
    let id: string | null = null;
    if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      id = u.searchParams.get('v') ?? (/^\/(shorts|embed|live|v)\/([^/?#]+)/.exec(u.pathname)?.[2] ?? null);
    }
    return id && /^[\w-]{6,20}$/.test(id) ? id : null;
  } catch { return null; }
}

const IMAGE_URL = /\.(png|jpe?g|gif|webp|avif|svg)(\?[^\s]*)?$/i;
const AUDIO_URL = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac)(\?[^\s]*)?$/i;
const VIDEO_URL = /\.(mp4|webm|mov|m4v)(\?[^\s]*)?$/i;

/** An embeddable player for Spotify, SoundCloud and Apple Music links. */
export function playerEmbed(url: string): { src: string; height: number; label: string } | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  const host = u.hostname.replace(/^www\./, '');
  if (host === 'open.spotify.com') {
    const m = /^(?:\/intl-[a-z-]+)?\/(track|album|playlist|episode|show|artist)\/([A-Za-z0-9]+)/.exec(u.pathname);
    if (!m) return null;
    const small = m[1] === 'track' || m[1] === 'episode';
    return { src: `https://open.spotify.com/embed/${m[1]}/${m[2]}`, height: small ? 152 : 352, label: 'Spotify' };
  }
  if (host === 'soundcloud.com' || host === 'm.soundcloud.com' || host === 'on.soundcloud.com') {
    if (u.pathname.split('/').filter(Boolean).length < 2 && host !== 'on.soundcloud.com') return null;
    const sets = u.pathname.includes('/sets/');
    return { src: `https://w.soundcloud.com/player/?url=${encodeURIComponent(url)}&visual=false&show_comments=false`, height: sets ? 300 : 166, label: 'SoundCloud' };
  }
  if (host === 'music.apple.com') {
    const song = u.searchParams.has('i') || u.pathname.includes('/song/');
    return { src: `https://embed.music.apple.com${u.pathname}${u.search}`, height: song ? 175 : 450, label: 'Apple Music' };
  }
  return null;
}
const escAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * A URL alone on its own line becomes an embed: YouTube links show their thumbnail,
 * image URLs show the image. On boards, any other link is tried as an image too.
 */
export function expandBareUrls(src: string, board: boolean): string {
  let fenced = false;
  return src.split('\n').map((line) => {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    if (fenced) return line;
    const m = /^\s*<?(https?:\/\/[^\s<>]+)>?\s*$/.exec(line);
    if (!m) return line;
    const url = m[1];
    const yt = youTubeId(url);
    if (yt) return `\n<div class="embed yt" data-yt="${yt}" data-url="${escAttr(url)}"></div>\n`;
    const player = playerEmbed(url);
    if (player) return `\n<div class="embed player" data-player="${escAttr(player.src)}" data-h="${player.height}" data-label="${player.label}" data-url="${escAttr(url)}"></div>\n`;
    if (AUDIO_URL.test(url)) return `\n<div class="embed remote-audio" data-audio="${escAttr(url)}"></div>\n`;
    if (VIDEO_URL.test(url)) return `\n<div class="embed remote-video" data-video="${escAttr(url)}"></div>\n`;
    if (IMAGE_URL.test(url) || board) return `\n<div class="embed remote-img" data-img="${escAttr(url)}" data-strict="${IMAGE_URL.test(url) ? '1' : ''}"></div>\n`;
    return line;
  }).join('\n');
}

export function renderMarkdown(src: string, tree: Tree, board = false): string {
  const html = md.parse(expandBareUrls(expandWikiLinks(src, tree), board), { async: false }) as string;
  return DOMPurify.sanitize(html, {
    ADD_TAGS: ['video', 'audio'],
    ADD_ATTR: ['data-node', 'data-asset', 'controls', 'preload'],
  });
}

function mountEmbeds(root: HTMLElement) {
  for (const el of root.querySelectorAll<HTMLElement>('.embed.yt')) {
    const id = el.dataset.yt!, url = el.dataset.url!;
    const btn = document.createElement('button');
    btn.className = 'yt-thumb';
    btn.title = 'Play';
    const img = document.createElement('img');
    img.src = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
    img.alt = 'YouTube video';
    img.loading = 'lazy';
    const play = document.createElement('span');
    play.className = 'yt-play';
    play.setAttribute('aria-hidden', 'true');
    btn.append(img, play);
    const cap = document.createElement('a');
    cap.className = 'yt-title';
    cap.href = url;
    cap.target = '_blank';
    cap.rel = 'noreferrer';
    cap.textContent = 'YouTube';
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const f = document.createElement('iframe');
      f.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1`;
      f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      f.allowFullscreen = true;
      f.title = cap.textContent ?? 'YouTube video';
      btn.replaceWith(f);
    });
    el.replaceChildren(btn, cap);
    fetch(`/api/oembed?url=${encodeURIComponent(url)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { title?: string; author_name?: string } | null) => {
        if (d?.title) cap.textContent = d.author_name ? `${d.title} · ${d.author_name}` : d.title;
      })
      .catch(() => { /* the title is a nicety */ });
  }
  for (const el of root.querySelectorAll<HTMLElement>('.embed.player')) {
    const f = document.createElement('iframe');
    f.src = el.dataset.player!;
    f.height = el.dataset.h!;
    f.loading = 'lazy';
    f.allow = 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture';
    f.title = `${el.dataset.label} player`;
    f.className = 'player-frame';
    el.replaceChildren(f);
  }
  for (const el of root.querySelectorAll<HTMLElement>('.embed.remote-audio, .embed.remote-video')) {
    const url = el.dataset.audio ?? el.dataset.video!;
    const media = document.createElement(el.dataset.audio ? 'audio' : 'video');
    media.controls = true;
    media.preload = 'metadata';
    media.src = url;
    const name = document.createElement('a');
    name.href = url; name.target = '_blank'; name.rel = 'noreferrer';
    name.className = 'yt-title';
    name.textContent = decodeURIComponent(url.split('?')[0].split('/').pop() || url);
    media.onerror = () => { name.textContent = `Couldn't play: ${name.textContent}`; };
    el.replaceChildren(media, name);
  }
  for (const el of root.querySelectorAll<HTMLElement>('.embed.remote-img')) {
    const url = el.dataset.img!;
    const img = document.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => {
      // Not an image after all: show it as a plain link.
      const a = document.createElement('a');
      a.href = url; a.target = '_blank'; a.rel = 'noreferrer'; a.textContent = url;
      a.className = 'embed-link';
      el.replaceChildren(a);
      el.classList.add('as-link');
    };
    img.src = url;
    el.replaceChildren(img);
  }
}

export function Markdown({ source, tree, terms, selfId, onNavigate, className, media, noImageOpen }: {
  source: string; tree: Tree; terms?: TermIndex; selfId?: string; onNavigate: (id: string) => void; className?: string;
  /** Treat any bare link as media (reference boards). */
  media?: boolean;
  /** Don't open images in a new tab on click (the board canvas uses clicks to select). */
  noImageOpen?: boolean;
}) {
  const board = media ?? (className ?? '').split(' ').includes('board');
  const ref = useRef<HTMLDivElement>(null);
  const html = useMemo(() => renderMarkdown(source, tree, board), [source, tree, board]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.innerHTML = html;
    if (terms) linkTerms(el, terms, selfId);
    mountEmbeds(el);
    let cancelled = false;
    for (const m of el.querySelectorAll<HTMLElement>('[data-asset]')) {
      const a = m.dataset.asset!;
      const set = (url: string) => { if (!cancelled) (m as HTMLImageElement).src = url; };
      if (a.startsWith('media:')) set(getState().backend!.mediaUrl(a.slice(6).split('.')[0]));
      else assetUrl(a).then(set).catch(() => m.replaceWith(Object.assign(document.createElement('span'), {
        className: 'broken-link', textContent: `Missing file: ${a}`,
      })));
    }
    return () => { cancelled = true; };
  }, [html, terms, selfId]);

  return (
    <div
      ref={ref}
      className={`prose ${className ?? ''}`}
      onClick={(e) => {
        const a = (e.target as HTMLElement).closest<HTMLElement>('[data-node]');
        if (a) { e.preventDefault(); onNavigate(a.dataset.node!); }
        const img = (e.target as HTMLElement).closest('img');
        if (img && img.src && !noImageOpen && !img.closest('.yt-thumb')) window.open(img.src, '_blank', 'noopener');
      }}
    />
  );
}
