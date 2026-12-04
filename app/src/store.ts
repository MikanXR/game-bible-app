import { useRef, useSyncExternalStore } from 'react';
import YAML from 'yaml';
import type { Backend, CommitInfo, CompareResult, Conflict, FileChange, User } from './backend/types';
import { utf8ToB64 } from './backend/types';
import {
  DEFAULT_SCOPES, type ScopeDef,
  type BibleMeta, type BibleNode, type NodeMeta, type NodeType, type Status,
  Tree, newId, nodePath, parseNode, serializeNode, slugify, today,
} from './model';
import { idbGet, idbSet } from './idb';
import { SKELETON, DEFAULT_CATALOG_SCHEMA } from './templates';
import { type PriorityDef, type StatusDef, type TypeDef, behaviorOf, defaultStatus, setSchema, settledStatus, templateOf } from './schema';

export interface Draft { meta: NodeMeta; body: string; deleted?: boolean; path: string }
export interface PendingBinary { path: string; base64: string; type: string; nodeId: string }

export interface Comment {
  id: string;
  author: string;
  authorName?: string;
  at: string;
  text: string;
  assignee?: string;
  resolved?: boolean;
  replies?: { id: string; author: string; authorName?: string; at: string; text: string }[];
}

export interface ConflictItem extends Conflict {
  nodeId?: string;
  ours: Draft | null;
  theirs: BibleNode | null;
}

interface State {
  backend: Backend | null;
  user: User | null;
  needsLogin: boolean;
  bibles: BibleMeta[];
  bibleSlug: string | null;
  bibleMeta: BibleMeta | null;
  base: Map<string, BibleNode>;
  shas: Map<string, string>;
  drafts: Map<string, Draft>;
  binaries: Map<string, PendingBinary>;
  head: string | null;
  loading: boolean;
  /** The bible whose nodes are in `base` (set when loading finishes, even on error). */
  loadedSlug: string | null;
  saving: boolean;
  error: string | null;
  conflicts: ConflictItem[] | null;
  comments: Map<string, { list: Comment[]; sha: string | null }>;
  openComments: { nodeId: string; comment: Comment }[];
  /** Set when someone else has committed since this page loaded the bible. */
  remoteHead: string | null;
  version: number;
}

const state: State = {
  backend: null, user: null, needsLogin: false, bibles: [], bibleSlug: null, bibleMeta: null,
  base: new Map(), shas: new Map(), drafts: new Map(), binaries: new Map(), head: null,
  loading: false, loadedSlug: null, saving: false, error: null, conflicts: null, comments: new Map(), openComments: [], remoteHead: null, version: 0,
};

const listeners = new Set<() => void>();
let treeCache: { version: number; tree: Tree } | null = null;

