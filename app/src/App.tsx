import { DemoBackend } from './backend/demo';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { NodeType, Status } from './model';
import { behaviorOf, parkedLabel, priorityDefs, statusDefs, statusInfo, statusKeys, typeDefs } from './schema';
import { checkRemote, createBible, createNode, useScopes, dismissError, lastSeen, loadBible, reloadBible, useStore, useTree } from './store';
import { MapView, defaultFilter, statusShown, type MapFilter } from './components/MapView';
import { DocPanel } from './components/DocPanel';
import { SaveBar } from './components/SaveBar';
import { NodePicker } from './components/NodePicker';
import { buildTermIndex } from './components/Markdown';
import { Outline } from './components/Outline';
import { BibleSettings } from './components/BibleSettings';
import { ChangesView, CutView, DecisionLog, GlossaryView, OpenList, PlaytestsView } from './components/Views';
import { PillarsView } from './components/PillarsView';
import { ViewIcon } from './components/Icons';
import { Loading } from './components/Loading';
import { BibleLogo } from './components/BibleLogo';

const VIEWS = [
  ['map', 'Map'], ['outline', 'Outline'], ['open', 'Open'], ['pillars', 'Pillars'], ['glossary', 'Glossary'], ['decisions', 'Decisions'],
  ['playtests', 'Playtests'], ['changes', 'Changes'], ['cut', 'Parked'],
] as const;
type View = (typeof VIEWS)[number][0];

interface Route { bible: string | null; view: View; focus: string | null; doc: string | null }

