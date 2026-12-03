import YAML from 'yaml';

import { type PriorityDef, type StatusDef, type TypeDef, behaviorOf, isParked, isResolved, statusKeys } from './schema';

/** A status key from the bible's status list (bible.yaml `statuses:`; see schema.ts). */
export type Status = string;
/** A node type key from the bible's type list (bible.yaml `types:`; see schema.ts). */
export type NodeType = string;

/** Scopes are set per bible in bible.yaml; these are the defaults when none are set. */
export interface ScopeDef { key: string; label: string }
export const DEFAULT_SCOPES: ScopeDef[] = [
  { key: 'slice', label: 'Vertical slice' }, { key: 'launch', label: 'Launch' }, { key: 'later', label: 'Later' },
];
export type Scope = string;

export const LINK_RELS = ['depends', 'affects', 'supports', 'contradicts', 'related'] as const;
export type LinkRel = (typeof LINK_RELS)[number];
export const LINK_LABEL: Record<LinkRel, { out: string; in: string }> = {
  depends: { out: 'Depends on', in: 'Needed by' },
  affects: { out: 'Affects', in: 'Affected by' },
  supports: { out: 'Supports', in: 'Supported by' },
  contradicts: { out: 'Contradicts', in: 'Contradicted by' },
  related: { out: 'Related', in: 'Related' },
};

export type FieldType = 'text' | 'number' | 'list' | 'longtext';
export interface FieldDef { key: string; label: string; type?: FieldType }

export interface Link { rel: LinkRel; to: string }
export interface StatusEvent { status: Status; at: string; by: string; note?: string }
export interface ReviewFlag { from: string; at: string; by: string; reason?: string }

export interface NodeMeta {
  id: string;
  title: string;
  parent: string | null;
  order: number;
  type: NodeType;
  status: Status;
  scope?: Scope;
  /** Key from the bible's priority list; only on types that have one. */
  priority?: string;
  pillars?: string[];
  links?: Link[];
  tags?: string[];
  /** Glossary terms: other spellings that also link here. */
  aliases?: string[];
  /** Glossary terms: words that should be replaced by this term (flagged as drift). */
  avoid?: string[];
  /** Catalog nodes: the fields every entry has. */
  schema?: FieldDef[];
  /** Catalog entries: field values. */
  fields?: Record<string, string | number | string[]>;
  /** Playtest findings. */
  session?: string;
  date?: string;
  /** Why something was cut (shown on Cut nodes). */
  cutReason?: string;
  /** Reference board pieces, laid out on the board's canvas. */
  items?: BoardItem[];
  needsReview?: ReviewFlag[];
  statusLog?: StatusEvent[];
  created?: string;
}

export interface BibleNode {
  meta: NodeMeta;
  body: string;
  /** Repo path relative to the repo root. Fixed for the node's whole life so git history stays intact. */
  path: string;
}

export interface BibleMeta {
  slug: string;
  name: string;
  tagline?: string;
  members?: { login: string; name?: string }[];
  scopes?: ScopeDef[];
  statuses?: StatusDef[];
  types?: TypeDef[];
  priorities?: PriorityDef[];
  /** initials (default) · symbol:<key> · emoji:<emoji> · image:<path in the bible folder> */
  logo?: string;
}

// ---------- File format ----------

/** One piece of media on a reference board. `media` is a link or a markdown image/file reference. */
export interface BoardItem {
  id: string;
  media: string;
  caption?: string;
  x: number;
  y: number;
  /** Width in canvas pixels; the height follows the media. */
  w: number;
}

/** A line of a board's text that is a piece of media: a bare link or an uploaded file. */
const MEDIA_LINE = /^\s*(<?https?:\/\/[^\s<>]+>?|!\[[^\]]*\]\([^)\s]+\))\s*$/;

/**
 * A board's items. Boards made before the canvas kept their media as lines of text;
 * those are read as items laid out in a grid (and moved out of the text on the next edit).
 */
export function boardItemsOf(node: BibleNode): { items: BoardItem[]; body: string; legacy: boolean } {
  if (node.meta.items) return { items: node.meta.items, body: node.body, legacy: false };
  const items: BoardItem[] = [];
  const rest: string[] = [];
  let fenced = false;
  for (const line of node.body.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    if (!fenced && MEDIA_LINE.test(line)) {
      const i = items.length;
      items.push({ id: `l${i}`, media: line.trim().replace(/^<|>$/g, ''), x: (i % 4) * 340, y: Math.floor(i / 4) * 300, w: 320 });
    } else rest.push(line);
  }
  return { items, body: rest.join('\n').replace(/\n{3,}/g, '\n\n').trim(), legacy: items.length > 0 };
}

const META_ORDER: (keyof NodeMeta)[] = [
  'id', 'title', 'type', 'status', 'parent', 'order', 'scope', 'priority', 'pillars', 'tags', 'aliases', 'avoid',
  'session', 'date', 'cutReason', 'links', 'schema', 'fields', 'items', 'needsReview', 'statusLog', 'created',
];

export function serializeNode(meta: NodeMeta, body: string): string {
  const clean: Record<string, unknown> = {};
  for (const k of META_ORDER) {
    const v = meta[k];
    if (v === undefined || v === null && k !== 'parent') continue;
    if (Array.isArray(v) && v.length === 0) continue;
    if (typeof v === 'object' && v && !Array.isArray(v) && Object.keys(v).length === 0) continue;
    clean[k] = v;
  }
  const yaml = YAML.stringify(clean, { lineWidth: 0, indentSeq: false }).trimEnd();
  const text = body.replace(/\s+$/, '');
  return `---\n${yaml}\n---\n${text ? '\n' + text + '\n' : ''}`;
}