function emit() {
  state.version++;
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** Subscribe to the store; the selector re-runs whenever anything changes (results are cached per change). */
export function useStore<T>(select: (s: State) => T): T {
  // Cache per store version *and* selector: a selector that closes over props (such as the open
  // doc's id) must re-run when those change, even if the store hasn't.
  const ref = useRef<{ v: number; sel: (s: State) => T; val: T } | null>(null);
  return useSyncExternalStore(subscribe, () => {
    if (!ref.current || ref.current.v !== state.version || ref.current.sel !== select) ref.current = { v: state.version, sel: select, val: select(state) };
    return ref.current.val;
  });
}

export function getState() { return state; }

/** The bible as it stands with unsaved drafts applied. */
export function getTree(): Tree {
  if (treeCache?.version === state.version) return treeCache.tree;
  const merged = new Map(state.base);
  for (const [id, d] of state.drafts) {
    if (d.deleted) merged.delete(id);
    else merged.set(id, { meta: d.meta, body: d.body, path: d.path });
  }
  const tree = new Tree(merged.values());
  treeCache = { version: state.version, tree };
  return tree;
}

export function useTree(): Tree {
  useStore((s) => s.version);
  return getTree();
}

const draftKey = () => `drafts:${state.backend?.label}:${state.bibleSlug}`;
const binKey = () => `bins:${state.backend?.label}:${state.bibleSlug}`;

async function persistDrafts() {
  await idbSet(draftKey(), [...state.drafts.values()]);
  await idbSet(binKey(), [...state.binaries.values()]);
}

// ---------- Boot ----------

/** Settles once the list of bibles (with their settings) has loaded; loadBible waits for it. */
let biblesReady: Promise<void> = Promise.resolve();

export async function boot(backend: Backend) {
  state.backend = backend;
  state.loading = true;
  emit();
  try {
    state.user = await backend.me();
    if (!state.user) { state.needsLogin = true; return; }
    biblesReady = refreshBibles();
    await biblesReady;
  } catch (e) {
    state.error = (e as Error).message;
  } finally {
    state.loading = false;
    emit();
  }
}

export async function refreshBibles() {
  const b = state.backend!;
  const dirs = await b.listDirs('bibles');
  const metas: BibleMeta[] = [];
  for (const slug of dirs) {
    const f = await b.readFile(`bibles/${slug}/bible.yaml`);
    if (!f) continue;
    const m = (YAML.parse(f.text) ?? {}) as Partial<BibleMeta>;
    metas.push({ slug, name: m.name ?? slug, tagline: m.tagline, members: m.members, scopes: m.scopes, statuses: m.statuses, types: m.types, priorities: m.priorities, logo: typeof m.logo === 'string' ? m.logo : undefined });
  }
  state.bibles = metas.sort((a, b2) => a.name.localeCompare(b2.name));
  emit();
}

export async function loadBible(slug: string) {
  const b = state.backend!;
  state.loading = true;
  state.bibleSlug = slug;
  state.error = null;
  emit();
  try {
    // The bible's settings (statuses, types…) come from the list; without them its nodes would be
    // shown with the default schema.
    const [files, head] = await Promise.all([b.loadDir(`bibles/${slug}/nodes`), b.head(), biblesReady.catch(() => {})]);
    state.base = new Map();
    state.shas = new Map();
    const errors: string[] = [];
    for (const f of files) {
      if (!f.path.endsWith('.md')) continue;
      try {
        const n = parseNode(f.text, f.path);
        state.base.set(n.meta.id, n);
        state.shas.set(f.path, f.sha);
      } catch (e) { errors.push((e as Error).message); }
    }
    state.bibleMeta = state.bibles.find((x) => x.slug === slug) ?? { slug, name: slug };
    setSchema(state.bibleMeta.statuses, state.bibleMeta.types, state.bibleMeta.priorities);
    state.head = head;
    state.remoteHead = null;
    // First visit on this browser: everything so far counts as seen.
    if (!lastSeen()) markSeen(head);
    state.drafts = new Map(((await idbGet<Draft[]>(draftKey())) ?? []).map((d) => [d.meta.id, d]));
    state.binaries = new Map(((await idbGet<PendingBinary[]>(binKey())) ?? []).map((p) => [p.path, p]));
    state.comments = new Map();
    if (errors.length) state.error = `Some files could not be read: ${errors.join('; ')}`;
    void loadAllComments();
    void ensureMember(slug);
  } catch (e) {
    state.error = (e as Error).message;
  } finally {
    state.loading = false;
    state.loadedSlug = slug;
    emit();
  }
}

// ---------- Editing ----------

function currentDraft(id: string): Draft {
  const d = state.drafts.get(id);
  if (d) return { ...d, meta: { ...d.meta } };
  const n = getTree().get(id);
  if (!n) throw new Error(`No node ${id}`);
  return { meta: structuredClone(n.meta), body: n.body, path: n.path };
}

export const isReadOnly = () => !!state.user?.readOnly;

function putDraft(d: Draft) {
  if (isReadOnly()) return;
  const base = state.base.get(d.meta.id);
  // Drop drafts that no longer differ from what's saved.
  // Compare bodies exactly: a trailing space or new line the person just typed is a real change.
  if (base && !d.deleted && d.body === base.body && serializeNode(base.meta, '') === serializeNode(d.meta, '')) {
    state.drafts.delete(d.meta.id);
  } else {
    state.drafts.set(d.meta.id, d);
  }
  emit();
  void persistDrafts();
}

export function updateNode(id: string, patch: Partial<NodeMeta>, body?: string) {
  const d = currentDraft(id);
  d.meta = { ...d.meta, ...patch };
  if (body !== undefined) d.body = body;
  putDraft(d);
}

export function setStatus(id: string, status: Status, note?: string) {
  const d = currentDraft(id);
  if (d.meta.status === status) return;
  const by = state.user?.login ?? 'unknown';
  d.meta.status = status;
  d.meta.statusLog = [...(d.meta.statusLog ?? []), { status, at: today(), by, ...(note ? { note } : {}) }];
  putDraft(d);
  flagDependents(id, `Status changed to ${status}`);
}

/** Mark every node that depends on, or is affected by, this one as needing review. */
export function flagDependents(id: string, reason: string) {
  const tree = getTree();
  const node = tree.get(id);
  if (!node) return;
  const targets = new Set<string>();
  for (const { from, rel } of tree.backlinks(id)) if (rel === 'depends') targets.add(from.meta.id);
  for (const l of node.meta.links ?? []) if (l.rel === 'affects') targets.add(l.to);
  const by = state.user?.login ?? 'unknown';
  for (const t of targets) {
    if (!tree.get(t)) continue;
    const d = currentDraft(t);
    const flags = (d.meta.needsReview ?? []).filter((f) => f.from !== id);
    d.meta.needsReview = [...flags, { from: id, at: today(), by, reason }];
    putDraft(d);
  }
}

export function clearReview(id: string, from?: string) {
  const d = currentDraft(id);
  d.meta.needsReview = from ? (d.meta.needsReview ?? []).filter((f) => f.from !== from) : [];
  putDraft(d);
}

export function createNode(parent: string | null, type: NodeType, title: string, extra: Partial<NodeMeta> = {}): string {
  const tree = getTree();
  const id = newId();
  const siblings = tree.kids(parent, { includeCut: true });
  const parentNode = parent ? tree.get(parent) : undefined;
  const meta: NodeMeta = {
    id, title, parent, type,
    order: (siblings.at(-1)?.meta.order ?? 0) + 10,
    status: ['term', 'evidence'].includes(behaviorOf(type)) ? settledStatus() : defaultStatus(),
    created: today(),
    ...(behaviorOf(type) === 'catalog' ? { schema: DEFAULT_CATALOG_SCHEMA } : {}),
    ...(behaviorOf(type) === 'entry' && parentNode?.meta.schema ? { fields: {} } : {}),
    ...(behaviorOf(type) === 'evidence' ? { date: today() } : {}),
    ...extra,
  };
  putDraft({ meta, body: templateOf(type), path: nodePath(state.bibleSlug!, title, id) });
  return id;
}

export function moveNode(id: string, parent: string | null, index?: number) {
  const tree = getTree();
  if (parent && (parent === id || tree.isAncestor(id, parent))) throw new Error('Cannot move a node inside itself');
  const siblings = tree.kids(parent, { includeCut: true }).filter((n) => n.meta.id !== id);
  const at = index ?? siblings.length;
  siblings.splice(at, 0, tree.get(id)!);
  siblings.forEach((s, i) => {
    const order = (i + 1) * 10;
    if (s.meta.id === id) updateNode(id, { parent, order });
    else if (s.meta.order !== order) updateNode(s.meta.id, { order });
  });
}

export function deleteNode(id: string) {
  const tree = getTree();
  const ids = [id, ...tree.descendants(id, { includeCut: true }).map((n) => n.meta.id)];
  for (const x of ids) {
    if (state.base.has(x)) {
      const d = currentDraft(x);
      putDraft({ ...d, deleted: true });
    } else {
      state.drafts.delete(x);
    }
  }
  // Drop references to the deleted nodes from everything else (pillars, links, review flags).
  const gone = new Set(ids);
  for (const n of getTree().byId.values()) {
    if (gone.has(n.meta.id)) continue;
    const m = n.meta;
    const refs = m.pillars?.some((p) => gone.has(p)) || m.links?.some((l) => gone.has(l.to)) || m.needsReview?.some((f) => gone.has(f.from));
    if (!refs) continue;
    updateNode(n.meta.id, {
      pillars: m.pillars?.filter((p) => !gone.has(p)),
      links: m.links?.filter((l) => !gone.has(l.to)),
      needsReview: m.needsReview?.filter((f) => !gone.has(f.from)),
    });
  }
  emit();
  void persistDrafts();
}

export function discardDraft(id: string) {
  state.drafts.delete(id);
  for (const [p, b] of state.binaries) if (b.nodeId === id) state.binaries.delete(p);
  emit();
  void persistDrafts();
}

export function discardAll() {
  state.drafts.clear();
  state.binaries.clear();
  emit();
  void persistDrafts();
}

export function addBinary(nodeId: string, fileName: string, base64: string, type: string): string {
  if (isReadOnly()) throw new Error('Sign in with GitHub to edit');
  const safeName = fileName.toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^-+/, '');
  const stamp = Date.now().toString(36);
  const rel = `assets/${nodeId}/${stamp}-${safeName}`;
  const path = `bibles/${state.bibleSlug}/${rel}`;
  state.binaries.set(path, { path, base64, type, nodeId });
  emit();
  void persistDrafts();
  return rel;
}

