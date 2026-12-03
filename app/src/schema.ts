/**
 * Per-bible statuses and node types (bible.yaml `statuses:` and `types:`), with the
 * built-in lists as defaults. Each status has a kind and each type a behaviour, which
 * is all the app's logic depends on, so custom ones work everywhere the built-ins do.
 */

export type StatusKind = 'resolved' | 'unresolved' | 'parked';
export const STATUS_KINDS: { key: StatusKind; label: string; hint: string }[] = [
  { key: 'resolved', label: 'Settled', hint: 'Counts toward "% settled"; goes in the decision log' },
  { key: 'unresolved', label: 'Unsettled', hint: 'Shows on the Open page; earlier in the list = more urgent' },
  { key: 'parked', label: 'Parked', hint: 'Hidden from the map by default; listed on the Cut page with its reason' },
];

export interface StatusDef { key: string; label: string; color: string; kind: StatusKind; hint?: string; /** New nodes start here. */ default?: boolean }

export const DEFAULT_STATUSES: StatusDef[] = [
  { key: 'built', label: 'Built', color: '#3aa999', kind: 'resolved', hint: 'Decided and in the game' },
  { key: 'decided', label: 'Decided', color: '#62c07b', kind: 'resolved', hint: 'Settled, not built yet' },
  { key: 'conflict', label: 'Conflict', color: '#e5575f', kind: 'unresolved', hint: 'Two sources disagree' },
  { key: 'open', label: 'Open', color: '#ec8a3f', kind: 'unresolved', hint: 'Questions listed, no direction yet' },
  { key: 'leaning', label: 'Leaning', color: '#e3b844', kind: 'unresolved', hint: 'Has a direction, not locked' },
  { key: 'unexplored', label: 'Unexplored', color: '#6f6b7a', kind: 'unresolved', hint: 'Exists, nothing in it yet', default: true },
  { key: 'cut', label: 'Cut', color: '#45424e', kind: 'parked', hint: 'Parked or dropped, kept with a reason' },
];

export type Behavior = 'plain' | 'branch' | 'pillar' | 'term' | 'catalog' | 'entry' | 'evidence' | 'board';
export const BEHAVIORS: { key: Behavior; label: string; hint: string }[] = [
  { key: 'plain', label: 'Doc', hint: 'An ordinary node with a doc' },
  { key: 'branch', label: 'Branch', hint: 'Groups nodes; its own status is ignored' },
  { key: 'pillar', label: 'Pillar', hint: 'Other nodes can say they serve it' },
  { key: 'term', label: 'Glossary term', hint: 'Auto-linked wherever its title appears' },
  { key: 'catalog', label: 'Catalog', hint: 'Shows its entries as a table with fields' },
  { key: 'entry', label: 'Catalog entry', hint: 'A row in its parent catalog' },
  { key: 'evidence', label: 'Playtest finding', hint: 'Dated evidence that supports or contradicts nodes' },
  { key: 'board', label: 'Reference board', hint: 'Media laid out on a zoomable canvas, with captions' },
];

export interface TypeDef {
  key: string; label: string; behavior: Behavior; template?: string;
  /** Whether nodes of this type have a priority. Unset: docs, catalogs and catalog entries do. */
  priority?: boolean;
}

/** Behaviours that have a priority unless the type says otherwise. */
export const PRIORITY_BEHAVIORS: Behavior[] = ['plain', 'catalog', 'entry'];

export interface PriorityDef { key: string; label: string; color: string }

/** Highest first. */
export const DEFAULT_PRIORITIES: PriorityDef[] = [
  { key: 'high', label: 'High', color: '#e0705a' },
  { key: 'medium', label: 'Medium', color: '#c9a646' },
  { key: 'low', label: 'Low', color: '#6f8fb0' },
];

export const DEFAULT_TYPES: TypeDef[] = [
  { key: 'branch', label: 'Branch', behavior: 'branch' },
  { key: 'decision', label: 'Decision', behavior: 'plain', template: '## Question\n\nWhat exactly is being decided?\n\n## Options\n\n- **Option A.** What it is, what it costs.\n- **Option B.**\n\n## Decision\n\nNot decided yet.\n\n## Why\n\n## What it affects\n\n## Open questions\n\n- ' },
  { key: 'system', label: 'System', behavior: 'plain', template: '## Summary\n\nOne paragraph: what the system does for the player.\n\n## Rules\n\n## How it connects\n\n## Open questions\n\n- ' },
  { key: 'pillar', label: 'Pillar', behavior: 'pillar', template: 'One sentence the team can test a feature against.\n\n## What it means\n\n## What it rules out\n' },
  { key: 'term', label: 'Glossary term', behavior: 'term', template: 'Definition in one or two sentences.\n\n## Usage\n\n- Say: \n- Don\'t say: \n' },
  { key: 'catalog', label: 'Catalog', behavior: 'catalog', template: 'What this catalog lists and how entries are chosen.\n' },
  { key: 'entry', label: 'Catalog entry', behavior: 'entry' },
  { key: 'evidence', label: 'Playtest finding', behavior: 'evidence', template: '## What we saw\n\n## Sessions\n\n## What it suggests\n' },
  { key: 'board', label: 'Reference board', behavior: 'board', template: '' },
  { key: 'character', label: 'Character', behavior: 'plain', template: '## Who they are\n\n## Role in the story\n\n## Want and need\n\n## Look and voice\n' },
  { key: 'place', label: 'Place', behavior: 'plain', template: '## Summary\n\n## Rules and hazards\n\n## Story beats\n' },
  { key: 'note', label: 'Note', behavior: 'plain' },
];

