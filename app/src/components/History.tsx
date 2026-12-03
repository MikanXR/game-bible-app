import { useEffect, useState } from 'react';
import { diffLines, diffWordsWithSpace } from 'diff';
import type { CommitInfo } from '../backend/types';
import { type BibleNode, type NodeMeta, Tree, parseNode } from '../model';
import { statusInfo, typeInfo } from '../schema';
import { getState, historyFor, useStore } from '../store';
import { Markdown } from './Markdown';

const fmtDate = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

export function History({ path, tree, onNavigate }: { path: string; tree: Tree; onNavigate: (id: string) => void }) {
  const head = useStore((s) => s.head);
  const [rows, setRows] = useState<CommitInfo[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<CommitInfo | null>(null);

  useEffect(() => {
    let live = true;
    setRows(null);
    historyFor(path).then((r) => live && setRows(r)).catch((e) => live && setErr(String(e.message)));
    return () => { live = false; };
  }, [path, head]);

  return (
    <section className="section">
      <h3>History</h3>
      {err && <p className="muted small">History unavailable: {err}</p>}
      {!rows && !err && <p className="muted small">Loading…</p>}
      {rows && rows.length === 0 && <p className="muted small">Not saved yet. History starts with the first Save.</p>}
      {rows && rows.length > 0 && (
        <table className="history">
          <thead><tr><th>When</th><th>Who</th><th>Message</th><th /></tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.sha}>
                <td className="nowrap">{fmtDate(c.date)}</td>
                <td className="nowrap">{c.authorLogin ?? c.author}</td>
                <td>{c.message.split('\n')[0]}</td>
                <td className="nowrap right"><button className="link" onClick={() => setOpen(c)}>View diff</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {open && <DiffModal path={path} commit={open} tree={tree} onClose={() => setOpen(null)} onNavigate={onNavigate} />}
    </section>
  );
}

function safeParse(text: string | null, path: string): BibleNode | null {
  if (text == null) return null;
  try { return parseNode(text, path); } catch { return null; }
}

function describe(v: unknown, tree: Tree): string {
  if (v == null || (Array.isArray(v) && !v.length)) return '—';
  if (Array.isArray(v)) return v.map((x) => typeof x === 'object' ? JSON.stringify(x) : (tree.get(String(x))?.meta.title ?? String(x))).join(', ');
  if (typeof v === 'object') return JSON.stringify(v);
  return tree.get(String(v))?.meta.title ?? String(v);
}

const SKIP: (keyof NodeMeta)[] = ['id', 'statusLog', 'created', 'order'];

function propChanges(a: NodeMeta | undefined, b: NodeMeta | undefined, tree: Tree) {
  const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]) as Set<keyof NodeMeta>;
  const out: { key: string; before: string; after: string }[] = [];
  for (const k of keys) {
    if (SKIP.includes(k)) continue;
    const va = a?.[k], vb = b?.[k];
    if (JSON.stringify(va ?? null) === JSON.stringify(vb ?? null)) continue;
    const show = (v: unknown) => (k === 'status' && v ? statusInfo(String(v)).label : k === 'type' && v ? typeInfo(String(v)).label : describe(v, tree));
    out.push({ key: k, before: show(va), after: show(vb) });
  }
  return out;
}

function DiffModal({ path, commit, tree, onClose, onNavigate }: {
  path: string; commit: CommitInfo; tree: Tree; onClose: () => void; onNavigate: (id: string) => void;
}) {
  const [pair, setPair] = useState<{ before: string | null; after: string | null } | null>(null);
  const [mode, setMode] = useState<'inline' | 'side' | 'rendered'>('inline');
  const backend = getState().backend!;

  useEffect(() => {
    Promise.all([commit.parent ? backend.fileAt(path, commit.parent) : Promise.resolve(null), backend.fileAt(path, commit.sha)])
      .then(([before, after]) => setPair({ before, after }));
  }, [path, commit, backend]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  const before = pair ? safeParse(pair.before, path) : null;
  const after = pair ? safeParse(pair.after, path) : null;
  const props = pair ? propChanges(before?.meta, after?.meta, tree) : [];
  const nl = (t?: string) => (t ? t.replace(/\n*$/, '\n') : '');
  const parts = pair ? diffLines(nl(before?.body), nl(after?.body)) : [];
  const url = commit.url ?? backend.commitUrl(commit.sha);

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Change">
        <header className="modal-head">
          <div>
            <strong>{commit.message.split('\n')[0]}</strong>
            <div className="muted small">{commit.authorLogin ?? commit.author} · {fmtDate(commit.date)}{url && <> · <a href={url} target="_blank" rel="noreferrer">Open on GitHub</a></>}</div>
          </div>
          <div className="seg">
            {(['inline', 'side', 'rendered'] as const).map((m) => (
              <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{m === 'side' ? 'Side by side' : m[0].toUpperCase() + m.slice(1)}</button>
            ))}
          </div>
          <button className="icon" onClick={onClose} aria-label="Close">×</button>
        </header>
        {!pair && <p className="pad muted">Loading…</p>}
        {pair && (
          <div className="modal-body">
            {!before && <p className="note">Created in this change.</p>}
            {!after && <p className="note">Deleted in this change.</p>}
            {props.length > 0 && (
              <table className="props">
                <thead><tr><th>Property</th><th>Before</th><th>After</th></tr></thead>
                <tbody>{props.map((p) => <tr key={p.key}><td>{p.key}</td><td className="del">{p.before}</td><td className="ins">{p.after}</td></tr>)}</tbody>
              </table>
            )}
            {mode === 'inline' && (
              <pre className="diff">
                {parts.map((p, i) => <span key={i} className={p.added ? 'ins' : p.removed ? 'del' : ''}>{p.value}</span>)}
              </pre>
            )}
            {mode === 'side' && <SideBySide before={nl(before?.body)} after={nl(after?.body)} />}
            {mode === 'rendered' && (
              <div className="side">
                <div><h4>Before</h4><Markdown source={before?.body ?? ''} tree={tree} onNavigate={onNavigate} /></div>
                <div><h4>After</h4><Markdown source={after?.body ?? ''} tree={tree} onNavigate={onNavigate} /></div>
              </div>
            )}
            {!props.length && parts.every((p) => !p.added && !p.removed) && <p className="muted">No visible change to this doc (order or history only).</p>}
          </div>
        )}
      </div>
    </div>
  );
}

function SideBySide({ before, after }: { before: string; after: string }) {
  const parts = diffWordsWithSpace(before, after);
  return (
    <div className="side">
      <pre className="diff">{parts.filter((p) => !p.added).map((p, i) => <span key={i} className={p.removed ? 'del' : ''}>{p.value}</span>)}</pre>
      <pre className="diff">{parts.filter((p) => !p.removed).map((p, i) => <span key={i} className={p.added ? 'ins' : ''}>{p.value}</span>)}</pre>
    </div>
  );
}