/** Resolve a doc's relative asset path to an object URL (unsaved media first, then the repo). */
export async function assetUrl(rel: string): Promise<string> {
  const path = `bibles/${state.bibleSlug}/${rel}`;
  const pending = state.binaries.get(path);
  if (pending) return `data:${pending.type};base64,${pending.base64}`;
  return state.backend!.binaryUrl(path);
}

// ---------- Saving ----------

export function pendingChanges() {
  const nodes = [...state.drafts.values()];
  return { nodes, binaries: [...state.binaries.values()], count: nodes.length + state.binaries.size };
}

function buildChanges(overrides: Map<string, string | null> = new Map()): FileChange[] {
  const changes: FileChange[] = [];
  for (const d of state.drafts.values()) {
    const base = state.base.get(d.meta.id);
    const path = base?.path ?? d.path;
    const baseSha = overrides.has(path) ? overrides.get(path)! : base ? state.shas.get(path) ?? null : null;
    if (d.deleted) { if (base) changes.push({ path, delete: true, baseSha }); continue; }
    changes.push({ path, text: serializeNode(d.meta, d.body), baseSha });
  }
  for (const b of state.binaries.values()) changes.push({ path: b.path, base64: b.base64, baseSha: null });
  return changes;
}

let conflictOverrides = new Map<string, string | null>();

