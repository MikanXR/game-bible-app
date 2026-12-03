import { useState } from 'react';
import { diffLines } from 'diff';
import { type Tree } from '../model';
import { discardAll, getState, pendingChanges, resolveConflict, save, useStore } from '../store';

/** Suggest a commit message from what changed. */
function suggestMessage(tree: Tree): string {
  const { nodes, binaries } = pendingChanges();
  const titles = nodes.map((d) => (d.deleted ? `delete ${d.meta.title}` : d.meta.title));
  const media = binaries.length ? `${binaries.length} media file${binaries.length > 1 ? 's' : ''}` : '';
  const parts = [...new Set(titles)];
  if (parts.length === 1 && !media) {
    const d = nodes[0];
    const before = tree.get(d.meta.id);
    return d.deleted ? `Delete ${d.meta.title}` : `Update ${before?.meta.title ?? d.meta.title}`;
  }
  return `Update ${parts.slice(0, 3).join(', ')}${parts.length > 3 ? ` and ${parts.length - 3} more` : ''}${media ? (parts.length ? `, ${media}` : media) : ''}`;
}

export function SaveBar({ tree, onOpen }: { tree: Tree; onOpen: (id: string) => void }) {
  useStore((s) => s.version);
  const saving = useStore((s) => s.saving);
  const conflicts = useStore((s) => s.conflicts);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState('');
  const [sure, setSure] = useState(false);
  const { nodes, binaries, count } = pendingChanges();

  if (!count && !conflicts) return <span className="save-state muted small">All changes saved</span>;

  return (
    <>
      <button className="btn primary" onClick={() => { setMsg(suggestMessage(tree)); setOpen(true); }} disabled={saving}>
        {saving ? 'Saving…' : `Save ${count} change${count === 1 ? '' : 's'}`}
      </button>
      {open && !conflicts && (
        <div className="modal-back" onClick={() => setOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Save to git">
            <header className="modal-head"><strong>Save to git</strong><button className="icon" onClick={() => setOpen(false)}>×</button></header>
            <div className="modal-body">
              <p className="muted small">One commit to the repo, with your name on it.</p>
              <ul className="plain pending">
                {nodes.map((d) => (
                  <li key={d.meta.id}>
                    <span className={`pill small ${d.deleted ? 'del' : ''}`}>{d.deleted ? 'delete' : getStateHas(d.meta.id) ? 'edit' : 'new'}</span>{' '}
                    <button className="link" onClick={() => { setOpen(false); if (!d.deleted) onOpen(d.meta.id); }}>{d.meta.title}</button>
                  </li>
                ))}
                {binaries.map((b) => <li key={b.path}><span className="pill small">media</span> <span className="mono small">{b.path.split('/').pop()}</span></li>)}
              </ul>
              <label className="block">Message
                <input autoFocus value={msg} onChange={(e) => setMsg(e.target.value)} onKeyDown={async (e) => {
                  if (e.key === 'Enter') { const ok = await save(msg); if (ok) setOpen(false); }
                }} />
              </label>
              <div className="row">
                <button className="btn ghost danger-text" onBlur={() => setSure(false)}
                  onClick={() => { if (sure) { discardAll(); setOpen(false); setSure(false); } else setSure(true); }}>
                  {sure ? 'Click again to discard everything' : 'Discard all'}
                </button>
                <span className="spacer" />
                <button className="btn primary" disabled={saving} onClick={async () => { const ok = await save(msg); if (ok) setOpen(false); }}>{saving ? 'Saving…' : 'Commit'}</button>
              </div>
            </div>
          </div>
        </div>
      )}
      {conflicts && <ConflictDialog onDone={async () => { if (!pendingChanges().count) return; await save(msg || suggestMessage(tree)); }} />}
    </>
  );
}

function getStateHas(id: string) { return getState().base.has(id); }

function ConflictDialog({ onDone }: { onDone: () => void }) {
  const conflicts = useStore((s) => s.conflicts)!;
  const c = conflicts[0];
  const [merged, setMerged] = useState<string | null>(null);
  const ours = (c.ours?.body ?? '').replace(/\n*$/, '\n');
  const theirs = (c.theirs?.body ?? '').replace(/\n*$/, '\n');
  const parts = diffLines(theirs, ours);
  const finish = (how: 'mine' | 'theirs' | 'merged') => {
    resolveConflict(c.path, how, merged ?? undefined);
    setMerged(null);
    if (conflicts.length === 1) onDone();
  };
  return (
    <div className="modal-back">
      <div className="modal wide" role="dialog" aria-label="Conflict">
        <header className="modal-head">
          <div><strong>Someone else changed “{c.ours?.meta.title ?? c.path}” since you opened it</strong>
            <div className="muted small">{conflicts.length > 1 ? `${conflicts.length} docs to resolve. ` : ''}Nothing was saved yet. Choose what to keep.</div></div>
        </header>
        <div className="modal-body">
          {merged === null ? (
            <>
              <p className="small"><span className="legend del">their version</span> <span className="legend ins">your version</span></p>
              <pre className="diff">{parts.map((p, i) => <span key={i} className={p.added ? 'ins' : p.removed ? 'del' : ''}>{p.value}</span>)}</pre>
              {!c.theirs && <p className="note">They deleted this doc.</p>}
            </>
          ) : (
            <textarea className="merge" value={merged} onChange={(e) => setMerged(e.target.value)} />
          )}
          <div className="row">
            <button className="btn ghost" onClick={() => finish('theirs')}>Keep theirs (drop mine)</button>
            {merged === null
              ? <button className="btn ghost" onClick={() => setMerged(mergeText(theirs, ours))}>Merge by hand…</button>
              : <button className="btn" onClick={() => finish('merged')}>Save merged</button>}
            <span className="spacer" />
            <button className="btn primary" onClick={() => finish('mine')}>Keep mine (overwrite)</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Starting point for a hand merge: both versions, with conflict markers around differing lines. */
function mergeText(theirs: string, ours: string): string {
  const parts = diffLines(theirs, ours);
  let out = '';
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!p.added && !p.removed) { out += p.value; continue; }
    const t = p.removed ? p.value : '';
    const next = parts[i + 1];
    const o = p.added ? p.value : next?.added ? (i++, next.value) : '';
    out += `<<<<<<< theirs\n${t}=======\n${o}>>>>>>> mine\n`;
  }
  return out;
}