let statuses: StatusDef[] = DEFAULT_STATUSES;
let types: TypeDef[] = DEFAULT_TYPES;
let priorities: PriorityDef[] = DEFAULT_PRIORITIES;

/** Called by the store when a bible loads or its settings change. */
export function setSchema(s?: StatusDef[], t?: TypeDef[], p?: PriorityDef[]) {
  statuses = s?.length ? s : DEFAULT_STATUSES;
  types = t?.length ? t : DEFAULT_TYPES;
  priorities = p?.length ? p : DEFAULT_PRIORITIES;
  injectStatusCss();
}

export const statusDefs = () => statuses;
export const typeDefs = () => types;
export const statusKeys = () => statuses.map((s) => s.key);
export const typeKeys = () => types.map((t) => t.key);
export const priorityDefs = () => priorities;

/** Priority info for a key, including keys no longer in the list (shown as-is, grey). */
export function priorityInfo(key: string): PriorityDef {
  return priorities.find((p) => p.key === key) ?? { key, label: key, color: '#6f6b7a' };
}
/** Sort rank: 0 is highest; nodes with no priority (or a removed one) sort last. */
export function priorityRank(key: string | undefined): number {
  const i = key ? priorities.findIndex((p) => p.key === key) : -1;
  return i < 0 ? priorities.length : i;
}
/** Whether a node type has a priority. */
export function typeHasPriority(t: TypeDef): boolean {
  return t.priority ?? PRIORITY_BEHAVIORS.includes(t.behavior);
}
export const hasPriority = (typeKey: string) => typeHasPriority(typeInfo(typeKey));

/** Status info for a key, including keys no longer in the list (shown as-is, grey). */
export function statusInfo(key: string): StatusDef {
  return statuses.find((s) => s.key === key) ?? { key, label: key, color: '#6f6b7a', kind: 'unresolved', hint: 'Not in this bible\'s status list' };
}
export const isParked = (key: string) => statusInfo(key).kind === 'parked';
export const isResolved = (key: string) => statusInfo(key).kind === 'resolved';
export const unresolvedKeys = () => statuses.filter((s) => s.kind === 'unresolved').map((s) => s.key);
export const parkedKeys = () => statuses.filter((s) => s.kind === 'parked').map((s) => s.key);
/** Status for new nodes: the one marked default, else the last unsettled one. */
export const defaultStatus = () =>
  statuses.find((s) => s.default)?.key ?? [...statuses].reverse().find((s) => s.kind === 'unresolved')?.key ?? statuses[0].key;
/** Status for reference material such as glossary terms and findings: the last settled one. */
export const settledStatus = () => [...statuses].reverse().find((s) => s.kind === 'resolved')?.key ?? statuses[0].key;
/** The label for the Cut page: the first parked status, if any. */
export const parkedLabel = () => statuses.find((s) => s.kind === 'parked')?.label ?? 'Parked';

export function typeInfo(key: string): TypeDef {
  return types.find((t) => t.key === key) ?? { key, label: key, behavior: 'plain' };
}
export const behaviorOf = (typeKey: string): Behavior => typeInfo(typeKey).behavior;
export const templateOf = (typeKey: string) => typeInfo(typeKey).template ?? '';
/** The first type with a behaviour, for places that create one (e.g. catalog entries). */
export const typeWith = (b: Behavior) => types.find((t) => t.behavior === b)?.key ?? b;

/** Status colours come from the bible, so the `.st-<key>` classes are generated. */
function injectStatusCss() {
  if (typeof document === 'undefined') return;
  let el = document.getElementById('status-css') as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement('style');
    el.id = 'status-css';
    document.head.appendChild(el);
  }
  const safe = (k: string) => k.replace(/[^a-z0-9_-]/gi, '');
  const color = (c: string) => (/^#[0-9a-f]{3,8}$/i.test(c) ? c : '#6f6b7a');
  el.textContent = [
    `:root { ${statuses.map((s) => `--st-${safe(s.key)}: ${color(s.color)};`).join(' ')} }`,
    ...statuses.map((s) => `.st-${safe(s.key)} { --c: var(--st-${safe(s.key)}); }`),
    ...priorities.map((p) => `.pr-${safe(p.key)} { --c: ${color(p.color)}; }`),
  ].join('\n');
}