export async function save(message: string): Promise<boolean> {
  const b = state.backend!;
  const changes = buildChanges(conflictOverrides);
  if (!changes.length) return true;
  state.saving = true;
  state.error = null;
  emit();
  try {
    const r = await b.commit(changes, message.trim() || 'Update design bible');
    if (!r.ok) {
      state.conflicts = (r.conflicts ?? []).map((c) => {
        const draft = [...state.drafts.values()].find((d) => (state.base.get(d.meta.id)?.path ?? d.path) === c.path) ?? null;
        let theirs: BibleNode | null = null;
        try { theirs = c.theirsText ? parseNode(c.theirsText, c.path) : null; } catch { /* unreadable */ }
        return { ...c, nodeId: draft?.meta.id, ours: draft, theirs };
      });
      return false;
    }
    for (const d of state.drafts.values()) {
      const path = state.base.get(d.meta.id)?.path ?? d.path;
      if (d.deleted) { state.base.delete(d.meta.id); state.shas.delete(path); continue; }
      state.base.set(d.meta.id, { meta: d.meta, body: d.body, path });
      const sha = r.shas?.[path];
      if (sha) state.shas.set(path, sha);
    }
    state.drafts.clear();
    state.binaries.clear();
    conflictOverrides = new Map();
    if (r.sha) {
      const prev = state.head;
      state.head = r.sha;
      advanceSeen(prev, r.sha);
    }
    await persistDrafts();
    return true;
  } catch (e) {
    state.error = (e as Error).message;
    return false;
  } finally {
    state.saving = false;
    emit();
  }
}

