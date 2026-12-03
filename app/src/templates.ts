import type { FieldDef, NodeType } from './model';

export const DEFAULT_CATALOG_SCHEMA: FieldDef[] = [{ key: 'summary', label: 'Summary', type: 'longtext' }];

/** Branches a brand-new bible starts with. Trim freely. */
export const SKELETON: { title: string; type: NodeType; body?: string; children?: { title: string; type: NodeType }[] }[] = [
  { title: 'Vision & pillars', type: 'branch', body: 'The pitch, the pillars, and what the game is not.',
    children: [{ title: 'Elevator pitch', type: 'note' }, { title: 'Target players', type: 'note' }] },
  { title: 'Core loop', type: 'branch' },
  { title: 'Systems', type: 'branch' },
  { title: 'Progression & economy', type: 'branch' },
  { title: 'World & narrative', type: 'branch' },
  { title: 'Levels & places', type: 'branch' },
  { title: 'Art direction', type: 'branch', children: [{ title: 'Mood board', type: 'board' }] },
  { title: 'Audio direction', type: 'branch', children: [{ title: 'Sound references', type: 'board' }] },
  { title: 'UI & UX', type: 'branch' },
  { title: 'Onboarding', type: 'branch' },
  { title: 'Playtests', type: 'branch', body: 'Findings from playtests, linked to the nodes they bear on.' },
  { title: 'Glossary', type: 'branch', body: 'Defined terms. Each one is linked automatically wherever it appears.' },
];
