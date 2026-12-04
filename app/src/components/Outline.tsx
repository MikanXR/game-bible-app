import { useEffect, useMemo, useState } from 'react';
import { type BibleNode, Tree, hasCounted as anyCounted, resolvedFraction } from '../model';
import { behaviorOf, hasPriority, isParked, parkedKeys, statusInfo, typeInfo } from '../schema';
import { PriorityTag } from './Priority';
import { createNode, moveNode, showError, useStore } from '../store';
import { nodeMatches, statusShown, type MapFilter } from './MapView';

const KEY = 'db.outline.open';
type Drop = { id: string; where: 'before' | 'inside' | 'after' };

function loadOpen(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(KEY) ?? '[]')); } catch { return new Set(); }
}

/** The bible as an indented, collapsible tree. Drag a row onto another to move it before, after or inside. */
export function Outline({ tree, filter, selected, onOpen }: {
  tree: Tree; filter: MapFilter; selected: string | null; onOpen: (id: string) => void;
}) {
  const ro = useStore((s) => !!s.user?.readOnly);
  const [open, setOpen] = useState<Set<string>>(loadOpen);
  const [drag, setDrag] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const includeCut = parkedKeys().some((k) => statusShown(filter, k));

  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify([...open])); } catch { /* ignore */ } }, [open]);

  // Keep the selected node visible.
  useEffect(() => {
    if (!selected) return;
    const anc = tree.ancestors(selected).map((a) => a.meta.id);
    if (anc.some((a) => !open.has(a))) setOpen((o) => new Set([...o, ...anc]));
  }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps

  const matches = useMemo(() => {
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

  const filtering = filter.query || filter.pillar || filter.scope || filter.reviewOnly;
  const toggle = (id: string) => setOpen((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const all = () => setOpen(new Set([...tree.byId.values()].filter((n) => tree.kids(n.meta.id).length).map((n) => n.meta.id)));

  const doDrop = (target: BibleNode) => {
    if (!drag || !drop || drag === target.meta.id) return;
    try {
      if (drop.where === 'inside') {
        moveNode(drag, target.meta.id);
        setOpen((o) => new Set([...o, target.meta.id]));
      } else {
        const sibs = tree.kids(target.meta.parent, { includeCut: true }).filter((s) => s.meta.id !== drag);
        const i = sibs.findIndex((s) => s.meta.id === target.meta.id);
        moveNode(drag, target.meta.parent, drop.where === 'before' ? i : i + 1);
      }
    } catch (e) { showError((e as Error).message); }
  };

  const rows: JSX.Element[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const n of tree.kids(parent, { includeCut })) {
      if (filtering && !matches.get(n.meta.id)) continue;
      const id = n.meta.id;
      const kids = tree.kids(id, { includeCut });
      const isOpen = open.has(id) || !!filtering;
      const counts = kids.length ? tree.rollup(id) : null;
      const hasCounted = counts && anyCounted(counts);
      const self = nodeMatches(n, filter, tree);
      const dz = drop?.id === id ? drop.where : null;
      rows.push(
        <li key={id}
          className={`orow ${selected === id ? 'selected' : ''} ${!self ? 'dim' : ''} ${isParked(n.meta.status) ? 'cut' : ''} ${dz ? 'drop-' + dz : ''} ${drag === id ? 'dragging' : ''}`}
          style={{ paddingLeft: 12 + depth * 22 }}
          draggable={!ro}
          onDragStart={(e) => { setDrag(id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id); }}
          onDragEnd={() => { setDrag(null); setDrop(null); }}
          onDragOver={(e) => {
            if (!drag || drag === id || tree.isAncestor(drag, id)) return;
            e.preventDefault();
            const r = e.currentTarget.getBoundingClientRect();
            const y = (e.clientY - r.top) / r.height;
            const where = y < 0.28 ? 'before' : y > 0.72 ? 'after' : 'inside';
            if (drop?.id !== id || drop.where !== where) setDrop({ id, where });
          }}
          onDragLeave={() => setDrop((d) => (d?.id === id ? null : d))}
          onDrop={(e) => { e.preventDefault(); doDrop(n); setDrag(null); setDrop(null); }}
          // Anywhere on the row acts like the title; its own buttons (expand, add) keep their jobs.
          onClick={(e) => { if (!(e.target as HTMLElement).closest('button, a, input, form')) onOpen(id); }}
          onDoubleClick={(e) => { if (!(e.target as HTMLElement).closest('button, a, input, form') && kids.length) toggle(id); }}
        >
          <button className="twisty" aria-label={isOpen ? 'Collapse' : 'Expand'} disabled={!kids.length}
            onClick={() => toggle(id)}>{kids.length ? (isOpen ? '▾' : '▸') : ''}</button>
          {behaviorOf(n.meta.type) === 'branch' ? <i className="dot branch-dot" /> : <i className={`dot st-${n.meta.status}`} title={statusInfo(n.meta.status).label} />}
          <button className="otitle" onClick={() => onOpen(id)} onDoubleClick={() => kids.length && toggle(id)}>{n.meta.title}</button>
          {(n.meta.needsReview?.length ?? 0) > 0 && <span className="pill review small">review</span>}
          {n.meta.priority && hasPriority(n.meta.type) && <PriorityTag p={n.meta.priority} />}
          <span className="spacer" />
          {kids.length > 0 && (
            <span className="ometa small muted" title={hasCounted ? 'Share of decisions below that are Decided or Built' : undefined}>
              {hasCounted ? `${Math.round(resolvedFraction(counts!) * 100)}% · ` : ''}{tree.descendants(id).length}
            </span>
          )}
          {behaviorOf(n.meta.type) === 'branch' && !isParked(n.meta.status)
            ? <span className="pill small ghost-pill" />
            : <span className={`pill small st-${n.meta.status}`}>{statusInfo(n.meta.status).label}</span>}
          <span className="otype small muted">{typeInfo(n.meta.type).label}</span>
          {!ro && <button className="icon tiny oadd" title="Add a child node" onClick={() => { setAdding(id); setTitle(''); setOpen((o) => new Set([...o, id])); }}>+</button>}
        </li>,
      );
      if (adding === id) {
        rows.push(
          <li key={id + ':add'} className="orow adding" style={{ paddingLeft: 12 + (depth + 1) * 22 + 26 }}>
            <form className="row" onSubmit={(e) => {
              e.preventDefault();
              if (!title.trim()) return;
              const nid = createNode(id, 'decision', title.trim());
              setAdding(null); onOpen(nid);
            }}>
              <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New node title"
                onKeyDown={(e) => e.key === 'Escape' && setAdding(null)} onBlur={() => !title && setAdding(null)} />
              <button className="btn small">Add</button>
            </form>
          </li>,
        );
      }
      if (kids.length && isOpen) walk(id, depth + 1);
    }
  };
  walk(null, 0);

  return (
    <div className="view outline">
      <header className="row outline-head">
        <button className="link small" onClick={all}>Expand all</button>
        <button className="link small" onClick={() => setOpen(new Set())}>Collapse all</button>
        <span className="muted small edit-only">Drag a row onto another to move it: top edge = before, middle = inside, bottom edge = after.</span>
      </header>
      <ul className="otree" role="tree">{rows}</ul>
      {!rows.length && <p className="muted">Nothing matches the filters.</p>}
    </div>
  );
}
