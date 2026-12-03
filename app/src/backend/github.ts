import type {
  Backend, CommitInfo, CommitResult, CompareResult, Conflict, FileChange, RepoFile, User,
} from './types';
import { bytesFromB64, gitBlobSha } from './gitsha';

/**
 * Talks to GitHub through the Worker's /gh proxy. The Worker adds the signed-in
 * user's token server-side, so the token never reaches this page's JavaScript.
 */
export class GitHubBackend implements Backend {
  readonly kind = 'github' as const;
  readonly label: string;
  readonly mediaEnabled: boolean;
  private blobCache = new Map<string, string>();

  constructor(private cfg: { owner: string; repo: string; branch: string; mediaEnabled: boolean; readOnly?: boolean; email?: string | null }) {
    this.label = `${cfg.owner}/${cfg.repo}`;
    this.mediaEnabled = cfg.mediaEnabled;
  }

  private get repoPath() { return `/gh/repos/${this.cfg.owner}/${this.cfg.repo}`; }

  private async api<T>(path: string, init: RequestInit = {}, accept = 'application/vnd.github+json'): Promise<T> {
    const res = await fetch(path, {
      ...init,
      credentials: 'same-origin',
      headers: { Accept: accept, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    });
    if (!res.ok) {
      const err = new Error(`GitHub ${res.status}: ${await res.text().catch(() => '')}`) as Error & { status: number };
      err.status = res.status;
      throw err;
    }
    if (accept.includes('raw')) return (await res.text()) as unknown as T;
    return (await res.json()) as T;
  }

  private async gql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
    const r = await this.api<{ data: T; errors?: { message: string }[] }>('/gh/graphql', {
      method: 'POST', body: JSON.stringify({ query, variables }),
    });
    if (r.errors?.length) throw new Error(r.errors.map((e) => e.message).join('; '));
    return r.data;
  }

  async me(): Promise<User | null> {
    try {
      const u = await this.api<{ login: string; name: string | null; avatar_url: string }>('/gh/user');
      return { login: u.login, name: u.name || u.login, avatarUrl: u.avatar_url };
    } catch (e) {
      if ((e as { status?: number }).status === 401) {
        return this.cfg.readOnly ? { login: '', name: this.cfg.email || 'Reader', readOnly: true } : null;
      }
      throw e;
    }
  }

  loginUrl() { return `/auth/login?return=${encodeURIComponent(location.pathname + location.hash)}`; }
  async logout() { await fetch('/auth/logout', { method: 'POST', credentials: 'same-origin' }); }

  async head(): Promise<string> {
    const r = await this.api<{ object: { sha: string } }>(`${this.repoPath}/git/ref/heads/${this.cfg.branch}`);
    return r.object.sha;
  }

  async listDirs(dir: string): Promise<string[]> {
    const data = await this.gql<{ repository: { object: { entries: { name: string; type: string }[] } | null } }>(
      `query($o:String!,$r:String!,$e:String!){repository(owner:$o,name:$r){object(expression:$e){... on Tree{entries{name type}}}}}`,
      { o: this.cfg.owner, r: this.cfg.repo, e: `${this.cfg.branch}:${dir}` },
    );
    return (data.repository.object?.entries ?? []).filter((e) => e.type === 'tree').map((e) => e.name);
  }

  async loadDir(dir: string): Promise<RepoFile[]> {
    type Entry = { name: string; type: string; object: { oid?: string; text?: string | null; isBinary?: boolean; entries?: Entry[] } | null };
    const blob = `... on Blob{oid text isBinary}`;
    const data = await this.gql<{ repository: { object: { entries: Entry[] } | null } }>(
      `query($o:String!,$r:String!,$e:String!){repository(owner:$o,name:$r){object(expression:$e){... on Tree{entries{name type object{${blob} ... on Tree{entries{name type object{${blob}}}}}}}}}}`,
      { o: this.cfg.owner, r: this.cfg.repo, e: `${this.cfg.branch}:${dir}` },
    );
    const out: RepoFile[] = [];
    const walk = (entries: Entry[], prefix: string) => {
      for (const e of entries) {
        const p = `${prefix}/${e.name}`;
        if (e.type === 'blob' && e.object && !e.object.isBinary && e.object.text != null) {
          out.push({ path: p, sha: e.object.oid!, text: e.object.text });
        } else if (e.type === 'tree' && e.object?.entries) walk(e.object.entries, p);
      }
    };
    walk(data.repository.object?.entries ?? [], dir);
    return out;
  }