function parseHash(): Route {
  const h = location.hash.replace(/^#\/?/, '');
  const [pathPart, query = ''] = h.split('?');
  const parts = pathPart.split('/').filter(Boolean);
  const q = new URLSearchParams(query);
  if (parts[0] !== 'b' || !parts[1]) return { bible: null, view: 'map', focus: null, doc: null };
  const view = (VIEWS.find((v) => v[0] === parts[2])?.[0] ?? 'map') as View;
  return { bible: parts[1], view, focus: q.get('focus'), doc: q.get('doc') };
}

function toHash(r: Route): string {
  if (!r.bible) return '#/';
  const q = new URLSearchParams();
  if (r.focus) q.set('focus', r.focus);
  if (r.doc) q.set('doc', r.doc);
  const qs = q.toString();
  return `#/b/${r.bible}/${r.view}${qs ? '?' + qs : ''}`;
}

function useRoute(): [Route, (patch: Partial<Route>) => void] {
  const [route, setRoute] = useState(parseHash);
  useEffect(() => {
    const on = () => setRoute(parseHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const nav = useCallback((patch: Partial<Route>) => {
    const next = { ...parseHash(), ...patch };
    location.hash = toHash(next);
  }, []);
  return [route, nav];
}

export function App() {
  const [route, nav] = useRoute();
  const s = useStore((x) => ({ loading: x.loading, error: x.error, user: x.user, needsLogin: x.needsLogin, bibles: x.bibles, slug: x.bibleSlug, backend: x.backend, version: x.version }));

  useEffect(() => {
    if (route.bible && s.user && route.bible !== s.slug) void loadBible(route.bible);
  }, [route.bible, s.user, s.slug]);

  if (s.needsLogin) {
    const url = s.backend?.loginUrl();
    return (
      <div className="splash">
        <h1>Design Bible</h1>
        <p className="muted">Sign in with GitHub to read and edit. Your account needs access to the repository.</p>
        {url && <a className="btn primary" href={url}>Sign in with GitHub</a>}
      </div>
    );
  }
  if (!s.user) return s.error
    ? <div className="splash"><p className="error">{s.error}</p><button className="btn" onClick={() => location.reload()}>Try again</button></div>
    : <Loading title="Opening the design bible…" detail={s.backend?.kind === 'github' ? 'Checking your sign-in' : undefined} />;
  if (!route.bible) return <BibleList onOpen={(b) => nav({ bible: b, view: 'map', focus: null, doc: null })} />;
  return <BibleScreen route={route} nav={nav} />;
}

/** Shown in the demo build: what this is, and a way to start over. */
function DemoBar() {
  const [sure, setSure] = useState(false);
  return (
    <div className="info-bar demo-bar">
      <span><b>Demo</b> with an invented game. Edit, save and comment freely: everything stays in this browser.</span>
      <button className="btn small" onBlur={() => setSure(false)}
        onClick={() => { if (sure) { DemoBackend.reset(); location.hash = ''; location.reload(); } else setSure(true); }}>
        {sure ? 'Click again to erase your changes' : 'Start over'}
      </button>
      <a className="small" href="https://github.com/aaronhedquist/game-bible-app" target="_blank" rel="noopener">Get the app</a>
    </div>
  );
}

function BibleList({ onOpen }: { onOpen: (slug: string) => void }) {
  const bibles = useStore((s) => s.bibles);
  const user = useStore((s) => s.user);
  const ro = !!user?.readOnly;
  const [name, setName] = useState('');
  const [tagline, setTagline] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="home">
      <header className="home-head">
        <h1>Design bibles</h1>
        <span className="muted small">{ro ? `Reading as ${user?.name}` : `Signed in as ${user?.name}`}</span>
      </header>
      <div className="bible-grid">
        {bibles.map((b) => (
          <button key={b.slug} className="bible-card" onClick={() => onOpen(b.slug)}>
            <BibleLogo name={b.name} slug={b.slug} logo={b.logo} size={48} />
            <span className="bible-name">{b.name}</span>
            {b.tagline && <span className="muted">{b.tagline}</span>}
          </button>
        ))}
        {!ro && <form className="bible-card new" onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          setBusy(true); setErr(null);
          try { const slug = await createBible(name.trim(), tagline.trim()); onOpen(slug); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
        }}>
          <span className="bible-name">New bible</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Game name" />
          <input value={tagline} onChange={(e) => setTagline(e.target.value)} placeholder="One-line pitch (optional)" />
          <button className="btn" disabled={busy || !name.trim()}>{busy ? 'Creating…' : 'Create with standard branches'}</button>
          {err && <span className="error small">{err}</span>}
        </form>}
      </div>
    </div>
  );
}

function BibleScreen({ route, nav }: { route: Route; nav: (p: Partial<Route>) => void }) {
  const tree = useTree();
  const ro = useStore((x) => !!x.user?.readOnly);
  const st = useStore((x) => ({ loading: x.loading, error: x.error, meta: x.bibleMeta, user: x.user, head: x.head, backend: x.backend, slug: x.bibleSlug, loaded: x.loadedSlug, remote: x.remoteHead, bibles: x.bibles }));

  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') void checkRemote(); }, 45000);
    const onVis = () => { if (document.visibilityState === 'visible') void checkRemote(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis); };
  }, []);
  const [filter, setFilter] = useState<MapFilter>(defaultFilter);
  const [showFilters, setShowFilters] = useState(false);
  const [unseen, setUnseen] = useState(0);
  const [settings, setSettings] = useState(false);
  const scopes = useScopes();
  const terms = useMemo(() => buildTermIndex(tree), [tree]);
  const pillars = [...tree.byId.values()].filter((n) => behaviorOf(n.meta.type) === 'pillar');

  useEffect(() => {
    const base = lastSeen();
    if (!base || !st.head || base === st.head || !st.backend) { setUnseen(0); return; }
    st.backend.compare(base).then((r) => setUnseen(r.commits.length)).catch(() => setUnseen(0));
  }, [st.head, st.backend, route.view, st.slug]);

  const open = (id: string) => nav({ doc: id });
  const openFromList = (id: string) => nav({ view: 'map', doc: id, focus: tree.get(id)?.meta.parent ?? null });

  // Until this bible's nodes are in (including the moment before loading starts), show a loading screen,
  // not an empty map and a doc panel saying the node doesn't exist.
  const bibleName = st.bibles.find((b) => b.slug === route.bible)?.name ?? route.bible;
  // `loaded` (not `loading`) decides: start-up can clear `loading` while this bible is still on its way.
  if (st.loaded !== route.bible || st.slug !== route.bible)
    return <Loading title={`Opening ${bibleName}…`} detail={st.backend?.kind === 'github' ? 'Fetching its nodes from GitHub' : 'Reading its nodes'} />;

  const toggleStatus = (s: Status) => setFilter((f) => ({ ...f, statuses: { ...f.statuses, [s]: !statusShown(f, s) } }));

  return (
    <div className={`app ${route.doc ? 'with-panel' : ''} ${ro ? 'ro' : ''}`}>
      <header className="topbar">
        <button className="brand" onClick={() => nav({ bible: null })} title="All bibles">
          <BibleLogo name={st.meta?.name ?? route.bible ?? ''} slug={route.bible ?? undefined} logo={st.meta?.logo} size={28} />
          <span className="brand-name">{st.meta?.name ?? route.bible}</span>
        </button>
        {!ro && <button className="icon settings-btn" title="Bible settings: name, tagline, scopes" aria-label="Bible settings" onClick={() => setSettings(true)}>⚙</button>}
        {settings && <BibleSettings tree={tree} onClose={() => setSettings(false)} />}
        <nav className="views">
          {VIEWS.filter(([v]) => v !== 'outline').map(([v, label]) => (
            <button key={v} className={route.view === v || (v === 'map' && route.view === 'outline') ? 'on' : ''}
              ref={(el) => { if (el && (route.view === v || (v === 'map' && route.view === 'outline'))) el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }}
              onClick={() => nav({ view: v === 'map' ? lastLayout() : v })}>
              <ViewIcon name={v} />{v === 'cut' ? parkedLabel() : label}{v === 'changes' && unseen > 0 && <span className="count">{unseen}</span>}
            </button>
          ))}
        </nav>
        <div className="search"><NodePicker tree={tree} placeholder="Search…" onPick={(id) => id && openFromList(id)} /></div>
        <div className="save-slot">
          {ro
            ? <a className="btn small" href={st.backend?.loginUrl() ?? '#'} title="You're reading. Sign in with GitHub to edit and comment.">Sign in to edit</a>
            : <SaveBar tree={tree} onOpen={open} />}
        </div>
        <span className="who small" title={st.backend?.label}>{st.user?.name}{ro ? ' · reading' : ''}{st.backend?.kind === 'local' ? ' · local' : ''}</span>
      </header>

      {st.backend?.kind === 'demo' && <DemoBar />}

      {st.remote && (
        <div className="info-bar">
          <span>Someone saved changes since you opened this bible.</span>
          <button className="btn small" onClick={() => void reloadBible()}>Load them</button>
          <span className="muted small">Your unsaved edits are kept.</span>
        </div>
      )}
      {st.error && <div className="error-bar"><span>{st.error}</span><button className="icon" onClick={dismissError}>×</button></div>}

      <main className="main">
        {(route.view === 'map' || route.view === 'outline') && (
          <div className="map-wrap">
            <div className="map-bar">
              <nav className="crumbs">
                <button className="link" onClick={() => nav({ focus: null })}>{st.meta?.name}</button>
                {route.view === 'map' && route.focus && tree.ancestors(route.focus).map((a) => <button key={a.meta.id} className="link" onClick={() => nav({ focus: a.meta.id })}>{a.meta.title}</button>)}
                {route.view === 'map' && route.focus && <span>{tree.get(route.focus)?.meta.title}</span>}
              </nav>
              <span className="spacer" />
              <div className="seg" role="group" aria-label="Layout">
                {(['map', 'outline'] as const).map((v) => (
                  <button key={v} className={route.view === v ? 'on' : ''} aria-pressed={route.view === v}
                    onClick={() => { rememberLayout(v); nav({ view: v }); }}>{v === 'map' ? 'Map' : 'Outline'}</button>
                ))}
              </div>
              {!ro && <AddHere focus={route.view === 'map' && route.focus && tree.get(route.focus) ? route.focus : null}
                label={route.view === 'map' && route.focus ? tree.get(route.focus)?.meta.title : st.meta?.name}
                onCreated={(id) => nav({ doc: id })} />}
              <button className={`btn ghost small ${showFilters ? 'on' : ''}`} onClick={() => setShowFilters(!showFilters)}>Filters{filterCount(filter) ? ` (${filterCount(filter)})` : ''}</button>
              {showFilters && (
                <div className="filters">
                  <div className="chips">
                    {statusKeys().map((s) => (
                      <button key={s} className={`chip ${statusShown(filter, s) ? 'on' : ''}`} onClick={() => toggleStatus(s)}>
                        <i className={`dot st-${s}`} />{statusInfo(s).label}
                      </button>
                    ))}
                  </div>
                  <div className="row">
                    <select value={filter.pillar ?? ''} onChange={(e) => setFilter({ ...filter, pillar: e.target.value || null })}>
                      <option value="">Any pillar</option>
                      <option value="none">Serves no pillar</option>
                      {pillars.map((p) => <option key={p.meta.id} value={p.meta.id}>{p.meta.title}</option>)}
                    </select>
                    <select value={filter.scope ?? ''} onChange={(e) => setFilter({ ...filter, scope: e.target.value || null })}>
                      <option value="">Any scope</option>
                      {scopes.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                    </select>
                    <select value={filter.priority ?? ''} onChange={(e) => setFilter({ ...filter, priority: e.target.value || null })}>
                      <option value="">Any priority</option>
                      {priorityDefs().map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
                      <option value="none">No priority set</option>
                    </select>
                    <label className="check small"><input type="checkbox" checked={filter.reviewOnly} onChange={(e) => setFilter({ ...filter, reviewOnly: e.target.checked })} /> Needs review</label>
                    <input value={filter.query} onChange={(e) => setFilter({ ...filter, query: e.target.value })} placeholder="Highlight text…" />
                    <button className="link small" onClick={() => setFilter(defaultFilter())}>Reset</button>
                  </div>
                </div>
              )}
            </div>
            {route.view === 'map' ? (
              <>
                <MapView tree={tree} focus={route.focus && tree.get(route.focus) ? route.focus : null} filter={filter} selected={route.doc}
                  bibleName={st.meta?.name ?? ''} onFocus={(id) => nav({ focus: id })} onOpen={open} />
                <Legend />
              </>
            ) : (
              <Outline tree={tree} filter={filter} selected={route.doc} onOpen={open} />
            )}
          </div>
        )}
        {route.view === 'open' && <OpenList tree={tree} onOpen={openFromList} />}
        {route.view === 'pillars' && <PillarsView tree={tree} onOpen={openFromList} />}
        {route.view === 'glossary' && <GlossaryView tree={tree} onOpen={openFromList} />}
        {route.view === 'decisions' && <DecisionLog tree={tree} onOpen={openFromList} />}
        {route.view === 'playtests' && <PlaytestsView tree={tree} onOpen={openFromList} />}
        {route.view === 'changes' && <ChangesView tree={tree} onOpen={openFromList} />}
        {route.view === 'cut' && <CutView tree={tree} onOpen={openFromList} />}

        {route.doc && (
          <DocPanel id={route.doc} tree={tree} terms={terms} onNavigate={(id) => nav({ doc: id })}
            onClose={() => nav({ doc: null })}
            onZoom={(id) => nav({ view: 'map', focus: id })} />
        )}
      </main>
    </div>
  );
}

/** Adds a node to whatever the map is showing: the top level, or the branch you've zoomed into. */
function AddHere({ focus, label, onCreated }: { focus: string | null; label?: string; onCreated: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const pickDefault = () => (focus ? typeDefs().find((t) => t.behavior === 'plain')?.key : typeDefs().find((t) => t.behavior === 'branch')?.key) ?? typeDefs()[0].key;
  const [type, setType] = useState<NodeType>(pickDefault);
  const [title, setTitle] = useState('');
  useEffect(() => { setType(pickDefault()); }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!open) return <button className="btn ghost small add-here" onClick={() => setOpen(true)}>+ Add{focus ? ' here' : <span className="wide-only"> top-level node</span>}</button>;
  return (
    <form className="row add-here" onSubmit={(e) => {
      e.preventDefault();
      if (!title.trim()) return;
      const id = createNode(focus, type, title.trim());
      setTitle(''); setOpen(false); onCreated(id);
    }}>
      <span className="small muted">Add to {label}:</span>
      <select value={type} onChange={(e) => setType(e.target.value as NodeType)}>
        {typeDefs().map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
      </select>
      <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title"
        onKeyDown={(e) => e.key === 'Escape' && setOpen(false)} />
      <button className="btn small">Add</button>
      <button type="button" className="btn ghost small" onClick={() => setOpen(false)}>Cancel</button>
    </form>
  );
}

/** Map and Outline are two layouts of one view; the top bar's "Map" reopens whichever was used last. */
function lastLayout(): 'map' | 'outline' {
  try { return localStorage.getItem('db.layout') === 'outline' ? 'outline' : 'map'; } catch { return 'map'; }
}
function rememberLayout(v: 'map' | 'outline') {
  try { localStorage.setItem('db.layout', v); } catch { /* ignore */ }
}

function filterCount(f: MapFilter) {
  const d = defaultFilter();
  let n = 0;
  if (statusKeys().some((s) => statusShown(f, s) !== statusShown(d, s))) n++;
  if (f.pillar) n++;
  if (f.scope) n++;
  if (f.priority) n++;
  if (f.reviewOnly) n++;
  if (f.query) n++;
  return n;
}

function Legend() {
  return (
    <div className="legend-box">
      {statusDefs().filter((s) => s.kind !== 'parked').map((s) => <span key={s.key} title={s.hint}><i className={`dot st-${s.key}`} />{s.label}</span>)}
      <span><i className="dot review-dot-legend" />Needs review</span>
    </div>
  );
}

