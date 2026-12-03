import { useEffect, useMemo, useState } from 'react';
import type { CommitInfo, CompareResult } from '../backend/types';
import { type BibleNode, type Status, Tree } from '../model';
import { behaviorOf, hasPriority, isParked, parkedLabel, priorityDefs, priorityRank, statusInfo, typeInfo, unresolvedKeys } from '../schema';
import { PriorityTag } from './Priority';
import { changesSince, commitFiles, getState, historyFor, markSeen, scopeLabel, useScopes, useStore } from '../store';

function Row({ n, tree, onOpen, extra }: { n: BibleNode; tree: Tree; onOpen: (id: string) => void; extra?: React.ReactNode }) {
  const path = tree.ancestors(n.meta.id).map((a) => a.meta.title).join(' › ');
  return (
    <tr>
      <td><span className={`pill st-${n.meta.status}`}>{statusInfo(n.meta.status).label}</span></td>
      <td>
        <button className="link strong" onClick={() => onOpen(n.meta.id)}>{n.meta.title}</button>
        {path && <div className="muted small">{path}</div>}
        <div className="row-meta small muted">
          <span>{typeInfo(n.meta.type).label}</span>
          {n.meta.priority && hasPriority(n.meta.type) && <PriorityTag p={n.meta.priority} />}
          {n.meta.scope && <span>{scopeLabel(n.meta.scope)}</span>}
          {extra && <span className="row-extra">{extra}</span>}
        </div>
      </td>
      <td className="muted small">{typeInfo(n.meta.type).label}</td>
      <td className="small">{n.meta.priority && hasPriority(n.meta.type) ? <PriorityTag p={n.meta.priority} /> : null}</td>
      <td className="muted small">{scopeLabel(n.meta.scope)}</td>
      <td className="small">{extra}</td>
    </tr>
  );
}

