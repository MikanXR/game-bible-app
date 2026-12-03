import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { Tree, boardItemsOf, parseNode, serializeNode } from './model';

/** A tiny bible used by the tests below. */
const mk = (meta: Record<string, unknown>, body = '') =>
  parseNode(serializeNode({ created: '2026-01-01', ...meta } as never, body), `bibles/test/nodes/n.${meta.id}.md`);
const nodes = [
  mk({ id: 'vision', title: 'Vision & pillars', type: 'branch', status: 'unexplored', parent: null, order: 0 }),
  mk({ id: 'pillar', title: 'Readable at a glance', type: 'pillar', status: 'decided', parent: 'vision', order: 0 }, 'A pillar.'),
  mk({ id: 'combat', title: 'Combat', type: 'branch', status: 'unexplored', parent: null, order: 1 }),
  mk({ id: 'dodge1', title: 'Dodge timing', type: 'decision', status: 'open', parent: 'combat', order: 0, pillars: ['pillar'] }, 'How long the window is.'),
  mk({ id: 'stamin', title: 'Stamina', type: 'system', status: 'decided', parent: 'combat', order: 1, links: [{ rel: 'supports', to: 'dodge1' }] }, 'Stamina gates dodges.'),
  mk({ id: 'parry1', title: 'Parry', type: 'decision', status: 'cut', parent: 'combat', order: 2, cutReason: 'Too fiddly' }),
  mk({ id: 'term01', title: 'Window', type: 'term', status: 'decided', parent: 'combat', order: 3 }, 'The frames a dodge works in.'),
];

describe('node files', () => {
  it('parse and round-trip without changes in meaning', () => {
    for (const n of nodes) {
      const again = parseNode(serializeNode(n.meta, n.body), n.path);
      expect(again.meta).toEqual(n.meta);
      expect(again.body).toEqual(n.body);
    }
  });
});

/**
 * Checks the real bibles in a content repo: `BIBLE_REPO=../../my-bibles npm test`.
 * Skipped when no content repo is given.
 */
const repo = process.env.BIBLE_REPO ? path.resolve(process.env.BIBLE_REPO) : null;
const bibles = repo && fs.existsSync(path.join(repo, 'bibles')) ? fs.readdirSync(path.join(repo, 'bibles')) : [];
describe.skipIf(!bibles.length)('bibles in BIBLE_REPO', () => {
  for (const slug of bibles) {
    const dir = path.join(repo!, 'bibles', slug, 'nodes');
    if (!fs.existsSync(dir)) continue;
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md'));
    const real = files.map((f) => parseNode(fs.readFileSync(path.join(dir, f), 'utf8'), `bibles/${slug}/nodes/${f}`));

    it(`${slug}: every node parses and round-trips`, () => {
      for (const n of real) {
        const again = parseNode(serializeNode(n.meta, n.body), n.path);
        expect(again.meta).toEqual(n.meta);
        expect(again.body).toEqual(n.body);
      }
    });

    it(`${slug}: ids are unique, and every parent, link and pillar exists`, () => {
      const ids = new Set(real.map((n) => n.meta.id));
      expect(ids.size).toBe(real.length);
      for (const n of real) {
        if (n.meta.parent) expect(ids.has(n.meta.parent), `${n.meta.title} parent`).toBe(true);
        for (const l of n.meta.links ?? []) expect(ids.has(l.to), `${n.meta.title} → ${l.to}`).toBe(true);
        for (const p of n.meta.pillars ?? []) expect(ids.has(p), `${n.meta.title} pillar ${p}`).toBe(true);
      }
    });

    it(`${slug}: file names end with the node id, so paths never change`, () => {
      for (const n of real) expect(n.path.endsWith(`.${n.meta.id}.md`)).toBe(true);
    });
  }
});

describe('Tree', () => {
  const tree = new Tree(nodes);
  it('rolls up statuses of descendants, leaving out branches and terms', () => {
    const counts = tree.rollup('combat');
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    expect(total).toBe(2); // dodge and stamina; parry is cut, the term doesn't count
  });
  it('finds backlinks', () => {
    expect(tree.backlinks('dodge1').some((b) => b.rel === 'supports')).toBe(true);
  });
  it('hides cut nodes unless asked', () => {
    const all = tree.kids('combat', { includeCut: true }).length;
    expect(tree.kids('combat').length).toBeLessThan(all);
  });
});

describe('drafts', () => {
  it('keeps a trailing space or new line typed at the end of a saved doc', async () => {
    const store = await import('./store');
    const s = store.getState();
    const node = nodes[0];
    s.user = { login: 'test', name: 'Test' };
    s.bibleSlug = 'test';
    s.base = new Map([[node.meta.id, node]]);
    for (const tail of [' ', '\n', '\n\n- ']) {
      store.updateNode(node.meta.id, {}, node.body + tail);
      expect(store.getTree().get(node.meta.id)!.body).toBe(node.body + tail);
    }
    store.updateNode(node.meta.id, {}, node.body);
    expect(s.drafts.has(node.meta.id)).toBe(false);
  });
});

describe('deleting', () => {
  it('removes references to the deleted node from other nodes', async () => {
    const store = await import('./store');
    const s = store.getState();
    s.user = { login: 'test', name: 'Test' };
    s.bibleSlug = 'test';
    s.drafts.clear();
    s.base = new Map(nodes.map((n) => [n.meta.id, n]));
    const pillar = nodes.find((n) => n.meta.type === 'pillar' && nodes.some((o) => o.meta.pillars?.includes(n.meta.id)))!;
    store.deleteNode(pillar.meta.id);
    for (const n of store.getTree().byId.values()) expect(n.meta.pillars ?? []).not.toContain(pillar.meta.id);
  });
});

describe('boardItemsOf', () => {
  const board = (body: string, items?: unknown) => parseNode(serializeNode({ id: 'b', title: 'B', type: 'board', status: 'open', parent: null, order: 0, ...(items ? { items } : {}) } as never, body), 'b.md');

  it('reads media lines of an old text board as items and keeps the rest as notes', () => {
    const r = boardItemsOf(board('Intro line\n\nhttps://youtu.be/abc\n\n![shot](../assets/b/x.webp)\n\n```\nhttps://in.code/block\n```'));
    expect(r.legacy).toBe(true);
    expect(r.items.map((i) => i.media)).toEqual(['https://youtu.be/abc', '![shot](../assets/b/x.webp)']);
    expect(r.items[1].x).toBeGreaterThan(r.items[0].x);
    expect(r.body).toBe('Intro line\n\n```\nhttps://in.code/block\n```');
  });

  it('uses saved items as they are, and round-trips them', () => {
    const items = [{ id: 'q', media: 'https://x.test/a.png', caption: 'Hello', x: 10, y: -20, w: 300 }];
    const n = board('https://not.an/item', items);
    const r = boardItemsOf(n);
    expect(r.legacy).toBe(false);
    expect(r.items).toEqual(items);
    expect(r.body).toBe('https://not.an/item');
  });
});
