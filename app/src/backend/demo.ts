import type { Backend, CommitInfo, CommitResult, CompareResult, FileChange, RepoFile, User } from './types';
import { bytesFromB64, gitBlobSha } from './gitsha';

/**
 * Demo backend: a whole repo held in the browser, seeded with a sample bible.
 * Saves are real commits with history and diffs, kept in this browser only.
 */

interface Stored { text?: string; b64?: string }
interface DemoCommit extends CommitInfo { changes: { path: string; after: Stored | null }[] }
interface DemoState { files: Record<string, Stored>; commits: DemoCommit[] }

const KEY = 'gb.demo.v1';
const USER: User = { login: 'you', name: 'You' };

export interface SeedStep {
  daysAgo: number;
  author: { login: string; name: string };
  message: string;
  files: Record<string, string>;
}

const mime = (p: string) => (/\.svg$/i.test(p) ? 'image/svg+xml' : /\.png$/i.test(p) ? 'image/png' : /\.webp$/i.test(p) ? 'image/webp' : /\.jpe?g$/i.test(p) ? 'image/jpeg' : 'application/octet-stream');
const bytesOf = (s: Stored) => (s.b64 !== undefined ? bytesFromB64(s.b64) : new TextEncoder().encode(s.text ?? ''));
const shaOf = (s: Stored) => gitBlobSha(bytesOf(s));
const fakeSha = (n: number, msg: string) => {
  let h = 2166136261;
  for (const c of `${n}:${msg}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (Math.abs(h).toString(16).padStart(8, '0') + n.toString(16).padStart(4, '0')).padEnd(40, '0');
};

export class DemoBackend implements Backend {
  readonly kind = 'demo' as const;
  readonly label = 'Demo (this browser only)';
  readonly mediaEnabled = false;
  private st: DemoState;
  private urls = new Map<string, string>();

  constructor(seed: SeedStep[]) {
    this.st = DemoBackend.load() ?? DemoBackend.build(seed);
  }

  private static load(): DemoState | null {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? (JSON.parse(raw) as DemoState) : null;
    } catch { return null; }
  }

  private static build(seed: SeedStep[]): DemoState {
    const st: DemoState = { files: {}, commits: [] };
    const now = Date.now();
    seed.forEach((step, i) => {
      const changes = Object.entries(step.files).map(([path, text]) => {
        const after: Stored = text.startsWith('base64:') ? { b64: text.slice(7) } : { text };
        st.files[path] = after;
        return { path, after };
      });
      const parent = st.commits.length ? st.commits[st.commits.length - 1].sha : null;
      st.commits.push({
        sha: fakeSha(i, step.message), parent, message: step.message, author: step.author.name, authorLogin: step.author.login,
        date: new Date(now - step.daysAgo * 86400e3 - ((i * 7919) % 9) * 3600e3).toISOString(), changes,
      });
    });
    return st;
  }

  /** Start the demo over from the sample bible. */
  static reset() {
    try { localStorage.removeItem(KEY); } catch { /* ignore */ }
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith('db.')) localStorage.removeItem(k);
    } catch { /* ignore */ }
    try { indexedDB.deleteDatabase('designbible'); } catch { /* ignore */ }
  }

  private persist() {
    try { localStorage.setItem(KEY, JSON.stringify(this.st)); } catch { /* storage full or blocked: keep going in memory */ }
  }

  async me() { return USER; }
  loginUrl() { return null; }
  async logout() {}
  async head() { return this.st.commits[this.st.commits.length - 1].sha; }

  async loadDir(dir: string): Promise<RepoFile[]> {
    const pre = dir.replace(/\/$/, '') + '/';
    const out: RepoFile[] = [];
    for (const [path, f] of Object.entries(this.st.files)) {
      if (path.startsWith(pre) && f.text !== undefined) out.push({ path, sha: await shaOf(f), text: f.text });
    }
    return out;
  }

  async listDirs(dir: string): Promise<string[]> {
    const pre = dir ? dir.replace(/\/$/, '') + '/' : '';
    const names = new Set<string>();
    for (const path of Object.keys(this.st.files)) {
      if (!path.startsWith(pre)) continue;
      const rest = path.slice(pre.length).split('/');
      if (rest.length > 1) names.add(rest[0]);
    }
    return [...names].sort();
  }

  async readFile(path: string): Promise<RepoFile | null> {
    const f = this.st.files[path];
    if (!f) return null;
    return { path, sha: await shaOf(f), text: f.text ?? '' };
  }

  async binaryUrl(path: string, ref?: string) {
    const key = `${ref ?? 'head'}:${path}`;
    const cached = this.urls.get(key);
    if (cached) return cached;
    const f = ref ? this.at(path, ref) : this.st.files[path];
    if (!f) throw new Error(`Not found: ${path}`);
    const bytes = bytesOf(f);
    const url = URL.createObjectURL(new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: mime(path) }));
    this.urls.set(key, url);
    return url;
  }

  async commit(changes: FileChange[], message: string): Promise<CommitResult> {
    const conflicts = [];
    for (const c of changes) {
      const cur = this.st.files[c.path];
      const curSha = cur ? await shaOf(cur) : null;
      if (curSha !== c.baseSha) conflicts.push({ path: c.path, theirsText: cur?.text ?? null, theirsSha: curSha });
    }
    if (conflicts.length) return { ok: false, conflicts };
    const shas: Record<string, string | null> = {};
    const recorded: DemoCommit['changes'] = [];
    for (const c of changes) {
      if (c.delete) {
        delete this.st.files[c.path];
        shas[c.path] = null;
        recorded.push({ path: c.path, after: null });
      } else {
        const after: Stored = c.base64 !== undefined ? { b64: c.base64 } : { text: c.text ?? '' };
        this.st.files[c.path] = after;
        shas[c.path] = await shaOf(after);
        recorded.push({ path: c.path, after });
        for (const k of [...this.urls.keys()]) if (k === `head:${c.path}`) this.urls.delete(k);
      }
    }
    const parent = await this.head();
    const sha = fakeSha(this.st.commits.length, message + Date.now());
    this.st.commits.push({ sha, parent, message, author: USER.name, authorLogin: USER.login, date: new Date().toISOString(), changes: recorded });
    this.persist();
    return { ok: true, sha, shas };
  }

  private touches(c: DemoCommit, path: string) {
    const dir = path.replace(/\/$/, '') + '/';
    return c.changes.some((x) => x.path === path || x.path.startsWith(dir));
  }

  private info(c: DemoCommit): CommitInfo {
    const { changes: _changes, ...rest } = c;
    return rest;
  }

  async history(path: string, page = 1): Promise<CommitInfo[]> {
    const all = this.st.commits.filter((c) => this.touches(c, path)).reverse();
    return all.slice((page - 1) * 50, page * 50).map((c) => this.info(c));
  }

  async commitFiles(sha: string) {
    const i = this.st.commits.findIndex((c) => c.sha === sha);
    if (i < 0) return [];
    return this.st.commits[i].changes.map((x) => ({
      path: x.path,
      status: !x.after ? 'removed' : this.at(x.path, this.st.commits[i].parent ?? '') ? 'modified' : 'added',
    }));
  }

  /** A file as it was right after a commit. */
  private at(path: string, sha: string): Stored | null {
    let found: Stored | null = null;
    for (const c of this.st.commits) {
      for (const x of c.changes) if (x.path === path) found = x.after;
      if (c.sha === sha) return found;
    }
    return null;
  }

  async fileAt(path: string, sha: string) {
    const f = this.at(path, sha);
    return f ? (f.text ?? null) : null;
  }

  async compare(base: string): Promise<CompareResult> {
    const i = this.st.commits.findIndex((c) => c.sha === base);
    const after = i < 0 ? [] : this.st.commits.slice(i + 1);
    const files = new Map<string, string>();
    for (const c of after) for (const x of c.changes) files.set(x.path, x.after ? 'modified' : 'removed');
    return { commits: after.map((c) => this.info(c)), files: [...files].map(([path, status]) => ({ path, status })), head: await this.head() };
  }

  commitUrl() { return null; }
  async uploadMedia(): Promise<{ key: string }> { throw new Error('Large media isn\'t available in the demo.'); }
  mediaUrl() { return ''; }
}

