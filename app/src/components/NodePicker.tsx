import { useMemo, useState } from 'react';
import { Tree } from '../model';
import { statusInfo } from '../schema';

/** Type-ahead picker over every node's title. */
export function NodePicker({ tree, onPick, exclude, placeholder = 'Find a node…', autoFocus, allowRoot }: {
  tree: Tree; onPick: (id: string | null) => void; exclude?: (id: string) => boolean; placeholder?: string;
  autoFocus?: boolean; allowRoot?: string;
}) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const results = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const all = [...tree.byId.values()].filter((n) => !exclude?.(n.meta.id));
    const scored = all
      .map((n) => {
        const t = n.meta.title.toLowerCase();
        const score = !ql ? 1 : t === ql ? 100 : t.startsWith(ql) ? 50 : t.includes(ql) ? 20 : (n.meta.aliases ?? []).some((a) => a.toLowerCase().includes(ql)) ? 10 : 0;
        return { n, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.n.meta.title.localeCompare(b.n.meta.title));
    return scored.slice(0, 12).map((x) => x.n);
  }, [q, tree, exclude]);

  const pick = (id: string | null) => { onPick(id); setQ(''); };

  return (
    <div className="picker">
      <input
        autoFocus={autoFocus}
        value={q}
        placeholder={placeholder}
        onChange={(e) => { setQ(e.target.value); setActive(0); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          if (e.key === 'Enter' && results[active]) { e.preventDefault(); pick(results[active].meta.id); }
        }}
      />
      {(q || allowRoot) && (
        <ul className="picker-list" role="listbox">
          {allowRoot && !q && <li><button onClick={() => pick(null)}>{allowRoot}</button></li>}
          {results.map((n, i) => {
            const path = tree.ancestors(n.meta.id).map((a) => a.meta.title).join(' › ');
            return (
              <li key={n.meta.id} className={i === active ? 'active' : ''}>
                <button onClick={() => pick(n.meta.id)} title={statusInfo(n.meta.status).label}>
                  <i className={`dot st-${n.meta.status}`} />
                  <span>{n.meta.title}</span>
                  {path && <span className="muted small"> · {path}</span>}
                </button>
              </li>
            );
          })}
          {q && !results.length && <li className="muted small pad">No match</li>}
        </ul>
      )}
    </div>
  );
}
