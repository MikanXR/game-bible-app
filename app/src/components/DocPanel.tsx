import { useEffect, useMemo, useState } from 'react';
import {
  LINK_LABEL, LINK_RELS, type LinkRel, type NodeType,
  type Status, Tree, boardItemsOf,
} from '../model';
import {
  clearReview, createNode, useScopes, deleteNode, discardDraft, getState, moveNode, setStatus, updateNode, useStore,
  showError,
} from '../store';
import { behaviorOf, defaultStatus, hasPriority, isParked, priorityDefs, statusDefs, statusInfo, typeDefs, typeInfo } from '../schema';
import { Markdown, type TermIndex } from './Markdown';
import { Editor } from './Editor';
import { NodePicker } from './NodePicker';
import { History } from './History';
import { Comments } from './Comments';
import { CatalogTable, EntryFields } from './Catalog';
import { BoardCanvas } from './BoardCanvas';
import { PanelResizer } from './PanelResizer';
import { LoadingInline } from './Loading';
import { Presenter } from './Presenter';

export function DocPanel({ id, tree, terms, onNavigate, onClose, onZoom }: {
  id: string; tree: Tree; terms: TermIndex; onNavigate: (id: string) => void; onClose: () => void; onZoom: (id: string) => void;
}) {
  const node = tree.get(id);
  const hasDraft = useStore((s) => s.drafts.has(id));
  const isNew = useStore((s) => !s.base.has(id));
  const ro = useStore((s) => !!s.user?.readOnly);
  const loading = useStore((s) => s.loading);
  const scopes = useScopes();
  const [editing, setEditing] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const [statusNote, setStatusNote] = useState<{ status: Status; note: string } | null>(null);
  const [adding, setAdding] = useState<NodeType | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [moving, setMoving] = useState(false);
  const [linkRel, setLinkRel] = useState<LinkRel | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => { setEditing(!ro && isNew && !!node && !node.body.trim()); setStatusNote(null); setMoving(false); setLinkRel(null); setConfirmDelete(false); setAdding(null); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const pillars = useMemo(() => [...tree.byId.values()].filter((n) => behaviorOf(n.meta.type) === 'pillar' && !isParked(n.meta.status)), [tree]);

  if (!node) {
    return (
      <aside className="panel">
        <header className="panel-head"><span className="spacer" /><button className="icon" onClick={onClose} aria-label="Close">×</button></header>
        {loading
          ? <LoadingInline label="Loading…" />
          : <p className="pad muted">There's no node with this link. It may have been deleted, or the link is out of date.</p>}
      </aside>
    );
  }
  const m = node.meta;
  const b = behaviorOf(m.type);
  // Old boards kept their media as lines of text; the canvas shows those, so the notes leave them out.
  const bodyShown = b === 'board' ? boardItemsOf(node).body : node.body;
  const kids = tree.kids(id, { includeCut: true });
  const ancestors = tree.ancestors(id);
  const backlinks = tree.backlinks(id);
  const desc = tree.descendants(id).length;

  const commitStatus = () => {
    if (!statusNote) return;
    setStatus(id, statusNote.status, statusNote.note.trim() || undefined);
    setStatusNote(null);
  };

  return (
    <aside className="panel" aria-label={`Doc: ${m.title}`}>
      <PanelResizer />
      <header className="panel-head">
        <nav className="crumbs">
          {ancestors.map((a) => <button key={a.meta.id} className="link" onClick={() => onNavigate(a.meta.id)}>{a.meta.title}</button>)}
        </nav>
        <span className="spacer" />
        {kids.length > 0 && <button className="btn ghost small" onClick={() => onZoom(id)} title="Show this node's children on the map">Zoom map here</button>}
        {b !== 'board' && (
          <button className="btn ghost small present-btn" onClick={() => setPresenting(true)} title="Present this doc full screen">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="8.5" rx="1" /><path d="M8 11v2.5M5.5 14h5" /></svg>
            Present
          </button>
        )}
        <button className="icon" onClick={onClose} aria-label="Close doc">×</button>
      </header>
      {presenting && <Presenter node={node} tree={tree} terms={terms} onClose={() => setPresenting(false)} />}

      <div className={`panel-body ${ro ? 'ro' : ''}`}>
        <fieldset className="bare" disabled={ro}>
        <input className="title-input" value={m.title} onChange={(e) => updateNode(id, { title: e.target.value })} aria-label="Title" />

        <div className="meta-row">
          <label>Status
            <select className={`status-select st-${m.status}`} value={statusNote?.status ?? m.status}
              onChange={(e) => setStatusNote({ status: e.target.value as Status, note: '' })}>
              {statusDefs().map((s) => <option key={s.key} value={s.key} title={s.hint}>{s.label}</option>)}
              {!statusDefs().some((s) => s.key === m.status) && <option value={m.status}>{m.status} (removed)</option>}
            </select>
          </label>
          <label>Type
            <select value={m.type} onChange={(e) => updateNode(id, { type: e.target.value as NodeType })}>
              {typeDefs().map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
              {!typeDefs().some((t) => t.key === m.type) && <option value={m.type}>{m.type} (removed)</option>}
            </select>
          </label>
          <label>Scope
            <select value={m.scope ?? ''} onChange={(e) => updateNode(id, { scope: (e.target.value || undefined) as typeof m.scope })}>
              <option value="">—</option>
              {scopes.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              {m.scope && !scopes.some((s) => s.key === m.scope) && <option value={m.scope}>{m.scope} (removed)</option>}
            </select>
          </label>
          {hasPriority(m.type) && (
            <label>Priority
              <select className={m.priority ? `prio-select pr-${m.priority}` : 'prio-select'} value={m.priority ?? ''}
                onChange={(e) => updateNode(id, { priority: e.target.value || undefined })}>
                <option value="">—</option>
                {priorityDefs().map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
                {m.priority && !priorityDefs().some((p) => p.key === m.priority) && <option value={m.priority}>{m.priority} (removed)</option>}
              </select>
            </label>
          )}
        </div>

        {statusNote && (
          <div className="status-note">
            <span className="small">Change to <strong>{statusInfo(statusNote.status).label}</strong>. Why? (optional, goes in the decision log)</span>
            <div className="row">
              <input autoFocus value={statusNote.note} onChange={(e) => setStatusNote({ ...statusNote, note: e.target.value })}
                onKeyDown={(e) => { if (e.key === 'Enter') commitStatus(); if (e.key === 'Escape') setStatusNote(null); }} placeholder="e.g. Playtest 4 showed…" />
              <button className="btn" onClick={commitStatus}>Apply</button>
              <button className="btn ghost" onClick={() => setStatusNote(null)}>Cancel</button>
            </div>
          </div>
        )}

        {isParked(m.status) && (
          <label className="block">Why it was cut
            <input value={m.cutReason ?? ''} onChange={(e) => updateNode(id, { cutReason: e.target.value })} placeholder="So nobody re-proposes it without knowing" />
          </label>
        )}

        {pillars.length > 0 && b !== 'pillar' && (
          <div className="chips" aria-label="Pillars served">
            <span className="small muted">Serves</span>
            {pillars.map((p) => {
              const on = m.pillars?.includes(p.meta.id);
              return (
                <button key={p.meta.id} className={`chip ${on ? 'on' : ''}`} title={p.body.split('\n')[0]}
                  onClick={() => updateNode(id, { pillars: on ? (m.pillars ?? []).filter((x) => x !== p.meta.id) : [...(m.pillars ?? []), p.meta.id] })}>
                  {p.meta.title}
                </button>
              );
            })}
          </div>
        )}

        {(m.needsReview?.length ?? 0) > 0 && (
          <div className="review-banner">
            <strong>Needs review.</strong>
            <ul>
              {m.needsReview!.map((f) => (
                <li key={f.from}>
                  <button className="link" onClick={() => onNavigate(f.from)}>{tree.get(f.from)?.meta.title ?? f.from}</button> changed ({f.reason ?? 'edited'}, {f.at}, {f.by}).
                  {' '}<button className="link small edit-only" onClick={() => clearReview(id, f.from)}>Reviewed</button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {hasDraft && (
          <p className="unsaved small">Unsaved changes. <button className="link small" onClick={() => discardDraft(id)}>Discard</button></p>
        )}

        {b === 'term' && (
          <div className="meta-row">
            <label className="grow">Also matches
              <input value={(m.aliases ?? []).join(', ')} onChange={(e) => updateNode(id, { aliases: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} placeholder="plural, other spellings" />
            </label>
            <label className="grow">Flag as drift
              <input value={(m.avoid ?? []).join(', ')} onChange={(e) => updateNode(id, { avoid: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} placeholder="words to replace with this term" />
            </label>
          </div>
        )}
        {b === 'evidence' && (
          <div className="meta-row">
            <label>Date<input type="date" value={m.date ?? ''} onChange={(e) => updateNode(id, { date: e.target.value })} /></label>
            <label className="grow">Session<input value={m.session ?? ''} onChange={(e) => updateNode(id, { session: e.target.value })} placeholder="Who, build, where" /></label>
          </div>
        )}
        {b === 'entry' && <EntryFields node={node} tree={tree} />}
        </fieldset>

        <div className="row tabs-row edit-only">
          <div className="seg">
            <button className={!editing ? 'on' : ''} onClick={() => setEditing(false)}>Read</button>
            <button className={editing ? 'on' : ''} onClick={() => setEditing(true)}>Edit</button>
          </div>
        </div>
        {editing
          ? <Editor nodeId={id} value={node.body} tree={tree} onChange={(v) => updateNode(id, {}, v)} />
          : bodyShown.trim()
            ? <Markdown source={bodyShown} tree={tree} terms={terms} selfId={id} onNavigate={onNavigate} />
            : b === 'board'
              ? <p className="muted small edit-only">No notes. <button className="link" onClick={() => setEditing(true)}>Add notes</button></p>
              : <p className="muted empty-doc">No doc yet. <button className="link" onClick={() => setEditing(true)}>Start writing</button></p>}

        {b === 'board' && <BoardCanvas key={id} node={node} tree={tree} readOnly={ro} onNavigate={onNavigate} />}
        {b === 'catalog' && <CatalogTable node={node} tree={tree} onOpen={onNavigate} readOnly={ro} />}

        <section className={`section ${ro && !kids.length ? 'edit-only' : ''}`}>
          <div className="row"><h3>Contains</h3><span className="muted small">{desc ? `${desc} below` : ''}</span></div>
          {kids.filter((k) => b !== 'catalog' || behaviorOf(k.meta.type) !== 'entry').length > 0 && (
            <ul className="kid-list">
              {kids.filter((k) => b !== 'catalog' || behaviorOf(k.meta.type) !== 'entry').map((k) => (
                <li key={k.meta.id} className={isParked(k.meta.status) ? 'cut' : ''}>
                  <i className={`dot st-${k.meta.status}`} title={statusInfo(k.meta.status).label} />
                  <button className="link" onClick={() => onNavigate(k.meta.id)}>{k.meta.title}</button>
                  <span className="muted small"> · {typeInfo(k.meta.type).label}</span>
                  {(k.meta.needsReview?.length ?? 0) > 0 && <span className="pill review small">review</span>}
                </li>
              ))}
            </ul>
          )}
          {ro ? null : adding ? (
            <form className="row" onSubmit={(e) => { e.preventDefault(); if (!newTitle.trim()) return; const nid = createNode(id, adding, newTitle.trim()); setAdding(null); setNewTitle(''); onNavigate(nid); }}>
              <select value={adding} onChange={(e) => setAdding(e.target.value as NodeType)}>
                {typeDefs().map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
              </select>
              <input autoFocus value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Title" />
              <button className="btn">Add</button>
              <button type="button" className="btn ghost" onClick={() => setAdding(null)}>Cancel</button>
            </form>
          ) : (
            <button className="btn ghost small" onClick={() => setAdding(typeDefs().find((t) => t.behavior === 'plain')?.key ?? typeDefs()[0].key)}>+ Add child node</button>
          )}
        </section>

        <section className="section">
          <h3>Links</h3>
          {LINK_RELS.map((rel) => {
            const outs = (m.links ?? []).filter((l) => l.rel === rel);
            const ins = backlinks.filter((b) => b.rel === rel && !(rel === 'related' && outs.some((o) => o.to === b.from.meta.id)));
            if (!outs.length && !ins.length) return null;
            return (
              <div key={rel} className="links">
                {outs.length > 0 && <div><span className="muted small">{LINK_LABEL[rel].out}</span>
                  {outs.map((l) => (
                    <span key={l.to} className="link-chip">
                      <i className={`dot st-${tree.get(l.to)?.meta.status ?? defaultStatus()}`} />
                      <button className="link" onClick={() => onNavigate(l.to)}>{tree.get(l.to)?.meta.title ?? `missing (${l.to})`}</button>
                      <button className="icon tiny edit-only" title="Remove link" onClick={() => updateNode(id, { links: (m.links ?? []).filter((x) => !(x.rel === l.rel && x.to === l.to)) })}>×</button>
                    </span>
                  ))}</div>}
                {ins.length > 0 && <div><span className="muted small">{LINK_LABEL[rel].in}</span>
                  {ins.map((b) => (
                    <span key={b.from.meta.id} className="link-chip">
                      <i className={`dot st-${b.from.meta.status}`} />
                      <button className="link" onClick={() => onNavigate(b.from.meta.id)}>{b.from.meta.title}</button>
                    </span>
                  ))}</div>}
              </div>
            );
          })}
          {ro ? null : linkRel ? (
            <div className="row">
              <select value={linkRel} onChange={(e) => setLinkRel(e.target.value as LinkRel)}>
                {LINK_RELS.map((r) => <option key={r} value={r}>{LINK_LABEL[r].out}</option>)}
              </select>
              <NodePicker tree={tree} autoFocus exclude={(x) => x === id || !!m.links?.some((l) => l.to === x && l.rel === linkRel)}
                onPick={(to) => { if (to) updateNode(id, { links: [...(m.links ?? []), { rel: linkRel, to }] }); setLinkRel(null); }} />
              <button className="btn ghost" onClick={() => setLinkRel(null)}>Cancel</button>
            </div>
          ) : (
            <button className="btn ghost small" onClick={() => setLinkRel(b === 'evidence' ? 'supports' : 'depends')}>+ Add link</button>
          )}
          <p className="muted small edit-only">When a node's status changes, nodes that depend on it, or that it affects, are flagged for review.</p>
        </section>

        {m.statusLog && m.statusLog.length > 0 && (
          <section className="section">
            <h3>Status log</h3>
            <ul className="status-log">
              {[...m.statusLog].reverse().map((e, i) => (
                <li key={i}><span className={`pill st-${e.status}`}>{statusInfo(e.status).label}</span> <span className="muted small">{e.at} · {e.by}</span>{e.note && <> — {e.note}</>}</li>
              ))}
            </ul>
          </section>
        )}

        <Comments nodeId={id} />

        {!isNew && <History path={node.path} tree={tree} onNavigate={onNavigate} />}

        <section className="section danger-zone edit-only">
          {moving ? (
            <div className="row">
              <span className="small">Move under</span>
              <NodePicker tree={tree} autoFocus allowRoot="Top level" exclude={(x) => x === id || tree.isAncestor(id, x)}
                onPick={(p) => { try { moveNode(id, p); } catch (e) { showError((e as Error).message); } setMoving(false); }} />
              <button className="btn ghost" onClick={() => setMoving(false)}>Cancel</button>
            </div>
          ) : (
            <div className="row">
              <button className="btn ghost small" onClick={() => setMoving(true)}>Move…</button>
              {m.parent && <OrderButtons id={id} tree={tree} />}
              <span className="spacer" />
              {confirmDelete ? (
                <>
                  <span className="small">Delete {desc ? `this and ${desc} below it` : 'this node'}? Prefer status Cut to keep the reason.</span>
                  <button className="btn danger small" onClick={() => { deleteNode(id); onClose(); }}>Delete</button>
                  <button className="btn ghost small" onClick={() => setConfirmDelete(false)}>Cancel</button>
                </>
              ) : <button className="btn ghost small" onClick={() => setConfirmDelete(true)}>Delete…</button>}
            </div>
          )}
          <p className="muted small mono">{node.path.replace(`bibles/${getState().bibleSlug}/`, '')}</p>
        </section>
      </div>
    </aside>
  );
}


function OrderButtons({ id, tree }: { id: string; tree: Tree }) {
  const node = tree.get(id)!;
  const sibs = tree.kids(node.meta.parent, { includeCut: true });
  const i = sibs.findIndex((s) => s.meta.id === id);
  return (
    <>
      <button className="btn ghost small" disabled={i <= 0} onClick={() => moveNode(id, node.meta.parent, i - 1)}>Earlier</button>
      <button className="btn ghost small" disabled={i >= sibs.length - 1} onClick={() => moveNode(id, node.meta.parent, i + 1)}>Later</button>
    </>
  );
}
