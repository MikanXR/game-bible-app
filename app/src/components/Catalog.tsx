import { useMemo, useState } from 'react';
import { type BibleNode, type FieldDef, type Status, Tree, slugify } from '../model';
import { behaviorOf, defaultStatus, isParked, statusDefs, statusKeys, typeWith } from '../schema';
import { createNode, setStatus, updateNode } from '../store';

type Val = string | number | string[] | undefined;
const show = (v: Val) => (Array.isArray(v) ? v.join(', ') : v ?? '');
const parse = (raw: string, f: FieldDef): Val => {
  if (f.type === 'number') return raw.trim() === '' ? undefined : Number(raw);
  if (f.type === 'list') return raw.split(',').map((s) => s.trim()).filter(Boolean);
  return raw;
};

export function CatalogTable({ node, tree, onOpen, readOnly }: { node: BibleNode; tree: Tree; onOpen: (id: string) => void; readOnly?: boolean }) {
  const schema = node.meta.schema ?? [];
  const entries = tree.kids(node.meta.id, { includeCut: true }).filter((k) => behaviorOf(k.meta.type) === 'entry');
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: '', dir: 1 });
  // Phones get cards: a wide table would make the whole panel scroll sideways.
  const [view, setView] = useState<'table' | 'cards'>(() => (window.matchMedia?.('(max-width: 600px)').matches ? 'cards' : 'table'));
  const [editingSchema, setEditingSchema] = useState(false);
  const [newTitle, setNewTitle] = useState('');

  const rows = useMemo(() => {
    if (!sort.key) return entries;
    const get = (e: BibleNode) => sort.key === 'title' ? e.meta.title : sort.key === 'status' ? statusKeys().indexOf(e.meta.status) : show(e.meta.fields?.[sort.key] as Val);
    return [...entries].sort((a, b) => {
      const va = get(a), vb = get(b);
      const n = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), undefined, { numeric: true });
      return n * sort.dir;
    });
  }, [entries, sort]);

  const setField = (e: BibleNode, f: FieldDef, raw: string) => {
    const fields = { ...(e.meta.fields ?? {}) };
    const v = parse(raw, f);
    if (v === undefined || (Array.isArray(v) && !v.length) || v === '') delete fields[f.key]; else fields[f.key] = v;
    updateNode(e.meta.id, { fields });
  };

  const header = (key: string, label: string) => (
    <th onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : 1 }))} className="sortable">
      {label}{sort.key === key ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
    </th>
  );

  return (
    <section className="section">
      <div className="row">
        <h3>Entries <span className="count">{entries.length}</span></h3>
        <span className="spacer" />
        <div className="seg">
          <button className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>Table</button>
          <button className={view === 'cards' ? 'on' : ''} onClick={() => setView('cards')}>Cards</button>
        </div>
        <button className="link small edit-only" onClick={() => setEditingSchema(!editingSchema)}>{editingSchema ? 'Done' : 'Edit fields'}</button>
      </div>
      {editingSchema && <SchemaEditor node={node} />}
      {view === 'table' ? (
        <div className="scroll">
          <table className="catalog">
            <thead><tr>{header('title', 'Name')}{schema.map((f) => <th key={f.key} className="sortable" onClick={() => setSort((s) => ({ key: f.key, dir: s.key === f.key ? (s.dir === 1 ? -1 : 1) : 1 }))}>{f.label}{sort.key === f.key ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}</th>)}{header('status', 'Status')}</tr></thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.meta.id} className={isParked(e.meta.status) ? 'cut' : ''}>
                  <td><button className="link" onClick={() => onOpen(e.meta.id)}>{e.meta.title}</button></td>
                  {schema.map((f) => (
                    <td key={f.key} className={f.type === 'number' ? 'num' : ''}>
                      <Cell value={show(e.meta.fields?.[f.key] as Val)} multiline={f.type === 'longtext'} readOnly={readOnly} onCommit={(raw) => setField(e, f, raw)} />
                    </td>
                  ))}
                  <td>
                    <select className={`status-select st-${e.meta.status}`} disabled={readOnly} value={e.meta.status} onChange={(ev) => setStatus(e.meta.id, ev.target.value as Status)}>
                      {statusDefs().map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="cards">
          {rows.map((e) => (
            <button key={e.meta.id} className="card" style={{ borderTopColor: `var(--st-${e.meta.status}, var(--line-strong))` }} onClick={() => onOpen(e.meta.id)}>
              <strong>{e.meta.title}</strong>
              <dl>{schema.filter((f) => e.meta.fields?.[f.key] !== undefined).slice(0, 6).map((f) => (
                <div key={f.key}><dt>{f.label}</dt><dd>{show(e.meta.fields?.[f.key] as Val)}</dd></div>
              ))}</dl>
            </button>
          ))}
        </div>
      )}
      {!readOnly && <form className="row" onSubmit={(ev) => { ev.preventDefault(); if (newTitle.trim()) { createNode(node.meta.id, typeWith('entry'), newTitle.trim(), { status: defaultStatus(), fields: {} }); setNewTitle(''); } }}>
        <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="New entry name" />
        <button className="btn" disabled={!newTitle.trim()}>Add entry</button>
      </form>}
    </section>
  );
}

