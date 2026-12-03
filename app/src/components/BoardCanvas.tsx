import { useEffect, useMemo, useRef, useState } from 'react';
import { type BibleNode, type BoardItem, type Tree, boardItemsOf, newId } from '../model';
import { updateNode } from '../store';
import { insertMedia } from '../media';
import { Markdown } from './Markdown';

interface View { x: number; y: number; z: number }

const MIN_Z = 0.08, MAX_Z = 4;
const clampZ = (z: number) => Math.min(MAX_Z, Math.max(MIN_Z, z));
const DEFAULT_W = 320;

function loadView(id: string): View | null {
  try {
    const v = JSON.parse(localStorage.getItem(`db.boardView.${id}`) ?? 'null');
    return v && [v.x, v.y, v.z].every((n) => typeof n === 'number' && Number.isFinite(n)) ? v : null;
  } catch { return null; }
}

/** Links pulled out of pasted or dropped text, one piece of media each. */
function linksIn(text: string): string[] {
  return text.split(/\s+/).map((s) => s.trim().replace(/^<|>$/g, '')).filter((s) => /^https?:\/\/\S+$/.test(s));
}

type Drag =
  | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number; moved: boolean }
  | { kind: 'move'; id: string; sx: number; sy: number; ix: number; iy: number; moved: boolean }
  | { kind: 'resize'; id: string; sx: number; w: number; moved: boolean };

/**
 * A reference board's canvas: media pieces placed freely, each with a caption.
 * Drag empty space to pan, scroll (Ctrl+scroll in the doc panel) to zoom.
 */