/** Resolve one conflict. 'mine' overwrites theirs; 'theirs' drops my draft; 'merged' saves the given text over theirs. */
export function resolveConflict(path: string, how: 'mine' | 'theirs' | 'merged', mergedBody?: string) {
  const c = state.conflicts?.find((x) => x.path === path);
  if (!c) return;
  if (how === 'theirs') {
    if (c.nodeId) state.drafts.delete(c.nodeId);
    if (c.theirs) state.base.set(c.theirs.meta.id, c.theirs);
    if (c.theirsSha) state.shas.set(path, c.theirsSha); else state.shas.delete(path);
  } else {
    conflictOverrides.set(path, c.theirsSha);
    if (how === 'merged' && c.nodeId && c.ours) {
      state.drafts.set(c.nodeId, { ...c.ours, body: mergedBody ?? c.ours.body });
    }
  }
  state.conflicts = state.conflicts!.filter((x) => x.path !== path);
  if (!state.conflicts.length) state.conflicts = null;
  emit();
  void persistDrafts();
}

export function dismissError() { state.error = null; emit(); }
/** Show a message in the error banner (instead of alert(), which sandboxed pages block). */
export function showError(message: string) { state.error = message; emit(); }

/** Check whether someone else has saved since we loaded; cheap enough to poll. */
export async function checkRemote() {
  if (!state.backend || !state.bibleSlug || state.saving) return;
  try {
    const h = await state.backend.head();
    if (h !== state.head && h !== state.remoteHead) { state.remoteHead = h; emit(); }
  } catch { /* offline: try again later */ }
}

/** Reload the bible from the repo. Unsaved drafts are kept (they live in IndexedDB). */
export async function reloadBible() {
  if (state.bibleSlug) await loadBible(state.bibleSlug);
}

// ---------- Comments (saved immediately, each as its own small commit) ----------

const commentsPath = (nodeId: string) => `bibles/${state.bibleSlug}/comments/${nodeId}.json`;

async function loadAllComments() {
  try {
    const files = await state.backend!.loadDir(`bibles/${state.bibleSlug}/comments`);
    state.comments = new Map();
    for (const f of files) {
      const id = f.path.split('/').pop()!.replace(/\.json$/, '');
      try { state.comments.set(id, { list: JSON.parse(f.text), sha: f.sha }); } catch { /* skip */ }
    }
    recomputeOpenComments();
    emit();
  } catch { /* the folder may not exist yet */ }
}

function recomputeOpenComments() {
  const out: { nodeId: string; comment: Comment }[] = [];
  for (const [nodeId, { list }] of state.comments) for (const c of list) if (!c.resolved) out.push({ nodeId, comment: c });
  state.openComments = out;
}

async function writeComments(nodeId: string, mutate: (list: Comment[]) => Comment[], message: string) {
  if (isReadOnly()) throw new Error('Sign in with GitHub to comment');
  const b = state.backend!;
  for (let attempt = 0; attempt < 3; attempt++) {
    const latest = await b.readFile(commentsPath(nodeId));
    const list = mutate(latest ? JSON.parse(latest.text) : []);
    const text = JSON.stringify(list, null, 2) + '\n';
    const r = await b.commit([{ path: commentsPath(nodeId), text, baseSha: latest?.sha ?? null }], message);
    if (r.ok) {
      state.comments.set(nodeId, { list, sha: r.shas?.[commentsPath(nodeId)] ?? null });
      if (r.sha) { const prev = state.head; state.head = r.sha; advanceSeen(prev, r.sha); }
      recomputeOpenComments();
      emit();
      return;
    }
  }
  throw new Error('Could not save the comment; try again.');
}

export async function addComment(nodeId: string, text: string, assignee?: string) {
  const u = state.user!;
  const title = getTree().get(nodeId)?.meta.title ?? nodeId;
  await writeComments(nodeId, (l) => [...l, {
    id: newId(), author: u.login, authorName: u.name, at: new Date().toISOString(), text, ...(assignee ? { assignee } : {}),
  }], `Comment on "${title}"`);
}

export async function replyComment(nodeId: string, commentId: string, text: string) {
  const u = state.user!;
  const title = getTree().get(nodeId)?.meta.title ?? nodeId;
  await writeComments(nodeId, (l) => l.map((c) => c.id !== commentId ? c : {
    ...c, replies: [...(c.replies ?? []), { id: newId(), author: u.login, authorName: u.name, at: new Date().toISOString(), text }],
  }), `Reply on "${title}"`);
}

export async function resolveComment(nodeId: string, commentId: string, resolved = true) {
  const title = getTree().get(nodeId)?.meta.title ?? nodeId;
  await writeComments(nodeId, (l) => l.map((c) => c.id === commentId ? { ...c, resolved } : c),
    `${resolved ? 'Resolve' : 'Reopen'} comment on "${title}"`);
}