function Cell({ value, onCommit, multiline, readOnly }: { value: string | number; onCommit: (raw: string) => void; multiline?: boolean; readOnly?: boolean }) {
  const [v, setV] = useState<string | null>(null);
  const cur = v ?? String(value);
  const common = {
    value: cur,
    onFocus: () => setV(String(value)),
    onBlur: () => { if (v !== null && v !== String(value)) onCommit(v); setV(null); },
    className: 'cell-input',
    readOnly,
  };
  return multiline
    ? <textarea {...common} rows={1} onChange={(e) => setV(e.target.value)} />
    : <input {...common} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />;
}

function SchemaEditor({ node }: { node: BibleNode }) {
  const schema = node.meta.schema ?? [];
  const [label, setLabel] = useState('');
  const [type, setType] = useState<FieldDef['type']>('text');
  const set = (s: FieldDef[]) => updateNode(node.meta.id, { schema: s });
  return (
    <div className="schema">
      {schema.map((f, i) => (
        <div key={f.key} className="row">
          <input value={f.label} onChange={(e) => set(schema.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} />
          <select value={f.type ?? 'text'} onChange={(e) => set(schema.map((x, j) => j === i ? { ...x, type: e.target.value as FieldDef['type'] } : x))}>
            <option value="text">Text</option><option value="number">Number</option><option value="list">List</option><option value="longtext">Long text</option>
          </select>
          <button className="icon" title="Move up" disabled={i === 0} onClick={() => { const s = [...schema]; [s[i - 1], s[i]] = [s[i], s[i - 1]]; set(s); }}>↑</button>
          <button className="icon" title="Remove field (values stay in the files)" onClick={() => set(schema.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (label.trim()) { set([...schema, { key: slugify(label).replace(/-/g, '_'), label: label.trim(), type }]); setLabel(''); } }}>
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="New field" />
        <select value={type} onChange={(e) => setType(e.target.value as FieldDef['type'])}>
          <option value="text">Text</option><option value="number">Number</option><option value="list">List</option><option value="longtext">Long text</option>
        </select>
        <button className="btn">Add field</button>
      </form>
    </div>
  );
}

/** Field form for a single catalog entry, using its catalog's schema. */
export function EntryFields({ node, tree }: { node: BibleNode; tree: Tree }) {
  const parent = tree.get(node.meta.parent);
  const schema = parent?.meta.schema ?? [];
  if (!schema.length) return null;
  return (
    <dl className="fields">
      {schema.map((f) => (
        <div key={f.key}>
          <dt>{f.label}</dt>
          <dd><Cell value={show(node.meta.fields?.[f.key] as Val)} multiline={f.type === 'longtext'} onCommit={(raw) => {
            const fields = { ...(node.meta.fields ?? {}) };
            const v = parse(raw, f);
            if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) delete fields[f.key]; else fields[f.key] = v;
            updateNode(node.meta.id, { fields });
          }} /></dd>
        </div>
      ))}
    </dl>
  );
}
