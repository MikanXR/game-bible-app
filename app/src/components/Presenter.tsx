import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { BibleNode, Tree } from '../model';
import type { TermIndex } from './Markdown';
import { Markdown } from './Markdown';
import { statusInfo, typeInfo } from '../schema';

const SIZE_KEY = 'db.presentSize';
const SIZES = [18, 20, 22, 25, 28, 32];

function savedSize(): number {
  try { const v = Number(localStorage.getItem(SIZE_KEY)); return SIZES.includes(v) ? v : 22; } catch { return 22; }
}

/**
 * Presents one node's doc full screen, for reading aloud or sharing a screen: large type in a
 * calm column. Arrow keys / Space step between its sections (## headings), + and − change the
 * text size, F toggles the browser's full screen, Esc closes. Links to other nodes present those.
 */
export function Presenter({ node: first, tree, terms, onClose }: {
  node: BibleNode; tree: Tree; terms?: TermIndex; onClose: () => void;
}) {
  const [id, setId] = useState(first.meta.id);
  const node = tree.get(id) ?? first;
  const [size, setSize] = useState(savedSize);
  const [progress, setProgress] = useState(0);
  const [isFull, setIsFull] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  /** Set when our own button or F key leaves full screen, so that isn't taken as "close". */
  const leavingOnPurpose = useRef(false);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => { try { localStorage.setItem(SIZE_KEY, String(size)); } catch { /* ignore */ } }, [size]);

  // Start in the browser's full screen where it's allowed; a sandboxed frame may refuse, which is fine.
  useEffect(() => {
    root.current?.requestFullscreen?.().catch(() => {});
    let wasFull = false;
    const onFs = () => {
      const full = document.fullscreenElement === root.current;
      setIsFull(full);
      // The browser takes the first Esc to leave full screen; treat that as closing the presentation too.
      if (wasFull && !full && !leavingOnPurpose.current) onClose();
      leavingOnPurpose.current = false;
      wasFull = full;
    };
    document.addEventListener('fullscreenchange', onFs);
    document.body.classList.add('presenting');
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      document.body.classList.remove('presenting');
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, []);

  useEffect(() => { scroller.current?.scrollTo({ top: 0 }); setProgress(0); }, [id]);

  /** The section headings, as positions to step between. */
  const marks = useCallback(() => {
    const el = scroller.current;
    if (!el) return [];
    return [...el.querySelectorAll<HTMLElement>('.present-title, .present-body h1, .present-body h2, .present-body h3')]
      .map((h) => h.offsetTop - 24);
  }, []);

  const step = useCallback((dir: 1 | -1) => {
    const el = scroller.current;
    if (!el) return;
    const ys = marks();
    const at = el.scrollTop;
    const next = dir > 0 ? ys.find((y) => y > at + 8) : [...ys].reverse().find((y) => y < at - 8);
    // No more headings that way: move a screen at a time instead.
    const target = next ?? at + dir * el.clientHeight * 0.85;
    el.scrollTo({ top: target, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [marks]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape') { e.preventDefault(); onClose(); }
      else if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); step(e.shiftKey && e.key === ' ' ? -1 : 1); }
      else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); step(-1); }
      else if (e.key === 'Home') scroller.current?.scrollTo({ top: 0 });
      else if (e.key === 'End') scroller.current?.scrollTo({ top: 1e9 });
      else if (e.key === '+' || e.key === '=') setSize((s) => SIZES[Math.min(SIZES.length - 1, SIZES.indexOf(s) + 1)]);
      else if (e.key === '-') setSize((s) => SIZES[Math.max(0, SIZES.indexOf(s) - 1)]);
      else if (e.key === 'f' || e.key === 'F') toggleFull();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const toggleFull = () => {
    if (document.fullscreenElement) { leavingOnPurpose.current = true; document.exitFullscreen().catch(() => {}); }
    else root.current?.requestFullscreen?.().catch(() => {});
  };

  const onScroll = () => {
    const el = scroller.current!;
    const max = el.scrollHeight - el.clientHeight;
    setProgress(max > 0 ? el.scrollTop / max : 1);
  };

  const path = tree.ancestors(node.meta.id).map((a) => a.meta.title).join(' › ');

  return createPortal(
    <div ref={root} className="presenter" role="dialog" aria-modal="true" aria-label={`Presenting ${node.meta.title}`}>
      <div className="present-progress" style={{ transform: `scaleX(${progress})` }} />
      <div className="present-bar">
        {id !== first.meta.id && <button className="btn ghost small" onClick={() => setId(first.meta.id)}>← Back to {first.meta.title}</button>}
        <span className="spacer" />
        <button className="btn ghost small" onClick={() => setSize(SIZES[Math.max(0, SIZES.indexOf(size) - 1)])} title="Smaller text (−)" aria-label="Smaller text">A−</button>
        <button className="btn ghost small" onClick={() => setSize(SIZES[Math.min(SIZES.length - 1, SIZES.indexOf(size) + 1)])} title="Larger text (+)" aria-label="Larger text">A+</button>
        <button className="btn ghost small" onClick={toggleFull} title="Full screen (F)">{isFull ? 'Exit full screen' : 'Full screen'}</button>
        <button className="btn ghost small" onClick={onClose} title="Close (Esc)">Close</button>
      </div>
      <div ref={scroller} className="present-scroll" onScroll={onScroll} tabIndex={-1}>
        <article className="present-page" style={{ fontSize: `calc(${size}px * var(--present-scale, 1))` }}>
          <p className="present-kicker">{[path, typeInfo(node.meta.type).label].filter(Boolean).join(' · ')}</p>
          <h1 className="present-title">{node.meta.title}</h1>
          <p className={`present-status st-${node.meta.status}`}><i className={`dot st-${node.meta.status}`} />{statusInfo(node.meta.status).label}</p>
          {node.body.trim()
            ? <Markdown source={node.body} tree={tree} terms={terms} selfId={node.meta.id} onNavigate={setId} className="present-body" />
            : <p className="muted">This node has no doc yet.</p>}
          <p className="present-end muted">◆</p>
        </article>
      </div>
      <p className="present-hint muted">← → or Space to move between sections · + − text size · F full screen · Esc to close</p>
    </div>,
    document.body,
  );
}