  async readFile(path: string): Promise<RepoFile | null> {
    const data = await this.gql<{ repository: { object: { oid: string; text: string | null } | null } }>(
      `query($o:String!,$r:String!,$e:String!){repository(owner:$o,name:$r){object(expression:$e){... on Blob{oid text}}}}`,
      { o: this.cfg.owner, r: this.cfg.repo, e: `${this.cfg.branch}:${path}` },
    );
    const o = data.repository.object;
    return o && o.text != null ? { path, sha: o.oid, text: o.text } : null;
  }

  async binaryUrl(path: string, ref?: string): Promise<string> {
    const key = `${ref ?? this.cfg.branch}:${path}`;
    const hit = this.blobCache.get(key);
    if (hit) return hit;
    const res = await fetch(`${this.repoPath}/contents/${encodeURI(path)}?ref=${encodeURIComponent(ref ?? this.cfg.branch)}`, {
      credentials: 'same-origin', headers: { Accept: 'application/vnd.github.raw' },
    });
    if (!res.ok) throw new Error(`Could not load ${path} (${res.status})`);
    const url = URL.createObjectURL(await res.blob());
    this.blobCache.set(key, url);
    return url;
  }

  /** Current blob ids (and text) at the branch head for a set of paths, in one query. */
  private async currentBlobs(paths: string[]): Promise<Map<string, { sha: string; text: string | null } | null>> {
    const out = new Map<string, { sha: string; text: string | null } | null>();
    for (let i = 0; i < paths.length; i += 60) {
      const slice = paths.slice(i, i + 60);
      const fields = slice.map((p, j) =>
        `f${j}: object(expression: ${JSON.stringify(`${this.cfg.branch}:${p}`)}) { ... on Blob { oid text } }`).join('\n');
      const data = await this.gql<{ repository: Record<string, { oid: string; text: string | null } | null> }>(
        `query($o:String!,$r:String!){repository(owner:$o,name:$r){${fields}}}`,
        { o: this.cfg.owner, r: this.cfg.repo },
      );
      slice.forEach((p, j) => {
        const o = data.repository[`f${j}`];
        out.set(p, o ? { sha: o.oid, text: o.text } : null);
      });
    }
    return out;
  }

  async commit(changes: FileChange[], message: string): Promise<CommitResult> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const current = await this.currentBlobs(changes.map((c) => c.path));
      const conflicts: Conflict[] = [];
      for (const c of changes) {
        const cur = current.get(c.path) ?? null;
        const curSha = cur?.sha ?? null;
        if (curSha !== c.baseSha) {
          // Someone else already wrote exactly what we are writing: not a conflict.
          const ours = c.delete ? null : c.text != null ? await gitBlobSha(c.text) : await gitBlobSha(bytesFromB64(c.base64!));
          if (ours !== curSha) conflicts.push({ path: c.path, theirsText: cur?.text ?? null, theirsSha: curSha });
        }
      }
      if (conflicts.length) return { ok: false, conflicts };