// ---------- History and "changes since last visit" ----------

const seenKey = () => `db.seen:${state.backend?.label}:${state.bibleSlug}`;

export function lastSeen(): string | null {
  try { return localStorage.getItem(seenKey()); } catch { return null; }
}

export function markSeen(sha?: string) {
  try { localStorage.setItem(seenKey(), sha ?? state.head ?? ''); } catch { /* ignore */ }
  emit();
}

/** After our own commit: stay "caught up" only if we were caught up before it. */
function advanceSeen(prevHead: string | null, newSha: string) {
  if (lastSeen() === prevHead) markSeen(newSha);
}

export async function changesSince(): Promise<CompareResult | null> {
  const base = lastSeen();
  if (!base) { markSeen(state.head ?? undefined); return null; }
  if (base === state.head) return { commits: [], files: [], head: base };
  return state.backend!.compare(base);
}

export function historyFor(path: string, page = 1): Promise<CommitInfo[]> {
  return state.backend!.history(path, page);
}

export function commitFiles(sha: string) {
  return state.backend!.commitFiles(sha);
}

// ---------- Bible settings ----------

export function scopesOf(meta: BibleMeta | null): ScopeDef[] {
  return meta?.scopes?.length ? meta.scopes : DEFAULT_SCOPES;
}

/** The current bible's scopes, for dropdowns and filters. */
export function useScopes(): ScopeDef[] {
  return useStore((s) => scopesOf(s.bibleMeta));
}

export function scopeLabel(key: string | undefined): string {
  if (!key) return '';
  return scopesOf(state.bibleMeta).find((s) => s.key === key)?.label ?? key;
}

/** Save name, tagline and scopes to bible.yaml as one commit; members and anything else are kept. */
export async function saveBibleSettings(patch: {
  name: string; tagline: string; scopes: ScopeDef[]; statuses: StatusDef[]; types: TypeDef[]; priorities: PriorityDef[];
  /** The logo string; with `logoFile`, the new image to upload (its path goes in `logo`). */
  logo?: string; logoFile?: { path: string; base64: string };
}) {
  if (isReadOnly()) throw new Error('Sign in with GitHub to change settings');
  const b = state.backend!;
  const slug = state.bibleSlug!;
  const path = `bibles/${slug}/bible.yaml`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const f = await b.readFile(path);
    const doc = YAML.parseDocument(f?.text ?? '');
    doc.set('name', patch.name);
    if (patch.tagline) doc.set('tagline', patch.tagline); else doc.delete('tagline');
    doc.set('scopes', patch.scopes.map((s) => ({ key: s.key, label: s.label })));
    doc.set('statuses', patch.statuses.map((s) => ({ key: s.key, label: s.label, color: s.color, kind: s.kind, ...(s.hint ? { hint: s.hint } : {}), ...(s.default ? { default: true } : {}) })));
    doc.set('types', patch.types.map((t) => ({ key: t.key, label: t.label, behavior: t.behavior, ...(t.priority !== undefined ? { priority: t.priority } : {}), ...(t.template ? { template: t.template } : {}) })));
    doc.set('priorities', patch.priorities.map((p) => ({ key: p.key, label: p.label, color: p.color })));
    if (patch.logo && patch.logo !== 'initials') doc.set('logo', patch.logo); else doc.delete('logo');
    const changes: FileChange[] = [{ path, text: doc.toString({ lineWidth: 0, indentSeq: false }), baseSha: f?.sha ?? null }];
    // Upload a new logo image, and remove the previous one so old logos don't pile up.
    const oldImage = /^image:(.+)$/.exec(state.bibleMeta?.logo ?? '')?.[1];
    if (patch.logoFile) changes.push({ path: patch.logoFile.path, base64: patch.logoFile.base64, baseSha: null });
    if (oldImage && patch.logo !== `image:${oldImage}`) {
      const old = await b.readFile(`bibles/${slug}/${oldImage}`).catch(() => null);
      if (old) changes.push({ path: `bibles/${slug}/${oldImage}`, delete: true, baseSha: old.sha });
    }
    const r = await b.commit(changes, `Update ${patch.name} settings`);
    if (r.ok) {
      const meta = { ...(state.bibleMeta ?? { slug }), name: patch.name, tagline: patch.tagline || undefined, scopes: patch.scopes, statuses: patch.statuses, types: patch.types, priorities: patch.priorities, logo: patch.logo && patch.logo !== 'initials' ? patch.logo : undefined };
      setSchema(meta.statuses, meta.types, meta.priorities);
      state.bibleMeta = meta;
      state.bibles = state.bibles.map((x) => (x.slug === slug ? meta : x));
      if (r.sha) { const prev = state.head; state.head = r.sha; advanceSeen(prev, r.sha); }
      emit();
      return;
    }
  }
  throw new Error('Someone else changed the settings at the same time; try again.');
}