export function BoardCanvas({ node, tree, readOnly, onNavigate }: {
  node: BibleNode; tree: Tree; readOnly: boolean; onNavigate: (id: string) => void;
}) {
  const id = node.meta.id;
  const { items: saved, body, legacy } = useMemo(() => boardItemsOf(node), [node]);
  const [live, setLive] = useState<Record<string, Partial<BoardItem>>>({});
  const liveRef = useRef(live);
  const items = saved.map((it) => (live[it.id] ? { ...it, ...live[it.id] } : it));
  const putLive = (l: Record<string, Partial<BoardItem>>) => { liveRef.current = l; setLive(l); };
  const [view, setView] = useState<View>(() => loadView(id) ?? { x: 24, y: 64, z: 0.6 });
  const [full, setFull] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [editCap, setEditCap] = useState<string | null>(null);
  const [link, setLink] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const drag = useRef<Drag | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const fullRef = useRef(full);
  fullRef.current = full;

  useEffect(() => {
    const t = setTimeout(() => { try { localStorage.setItem(`db.boardView.${id}`, JSON.stringify(view)); } catch { /* ignore */ } }, 300);
    return () => clearTimeout(t);
  }, [id, view]);

  /** Save the items (and, for an old text board, the text without its media lines). */
  const commit = (next: BoardItem[]) => {
    const fixed = legacy ? next.map((i) => (/^l\d+$/.test(i.id) ? { ...i, id: newId() } : i)) : next;
    updateNode(id, { items: fixed.map(({ caption, ...rest }) => ({ ...rest, x: Math.round(rest.x), y: Math.round(rest.y), w: Math.round(rest.w), ...(caption?.trim() ? { caption: caption.trim() } : {}) })) }, legacy ? body : undefined);
  };

  const size = () => {
    const r = box.current?.getBoundingClientRect();
    return { w: r?.width ?? 800, h: r?.height ?? 500 };
  };

  /** Fit every piece in view. */
  const fit = () => {
    const els = layer.current?.querySelectorAll<HTMLElement>('[data-item]');
    if (!els?.length) { setView({ x: 24, y: 64, z: 0.6 }); return; }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const el of els) {
      const x = el.offsetLeft, y = el.offsetTop;
      x0 = Math.min(x0, x); y0 = Math.min(y0, y);
      x1 = Math.max(x1, x + el.offsetWidth); y1 = Math.max(y1, y + el.offsetHeight);
    }
    const { w, h } = size();
    const top = 56; // room for the toolbar
    const z = clampZ(Math.min((w - 48) / (x1 - x0), (h - top - 32) / (y1 - y0), 1.25));
    setView({ z, x: (w - (x1 - x0) * z) / 2 - x0 * z, y: top + (h - top - (y1 - y0) * z) / 2 - y0 * z });
  };

  // First visit to a board: fit its pieces once they've laid out.
  useEffect(() => {
    if (loadView(id) || !saved.length) return;
    const t = setTimeout(fit, 120);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const zoomAt = (factor: number, px?: number, py?: number) => {
    const { w, h } = size();
    const cx = px ?? w / 2, cy = py ?? h / 2;
    setView((v) => {
      const z = clampZ(v.z * factor);
      return { z, x: cx - ((cx - v.x) * z) / v.z, y: cy - ((cy - v.y) * z) / v.z };
    });
  };

  // Wheel: zoom (in the doc panel only with Ctrl/⌘, so the page still scrolls); trackpad pinch arrives as Ctrl+wheel.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!fullRef.current && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const dy = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
      const k = Math.abs(dy) < 40 ? 0.01 : 0.0015;
      zoomAt(Math.exp(-dy * k), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !editCap) { setFull(false); setTimeout(fit, 30); } };
    window.addEventListener('keydown', onKey);
    document.body.classList.add('board-full-open');
    return () => { window.removeEventListener('keydown', onKey); document.body.classList.remove('board-full-open'); };
  }, [full, editCap]);

  /** Where new pieces go: the middle of what's in view, or a given screen point. */
  const placeAt = (n: number, at?: { x: number; y: number }) => {
    const v = viewRef.current;
    const { w, h } = size();
    const sx = at?.x ?? w / 2, sy = at?.y ?? h / 2;
    const cx = (sx - v.x) / v.z, cy = (sy - v.y) / v.z;
    const jitter = at ? 0 : (saved.length % 6) * 24;
    return Array.from({ length: n }, (_, i) => ({ x: cx - DEFAULT_W / 2 + i * (DEFAULT_W + 20) + jitter, y: cy - 120 + jitter }));
  };

  const addMedia = (media: string[], at?: { x: number; y: number }) => {
    if (!media.length) return;
    const spots = placeAt(media.length, at);
    const added = media.map((m, i) => ({ id: newId(), media: m, ...spots[i], w: DEFAULT_W }));
    commit([...saved, ...added]);
    setSel(added[added.length - 1].id);
  };

  const upload = async (files: File[], at?: { x: number; y: number }) => {
    if (!files.length) return;
    setBusy(true); setNote('');
    const out: string[] = [];
    const warnings: string[] = [];
    for (const f of files) {
      try {
        const r = await insertMedia(id, f);
        out.push(r.markdown);
        if (r.warning) warnings.push(r.warning);
      } catch (e) { warnings.push(e instanceof Error ? e.message : String(e)); }
    }
    setBusy(false);
    addMedia(out, at);
    if (warnings.length) setNote(warnings.join(' '));
  };

  const removeItem = (itemId: string) => {
    commit(saved.filter((i) => i.id !== itemId));
    if (sel === itemId) setSel(null);
  };

  const setCaption = (itemId: string, caption: string) => {
    const cur = saved.find((i) => i.id === itemId);
    if (!cur || (cur.caption ?? '') === caption.trim()) return;
    commit(saved.map((i) => (i.id === itemId ? { ...i, caption } : i)));
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const t = e.target as HTMLElement;
    if (t.closest('.board-tools, .board-zoom, .bi-del')) return;
    if (e.button !== 0 && e.button !== 1) return;
    const itemEl = t.closest<HTMLElement>('[data-item]');
    const itemId = itemEl?.dataset.item;
    const interactive = !!t.closest('iframe, audio, video, textarea, input, a');
    if (itemId) setSel(itemId); else { setSel(null); box.current?.focus({ preventScroll: true }); }
    if (e.button === 0 && itemId && !readOnly) {
      const it = items.find((i) => i.id === itemId)!;
      if (t.closest('[data-resize]')) drag.current = { kind: 'resize', id: itemId, sx: e.clientX, w: it.w, moved: false };
      else if (!interactive || t.closest('.bi-grip')) drag.current = { kind: 'move', id: itemId, sx: e.clientX, sy: e.clientY, ix: it.x, iy: it.y, moved: false };
      else return;
    } else if (interactive && e.button === 0) return;
    else drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: viewRef.current.x, vy: viewRef.current.y, moved: false };
    if (drag.current.kind !== 'move') e.preventDefault();

    const move = (ev: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const z = viewRef.current.z;
      if (d.kind === 'pan') {
        if (Math.hypot(ev.clientX - d.sx, ev.clientY - d.sy) > 4) d.moved = true;
        setView((v) => ({ ...v, x: d.vx + ev.clientX - d.sx, y: d.vy + ev.clientY - d.sy }));
      }
      else if (d.kind === 'move') {
        const dx = ev.clientX - d.sx, dy = ev.clientY - d.sy;
        if (!d.moved && Math.hypot(dx, dy) < 4) return;
        d.moved = true;
        putLive({ [d.id]: { x: d.ix + dx / z, y: d.iy + dy / z } });
      } else {
        d.moved = true;
        putLive({ [d.id]: { w: Math.min(2400, Math.max(120, d.w + (ev.clientX - d.sx) / z)) } });
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      const d = drag.current;
      drag.current = null;
      if (!d?.moved) return;
      // A drag isn't a click: don't also play a video, open a link or start a caption.
      const stop = (ce: MouseEvent) => { ce.stopPropagation(); ce.preventDefault(); };
      window.addEventListener('click', stop, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 0);
      if (d.kind !== 'pan') {
        const l = liveRef.current;
        commit(saved.map((i) => (l[i.id] ? { ...i, ...l[i.id] } : i)));
        putLive({});
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input, textarea')) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel && !readOnly) { e.preventDefault(); removeItem(sel); }
    else if (e.key === '+' || e.key === '=') zoomAt(1.2);
    else if (e.key === '-') zoomAt(1 / 1.2);
    else if (e.key === '0') fit();
  };

  const onPaste = (e: React.ClipboardEvent) => {
    if (readOnly || (e.target as HTMLElement).closest('input, textarea')) return;
    const files = [...e.clipboardData.files];
    if (files.length) { e.preventDefault(); void upload(files); return; }
    const links = linksIn(e.clipboardData.getData('text'));
    if (links.length) { e.preventDefault(); addMedia(links); }
  };

  const onDrop = (e: React.DragEvent) => {
    if (readOnly) return;
    e.preventDefault();
    const r = box.current!.getBoundingClientRect();
    const at = { x: e.clientX - r.left, y: e.clientY - r.top };
    const files = [...e.dataTransfer.files];
    if (files.length) { void upload(files, at); return; }
    addMedia(linksIn(e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text')), at);
  };

  const grid = 24 * view.z;
  return (
    <div
      ref={box}
      className={`board-canvas ${full ? 'full' : ''} ${readOnly ? 'ro' : ''}`}
      tabIndex={0}
      style={{ backgroundSize: `${grid}px ${grid}px`, backgroundPosition: `${view.x}px ${view.y}px` }}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      // The browser's own drag of an image or link would drop a copy back onto the board;
      // pieces are moved by our pointer handling instead.
      onDragStart={(e) => e.preventDefault()}
      onDragOver={(e) => { if (!readOnly) e.preventDefault(); }}
      onDrop={onDrop}
    >
      <div ref={layer} className="board-layer" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` }}>
        {items.map((it) => (
          <div key={it.id} data-item={it.id} className={`board-item ${sel === it.id ? 'sel' : ''}`}
            style={{ left: it.x, top: it.y, width: it.w }}>
            {!readOnly && <div className="bi-grip" title="Drag to move" />}
            <Markdown source={it.media} tree={tree} onNavigate={onNavigate} media noImageOpen className="bi-media" />
            {editCap === it.id ? (
              <textarea
                className="bi-cap-edit" autoFocus rows={2} defaultValue={it.caption ?? ''}
                onBlur={(e) => { setCaption(it.id, e.target.value); setEditCap(null); }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); (e.target as HTMLTextAreaElement).blur(); }
                  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setEditCap(null); }
                }}
                placeholder="Caption"
              />
            ) : it.caption ? (
              <div className="bi-cap" onClick={() => !readOnly && setEditCap(it.id)}>{it.caption}</div>
            ) : !readOnly ? (
              <div className="bi-cap empty" onClick={() => setEditCap(it.id)}>Add a caption</div>
            ) : null}
            {!readOnly && (
              <>
                <button className="bi-del" title="Remove from board" onClick={() => removeItem(it.id)}>×</button>
                <div className="bi-resize" data-resize title="Drag to resize" />
              </>
            )}
          </div>
        ))}
      </div>

      {!items.length && (
        <div className="board-empty muted">
          {readOnly ? 'Nothing on this board yet.' : 'Paste a link or an image, drop files here, or use Upload.'}
        </div>
      )}

      <div className="board-tools">
        {!readOnly && (
          <form className="row" onSubmit={(e) => { e.preventDefault(); const l = linksIn(link); if (l.length) { addMedia(l); setLink(''); } }}>
            <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="Paste a YouTube, Spotify, image or audio link" />
            <button className="btn" type="submit" disabled={!linksIn(link).length}>Add</button>
            <button className="btn" type="button" disabled={busy} onClick={() => file.current?.click()}>{busy ? 'Uploading…' : 'Upload'}</button>
            <input ref={file} type="file" multiple hidden accept="image/*,video/*,audio/*"
              onChange={(e) => { void upload([...(e.target.files ?? [])]); e.target.value = ''; }} />
          </form>
        )}
        {note && <span className="small warn">{note}</span>}
      </div>

      <div className="board-zoom">
        <button className="btn small" onClick={() => zoomAt(1 / 1.25)} title="Zoom out (−)">−</button>
        <button className="btn small pct" onClick={() => { const { w, h } = size(); setView((v) => ({ z: 1, x: w / 2 - ((w / 2 - v.x) / v.z), y: h / 2 - ((h / 2 - v.y) / v.z) })); }} title="Actual size">{Math.round(view.z * 100)}%</button>
        <button className="btn small" onClick={() => zoomAt(1.25)} title="Zoom in (+)">+</button>
        <button className="btn small" onClick={fit} title="Fit everything (0)">Fit</button>
        <button className="btn small" onClick={() => { setFull(!full); setTimeout(fit, 30); }} title={full ? 'Exit full screen (Esc)' : 'Full screen'}>{full ? 'Close' : '⤢ Full screen'}</button>
      </div>
      <div className="board-hint muted small">
        Drag empty space to pan · {full ? 'scroll' : 'Ctrl + scroll'} to zoom{readOnly ? '' : ' · click a caption to edit · Delete removes the selected piece'}
      </div>
    </div>
  );
}
