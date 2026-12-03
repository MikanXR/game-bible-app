import { useEffect, useMemo, useRef, useState } from 'react';
import { type BibleNode, type Status, Tree, hasCounted, resolvedFraction } from '../model';
import { behaviorOf, hasPriority, isParked, parkedKeys, statusDefs, statusInfo, typeInfo } from '../schema';
import { PriorityTag } from './Priority';

export interface MapFilter {
  /** Statuses switched on or off by hand; any other status shows unless its kind is Parked. */
  statuses: Record<Status, boolean>;
  pillar: string | null; // pillar id, 'none', or null for all
  scope: string | null;
  /** Priority key, 'none' for nodes that need one but have none, or null for all. */
  priority: string | null;
  reviewOnly: boolean;
  query: string;
}

export const statusShown = (f: MapFilter, s: Status) => f.statuses[s] ?? !isParked(s);

export const defaultFilter = (): MapFilter => ({
  statuses: {}, pillar: null, scope: null, priority: null, reviewOnly: false, query: '',
});

export function nodeMatches(n: BibleNode, f: MapFilter, tree: Tree): boolean {
  if (!statusShown(f, n.meta.status)) return false;
  if (f.scope && n.meta.scope !== f.scope) return false;
  if (f.priority) {
    if (!hasPriority(n.meta.type)) return false;
    if (f.priority === 'none' ? !!n.meta.priority : n.meta.priority !== f.priority) return false;
  }
  if (f.reviewOnly && !(n.meta.needsReview?.length)) return false;
  if (f.pillar === 'none') {
    if (behaviorOf(n.meta.type) === 'branch' || behaviorOf(n.meta.type) === 'pillar' || behaviorOf(n.meta.type) === 'term') return false;
    if (n.meta.pillars?.length) return false;
    // Inherit pillars from ancestors.
    if (tree.ancestors(n.meta.id).some((a) => a.meta.pillars?.length)) return false;
  } else if (f.pillar) {
    const own = n.meta.pillars ?? [];
    if (!own.includes(f.pillar) && !tree.ancestors(n.meta.id).some((a) => a.meta.pillars?.includes(f.pillar!))) return false;
  }
  if (f.query) {
    const q = f.query.toLowerCase();
    if (!n.meta.title.toLowerCase().includes(q) && !n.body.toLowerCase().includes(q)) return false;
  }
  return true;
}

