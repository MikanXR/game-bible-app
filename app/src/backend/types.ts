export interface User {
  login: string;
  name: string;
  avatarUrl?: string;
  /** Passed Cloudflare Access but not signed in with GitHub: can read, can't edit. */
  readOnly?: boolean;
}

export interface RepoFile {
  path: string;
  /** Git blob id of the file as loaded; used to detect someone else's change before a save. */
  sha: string;
  text: string;
}

export interface FileChange {
  path: string;
  /** Text content, or base64 for binary files. Omit with `delete: true`. */
  text?: string;
  base64?: string;
  delete?: boolean;
  /** Blob sha the change was based on; null for a new file. Used for conflict checks. */
  baseSha: string | null;
}

export interface Conflict {
  path: string;
  theirsText: string | null;
  theirsSha: string | null;
}

export interface CommitInfo {
  sha: string;
  parent: string | null;
  message: string;
  author: string;
  authorLogin?: string;
  date: string;
  url?: string;
}

export interface CompareResult {
  commits: CommitInfo[];
  files: { path: string; status: string }[];
  head: string;
}

export interface CommitResult {
  ok: boolean;
  sha?: string;
  conflicts?: Conflict[];
  /** New blob shas for the paths written, so the client can update its base shas. */
  shas?: Record<string, string | null>;
}

export interface Backend {
  readonly kind: 'github' | 'local' | 'demo';
  readonly label: string;
  /** Large-media storage (R2 in production, a local folder in dev). */
  readonly mediaEnabled: boolean;
  me(): Promise<User | null>;
  loginUrl(): string | null;
  logout(): Promise<void>;
  head(): Promise<string>;
  /** Every file under a directory (recursive), with text content. */
  loadDir(dir: string): Promise<RepoFile[]>;
  /** Subdirectory names directly under a directory. */
  listDirs(dir: string): Promise<string[]>;
  readFile(path: string): Promise<RepoFile | null>;
  /** An object URL for a binary file in the repo (images, small media). */
  binaryUrl(path: string, ref?: string): Promise<string>;
  commit(changes: FileChange[], message: string): Promise<CommitResult>;
  /** Commits touching a file or folder, newest first, 50 per page (page 1 = newest). */
  history(path: string, page?: number): Promise<CommitInfo[]>;
  /** Files changed by one commit. */
  commitFiles(sha: string): Promise<{ path: string; status: string }[]>;
  fileAt(path: string, sha: string): Promise<string | null>;
  compare(base: string): Promise<CompareResult>;
  commitUrl(sha: string): string | null;
  uploadMedia(file: Blob): Promise<{ key: string }>;
  mediaUrl(key: string): string;
}

export function b64FromBytes(bytes: Uint8Array): string {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(s);
}

export function utf8ToB64(text: string): string {
  return b64FromBytes(new TextEncoder().encode(text));
}

export function b64ToUtf8(b64: string): string {
  const bin = atob(b64.replace(/\s/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
