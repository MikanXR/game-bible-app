import { serializeNode, type NodeMeta } from '../model';
import type { SeedStep } from '../backend/demo';

/**
 * The demo's sample bible: "Tidewatch", an invented game. Built at start-up so dates are recent,
 * and replayed as a handful of commits by two made-up teammates so History and Changes have
 * something to show.
 */

const B = 'bibles/tidewatch';
const MAYA = { login: 'maya', name: 'Maya' };
const JONAH = { login: 'jonah', name: 'Jonah' };

function day(daysAgo: number): string {
  const d = new Date(Date.now() - daysAgo * 86400e3);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

interface N { meta: NodeMeta; body: string }
const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const pathOf = (n: N) => `${B}/nodes/${slug(n.meta.title)}.${n.meta.id}.md`;
const text = (n: N) => serializeNode(n.meta, n.body);

let order = 0;
function node(id: string, title: string, type: string, status: string, parent: string | null, extra: Partial<NodeMeta> = {}, body = ''): N {
  order += 10;
  return { meta: { id, title, type, status, parent, order, ...extra, created: day(21) } as NodeMeta, body: body.trim() + (body.trim() ? '\n' : '') };
}

// ---- Art for the mood board (SVG, so it ships inside the page) ----
const svg = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" width="640" height="400">${inner}</svg>\n`;
const ART: Record<string, string> = {
  'lighthouse-at-night.svg': svg(`<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b1426"/><stop offset="1" stop-color="#1d3150"/></linearGradient><linearGradient id="b" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffe9a8" stop-opacity=".85"/><stop offset="1" stop-color="#ffe9a8" stop-opacity="0"/></linearGradient></defs><rect width="640" height="400" fill="url(#s)"/><g fill="#fff" opacity=".7"><circle cx="60" cy="50" r="1.5"/><circle cx="140" cy="90" r="1"/><circle cx="520" cy="40" r="1.5"/><circle cx="590" cy="120" r="1"/><circle cx="420" cy="70" r="1"/></g><path d="M262 120 L640 40 L640 210 Z" fill="url(#b)"/><rect y="300" width="640" height="100" fill="#0e1b2e"/><path d="M0 300 Q160 285 320 300 T640 300 V400 H0Z" fill="#132640"/><path d="M180 300 L230 250 L330 250 L380 300 Z" fill="#26303d"/><path d="M240 250 L250 120 L274 120 L284 250 Z" fill="#e9e4d8"/><path d="M246 200 L280 200 L282 220 L244 220 Z M248 160 L277 160 L278 176 L247 176 Z" fill="#b5413b"/><rect x="246" y="100" width="32" height="20" fill="#ffe9a8"/><path d="M240 100 L262 84 L284 100 Z" fill="#26303d"/>`),
  'fog-bank.svg': svg(`<defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9fb2bf"/><stop offset="1" stop-color="#5f7686"/></linearGradient></defs><rect width="640" height="400" fill="url(#f)"/><g fill="#dfe7ec"><ellipse cx="120" cy="230" rx="220" ry="40" opacity=".55"/><ellipse cx="460" cy="200" rx="260" ry="46" opacity=".5"/><ellipse cx="320" cy="290" rx="380" ry="50" opacity=".6"/></g><path d="M400 250 L430 205 L436 250 Z M436 250 L436 200 L470 250 Z" fill="#3d4b55" opacity=".55"/><path d="M380 252 L490 252 L478 268 L392 268 Z" fill="#3d4b55" opacity=".55"/><rect y="320" width="640" height="80" fill="#4b6170"/><path d="M0 320 Q80 312 160 320 T320 320 T480 320 T640 320 V330 H0Z" fill="#6c8494"/>`),
  'lens-study.svg': svg(`<rect width="640" height="400" fill="#f3efe6"/><g stroke="#2b2b2b" stroke-width="2" fill="none"><path d="M40 200 H250"/><path d="M330 200 L600 110 M330 200 L600 200 M330 200 L600 290" stroke="#c48a1c" stroke-width="3"/><path d="M290 110 Q340 200 290 290 Q240 200 290 110 Z" fill="#cfe3ea"/></g><g font-family="Georgia, serif" font-size="18" fill="#2b2b2b"><text x="40" y="186">lamp</text><text x="260" y="330">splitter lens</text><text x="520" y="100">north channel</text><text x="520" y="330">south reef</text></g><circle cx="40" cy="200" r="8" fill="#c48a1c"/>`),
  'island-chart.svg': svg(`<rect width="640" height="400" fill="#e8dcc2"/><g fill="#c9b78f" stroke="#6b5a3a" stroke-width="2"><path d="M90 120 Q140 70 210 100 T260 170 Q220 230 150 210 T90 120Z"/><path d="M380 230 Q430 180 510 210 T560 300 Q500 350 430 320 T380 230Z"/><path d="M300 80 Q330 60 360 80 T350 130 Q320 140 300 120Z"/></g><g stroke="#6b5a3a" stroke-dasharray="6 6" fill="none" stroke-width="2"><path d="M30 360 Q200 260 320 250 T610 60"/></g><circle cx="330" cy="100" r="7" fill="#b5413b"/><g font-family="Georgia, serif" font-size="16" fill="#4a3d26"><text x="110" y="160">Gull Rock</text><text x="420" y="270">The Shallows</text><text x="342" y="96">Lamp</text><text x="40" y="385">shipping lane</text></g><g transform="translate(570 340)" stroke="#4a3d26" fill="none"><circle r="26"/><path d="M0 -30 V30 M-30 0 H30"/></g>`),
};
const b64 = (s: string) => btoa(unescape(encodeURIComponent(s)));

export function buildSeed(): SeedStep[] {
  order = 0;
  // ---- Top-level branches ----
  const vision = node('vision', 'Vision & pillars', 'branch', 'unexplored', null, {}, 'The pitch, the pillars, and what the game is not.');
  const loop = node('loop01', 'Core loop', 'branch', 'unexplored', null);
  const beam = node('beam01', 'Beam & lenses', 'branch', 'unexplored', null);
  const sea = node('sea001', 'Ships & sea', 'branch', 'unexplored', null);
  const world = node('world1', 'World & story', 'branch', 'unexplored', null);
  const art = node('art001', 'Art & audio', 'branch', 'unexplored', null);
  const tests = node('tests1', 'Playtests', 'branch', 'unexplored', null, {}, 'Findings from playtests, linked to the nodes they bear on.');
  const gloss = node('gloss1', 'Glossary', 'branch', 'unexplored', null, {}, 'Defined terms. Each one is linked automatically wherever it appears.');

  // ---- Vision ----
  const pitch = node('pitch1', 'Elevator pitch', 'note', 'decided', 'vision', { priority: 'high' }, `
You keep the last lighthouse on a drifting archipelago. Each night, ships try to reach harbour through fog
and shifting tides, and the only thing you control is the beam: bend it, split it and colour it with lenses
to show them the way.

Short nights, hand-made puzzles, and a quiet story told through the keeper's log.`);
  const pLight = node('plight', 'Light is the only verb', 'pillar', 'decided', 'vision', {}, `
Everything the player does at night is done with the beam. No direct control of ships, no menus mid-night.
If a feature needs another verb, it belongs in the day.`);
  const pBox = node('pboxx1', 'Every night is a puzzle box', 'pillar', 'decided', 'vision', {}, `
Each night is a small, complete puzzle with a clear goal and a satisfying solve. Systemic, but authored.`);
  const pCalm = node('pcalm1', 'Calm, never cozy', 'pillar', 'leaning', 'vision', {}, `
Quiet and melancholy, not saccharine. Tension comes from the sea, never from timers shouting at you.`);
  const not = node('notit1', 'What Tidewatch is not', 'note', 'decided', 'vision', {}, `
- Not a management sim: there's no economy to optimise.
- Not a horror game, even when the fog is thick.
- Not endless: around 25 nights, then it ends.`);

  // ---- Beam & lenses ----
  const rules = node('rules1', 'Beam rules', 'system', 'built', 'beam01', { scope: 'slice', priority: 'high', pillars: ['plight'],
    statusLog: [{ status: 'leaning', at: day(21), by: 'maya' }, { status: 'built', at: day(5), by: 'maya', note: 'Prototype reads well in tests' }] }, `
The lamp turns once per [[Tide clock]] tick. The beam travels in straight lines until it meets a lens, a
cliff or fog.

| Meets | Result |
| --- | --- |
| Lens | Bends, splits or colours, depending on the lens |
| Cliff | Stops |
| Fog | Loses half its reach |

A ship moves toward the brightest beam it can see. Two beams on one ship cancel out, so it stops.`);
  const lenses = node('lenses', 'Lens types', 'catalog', 'leaning', 'beam01', { scope: 'slice', priority: 'high', pillars: ['plight', 'pboxx1'],
    schema: [{ key: 'effect', label: 'Effect', type: 'longtext' }, { key: 'unlock', label: 'Unlock', type: 'text' }, { key: 'nights', label: 'First night', type: 'number' }] },
    'Every lens the keeper can place in the lamp room.');
  const lMirror = node('lmirr1', 'Mirror', 'entry', 'built', 'lenses', { fields: { effect: 'Turns the beam 90 degrees.', unlock: 'Start', nights: 1 } });
  const lSplit = node('lsplit', 'Splitter', 'entry', 'built', 'lenses', { fields: { effect: 'Splits the beam in two, each at half brightness.', unlock: 'Night 3', nights: 3 } });
  const lPrism = node('lprism', 'Prism', 'entry', 'decided', 'lenses', { fields: { effect: 'Colours the beam. Some ships only follow one colour.', unlock: 'Night 8', nights: 8 } });
  const lFog = node('lfog01', 'Fog lamp', 'entry', 'unexplored', 'lenses', { fields: { effect: 'Short, wide beam that ignores fog.', unlock: '?', nights: 14 } });
  const lDim = node('ldim01', 'Dimmer', 'entry', 'cut', 'lenses', { fields: { effect: 'Halves brightness.', unlock: 'Night 5', nights: 5 }, cutReason: 'The splitter already does this, and it was confusing to have both.' });
  const colours = node('colour', 'Beam colours', 'decision', 'open', 'beam01', { scope: 'launch', priority: 'medium', pillars: ['plight'],
    links: [{ rel: 'depends', to: 'lprism' }] }, `
## Question

Do colours carry meaning (some ships follow only red), or are they purely for mood?

## Options

1. **Meaningful:** more puzzle depth, but colour-blind players need a second cue (pattern or pulse).
2. **Mood only:** simpler, and the art team gets free rein.

Leaning toward 1, with a pulse pattern per colour.`);

  // ---- Core loop ----
  const night = node('night1', 'Night loop', 'system', 'decided', 'loop01', { scope: 'slice', priority: 'high', pillars: ['plight', 'pboxx1'],
    links: [{ rel: 'depends', to: 'rules1' }, { rel: 'depends', to: 'tides1' }] }, `
1. Dusk: read the keeper's log and the shipping forecast.
2. Night: ships appear on the horizon. Place lenses and turn the lamp to guide them in.
3. Dawn: count who made it home. Write in the log.

Each night is 5–8 minutes.`);
  const dayLoop = node('dayl01', 'Day loop: repairs and letters', 'system', 'leaning', 'loop01', { scope: 'launch', priority: 'medium', pillars: ['pcalm1'] }, `
Between nights the keeper repairs the lamp, grinds new lenses and reads letters from the mainland.
No timers; the day ends when you climb the stairs.`);
  const failure = node('fail01', 'When a ship is lost', 'decision', 'conflict', 'loop01', { scope: 'slice', priority: 'high', pillars: ['pcalm1'],
    links: [{ rel: 'affects', to: 'night1' }],
    statusLog: [{ status: 'open', at: day(21), by: 'maya' }, { status: 'conflict', at: day(2), by: 'jonah', note: 'Playtest pushed the other way' }] }, `
## Question

What happens when a ship hits the rocks?

## Positions

- **Lost for good (Maya):** the log remembers it. Stakes are what make the calm meaningful.
- **Rewind the night (Jonah):** playtesters restarted anyway; a permanent loss felt punishing, not sad.

See [[Tide timer causes panic]].`);
  const pirates = node('pirat1', 'Pirate raids', 'decision', 'cut', 'loop01', { cutReason: 'Breaks "Light is the only verb" and "Calm, never cozy".' },
    'Pirate ships that you blind with the beam to drive them off.');

  // ---- Ships & sea ----
  const ships = node('ships1', 'Ships', 'catalog', 'leaning', 'sea001', { priority: 'medium',
    schema: [{ key: 'follows', label: 'Follows', type: 'text' }, { key: 'speed', label: 'Speed', type: 'number' }, { key: 'notes', label: 'Notes', type: 'longtext' }] },
    'Every kind of ship that comes in from the dark.');
  const skiff = node('skiff1', 'Fishing skiff', 'entry', 'built', 'ships1', { fields: { follows: 'Any beam', speed: 2, notes: 'The first ship. Forgiving.' } });
  const packet = node('packet', 'Mail packet', 'entry', 'decided', 'ships1', { fields: { follows: 'Brightest beam only', speed: 3, notes: 'Carries the letters for the day loop.' } });
  const barque = node('barque', 'Ghost barque', 'entry', 'open', 'ships1', { fields: { follows: 'Red only', speed: 1, notes: 'Only seen in fog. Is it real?' } });
  const tides = node('tides1', 'Tides', 'system', 'leaning', 'sea001', { scope: 'slice', priority: 'high', pillars: ['pboxx1', 'pcalm1'],
    links: [{ rel: 'affects', to: 'night1' }],
    needsReview: [{ from: 'fail01', at: day(2), by: 'jonah', reason: 'Status changed to Conflict' }] }, `
The [[Tide clock]] raises and lowers the water every few minutes, opening and closing channels between islands.
The player sees the next tide coming on the clock face, never a countdown.`);
  const fog = node('fog001', 'Fog', 'system', 'unexplored', 'sea001', { scope: 'launch', priority: 'low', pillars: ['pboxx1'] });

  // ---- World ----
  const keeper = node('keeper', 'The keeper', 'character', 'leaning', 'world1', { priority: 'medium', pillars: ['plight', 'pcalm1'] }, `
Sixty-ish, alone, came to the island after something on the mainland went wrong. We learn what through the
letters, slowly. Never seen up close; we see the keeper's hands and the log.`);
  const isles = node('isles1', 'The archipelago', 'place', 'open', 'world1', {}, `
Seven islands that drift a little each night. The chart in the lamp room is always slightly wrong.`);
  const letters = node('letter', 'Letters from the mainland', 'decision', 'open', 'world1', { scope: 'later', priority: 'low', pillars: ['pcalm1'], links: [{ rel: 'depends', to: 'packet' }] }, `
Story arrives with the mail packet. If the packet is lost, so is that day's letter. Too punishing?`);

  // ---- Art & audio ----
  const board = node('mood01', 'Mood board', 'board', 'leaning', 'art001', {
    items: [
      { id: 'i1', media: '![Lighthouse at night](assets/mood01/lighthouse-at-night.svg)', caption: 'Warm lamp against a cold, deep sky. The beam is the brightest thing on screen.', x: 0, y: 0, w: 420 },
      { id: 'i2', media: '![Fog bank](assets/mood01/fog-bank.svg)', caption: 'Fog flattens everything. Ships read as silhouettes only.', x: 460, y: 40, w: 340 },
      { id: 'i3', media: '![Lens study](assets/mood01/lens-study.svg)', caption: 'UI reference: diagrams like an old optics textbook.', x: 60, y: 340, w: 340 },
      { id: 'i4', media: '![Island chart](assets/mood01/island-chart.svg)', caption: 'The lamp-room chart. Paper, ink and a slightly wrong coastline.', x: 450, y: 330, w: 360 },
    ] });
  const artDir = node('artdir', 'Art direction', 'note', 'leaning', 'art001', { pillars: ['pcalm1'] }, `
Flat shapes, soft gradients, one warm light source. Night is navy, not black. See [[Mood board]].`);
  const sound = node('sound1', 'Sound of the lamp', 'note', 'unexplored', 'art001', { pillars: ['pcalm1'] });

  // ---- Playtests ----
  const pt1 = node('pt0001', 'Players read split beams easily', 'evidence', 'decided', 'tests1', { date: day(9), session: 'Paper prototype #2',
    links: [{ rel: 'supports', to: 'rules1' }] }, `
Five of six players solved the first splitter night without help. The one who didn't thought the lens was decoration.`);
  const pt2 = node('pt0002', 'Tide timer causes panic', 'evidence', 'open', 'tests1', { date: day(3), session: 'Digital build 0.3',
    links: [{ rel: 'contradicts', to: 'pcalm1' }, { rel: 'affects', to: 'tides1' }] }, `
With a visible countdown, players rushed and lost ships, then restarted. Without it (clock face only), nobody
mentioned time at all.`);

  // ---- Glossary ----
  const tBeam = node('tbeam1', 'Beam', 'term', 'decided', 'gloss1', { aliases: ['beams'] }, 'The light from the lamp, after any lenses.');
  const tLens = node('tlens1', 'Lens', 'term', 'decided', 'gloss1', { aliases: ['lenses'] }, 'A piece of glass placed in the lamp room that changes the beam. See [[Lens types]].');
  const tClock = node('tclock', 'Tide clock', 'term', 'decided', 'gloss1', { aliases: ['tide clocks'], avoid: ['timer', 'countdown'] }, 'The clock face in the lamp room that shows when the water will turn.');
  const tLog = node('tlog01', "Keeper's log", 'term', 'leaning', 'gloss1', { aliases: ['the log'] }, 'The journal written at dawn. Holds the story, and every ship that was lost.');

  const all = [vision, loop, beam, sea, world, art, tests, gloss, pitch, pLight, pBox, pCalm, not, rules, lenses, lMirror, lSplit, lPrism, lFog, lDim, colours,
    night, dayLoop, failure, pirates, ships, skiff, packet, barque, tides, fog, keeper, isles, letters, board, artDir, sound, pt1, pt2, tBeam, tLens, tClock, tLog];

  const bibleYaml = `name: Tidewatch
tagline: Keep the last lighthouse. Guide ships home with nothing but light.
logo: symbol:lighthouse
members:
- login: maya
  name: Maya
- login: jonah
  name: Jonah
- login: you
  name: You
`;

  const comments = (id: string, list: unknown[]) => ({ [`${B}/comments/${id}.json`]: JSON.stringify(list, null, 2) + '\n' });
  const iso = (d: number) => new Date(Date.now() - d * 86400e3).toISOString();

  // ---- History: the bible as it was first written, then four later edits ----
  const early = (n: N, patch: Partial<NodeMeta>, body?: string): N => ({ meta: { ...n.meta, ...patch }, body: body ?? n.body });
  const later = new Set([pt1, pt2, board, failure, rules, tides, colours]);
  const first: Record<string, string> = { [`${B}/bible.yaml`]: bibleYaml };
  for (const n of all) if (!later.has(n)) first[pathOf(n)] = text(n);
  first[pathOf(rules)] = text(early(rules, { status: 'leaning', statusLog: [{ status: 'leaning', at: day(21), by: 'maya' }] }));
  first[pathOf(failure)] = text(early(failure, { status: 'open', statusLog: [{ status: 'open', at: day(21), by: 'maya' }] }, `
## Question

What happens when a ship hits the rocks? Lost for good, or rewind the night?`));
  first[pathOf(tides)] = text(early(tides, { needsReview: undefined }));
  first[pathOf(colours)] = text(early(colours, { links: undefined }));

  const assets: Record<string, string> = {};
  for (const [name, s] of Object.entries(ART)) assets[`${B}/assets/mood01/${name}`] = 'base64:' + b64(s);

  return [
    { daysAgo: 21, author: MAYA, message: 'Create design bible: Tidewatch', files: first },
    { daysAgo: 9, author: JONAH, message: 'Paper prototype #2 findings', files: { [pathOf(pt1)]: text(pt1), [pathOf(colours)]: text(colours) } },
    { daysAgo: 5, author: MAYA, message: 'Beam rules are in the build', files: { [pathOf(rules)]: text(rules), ...comments('lenses', [
      { id: 'c1', author: 'jonah', authorName: 'Jonah', at: iso(6), text: 'Do we need five lenses for launch? The dimmer and the splitter overlap.', resolved: true,
        replies: [{ id: 'r1', author: 'maya', authorName: 'Maya', at: iso(5), text: 'Agreed, cutting the dimmer.' }] },
    ]) } },
    { daysAgo: 3, author: JONAH, message: 'Build 0.3 playtest: tide timer', files: { [pathOf(pt2)]: text(pt2) } },
    { daysAgo: 2, author: JONAH, message: 'When a ship is lost: conflict after playtest', files: { [pathOf(failure)]: text(failure), [pathOf(tides)]: text(tides), ...comments('fail01', [
      { id: 'c2', author: 'jonah', authorName: 'Jonah', at: iso(2), text: 'Everyone restarted after losing a ship. I think a rewind is kinder and keeps the calm.', assignee: 'maya',
        replies: [{ id: 'r2', author: 'maya', authorName: 'Maya', at: iso(1), text: 'Restarting might be the timer, not the loss. Can we retest with the clock face only?' }] },
    ]) } },
    { daysAgo: 1, author: MAYA, message: 'Mood board', files: { [pathOf(board)]: text(board), ...assets } },
  ];
}
