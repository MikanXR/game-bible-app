import { useEffect } from 'react';

const KEY = 'db.panelW';
const MIN = 340;
/** The panel never gets so wide that the map or list beside it drops below this. */
const MIN_MAIN = 320;

const clampW = (w: number) => Math.round(Math.min(Math.max(w, MIN), window.innerWidth - MIN_MAIN));

function apply(w: number | null) {
  const app = document.querySelector<HTMLElement>('.app');
  if (!app) return;
  if (w == null) app.style.removeProperty('--panel-w');
  else app.style.setProperty('--panel-w', `${w}px`);
}

function saved(): number | null {
  try { const v = Number(localStorage.getItem(KEY)); return v > 0 ? v : null; } catch { return null; }
}

function save(w: number | null) {
  try { if (w == null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, String(w)); } catch { /* ignore */ }
}

/**
 * The detail panel's left edge: drag to resize, double-click to reset, or focus it and use the
 * arrow keys. The width is remembered in this browser.
 */
export function PanelResizer() {
  useEffect(() => { apply(saved()); }, []);

  const current = () => (document.querySelector('.panel') as HTMLElement | null)?.getBoundingClientRect().width ?? 560;

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX, startW = current();
    document.body.classList.add('resizing-panel');
    const move = (ev: PointerEvent) => apply(clampW(startW + (startX - ev.clientX)));
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      document.body.classList.remove('resizing-panel');
      const w = clampW(startW + (startX - ev.clientX));
      apply(w); save(w);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 80 : 20;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const w = clampW(current() + (e.key === 'ArrowLeft' ? step : -step));
    apply(w); save(w);
  };

  return (
    <div className="panel-resizer" role="separator" aria-orientation="vertical" aria-label="Resize the panel" tabIndex={0}
      title="Drag to resize · double-click to reset"
      onPointerDown={onPointerDown} onKeyDown={onKeyDown}
      onDoubleClick={() => { apply(null); save(null); }} />
  );
}
