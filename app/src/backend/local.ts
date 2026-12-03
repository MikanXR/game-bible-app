import type { Backend, CommitInfo, CommitResult, CompareResult, FileChange, RepoFile, User } from './types';

/**
 * Development backend: the Vite dev server reads and writes the repo on disk and
 * runs git for history and commits (see localBackend.ts). Lets you try the whole
 * app before any Cloudflare or GitHub setup.
 */
export class LocalBackend implements Backend {
  readonly kind = 'local' as const;
  readonly label = 'Local repo';
  readonly mediaEnabled = true;

  private async get<T>(path: string, params: Record<string, string> = {}): Promise<T> {
    const q = new URLSearchParams(params).toString();
    const res = await fetch(`/local/${path}${q ? '?' + q : ''}`);
    if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
    return res.json();
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const res = await fetch(`/local/${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
    if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
    return res.json();
  }

  async me(): Promise<User | null> {
    const u = await this.get<User>('me');
    const override = localStorage.getItem('db.localUser');
    // Dev aid: localStorage.setItem('db.readOnly', '1') previews what a reader without GitHub sees.
    if (localStorage.getItem('db.readOnly') === '1') return { login: '', name: 'Reader', readOnly: true };
    return override ? { ...u, name: override, login: override.toLowerCase().replace(/\s+/g, '') } : u;
  }
  loginUrl() { return null; }
  async logout() {}
  head() { return this.get<{ sha: string }>('head').then((r) => r.sha); }
  loadDir(dir: string) { return this.get<RepoFile[]>('dir', { dir }); }
  listDirs(dir: string) { return this.get<string[]>('dirs', { dir }); }
  readFile(path: string) { return this.get<RepoFile | null>('file', { path }); }
  async binaryUrl(path: string, ref?: string) {
    return `/local/raw?${new URLSearchParams({ path, ...(ref ? { ref } : {}) })}`;
  }
  async commit(changes: FileChange[], message: string): Promise<CommitResult> {
    const me = await this.me();
    return this.post('commit', { changes, message, author: me });
  }
  history(path: string, page = 1) { return this.get<CommitInfo[]>('history', { path, page: String(page) }); }
  commitFiles(sha: string) { return this.get<{ path: string; status: string }[]>('files', { sha }); }
  fileAt(path: string, sha: string) { return this.get<string | null>('show', { path, sha }); }
  compare(base: string) { return this.get<CompareResult>('compare', { base }); }
  commitUrl() { return null; }
  async uploadMedia(file: Blob) {
    const res = await fetch('/local/media', { method: 'PUT', body: file, headers: { 'Content-Type': file.type } });
    if (!res.ok) throw new Error(await res.text());
    return res.json() as Promise<{ key: string }>;
  }
  mediaUrl(key: string) { return `/local/media/${key}`; }
}