export function parseNode(text: string, path: string): BibleNode {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) throw new Error(`${path}: missing frontmatter`);
  const raw = (YAML.parse(m[1]) ?? {}) as Partial<NodeMeta>;
  if (!raw.id || !raw.title) throw new Error(`${path}: frontmatter needs id and title`);
  const meta: NodeMeta = {
    ...raw,
    id: String(raw.id),
    title: String(raw.title),
    parent: raw.parent == null ? null : String(raw.parent),
    order: Number(raw.order ?? 0),
    // Keep whatever is written: statuses and types are defined per bible.
    type: raw.type ? String(raw.type) : 'note',
    status: raw.status ? String(raw.status) : 'unexplored',
  };
  return { meta, body: m[2].replace(/^\n/, '').replace(/\s+$/, ''), path };
}

export function slugify(s: string): string {
  return s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'node';
}

export function newId(): string {
  const a = 'abcdefghijkmnpqrstuvwxyz23456789';
  let s = '';
  const r = crypto.getRandomValues(new Uint8Array(6));
  for (const b of r) s += a[b % a.length];
  return s;
}

export function nodePath(bible: string, title: string, id: string): string {
  return `bibles/${bible}/nodes/${slugify(title)}.${id}.md`;
}

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

// ---------- Tree helpers ----------

export class Tree {
  readonly byId = new Map<string, BibleNode>();
  readonly children = new Map<string | null, BibleNode[]>();

  constructor(nodes: Iterable<BibleNode>) {
    for (const n of nodes) this.byId.set(n.meta.id, n);
    for (const n of this.byId.values()) {
      const p = n.meta.parent && this.byId.has(n.meta.parent) ? n.meta.parent : null;
      if (!this.children.has(p)) this.children.set(p, []);
      this.children.get(p)!.push(n);
    }
    for (const list of this.children.values()) {
      list.sort((a, b) => a.meta.order - b.meta.order || a.meta.title.localeCompare(b.meta.title));
    }
  }

  get(id: string | null | undefined) { return id ? this.byId.get(id) : undefined; }
  kids(id: string | null, opts: { includeCut?: boolean } = {}): BibleNode[] {
    const list = this.children.get(id) ?? [];
    return opts.includeCut ? list : list.filter((n) => !isParked(n.meta.status));
  }
  roots(opts: { includeCut?: boolean } = {}) { return this.kids(null, opts); }

  ancestors(id: string): BibleNode[] {
    const out: BibleNode[] = [];
    let cur = this.get(id);
    const seen = new Set<string>();
    while (cur && cur.meta.parent && !seen.has(cur.meta.id)) {
      seen.add(cur.meta.id);
      const p = this.get(cur.meta.parent);
      if (!p) break;
      out.unshift(p);
      cur = p;
    }
    return out;
  }

  descendants(id: string | null, opts: { includeCut?: boolean } = {}): BibleNode[] {
    const out: BibleNode[] = [];
    const walk = (pid: string | null) => {
      for (const k of this.kids(pid, opts)) { out.push(k); walk(k.meta.id); }
    };
    walk(id);
    return out;
  }

  /** Status counts over all descendants (or the node itself when it is a leaf). */
  rollup(id: string | null): Record<Status, number> {
    const counts: Record<Status, number> = Object.fromEntries(statusKeys().map((s) => [s, 0]));
    // Branches, glossary terms and playtest findings are structure or reference material, not decisions.
    const counted = (t: string) => !['branch', 'term', 'evidence'].includes(behaviorOf(t));
    const desc = this.descendants(id).filter((n) => counted(n.meta.type));
    const self = id ? this.get(id) : undefined;
    const add = (s: string) => { counts[s] = (counts[s] ?? 0) + 1; };
    if (desc.length === 0 && self && counted(self.meta.type) && !this.kids(id).length) add(self.meta.status);
    for (const n of desc) add(n.meta.status);
    return counts;
  }

  /** The top-level branch a node sits under. */
  branchOf(id: string): BibleNode | undefined {
    const anc = this.ancestors(id);
    return anc[0] ?? this.get(id);
  }

  backlinks(id: string): { from: BibleNode; rel: LinkRel }[] {
    const out: { from: BibleNode; rel: LinkRel }[] = [];
    for (const n of this.byId.values()) {
      for (const l of n.meta.links ?? []) if (l.to === id) out.push({ from: n, rel: l.rel });
    }
    return out;
  }

  isAncestor(maybeAncestor: string, of: string): boolean {
    return this.ancestors(of).some((a) => a.meta.id === maybeAncestor);
  }
}

export function resolvedFraction(c: Record<Status, number>): number {
  let total = 0, done = 0;
  for (const [s, n] of Object.entries(c)) {
    if (isParked(s)) continue;
    total += n;
    if (isResolved(s)) done += n;
  }
  return total ? done / total : 0;
}

/** True when a counts object has anything that isn't parked. */
export function hasCounted(c: Record<Status, number>): boolean {
  return Object.entries(c).some(([s, n]) => n > 0 && !isParked(s));
}