export function OpenList({ tree, onOpen }: { tree: Tree; onOpen: (id: string) => void }) {
  const [scope, setScope] = useState('');
  const scopes = useScopes();
  const [branch, setBranch] = useState('');
  const [prio, setPrio] = useState('');
  const [sortBy, setSortBy] = useState<'status' | 'priority'>(() => (localStorage.getItem('db.openSort') === 'priority' ? 'priority' : 'status'));
  const me = useStore((s) => s.user?.login);
  const comments = useStore((s) => s.openComments);
  const all = [...tree.byId.values()].filter((n) => behaviorOf(n.meta.type) !== 'branch');
  const prioOf = (n: BibleNode) => (hasPriority(n.meta.type) ? n.meta.priority : undefined);
  const filt = (n: BibleNode) => (!scope || n.meta.scope === scope) && (!branch || tree.branchOf(n.meta.id)?.meta.id === branch)
    && (!prio || (prio === 'none' ? hasPriority(n.meta.type) && !n.meta.priority : prioOf(n) === prio));
  const order = unresolvedKeys();
  const byStatus = (a: BibleNode, b: BibleNode) => order.indexOf(a.meta.status) - order.indexOf(b.meta.status);
  const byPrio = (a: BibleNode, b: BibleNode) => priorityRank(prioOf(a)) - priorityRank(prioOf(b));
  const unresolved = all.filter((n) => order.includes(n.meta.status) && filt(n))
    .sort((a, b) => (sortBy === 'priority' ? byPrio(a, b) || byStatus(a, b) : byStatus(a, b) || byPrio(a, b)) || a.meta.title.localeCompare(b.meta.title));
  const changeSort = (v: 'status' | 'priority') => { setSortBy(v); try { localStorage.setItem('db.openSort', v); } catch { /* ignore */ } };
  const review = all.filter((n) => n.meta.needsReview?.length && filt(n));
  const assigned = comments.filter((c) => c.comment.assignee === me);
  const otherOpen = comments.filter((c) => c.comment.assignee !== me);

  return (
    <div className="view">
      <header className="view-head">
        <h2>Open</h2>
        <p className="muted">Everything still to settle: {unresolved.length} unresolved, {review.length} to review, {comments.length} open comments.</p>
        <div className="row">
          <select value={branch} onChange={(e) => setBranch(e.target.value)}>
            <option value="">All branches</option>
            {tree.roots().map((r) => <option key={r.meta.id} value={r.meta.id}>{r.meta.title}</option>)}
          </select>
          <select value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="">Any scope</option>
            {scopes.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
          <select value={prio} onChange={(e) => setPrio(e.target.value)}>
            <option value="">Any priority</option>
            {priorityDefs().map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            <option value="none">No priority set</option>
          </select>
          <span className="spacer" />
          <span className="muted small">Sort</span>
          <div className="seg">
            <button className={sortBy === 'status' ? 'on' : ''} onClick={() => changeSort('status')}>Status</button>
            <button className={sortBy === 'priority' ? 'on' : ''} onClick={() => changeSort('priority')}>Priority</button>
          </div>
        </div>
      </header>
      {assigned.length > 0 && (
        <section><h3>Assigned to you</h3>
          <ul className="plain">{assigned.map(({ nodeId, comment }) => (
            <li key={comment.id}><button className="link strong" onClick={() => onOpen(nodeId)}>{tree.get(nodeId)?.meta.title ?? nodeId}</button>
              <span className="muted small"> · {comment.authorName ?? comment.author}:</span> {comment.text}</li>
          ))}</ul>
        </section>
      )}
      {review.length > 0 && (
        <section><h3>Needs review</h3>
          <table className="list rows"><tbody>{review.map((n) => <Row key={n.meta.id} n={n} tree={tree} onOpen={onOpen}
            extra={<>after {n.meta.needsReview!.map((f) => tree.get(f.from)?.meta.title ?? f.from).join(', ')} changed</>} />)}</tbody></table>
        </section>
      )}
      <section><h3>Unresolved</h3>
        <table className="list rows"><tbody>{unresolved.map((n) => <Row key={n.meta.id} n={n} tree={tree} onOpen={onOpen} />)}</tbody></table>
        {!unresolved.length && <p className="muted">Nothing unresolved here.</p>}
      </section>
      {otherOpen.length > 0 && (
        <section><h3>Open comments</h3>
          <ul className="plain">{otherOpen.map(({ nodeId, comment }) => (
            <li key={comment.id}><button className="link strong" onClick={() => onOpen(nodeId)}>{tree.get(nodeId)?.meta.title ?? nodeId}</button>
              <span className="muted small"> · {comment.authorName ?? comment.author}{comment.assignee ? ` → ${comment.assignee}` : ''}:</span> {comment.text}</li>
          ))}</ul>
        </section>
      )}
    </div>
  );
}

export function GlossaryView({ tree, onOpen }: { tree: Tree; onOpen: (id: string) => void }) {
  const [q, setQ] = useState('');
  const terms = [...tree.byId.values()].filter((n) => behaviorOf(n.meta.type) === 'term' && !isParked(n.meta.status))
    .filter((n) => !q || (n.meta.title + ' ' + n.body + ' ' + (n.meta.aliases ?? []).join(' ')).toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => a.meta.title.localeCompare(b.meta.title));
  return (
    <div className="view narrow">
      <header className="view-head">
        <h2>Glossary</h2>
        <p className="muted">{terms.length} terms. Each is linked automatically wherever it appears in a doc; words in “flag as drift” are highlighted.</p>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter terms" />
      </header>
      <dl className="glossary">
        {terms.map((t) => (
          <div key={t.meta.id}>
            <dt><button className="link strong" onClick={() => onOpen(t.meta.id)}>{t.meta.title}</button>
              {t.meta.aliases?.length ? <span className="muted small"> · also {t.meta.aliases.join(', ')}</span> : null}
              {t.meta.avoid?.length ? <span className="drift-note small"> · not {t.meta.avoid.join(', ')}</span> : null}</dt>
            <dd>{t.body.split(/\n\s*\n/)[0]}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function DecisionLog({ tree, onOpen }: { tree: Tree; onOpen: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const rows = useMemo(() => {
    const out: { n: BibleNode; status: Status; at: string; by: string; note?: string }[] = [];
    for (const n of tree.byId.values()) for (const e of n.meta.statusLog ?? []) {
      if (all || statusInfo(e.status).kind !== 'unresolved') out.push({ n, ...e });
    }
    return out.sort((a, b) => b.at.localeCompare(a.at));
  }, [tree, all]);
  return (
    <div className="view">
      <header className="view-head">
        <h2>Decision log</h2>
        <p className="muted">Every time a node was set to a settled or parked status, newest first, with the reason given.</p>
        <label className="check small"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show every status change</label>
      </header>
      <table className="list">
        <thead><tr><th>Date</th><th>Status</th><th>Node</th><th>Why</th><th>By</th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td className="nowrap">{r.at}</td>
              <td><span className={`pill st-${r.status}`}>{statusInfo(r.status).label}</span></td>
              <td><button className="link strong" onClick={() => onOpen(r.n.meta.id)}>{r.n.meta.title}</button></td>
              <td className="why">{r.note}</td>
              <td className="muted small">{r.by}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="muted">No decisions logged yet.</p>}
    </div>
  );
}

export function PlaytestsView({ tree, onOpen }: { tree: Tree; onOpen: (id: string) => void }) {
  const items = [...tree.byId.values()].filter((n) => behaviorOf(n.meta.type) === 'evidence')
    .sort((a, b) => (b.meta.date ?? '').localeCompare(a.meta.date ?? ''));
  return (
    <div className="view">
      <header className="view-head">
        <h2>Playtest findings</h2>
        <p className="muted">Each finding links to the nodes it supports or contradicts, so a status can point at evidence.</p>
      </header>
      <table className="list">
        <thead><tr><th>Date</th><th>Finding</th><th>Supports</th><th>Contradicts</th></tr></thead>
        <tbody>
          {items.map((n) => {
            const rel = (r: string) => (n.meta.links ?? []).filter((l) => l.rel === r).map((l) => (
              <button key={l.to} className="link" onClick={() => onOpen(l.to)}>{tree.get(l.to)?.meta.title ?? l.to}</button>));
            return (
              <tr key={n.meta.id}>
                <td className="nowrap">{n.meta.date}</td>
                <td><button className="link strong" onClick={() => onOpen(n.meta.id)}>{n.meta.title}</button>{n.meta.session && <div className="muted small">{n.meta.session}</div>}</td>
                <td className="links-cell" data-l="Supports">{rel('supports')}</td>
                <td className="links-cell" data-l="Contradicts">{rel('contradicts')}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!items.length && <p className="muted">No findings yet. Add a “Playtest finding” node under Playtests.</p>}
    </div>
  );
}

export function CutView({ tree, onOpen }: { tree: Tree; onOpen: (id: string) => void }) {
  const cut = [...tree.byId.values()].filter((n) => isParked(n.meta.status));
  return (
    <div className="view">
      <header className="view-head">
        <h2>{parkedLabel()}</h2>
        <p className="muted">Ideas set aside, with the reason, so they aren't re-proposed by accident. Hidden from the map unless you turn them on in Filters.</p>
      </header>
      <table className="list rows"><tbody>{cut.map((n) => <Row key={n.meta.id} n={n} tree={tree} onOpen={onOpen} extra={n.meta.cutReason} />)}</tbody></table>
      {!cut.length && <p className="muted">Nothing parked yet.</p>}
    </div>
  );
}

type FileChange = { path: string; status: string };

/** Changed files, shown as the nodes (or comment threads) they belong to. */
function ChangedFiles({ files, tree, prefix, onOpen }: { files: FileChange[]; tree: Tree; prefix: string; onOpen: (id: string) => void }) {
  const byPath = new Map([...tree.byId.values()].map((n) => [n.path, n]));
  const commentNode = (p: string) => /\/comments\/([^/]+)\.json$/.exec(p)?.[1];
  const items = files.filter((f) => f.path.startsWith(prefix)).map((f) => {
    const n = byPath.get(f.path);
    const cn = commentNode(f.path);
    const added = f.status === 'added' || f.status === 'A';
    if (n) return <li key={f.path}><i className={`dot st-${n.meta.status}`} /> <button className="link strong" onClick={() => onOpen(n.meta.id)}>{n.meta.title}</button> <span className="muted small">{added ? 'new' : 'edited'}</span></li>;
    if (cn && tree.get(cn)) return <li key={f.path}><span className="muted small">Comment ·</span> <button className="link" onClick={() => onOpen(cn)}>{tree.get(cn)!.meta.title}</button></li>;
    if (f.status === 'removed' || f.status === 'D') return <li key={f.path} className="muted small">Deleted: {f.path.replace(prefix, '')}</li>;
    if (f.path.endsWith('bible.yaml')) return <li key={f.path} className="muted small">Bible settings (name, members)</li>;
    if (f.path.includes('/assets/')) return <li key={f.path} className="muted small">Media: {f.path.split('/').pop()}</li>;
    return <li key={f.path} className="muted small">{f.path.replace(prefix, '')}</li>;
  });
  return items.length ? <ul className="plain changed">{items}</ul> : <p className="muted small">No files in this bible.</p>;
}

const MODE_KEY = 'db.changesMode';

export function ChangesView({ tree, onOpen }: { tree: Tree; onOpen: (id: string) => void }) {
  const [mode, setMode] = useState<'since' | 'all'>(() => {
    try { return localStorage.getItem(MODE_KEY) === 'all' ? 'all' : 'since'; } catch { return 'since'; }
  });
  const pick = (m: 'since' | 'all') => { setMode(m); try { localStorage.setItem(MODE_KEY, m); } catch { /* ignore */ } };
  return (
    <div className="view">
      <header className="view-head">
        <div className="row">
          <h2 style={{ margin: 0 }}>Changes</h2>
          <span className="spacer" />
          <div className="seg" role="group" aria-label="Which changes">
            <button className={mode === 'since' ? 'on' : ''} aria-pressed={mode === 'since'} onClick={() => pick('since')}>Since your last visit</button>
            <button className={mode === 'all' ? 'on' : ''} aria-pressed={mode === 'all'} onClick={() => pick('all')}>All changes</button>
          </div>
        </div>
      </header>
      {mode === 'since' ? <SinceLastVisit tree={tree} onOpen={onOpen} /> : <AllChanges tree={tree} onOpen={onOpen} />}
    </div>
  );
}

function SinceLastVisit({ tree, onOpen }: { tree: Tree; onOpen: (id: string) => void }) {
  const head = useStore((s) => s.head);
  const slug = useStore((s) => s.bibleSlug);
  const [data, setData] = useState<CompareResult | null | 'first'>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    changesSince().then((r) => setData(r ?? 'first')).catch((e) => setErr(String(e.message)));
  }, [head]);
  const prefix = `bibles/${slug}/`;

  return (
    <>
      {err && <p className="error">{err}</p>}
      {data === 'first' && <p className="muted">This is your first visit on this browser, so everything counts as seen. Changes made by others from now on will show here.</p>}
      {data && data !== 'first' && data.commits.length === 0 && <p className="muted">You're up to date.</p>}
      {data && data !== 'first' && data.commits.length > 0 && (
        <>
          <div className="row">
            <span className="muted">{data.commits.length} change{data.commits.length === 1 ? '' : 's'} since you last looked.</span>
            <span className="spacer" />
            <button className="btn" onClick={() => { markSeen(getState().head ?? undefined); setData({ commits: [], files: [], head: head ?? '' }); }}>Mark all as seen</button>
          </div>
          <section>
            <h3>Changed nodes</h3>
            <ChangedFiles files={data.files} tree={tree} prefix={prefix} onOpen={onOpen} />
          </section>
          <section>
            <h3>Commits</h3>
            <table className="list"><tbody>{data.commits.map((c) => (
              <tr key={c.sha}><td className="nowrap muted small">{new Date(c.date).toLocaleString()}</td><td>{c.authorLogin ?? c.author}</td><td>{c.message.split('\n')[0]}</td></tr>
            ))}</tbody></table>
          </section>
        </>
      )}
    </>
  );
}

function AllChanges({ tree, onOpen }: { tree: Tree; onOpen: (id: string) => void }) {
  const slug = useStore((s) => s.bibleSlug);
  const head = useStore((s) => s.head);
  const [commits, setCommits] = useState<CommitInfo[]>([]);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<Record<string, FileChange[] | 'loading'>>({});
  const prefix = `bibles/${slug}/`;

  const load = (p: number) => {
    setLoading(true);
    historyFor(`bibles/${slug}`, p)
      .then((list) => {
        setCommits((c) => (p === 1 ? list : [...c, ...list.filter((x) => !c.some((y) => y.sha === x.sha))]));
        setMore(list.length >= 50);
        setPage(p);
      })
      .catch((e) => setErr(String(e.message)))
      .finally(() => setLoading(false));
  };
  useEffect(() => { load(1); }, [slug, head]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (sha: string) => {
    if (open[sha]) { setOpen(({ [sha]: _, ...rest }) => rest); return; }
    setOpen((o) => ({ ...o, [sha]: 'loading' }));
    commitFiles(sha).then((f) => setOpen((o) => ({ ...o, [sha]: f }))).catch(() => setOpen((o) => ({ ...o, [sha]: [] })));
  };

  const days = new Map<string, CommitInfo[]>();
  for (const c of commits) {
    const d = new Date(c.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
    if (!days.has(d)) days.set(d, []);
    days.get(d)!.push(c);
  }
  const backend = getState().backend;

  return (
    <>
      {err && <p className="error">{err}</p>}
      {[...days].map(([day, list]) => (
        <section key={day} className="day">
          <h3>{day}</h3>
          <ul className="plain commits">
            {list.map((c) => {
              const files = open[c.sha];
              const url = c.url ?? backend?.commitUrl(c.sha);
              return (
                <li key={c.sha}>
                  <div className="row commit-row">
                    <span className="nowrap muted small">{new Date(c.date).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span>
                    <strong className="small">{c.authorLogin ?? c.author}</strong>
                    <span className="grow">{c.message.split('\n')[0]}</span>
                    <button className="link small" onClick={() => toggle(c.sha)}>{files ? 'Hide files' : 'Files'}</button>
                    {url && <a className="small" href={url} target="_blank" rel="noreferrer">GitHub</a>}
                  </div>
                  {files === 'loading' && <p className="muted small">Loading…</p>}
                  {files && files !== 'loading' && <ChangedFiles files={files} tree={tree} prefix={prefix} onOpen={onOpen} />}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {!commits.length && !loading && !err && <p className="muted">No changes yet.</p>}
      {more && commits.length > 0 && <button className="btn" disabled={loading} onClick={() => load(page + 1)}>{loading ? 'Loading…' : 'Load older changes'}</button>}
      {loading && !commits.length && <p className="muted">Loading…</p>}
    </>
  );
}
