import { useEffect, useMemo, useRef, useState } from 'react';
import type { BibleNode, Tree } from '../model';
import { behaviorOf, isParked, statusInfo, typeInfo } from '../schema';

/** Node behaviours that can't meaningfully serve a pillar, so never show up as "serving none". */
const NOT_SERVING = new Set(['branch', 'pillar', 'term', 'evidence']);

interface Entry { node: BibleNode; start: number; span: number }

/** Pillars in the order they appear in the outline. */
function pillarsInOrder(tree: Tree): BibleNode[] {
  const out: BibleNode[] = [];
  const walk = (parent: string | null) => {
    for (const n of tree.kids(parent)) {
      if (behaviorOf(n.meta.type) === 'pillar') out.push(n);
      walk(n.meta.id);
    }
  };
  walk(null);
  return out;
}

/** Splits a node's pillar columns into contiguous runs, so it can span neighbouring pillars. */
function runs(cols: number[]): { start: number; span: number }[] {
  const sorted = [...new Set(cols)].sort((a, b) => a - b);
  const out: { start: number; span: number }[] = [];
  for (const c of sorted) {
    const last = out[out.length - 1];
    if (last && last.start + last.span === c) last.span++;
    else out.push({ start: c, span: 1 });
  }
  return out;
}

function firstLine(body: string): string {
  return body.split(/\n\s*\n/)[0].replace(/[#*_`>[\]]/g, '').trim();
}

/** Watches an element's width. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(1000);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.round(el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/**
 * Every pillar as a column, with the nodes that serve it stacked beneath. A node serving
 * neighbouring pillars spans them; one serving pillars further apart appears under each.
 * On narrow screens it's one list per pillar instead.
 */
export function PillarsView({ tree, onOpen }: { tree: Tree; onOpen: (id: string) => void }) {
  const [ref, width] = useWidth();
  const pillars = useMemo(() => pillarsInOrder(tree), [tree]);
  const col = useMemo(() => new Map(pillars.map((p, i) => [p.meta.id, i])), [pillars]);

  const serving = useMemo(() => [...tree.byId.values()].filter((n) =>
    !isParked(n.meta.status) && behaviorOf(n.meta.type) !== 'pillar' && (n.meta.pillars ?? []).some((id) => col.has(id))), [tree, col]);

  const entries = useMemo(() => {
    const out: Entry[] = [];
    for (const n of serving) for (const r of runs((n.meta.pillars ?? []).filter((id) => col.has(id)).map((id) => col.get(id)!))) out.push({ node: n, ...r });
    // Widest first so spanning cards sit at the top; then left to right.
    return out.sort((a, b) => b.span - a.span || a.start - b.start || a.node.meta.title.localeCompare(b.node.meta.title));
  }, [serving, col]);

  const unserved = useMemo(() => [...tree.byId.values()].filter((n) =>
    !isParked(n.meta.status) && !NOT_SERVING.has(behaviorOf(n.meta.type)) && !n.meta.pillars?.length
    && !tree.ancestors(n.meta.id).some((a) => a.meta.pillars?.length))
    .sort((a, b) => a.meta.title.localeCompare(b.meta.title)), [tree]);

  const count = (pillarId: string) => serving.filter((n) => n.meta.pillars?.includes(pillarId)).length;
  const columns = width >= Math.max(640, pillars.length * 190);

  const card = (n: BibleNode, others?: BibleNode[]) => {
    const path = tree.ancestors(n.meta.id).map((a) => a.meta.title).join(' › ');
    const under = tree.descendants(n.meta.id).filter((d) => !isParked(d.meta.status)).length;
    return (
      <button className={`pcard st-${n.meta.status}`} onClick={() => onOpen(n.meta.id)} title={statusInfo(n.meta.status).label}>
        <span className="pcard-title"><i className={`dot st-${n.meta.status}`} />{n.meta.title}</span>
        <span className="muted small">{typeInfo(n.meta.type).label}{path ? ` · ${path}` : ''}{under ? ` · and ${under} under it` : ''}</span>
        {others && others.length > 0 && <span className="small also">Also serves {others.map((o) => o.meta.title).join(', ')}</span>}
      </button>
    );
  };

  const head = (p: BibleNode) => (
    <button className={`pillar-head st-${p.meta.status}`} onClick={() => onOpen(p.meta.id)}>
      <span className="pillar-title">{p.meta.title}</span>
      {firstLine(p.body) && <span className="pillar-line muted small">{firstLine(p.body)}</span>}
      <span className="small muted">{count(p.meta.id)} {count(p.meta.id) === 1 ? 'node' : 'nodes'} · <span className={`st-text st-${p.meta.status}`}>{statusInfo(p.meta.status).label}</span></span>
    </button>
  );

  return (
    <div className="view pillars-view" ref={ref}>
      <header className="view-head">
        <h2>Pillars</h2>
        <p className="muted">
          What each pillar is holding up. Nodes are shown under the pillars they're tagged with; everything beneath a
          tagged node serves its pillars too. {columns ? 'A node that serves neighbouring pillars spans them.' : ''}
        </p>
      </header>

      {!pillars.length && <p className="muted">No pillars yet. Add a node with the Pillar type, then tag docs with it from their "Serves" row.</p>}

      {pillars.length > 0 && columns && (
        <div className="pillars-grid" style={{ gridTemplateColumns: `repeat(${pillars.length}, minmax(0, 1fr))` }}>
          {pillars.map((p, i) => <div key={p.meta.id} style={{ gridColumn: i + 1, gridRow: 1, alignSelf: 'stretch' }}>{head(p)}</div>)}
          {pillars.map((p, i) => !count(p.meta.id) && <p key={'e' + p.meta.id} className="muted small pillar-empty" style={{ gridColumn: i + 1, gridRow: 2 }}>Nothing tagged yet.</p>)}
          {entries.map((e) => (
            <div key={`${e.node.meta.id}:${e.start}`} className={e.span > 1 ? 'spans' : ''} style={{ gridColumn: `${e.start + 1} / span ${e.span}` }}>
              {/* A node whose pillars aren't side by side appears in each place; say where else. */}
              {card(e.node, pillars.filter((o, i) => (i < e.start || i >= e.start + e.span) && e.node.meta.pillars?.includes(o.meta.id)))}
            </div>
          ))}
        </div>
      )}

      {pillars.length > 0 && !columns && (
        <div className="pillars-list">
          {pillars.map((p) => {
            const mine = serving.filter((n) => n.meta.pillars?.includes(p.meta.id)).sort((a, b) => a.meta.title.localeCompare(b.meta.title));
            return (
              <section key={p.meta.id}>
                {head(p)}
                <div className="pstack">
                  {mine.map((n) => <div key={n.meta.id}>{card(n, pillars.filter((o) => o !== p && n.meta.pillars?.includes(o.meta.id)))}</div>)}
                  {!mine.length && <p className="muted small">Nothing tagged yet.</p>}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {unserved.length > 0 && (
        <details className="unserved">
          <summary>{unserved.length} {unserved.length === 1 ? 'node serves' : 'nodes serve'} no pillar</summary>
          <p className="muted small">Neither tagged nor under a tagged node. Worth a look: is each one pulling its weight?</p>
          <div className="pstack">{unserved.map((n) => <div key={n.meta.id}>{card(n)}</div>)}</div>
        </details>
      )}
    </div>
  );
}
