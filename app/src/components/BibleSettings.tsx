import { useEffect, useState } from 'react';
import { type ScopeDef, Tree, slugify } from '../model';
import { getState, saveBibleSettings, scopesOf, updateNode } from '../store';
import { b64FromBytes } from '../backend/types';
import { BibleLogo, EMOJIS, type LogoKind, SYMBOLS, parseLogo, prepareLogo } from './BibleLogo';
import {
  BEHAVIORS, type Behavior, type PriorityDef, STATUS_KINDS, type StatusDef, type StatusKind, type TypeDef, defaultStatus,
  priorityDefs, statusDefs, typeDefs, typeHasPriority,
} from '../schema';

type Tab = 'general' | 'scopes' | 'priorities' | 'statuses' | 'types';
const TAB_LABEL: Record<Tab, string> = { general: 'General', scopes: 'Scopes', priorities: 'Priorities', statuses: 'Statuses', types: 'Node types' };

const uniqueKey = (label: string, taken: string[]) => {
  const base = slugify(label) || 'item';
  let key = base;
  for (let i = 2; taken.includes(key); i++) key = `${base}-${i}`;
  return key;
};

function move<T>(list: T[], i: number, d: -1 | 1): T[] {
  const s = [...list];
  [s[i], s[i + d]] = [s[i + d], s[i]];
  return s;
}