function useSize(ref: React.RefObject<HTMLElement>) {
  const [size, set] = useState({ w: 800, h: 600 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Whole pixels only, and ignore changes under 2px: sub-pixel or scrollbar jitter
    // must never feed back into the layout (it caused a resize loop in Chrome).
    const ro = new ResizeObserver(() => {
      const w = Math.floor(el.clientWidth), h = Math.floor(el.clientHeight);
      set((cur) => (Math.abs(cur.w - w) < 2 && Math.abs(cur.h - h) < 2 ? cur : { w, h }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

const polar = (cx: number, cy: number, r: number, a: number) => [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const;

function arc(cx: number, cy: number, r: number, a0: number, a1: number) {
  const [x0, y0] = polar(cx, cy, r, a0);
  const [x1, y1] = polar(cx, cy, r, a1);
  return `M${x0},${y0} A${r},${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1},${y1}`;
}

/** Ring of arcs showing how a branch's descendants split across statuses. */
function StatusRing({ cx, cy, r, counts, width }: { cx: number; cy: number; r: number; counts: Record<Status, number>; width: number }) {
  const order: Status[] = statusDefs().filter((s) => s.kind !== 'parked').map((s) => s.key);
  for (const k of Object.keys(counts)) if (!order.includes(k) && !parkedKeys().includes(k)) order.push(k);
  const total = order.reduce((a, s) => a + counts[s], 0);
  if (!total) return <circle cx={cx} cy={cy} r={r} fill="none" stroke="var(--line)" strokeWidth={width} />;
  let a = -Math.PI / 2;
  const gap = total > 1 ? 0.04 : 0;
  return (
    <g>
      {order.filter((s) => counts[s]).map((s) => {
        const span = (counts[s] / total) * Math.PI * 2;
        const a0 = a + gap / 2, a1 = a + span - gap / 2;
        a += span;
        if (total === counts[s]) return <circle key={s} cx={cx} cy={cy} r={r} fill="none" stroke={`var(--st-${s})`} strokeWidth={width} />;
        return <path key={s} d={arc(cx, cy, r, a0, Math.max(a0 + 0.01, a1))} fill="none" stroke={`var(--st-${s})`} strokeWidth={width} strokeLinecap="butt" />;
      })}
    </g>
  );
}

function wrap(title: string, max: number): string[] {
  const words = title.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > max && cur) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  if (lines.length > 3) return [...lines.slice(0, 2), lines.slice(2).join(' ').slice(0, max - 1) + '…'];
  return lines;
}

export function MapView({ tree, focus, filter, selected, bibleName, onFocus, onOpen }: {
  tree: Tree; focus: string | null; filter: MapFilter; selected: string | null; bibleName: string;
  onFocus: (id: string | null) => void; onOpen: (id: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const { w, h } = useSize(box);
  const [hover, setHover] = useState<string | null>(null);

  const focusNode = tree.get(focus);
  const includeCut = parkedKeys().some((k) => statusShown(filter, k));
  const kids = tree.kids(focus, { includeCut });
  const matchCache = useMemo(() => {
    const m = new Map<string, boolean>();
    const visit = (n: BibleNode): boolean => {
      let hit = nodeMatches(n, filter, tree);
      for (const k of tree.kids(n.meta.id, { includeCut })) if (visit(k)) hit = true;
      m.set(n.meta.id, hit);
      return hit;
    };
    for (const r of tree.roots({ includeCut })) visit(r);
    return m;
  }, [tree, filter, includeCut]);

  const n = kids.length;
  // Leave room on both sides for labels.
  const small = w < 600;
  // On narrow screens the legend wraps to two lines at the bottom: keep the map above it.
  const bottomPad = small ? 46 : 0;
  const ph = h - bottomPad;
  const cx = w / 2, cy = ph / 2;
  const labelSpace = small ? 96 : 150;
  // Room above and below the ring for nodes and their two-line labels.
  const R = Math.min(Math.max(small ? 70 : 110, Math.min((w - labelSpace * 2) / 2, ph * 0.37)), ph / 2 - (small ? 52 : 64));
  const maxNodeR = Math.max(12, Math.min(34, R * Math.sin(Math.PI / Math.max(n, 3)) * 0.62));
  const centerR = Math.max(small ? 34 : 44, Math.min(78, Math.min(w, ph) * 0.11));
  const rollup = tree.rollup(focus);
  const pct = Math.round(resolvedFraction(rollup) * 100);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return;
      if ((e.key === 'Escape' || e.key === 'Backspace') && focus) onFocus(focusNode?.meta.parent ?? null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focus, focusNode, onFocus]);

  const hovered = tree.get(hover);
  const hoverCounts = hovered ? tree.rollup(hovered.meta.id) : null;

  return (
    <div className="map" ref={box}>
      <svg width={w} height={h} role="img" aria-label="Design map" className={small ? 'small-map' : ''}>
        <defs>
          <radialGradient id="glow"><stop offset="0%" stopColor="var(--glow)" /><stop offset="100%" stopColor="transparent" /></radialGradient>
        </defs>
        <circle cx={cx} cy={cy} r={R + 40} fill="url(#glow)" />
        <circle cx={cx} cy={cy} r={R} fill="none" stroke="var(--line)" strokeDasharray="2 6" />
        {kids.map((k, i) => {
          const a = -Math.PI / 2 + (i / Math.max(1, n)) * Math.PI * 2;
          const [x, y] = polar(cx, cy, R, a);
          return <line key={k.meta.id} x1={cx} y1={cy} x2={x} y2={y} stroke="var(--line)" strokeWidth={1} />;
        })}

        {/* center */}
        <g className="map-center" onClick={() => focus ? onOpen(focus) : undefined} style={{ cursor: focus ? 'pointer' : 'default' }}>
          <circle cx={cx} cy={cy} r={centerR} fill="var(--panel)" stroke={selected === focus && focus ? 'var(--ink)' : 'var(--line-strong)'} strokeWidth={1.5} />
          <StatusRing cx={cx} cy={cy} r={centerR + 7} counts={rollup} width={6} />
          {wrap(focusNode?.meta.title ?? bibleName, 14).map((line, li, arr) => (
            <text key={li} x={cx} y={cy - 8 + (li - (arr.length - 1) / 2) * 17} textAnchor="middle" className="map-center-title">{line}</text>
          ))}
          <text x={cx} y={cy + centerR * 0.55} textAnchor="middle" className="map-center-pct">{pct}% settled</text>
        </g>

        {kids.map((k, i) => {
          const a = -Math.PI / 2 + (i / Math.max(1, n)) * Math.PI * 2;
          const [x, y] = polar(cx, cy, R, a);
          const grand = tree.kids(k.meta.id, { includeCut });
          const desc = tree.descendants(k.meta.id).length;
          const r = Math.min(maxNodeR, 11 + Math.sqrt(desc) * 4);
          const counts = tree.rollup(k.meta.id);
          const dim = !matchCache.get(k.meta.id);
          const isBranch = grand.length > 0;
          const review = (k.meta.needsReview?.length ?? 0) > 0;
          const right = Math.cos(a) > 0.15, left = Math.cos(a) < -0.15;
          const anchor = right ? 'start' : left ? 'end' : 'middle';
          const lines = wrap(k.meta.title, small ? 10 : 18);
          // Keep labels inside the map: estimate their width and nudge them in from the edges.
          const est = Math.max(...lines.map((l) => l.length)) * (small ? 6.4 : 7.4);
          const lx0 = x + Math.cos(a) * (r + 16), ly = y + Math.sin(a) * (r + 16);
          const lx = anchor === 'end' ? Math.max(lx0, est + 4) : anchor === 'start' ? Math.min(lx0, w - est - 4) : Math.min(Math.max(lx0, est / 2 + 4), w - est / 2 - 4);
          const ly0 = Math.sin(a) > 0.6 ? ly + 6 : Math.sin(a) < -0.6 ? ly - (lines.length - 1) * 14 - 2 : ly - ((lines.length - 1) * 14) / 2 + 4;
          return (
            <g
              key={k.meta.id}
              className={`map-node ${dim ? 'dim' : ''} ${selected === k.meta.id ? 'selected' : ''} st-${k.meta.status}`}
              style={{ animationDelay: `${i * 18}ms` }}
              onMouseEnter={() => setHover(k.meta.id)}
              onMouseLeave={() => setHover(null)}
              onClick={() => (isBranch ? onFocus(k.meta.id) : onOpen(k.meta.id))}
              tabIndex={0}
              role="button"
              aria-label={isBranch ? `${k.meta.title}, ${Math.round(resolvedFraction(counts) * 100)}% settled, ${grand.length} children` : `${k.meta.title}, ${statusInfo(k.meta.status).label}`}
              onKeyDown={(e) => { if (e.key === 'Enter') (isBranch ? onFocus(k.meta.id) : onOpen(k.meta.id)); if (e.key === ' ') { e.preventDefault(); onOpen(k.meta.id); } }}
            >
              {isBranch ? (
                <>
                  <circle cx={x} cy={y} r={r} fill="var(--panel)" stroke="var(--line-strong)" />
                  <StatusRing cx={x} cy={y} r={r + 4} counts={counts} width={5} />
                  <text x={x} y={y + 4} textAnchor="middle" className="map-node-count">{hasCounted(counts) ? `${Math.round(resolvedFraction(counts) * 100)}%` : grand.length}</text>
                </>
              ) : (
                <circle cx={x} cy={y} r={Math.max(11, r * 0.75)} fill={`var(--st-${k.meta.status})`} stroke="var(--bg)" strokeWidth={2} />
              )}
              {review && <circle cx={x + r * 0.72} cy={y - r * 0.72} r={5.5} className="review-dot" />}
              {isBranch && grand.slice(0, 14).map((g, gi, arr) => {
                const spread = Math.min(Math.PI * 0.9, arr.length * 0.2);
                const ga = a - spread / 2 + (arr.length > 1 ? (gi / (arr.length - 1)) * spread : 0);
                const [gx, gy] = polar(x, y, r + 12, ga + Math.PI);
                return <circle key={g.meta.id} cx={gx} cy={gy} r={3.2} fill={`var(--st-${g.meta.status})`} opacity={0.9} />;
              })}
              {lines.map((line, li) => (
                <text key={li} x={lx} y={ly0 + li * 14} textAnchor={anchor} className="map-label">{line}</text>
              ))}
            </g>
          );
        })}
        {n === 0 && <text x={cx} y={cy + centerR + 48} textAnchor="middle" className="map-empty">No child nodes. Add one from the doc panel.</text>}
      </svg>

      {hovered && hoverCounts && (
        <div className="map-tip">
          <strong>{hovered.meta.title}</strong>
          {behaviorOf(hovered.meta.type) !== 'branch' && <span className={`pill st-${hovered.meta.status}`}>{statusInfo(hovered.meta.status).label}</span>}
          <span className="muted"> · {typeInfo(hovered.meta.type).label}</span>
          {hovered.meta.priority && hasPriority(hovered.meta.type) && <> <PriorityTag p={hovered.meta.priority} /></>}
          {tree.kids(hovered.meta.id).length > 0 && (
            <div className="tip-counts">
              {Object.keys(hoverCounts).filter((s) => hoverCounts[s] && statusInfo(s).kind !== 'parked').map((s) => (
                <span key={s}><i className={`dot st-${s}`} />{hoverCounts[s]} {statusInfo(s).label.toLowerCase()}</span>
              ))}
            </div>
          )}
          <div className="muted small">{tree.kids(hovered.meta.id).length ? 'Click to zoom in' : 'Click to open the doc'}</div>
        </div>
      )}
    </div>
  );
}
