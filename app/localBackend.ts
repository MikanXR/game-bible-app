import type { Plugin } from 'vite';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

/**
 * Dev-only backend: serves the repo on disk to the app and commits with git.
 * Mirrors what the production Worker + GitHub do, so the app code is identical.
 */
export function localBackend(): Plugin {
  // The content repo to read and commit to: BIBLE_REPO if set (relative to app/), else this checkout.
  const root = process.env.BIBLE_REPO ? path.resolve(process.env.BIBLE_REPO) : path.resolve(__dirname, '..');
  const mediaDir = path.join(root, '.local-media');
  const git = (args: string[], input?: string | Buffer) =>
    execFileSync('git', args, { cwd: root, input, maxBuffer: 256 * 1024 * 1024 });
  const safe = (p: string) => {
    const abs = path.resolve(root, p);
    if (!abs.startsWith(root + path.sep)) throw new Error('path outside repo');
    return abs;
  };
  const blobSha = (abs: string) => git(['hash-object', abs]).toString().trim();
  const json = (res: ServerResponse, data: unknown, status = 200) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(data));
  };
  const body = (req: IncomingMessage) => new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
  const fmt = '%H%x1f%P%x1f%an%x1f%aI%x1f%B%x1e';
  const parseLog = (out: string) => out.split('\x1e').map((s) => s.trim()).filter(Boolean).map((s) => {
    const [sha, parents, author, date, message] = s.split('\x1f');
    return { sha, parent: parents.split(' ')[0] || null, author, authorLogin: author, date, message: message.trim() };
  });
  const walk = (dir: string): string[] => {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = path.join(dir, e.name);
      return e.isDirectory() ? walk(p) : [p];
    });
  };
  const isText = (p: string) => /\.(md|json|ya?ml|txt)$/i.test(p);

  return {
    name: 'designbible-local-backend',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.url?.startsWith('/api/oembed')) {
          // Same as the Worker's endpoint, for dev.
          const target = new URL(req.url, 'http://x').searchParams.get('url') ?? '';
          try {
            const host = new URL(target).hostname.replace(/^(www\.|m\.|music\.)/, '');
            if (host !== 'youtube.com' && host !== 'youtu.be') throw new Error('Only YouTube links');
            const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(target)}`);
            const d = (await r.json()) as { title?: string; author_name?: string };
            return json(res, { title: d.title, author_name: d.author_name });
          } catch (e) { return json(res, { message: String((e as Error).message) }, 404); }
        }
        if (!req.url?.startsWith('/local/')) return next();
        const url = new URL(req.url, 'http://x');
        const q = (k: string) => url.searchParams.get(k) ?? '';
        try {
          const route = url.pathname.slice('/local/'.length);
          if (route === 'me') {
            const name = (() => { try { return git(['config', 'user.name']).toString().trim(); } catch { return 'Local user'; } })();
            return json(res, { login: name.toLowerCase().replace(/\s+/g, ''), name });
          }
          if (route === 'head') return json(res, { sha: git(['rev-parse', 'HEAD']).toString().trim() });
          if (route === 'dirs') {
            const abs = safe(q('dir'));
            return json(res, fs.existsSync(abs) ? fs.readdirSync(abs, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : []);
          }
          if (route === 'dir') {
            const abs = safe(q('dir'));
            return json(res, walk(abs).filter(isText).map((f) => ({
              path: path.relative(root, f).split(path.sep).join('/'), sha: blobSha(f), text: fs.readFileSync(f, 'utf8'),
            })));
          }
          if (route === 'file') {
            const abs = safe(q('path'));
            return json(res, fs.existsSync(abs) ? { path: q('path'), sha: blobSha(abs), text: fs.readFileSync(abs, 'utf8') } : null);
          }
          if (route === 'raw') {
            const p = q('path');
            const data = q('ref') ? git(['show', `${q('ref')}:${p}`]) : fs.readFileSync(safe(p));
            res.setHeader('Content-Type', mime(p));
            return res.end(data);
          }
          if (route === 'history') {
            const page = Math.max(1, Number(q('page')) || 1);
            const out = git(['log', `--format=${fmt}`, '-n', '50', `--skip=${(page - 1) * 50}`, '--', q('path')]).toString();
            return json(res, parseLog(out));
          }
          if (route === 'files') {
            const out = git(['show', '--name-status', '--format=', q('sha')]).toString().trim();
            const map: Record<string, string> = { A: 'added', M: 'modified', D: 'removed' };
            return json(res, out.split('\n').filter(Boolean).map((l) => {
              const [s, ...p] = l.split('\t');
              return { status: map[s[0]] ?? s, path: p.at(-1)! };
            }));
          }
          if (route === 'show') {
            try { return json(res, git(['show', `${q('sha')}:${q('path')}`]).toString()); } catch { return json(res, null); }
          }
          if (route === 'compare') {
            const head = git(['rev-parse', 'HEAD']).toString().trim();
            const commits = parseLog(git(['log', `--format=${fmt}`, `${q('base')}..HEAD`]).toString());
            const files = git(['diff', '--name-status', `${q('base')}..HEAD`]).toString().trim().split('\n').filter(Boolean)
              .map((l) => { const [s, ...p] = l.split('\t'); return { status: s, path: p.at(-1)! }; });
            return json(res, { head, commits, files });
          }
          if (route === 'commit' && req.method === 'POST') {
            const { changes, message, author } = JSON.parse((await body(req)).toString());
            const conflicts = [];
            for (const c of changes) {
              const abs = safe(c.path);
              const cur = fs.existsSync(abs) ? blobSha(abs) : null;
              if (cur !== c.baseSha) {
                const ours = c.delete ? null : git(['hash-object', '--stdin'], c.text != null ? c.text : Buffer.from(c.base64, 'base64')).toString().trim();
                if (ours !== cur) conflicts.push({ path: c.path, theirsSha: cur, theirsText: cur && isText(abs) ? fs.readFileSync(abs, 'utf8') : null });
              }
            }
            if (conflicts.length) return json(res, { ok: false, conflicts });
            const shas: Record<string, string | null> = {};
            for (const c of changes) {
              const abs = safe(c.path);
              if (c.delete) { if (fs.existsSync(abs)) fs.rmSync(abs); git(['rm', '-q', '--cached', '--ignore-unmatch', c.path]); shas[c.path] = null; continue; }
              fs.mkdirSync(path.dirname(abs), { recursive: true });
              fs.writeFileSync(abs, c.text != null ? c.text : Buffer.from(c.base64, 'base64'));
              git(['add', c.path]);
              shas[c.path] = blobSha(abs);
            }
            const who = author?.name || 'Local user';
            git(['-c', `user.name=${who}`, '-c', `user.email=${who.toLowerCase().replace(/\s+/g, '.')}@local`, 'commit', '-q', '--allow-empty', '-m', message]);
            return json(res, { ok: true, sha: git(['rev-parse', 'HEAD']).toString().trim(), shas });
          }
          if (route === 'media' && req.method === 'PUT') {
            const data = await body(req);
            const key = createHash('sha256').update(data).digest('hex');
            fs.mkdirSync(mediaDir, { recursive: true });
            fs.writeFileSync(path.join(mediaDir, key), data);
            fs.writeFileSync(path.join(mediaDir, key + '.type'), req.headers['content-type'] ?? 'application/octet-stream');
            return json(res, { key });
          }
          if (route.startsWith('media/')) {
            const key = route.slice(6).replace(/[^a-f0-9]/g, '');
            const f = path.join(mediaDir, key);
            if (!fs.existsSync(f)) { res.statusCode = 404; return res.end(); }
            res.setHeader('Content-Type', fs.readFileSync(f + '.type', 'utf8'));
            return res.end(fs.readFileSync(f));
          }
          res.statusCode = 404;
          res.end('unknown route');
        } catch (e) {
          res.statusCode = 500;
          res.end(String((e as Error).message));
        }
      });
    },
  };
}

function mime(p: string): string {
  const ext = p.split('.').pop()!.toLowerCase();
  return ({
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
    mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4',
  } as Record<string, string>)[ext] ?? 'application/octet-stream';
}
