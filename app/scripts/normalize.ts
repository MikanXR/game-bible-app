// Re-writes every node file through the app's own serializer, so the first edit
// in the app produces a clean diff. Run: npx vite-node scripts/normalize.ts
import fs from 'node:fs';
import path from 'node:path';
import { parseNode, serializeNode } from '../src/model';

const root = path.resolve(__dirname, '../../bibles');
let n = 0;
for (const bible of fs.readdirSync(root)) {
  const dir = path.join(root, bible, 'nodes');
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.md'))) {
    const p = path.join(dir, f);
    const text = fs.readFileSync(p, 'utf8');
    const node = parseNode(text, p);
    const out = serializeNode(node.meta, node.body);
    if (out !== text) { fs.writeFileSync(p, out); n++; }
  }
}
console.log(`normalized ${n} files`);