      const headSha = await this.head();
      const headCommit = await this.api<{ tree: { sha: string } }>(`${this.repoPath}/git/commits/${headSha}`);
      const tree: { path: string; mode: string; type: string; sha?: string | null; content?: string }[] = [];
      const shas: Record<string, string | null> = {};
      for (const c of changes) {
        if (c.delete) { tree.push({ path: c.path, mode: '100644', type: 'blob', sha: null }); shas[c.path] = null; continue; }
        if (c.text != null) {
          tree.push({ path: c.path, mode: '100644', type: 'blob', content: c.text });
          shas[c.path] = await gitBlobSha(c.text);
        } else {
          const b = await this.api<{ sha: string }>(`${this.repoPath}/git/blobs`, {
            method: 'POST', body: JSON.stringify({ content: c.base64, encoding: 'base64' }),
          });
          tree.push({ path: c.path, mode: '100644', type: 'blob', sha: b.sha });
          shas[c.path] = b.sha;
        }
      }
      const newTree = await this.api<{ sha: string }>(`${this.repoPath}/git/trees`, {
        method: 'POST', body: JSON.stringify({ base_tree: headCommit.tree.sha, tree }),
      });
      const newCommit = await this.api<{ sha: string }>(`${this.repoPath}/git/commits`, {
        method: 'POST', body: JSON.stringify({ message, tree: newTree.sha, parents: [headSha] }),
      });
      try {
        await this.api(`${this.repoPath}/git/refs/heads/${this.cfg.branch}`, {
          method: 'PATCH', body: JSON.stringify({ sha: newCommit.sha, force: false }),
        });
        return { ok: true, sha: newCommit.sha, shas };
      } catch (e) {
        // The branch moved between our check and our write: check again.
        if ((e as { status?: number }).status !== 422) throw e;
      }
    }
    throw new Error('The repository kept changing while saving. Try again.');
  }

  async history(path: string, page = 1): Promise<CommitInfo[]> {
    type C = { sha: string; html_url: string; parents: { sha: string }[]; author: { login: string } | null;
      commit: { message: string; author: { name: string; date: string } } };
    const list = await this.api<C[]>(`${this.repoPath}/commits?sha=${this.cfg.branch}&path=${encodeURIComponent(path)}&per_page=50&page=${page}`);
    return list.map((c) => ({
      sha: c.sha, parent: c.parents[0]?.sha ?? null, message: c.commit.message,
      author: c.commit.author.name, authorLogin: c.author?.login, date: c.commit.author.date, url: c.html_url,
    }));
  }

  async commitFiles(sha: string): Promise<{ path: string; status: string }[]> {
    const r = await this.api<{ files?: { filename: string; status: string }[] }>(`${this.repoPath}/commits/${sha}`);
    return (r.files ?? []).map((f) => ({ path: f.filename, status: f.status }));
  }

  async fileAt(path: string, sha: string): Promise<string | null> {
    try {
      return await this.api<string>(`${this.repoPath}/contents/${encodeURI(path)}?ref=${sha}`, {}, 'application/vnd.github.raw');
    } catch (e) {
      if ((e as { status?: number }).status === 404) return null;
      throw e;
    }
  }

  async compare(base: string): Promise<CompareResult> {
    type C = { sha: string; html_url: string; parents: { sha: string }[]; author: { login: string } | null;
      commit: { message: string; author: { name: string; date: string } } };
    const r = await this.api<{ commits: C[]; files?: { filename: string; status: string }[] }>(
      `${this.repoPath}/compare/${base}...${this.cfg.branch}`);
    return {
      head: r.commits.at(-1)?.sha ?? base,
      commits: r.commits.map((c) => ({
        sha: c.sha, parent: c.parents[0]?.sha ?? null, message: c.commit.message, author: c.commit.author.name,
        authorLogin: c.author?.login, date: c.commit.author.date, url: c.html_url,
      })).reverse(),
      files: (r.files ?? []).map((f) => ({ path: f.filename, status: f.status })),
    };
  }

  commitUrl(sha: string) { return `https://github.com/${this.cfg.owner}/${this.cfg.repo}/commit/${sha}`; }

  async uploadMedia(file: Blob): Promise<{ key: string }> {
    const res = await fetch('/api/media', {
      method: 'PUT', credentials: 'same-origin', body: file,
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
    });
    if (!res.ok) throw new Error(`Upload failed (${res.status}): ${await res.text()}`);
    return res.json();
  }

  mediaUrl(key: string) { return `/api/media/${key}`; }
}