/** Name, tagline, scopes, statuses and node types for the current bible (saved to bible.yaml). */
export function BibleSettings({ tree, onClose }: { tree: Tree; onClose: () => void }) {
  const meta = getState().bibleMeta;
  const [tab, setTab] = useState<Tab>('general');
  const [name, setName] = useState(meta?.name ?? '');
  const [tagline, setTagline] = useState(meta?.tagline ?? '');
  const [scopes, setScopes] = useState<ScopeDef[]>(() => scopesOf(meta).map((s) => ({ ...s })));
  const [statuses, setStatuses] = useState<StatusDef[]>(() => {
    const list = statusDefs().map((s) => ({ ...s }));
    if (!list.some((s) => s.default)) { const d = defaultStatus(); list.forEach((s) => { if (s.key === d) s.default = true; }); }
    return list;
  });
  const [types, setTypes] = useState<TypeDef[]>(() => typeDefs().map((t) => ({ ...t })));
  const [priorities, setPriorities] = useState<PriorityDef[]>(() => priorityDefs().map((p) => ({ ...p })));
  /** Removed status/type key -> key to move its nodes to. */
  const [statusMoves, setStatusMoves] = useState<Record<string, string>>({});
  const [typeMoves, setTypeMoves] = useState<Record<string, string>>({});
  const [logo, setLogo] = useState(meta?.logo ?? 'initials');
  const [logoFile, setLogoFile] = useState<{ path: string; base64: string; preview: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  const nodes = [...tree.byId.values()];
  const count = (pred: (n: (typeof nodes)[number]) => boolean) => nodes.filter(pred).length;

  const removedScopes = scopesOf(meta).map((s) => s.key).filter((k) => !scopes.some((s) => s.key === k));
  const removedPriorities = priorityDefs().map((p) => p.key).filter((k) => !priorities.some((p) => p.key === k));
  const removedStatuses = statusDefs().map((s) => s.key).filter((k) => !statuses.some((s) => s.key === k) && count((n) => n.meta.status === k));
  const removedTypes = typeDefs().map((t) => t.key).filter((k) => !types.some((t) => t.key === k) && count((n) => n.meta.type === k));

  const save = async () => {
    if (!name.trim()) { setErr('The bible needs a name.'); setTab('general'); return; }
    if ([...scopes, ...priorities, ...statuses, ...types].some((x) => !x.label.trim())) { setErr('Every scope, priority, status and type needs a label.'); return; }
    if (!statuses.some((s) => s.kind === 'unresolved')) { setErr('Keep at least one Unsettled status.'); setTab('statuses'); return; }
    if (!statuses.some((s) => s.default)) { setErr('Choose the status new nodes start with (the ● column).'); setTab('statuses'); return; }
    if (!statuses.some((s) => s.kind === 'resolved')) { setErr('Keep at least one Settled status.'); setTab('statuses'); return; }
    if (removedStatuses.some((k) => !statusMoves[k])) { setErr('Choose where to move nodes that use a removed status.'); setTab('statuses'); return; }
    if (removedTypes.some((k) => !typeMoves[k])) { setErr('Choose where to move nodes that use a removed type.'); setTab('types'); return; }
    setBusy(true); setErr(null);
    try {
      await saveBibleSettings({
        name: name.trim(), tagline: tagline.trim(),
        scopes: scopes.map((s) => ({ key: s.key, label: s.label.trim() })),
        statuses: statuses.map((s) => ({ ...s, label: s.label.trim(), hint: s.hint?.trim() || undefined })),
        types: types.map((t) => ({ ...t, label: t.label.trim(), template: t.template || undefined })),
        priorities: priorities.map((p) => ({ ...p, label: p.label.trim() })),
        logo, logoFile: logoFile && logo === `image:${logoFile.path.replace(`bibles/${meta?.slug}/`, '')}` ? logoFile : undefined,
      });
      // Moving nodes off removed scopes, statuses and types is an ordinary edit, saved with the next Save.
      for (const n of nodes) {
        const patch: Record<string, unknown> = {};
        if (n.meta.scope && removedScopes.includes(n.meta.scope)) patch.scope = undefined;
        if (n.meta.priority && removedPriorities.includes(n.meta.priority)) patch.priority = undefined;
        if (statusMoves[n.meta.status] && removedStatuses.includes(n.meta.status)) patch.status = statusMoves[n.meta.status];
        if (typeMoves[n.meta.type] && removedTypes.includes(n.meta.type)) patch.type = typeMoves[n.meta.type];
        if (Object.keys(patch).length) updateNode(n.meta.id, patch);
      }
      onClose();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal settings" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Bible settings">
        <header className="modal-head">
          <strong>Bible settings</strong>
          <div className="seg settings-tabs">
            {(Object.keys(TAB_LABEL) as Tab[]).map((t) => (
              <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{TAB_LABEL[t]}</button>
            ))}
          </div>
          <button className="icon" onClick={onClose} aria-label="Close">×</button>
        </header>
        <div className="modal-body">
          {tab === 'general' && (
            <>
              <label className="block">Name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
              <label className="block">Tagline<input value={tagline} onChange={(e) => setTagline(e.target.value)} placeholder="One-line pitch" /></label>
              <LogoPicker name={name || meta?.name || ''} slug={meta?.slug ?? ''} logo={logo} preview={logoFile?.preview ?? null}
                onChange={setLogo} onUpload={setLogoFile} onError={setErr} />
            </>
          )}

          {tab === 'scopes' && (
            <>
              <p className="muted small">Milestones a node can be tagged for, in order. Renaming keeps every node's tag; removing clears it from those nodes.</p>
              <ul className="plain def-list">
                {scopes.map((s, i) => (
                  <li key={s.key} className="row">
                    <input value={s.label} onChange={(e) => setScopes(scopes.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} aria-label="Scope label" />
                    <Uses n={count((n) => n.meta.scope === s.key)} />
                    <Order i={i} len={scopes.length} onMove={(d) => setScopes(move(scopes, i, d))} onRemove={() => setScopes(scopes.filter((_, j) => j !== i))} />
                  </li>
                ))}
              </ul>
              <AddRow placeholder="New scope, e.g. Demo" onAdd={(label) => setScopes([...scopes, { key: uniqueKey(label, scopes.map((x) => x.key)), label }])} />
            </>
          )}

          {tab === 'priorities' && (
            <>
              <p className="muted small">Priority levels, highest first. Docs, catalogs and catalog entries have a priority; choose which other types do on the Node types tab. Renaming keeps every node's priority; removing clears it from those nodes.</p>
              <ul className="plain def-list">
                {priorities.map((p, i) => (
                  <li key={p.key} className="row">
                    <input type="color" className="swatch" value={p.color} onChange={(e) => setPriorities(priorities.map((x, j) => (j === i ? { ...x, color: e.target.value } : x)))} aria-label="Colour" />
                    <input value={p.label} onChange={(e) => setPriorities(priorities.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} aria-label="Priority label" />
                    <Uses n={count((n) => n.meta.priority === p.key)} />
                    <Order i={i} len={priorities.length} onMove={(d) => setPriorities(move(priorities, i, d))} onRemove={() => setPriorities(priorities.filter((_, j) => j !== i))} />
                  </li>
                ))}
              </ul>
              <AddRow placeholder="New priority, e.g. Critical" onAdd={(label) => setPriorities([...priorities, { key: uniqueKey(label, priorities.map((x) => x.key)), label, color: '#8a7fd6' }])} />
            </>
          )}

          {tab === 'statuses' && (
            <>
              <p className="muted small">The kind decides how a status behaves. <strong>Settled</strong> counts toward "% settled" and the decision log. <strong>Unsettled</strong> shows on the Open page, most urgent first. <strong>Parked</strong> is hidden from the map by default. ● marks the status new nodes start with.</p>
              <ul className="plain def-list">
                {statuses.map((s, i) => (
                  <li key={s.key} className="row">
                    <input type="radio" name="default-status" className="default-radio" title="New nodes start with this status"
                      checked={s.key === (statuses.find((x) => x.default)?.key ?? '')}
                      onChange={() => setStatuses(statuses.map((x, j) => ({ ...x, default: j === i || undefined })))} />
                    <input type="color" className="swatch" value={s.color} onChange={(e) => setStatuses(statuses.map((x, j) => (j === i ? { ...x, color: e.target.value } : x)))} aria-label="Colour" />
                    <input value={s.label} onChange={(e) => setStatuses(statuses.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} aria-label="Status label" />
                    <select value={s.kind} onChange={(e) => setStatuses(statuses.map((x, j) => (j === i ? { ...x, kind: e.target.value as StatusKind } : x)))} aria-label="Kind">
                      {STATUS_KINDS.map((k) => <option key={k.key} value={k.key} title={k.hint}>{k.label}</option>)}
                    </select>
                    <input className="hint-input" value={s.hint ?? ''} placeholder="Hint (optional)" onChange={(e) => setStatuses(statuses.map((x, j) => (j === i ? { ...x, hint: e.target.value } : x)))} />
                    <Uses n={count((n) => n.meta.status === s.key)} />
                    <Order i={i} len={statuses.length} onMove={(d) => setStatuses(move(statuses, i, d))} onRemove={() => setStatuses(statuses.filter((_, j) => j !== i))} />
                  </li>
                ))}
              </ul>
              <AddRow placeholder="New status, e.g. Prototyping" onAdd={(label) => setStatuses([...statuses, { key: uniqueKey(label, statuses.map((x) => x.key)), label, color: '#8a7fd6', kind: 'unresolved' }])} />
              <Reassign title="status" removed={removedStatuses} options={statuses} moves={statusMoves} setMoves={setStatusMoves}
                count={(k) => count((n) => n.meta.status === k)} />
            </>
          )}

          {tab === 'types' && (
            <>
              <p className="muted small">The behaviour decides what a type does: glossary terms are auto-linked, catalogs show their entries as a table, branches group nodes, and so on. Each type can have its own starting template.</p>
              <ul className="plain def-list">
                {types.map((t, i) => (
                  <TypeRow key={t.key} t={t} uses={count((n) => n.meta.type === t.key)} i={i} len={types.length}
                    onChange={(nt) => setTypes(types.map((x, j) => (j === i ? nt : x)))}
                    onMove={(d) => setTypes(move(types, i, d))} onRemove={() => setTypes(types.filter((_, j) => j !== i))} />
                ))}
              </ul>
              <AddRow placeholder="New type, e.g. Level, Enemy, Quest" onAdd={(label) => setTypes([...types, { key: uniqueKey(label, types.map((x) => x.key)), label, behavior: 'plain' }])} />
              <Reassign title="type" removed={removedTypes} options={types} moves={typeMoves} setMoves={setTypeMoves}
                count={(k) => count((n) => n.meta.type === k)} />
            </>
          )}

          {err && <p className="error small">{err}</p>}
          <div className="row" style={{ marginTop: 14 }}>
            <span className="muted small">Settings save right away as their own commit.</span>
            <span className="spacer" />
            <button className="btn ghost" onClick={onClose}>Cancel</button>
            <button className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save settings'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Uses({ n }: { n: number }) {
  return <span className="muted small nowrap uses">{n} node{n === 1 ? '' : 's'}</span>;
}

function Order({ i, len, onMove, onRemove }: { i: number; len: number; onMove: (d: -1 | 1) => void; onRemove: () => void }) {
  return (
    <>
      <button className="icon tiny" title="Move up" disabled={i === 0} onClick={() => onMove(-1)}>↑</button>
      <button className="icon tiny" title="Move down" disabled={i === len - 1} onClick={() => onMove(1)}>↓</button>
      <button className="icon tiny" title="Remove" onClick={onRemove}>×</button>
    </>
  );
}

function AddRow({ placeholder, onAdd }: { placeholder: string; onAdd: (label: string) => void }) {
  const [v, setV] = useState('');
  return (
    <form className="row" onSubmit={(e) => { e.preventDefault(); if (v.trim()) { onAdd(v.trim()); setV(''); } }}>
      <input value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} />
      <button className="btn small" disabled={!v.trim()}>Add</button>
    </form>
  );
}

function TypeRow({ t, uses, i, len, onChange, onMove, onRemove }: {
  t: TypeDef; uses: number; i: number; len: number; onChange: (t: TypeDef) => void; onMove: (d: -1 | 1) => void; onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <div className="row">
        <input value={t.label} onChange={(e) => onChange({ ...t, label: e.target.value })} aria-label="Type label" />
        <select value={t.behavior} onChange={(e) => onChange({ ...t, behavior: e.target.value as Behavior })} aria-label="Behaviour">
          {BEHAVIORS.map((b) => <option key={b.key} value={b.key} title={b.hint}>{b.label}</option>)}
        </select>
        <label className="check small nowrap" title="Nodes of this type have a priority">
          <input type="checkbox" checked={typeHasPriority(t)} onChange={(e) => onChange({ ...t, priority: e.target.checked })} /> Priority
        </label>
        <button className="link small nowrap" onClick={() => setOpen(!open)}>{open ? 'Hide template' : t.template ? 'Template' : 'Add template'}</button>
        <Uses n={uses} />
        <Order i={i} len={len} onMove={onMove} onRemove={onRemove} />
      </div>
      {open && (
        <textarea className="template-input" rows={8} value={t.template ?? ''} placeholder="Markdown that new nodes of this type start with"
          onChange={(e) => onChange({ ...t, template: e.target.value })} />
      )}
    </li>
  );
}

function Reassign<T extends { key: string; label: string }>({ title, removed, options, moves, setMoves, count }: {
  title: string; removed: string[]; options: T[]; moves: Record<string, string>;
  setMoves: (m: Record<string, string>) => void; count: (key: string) => number;
}) {
  if (!removed.length) return null;
  return (
    <div className="reassign">
      <p className="note small">Nodes still use these removed {title}s. Choose what they become (an unsaved change you can review, then Save):</p>
      {removed.map((k) => (
        <div key={k} className="row small">
          <span><strong>{k}</strong> ({count(k)})</span>
          <span>→</span>
          <select value={moves[k] ?? ''} onChange={(e) => setMoves({ ...moves, [k]: e.target.value })}>
            <option value="">Choose…</option>
            {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
          </select>
        </div>
      ))}
    </div>
  );
}

/** Choose the bible's logo: its initials, a symbol, an emoji, or an uploaded image. */
function LogoPicker({ name, slug, logo, preview, onChange, onUpload, onError }: {
  name: string; slug: string; logo: string; preview: string | null;
  onChange: (logo: string) => void;
  onUpload: (f: { path: string; base64: string; preview: string }) => void;
  onError: (msg: string) => void;
}) {
  const cur = parseLogo(logo);
  const [kind, setKind] = useState<LogoKind>(cur.kind);
  const [custom, setCustom] = useState('');
  const KINDS: [LogoKind, string][] = [['initials', 'Initials'], ['symbol', 'Symbol'], ['emoji', 'Emoji'], ['image', 'Image']];

  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp|gif|svg\+xml)$/.test(file.type)) { onError('Use a PNG, JPEG, WebP, GIF or SVG image.'); return; }
    if (file.size > 5 * 1024 * 1024) { onError('That image is over 5 MB; try a smaller one.'); return; }
    try {
      const { blob, ext } = await prepareLogo(file);
      const rel = `assets/_bible/logo-${Date.now().toString(36)}.${ext}`;
      const base64 = b64FromBytes(new Uint8Array(await blob.arrayBuffer()));
      onUpload({ path: `bibles/${slug}/${rel}`, base64, preview: URL.createObjectURL(blob) });
      onChange(`image:${rel}`);
    } catch (e) { onError(`Couldn't read that image: ${(e as Error).message}`); }
  };

  return (
    <div className="logo-picker">
      <span className="label">Logo</span>
      <div className="row logo-row">
        <BibleLogo name={name} slug={slug} logo={logo} size={56} preview={cur.kind === 'image' ? preview : null} />
        <div className="seg" role="group" aria-label="Logo style">
          {KINDS.map(([k, label]) => (
            <button key={k} type="button" className={kind === k ? 'on' : ''} onClick={() => { setKind(k); if (k === 'initials') onChange('initials'); }}>{label}</button>
          ))}
        </div>
      </div>
      {kind === 'initials' && <p className="muted small">The first letters of the bible's name, on the accent colour.</p>}
      {kind === 'symbol' && (
        <div className="logo-grid">
          {Object.entries(SYMBOLS).map(([k, el]) => (
            <button key={k} type="button" className={logo === `symbol:${k}` ? 'on' : ''} title={k} aria-label={k} onClick={() => onChange(`symbol:${k}`)}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{el}</svg>
            </button>
          ))}
        </div>
      )}
      {kind === 'emoji' && (
        <>
          <div className="logo-grid emoji">
            {EMOJIS.map((e) => <button key={e} type="button" className={logo === `emoji:${e}` ? 'on' : ''} onClick={() => onChange(`emoji:${e}`)}>{e}</button>)}
          </div>
          <label className="block small">Or paste any emoji
            <input value={custom} maxLength={16} placeholder="e.g. 🦉" onChange={(e) => {
              setCustom(e.target.value);
              const seg = typeof Intl !== 'undefined' && 'Segmenter' in Intl
                ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(e.target.value.trim())][0]?.segment
                : [...e.target.value.trim()][0];
              if (seg) onChange(`emoji:${seg}`);
            }} />
          </label>
        </>
      )}
      {kind === 'image' && (
        <div className="row">
          <label className="btn small">
            {cur.kind === 'image' ? 'Replace image…' : 'Upload image…'}
            <input type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          <span className="muted small">Square works best. Resized to 256px; saved with the settings.</span>
        </div>
      )}
    </div>
  );
}