// ---------- Members ----------

/**
 * Add the signed-in person to the bible's members list the first time they open it,
 * so they show up in the comment "Assign to" menu. Only people who got past
 * Cloudflare Access and have repo access can reach this point.
 */
async function ensureMember(slug: string) {
  const b = state.backend;
  const u = state.user;
  if (!b || !u || u.readOnly) return;
  if (state.bibles.find((x) => x.slug === slug)?.members?.some((m) => m.login.toLowerCase() === u.login.toLowerCase())) return;
  const path = `bibles/${slug}/bible.yaml`;
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const f = await b.readFile(path);
      if (!f) return;
      const doc = YAML.parseDocument(f.text);
      const members = (doc.get('members') as YAML.YAMLSeq | undefined)?.toJSON() as { login: string }[] | undefined;
      if (members?.some((m) => m.login?.toLowerCase() === u.login.toLowerCase())) return;
      const entry = { login: u.login, name: u.name };
      if (doc.has('members')) (doc.get('members') as YAML.YAMLSeq).add(doc.createNode(entry));
      else doc.set('members', [entry]);
      const r = await b.commit([{ path, text: doc.toString({ lineWidth: 0, indentSeq: false }), baseSha: f.sha }],
        `Add ${u.name} to ${state.bibleMeta?.name ?? slug} members`);
      if (r.ok) {
        const meta = state.bibles.find((x) => x.slug === slug);
        if (meta) meta.members = [...(meta.members ?? []), entry];
        if (state.bibleMeta?.slug === slug) state.bibleMeta = meta ?? state.bibleMeta;
        if (r.sha) { const prev = state.head; state.head = r.sha; advanceSeen(prev, r.sha); }
        emit();
        return;
      }
    }
  } catch { /* not essential: the list can still be edited by hand */ }
}

// ---------- New bibles ----------

export async function createBible(name: string, tagline: string): Promise<string> {
  if (isReadOnly()) throw new Error('Sign in with GitHub to create a bible');
  const b = state.backend!;
  const slug = slugify(name);
  if (state.bibles.some((x) => x.slug === slug)) throw new Error('A bible with that name already exists');
  const changes: FileChange[] = [{
    path: `bibles/${slug}/bible.yaml`,
    text: YAML.stringify({ name, tagline, members: [{ login: state.user!.login, name: state.user!.name }] }),
    baseSha: null,
  }];
  let order = 10;
  for (const branch of SKELETON) {
    const id = newId();
    const meta: NodeMeta = { id, title: branch.title, parent: null, order, type: branch.type, status: defaultStatus(), created: today() };
    changes.push({ path: nodePath(slug, branch.title, id), text: serializeNode(meta, branch.body ?? ''), baseSha: null });
    let co = 10;
    for (const c of branch.children ?? []) {
      const cid = newId();
      const cm: NodeMeta = { id: cid, title: c.title, parent: id, order: co, type: c.type, status: defaultStatus(), created: today() };
      changes.push({ path: nodePath(slug, c.title, cid), text: serializeNode(cm, templateOf(c.type)), baseSha: null });
      co += 10;
    }
    order += 10;
  }
  const r = await b.commit(changes, `Create design bible: ${name}`);
  if (!r.ok) throw new Error('Could not create the bible (a file already exists).');
  await refreshBibles();
  return slug;
}

export function bibleRelPath(fullPath: string) {
  return fullPath.replace(`bibles/${state.bibleSlug}/`, '');
}

export function textToB64(text: string) { return utf8ToB64(text); }
