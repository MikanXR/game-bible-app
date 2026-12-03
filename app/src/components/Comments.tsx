import { useState } from 'react';
import { type Comment, addComment, replyComment, resolveComment, useStore } from '../store';

const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export function Comments({ nodeId }: { nodeId: string }) {
  const entry = useStore((s) => s.comments.get(nodeId));
  const members = useStore((s) => s.bibleMeta?.members ?? []);
  const me = useStore((s) => s.user?.login);
  const ro = useStore((s) => !!s.user?.readOnly);
  const [text, setText] = useState('');
  const [assignee, setAssignee] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  const list = entry?.list ?? [];
  const open = list.filter((c) => !c.resolved);
  const resolved = list.filter((c) => c.resolved);

  const run = async (f: () => Promise<void>) => {
    setBusy(true); setErr(null);
    try { await f(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <section className="section">
      <h3>Comments {open.length > 0 && <span className="count">{open.length}</span>}</h3>
      <p className="muted small">{ro ? 'Sign in with GitHub to comment.' : "Comments save right away as their own commit, separate from the doc's history."}</p>
      {open.map((c) => (
        <Thread key={c.id} c={c} me={me} busy={busy}
          onReply={ro ? undefined : (t) => run(() => replyComment(nodeId, c.id, t))}
          onResolve={ro ? undefined : () => run(() => resolveComment(nodeId, c.id, true))} />
      ))}
      {!ro && <form className="comment-new" onSubmit={(e) => { e.preventDefault(); if (text.trim()) run(async () => { await addComment(nodeId, text.trim(), assignee || undefined); setText(''); setAssignee(''); }); }}>
        <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask a question or leave a note…" rows={2} />
        <div className="row">
          <label className="small">Assign to{' '}
            <select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
              <option value="">nobody</option>
              {members.map((m) => <option key={m.login} value={m.login}>{m.name ?? m.login}</option>)}
            </select>
          </label>
          <button className="btn" disabled={busy || !text.trim()}>{busy ? 'Saving…' : 'Comment'}</button>
        </div>
      </form>}
      {err && <p className="error small">{err}</p>}
      {resolved.length > 0 && (
        <button className="link small" onClick={() => setShowResolved(!showResolved)}>
          {showResolved ? 'Hide' : 'Show'} {resolved.length} resolved
        </button>
      )}
      {showResolved && resolved.map((c) => (
        <Thread key={c.id} c={c} me={me} busy={busy} resolved onReopen={ro ? undefined : () => run(() => resolveComment(nodeId, c.id, false))} />
      ))}
    </section>
  );
}

function Thread({ c, me, busy, resolved, onReply, onResolve, onReopen }: {
  c: Comment;
  me?: string; busy: boolean; resolved?: boolean;
  onReply?: (t: string) => void; onResolve?: () => void; onReopen?: () => void;
}) {
  const [reply, setReply] = useState('');
  return (
    <div className={`thread ${resolved ? 'resolved' : ''} ${c.assignee && c.assignee === me ? 'mine' : ''}`}>
      <div className="thread-head">
        <strong>{c.authorName ?? c.author}</strong>
        <span className="muted small"> · {when(c.at)}</span>
        {c.assignee && <span className="pill small">for {c.assignee}</span>}
        <span className="spacer" />
        {onResolve && <button className="link small" disabled={busy} onClick={onResolve}>Resolve</button>}
        {onReopen && <button className="link small" disabled={busy} onClick={onReopen}>Reopen</button>}
      </div>
      <p className="thread-text">{c.text}</p>
      {(c.replies ?? []).map((r) => (
        <div key={r.id} className="reply"><strong>{r.authorName ?? r.author}</strong><span className="muted small"> · {when(r.at)}</span><p className="thread-text">{r.text}</p></div>
      ))}
      {onReply && (
        <form className="reply-form" onSubmit={(e) => { e.preventDefault(); if (reply.trim()) { onReply(reply.trim()); setReply(''); } }}>
          <input value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Reply…" />
        </form>
      )}
    </div>
  );
}
