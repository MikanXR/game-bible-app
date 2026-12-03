import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { boot, pendingChanges } from './store';
import { LocalBackend } from './backend/local';
import { GitHubBackend } from './backend/github';
import type { Backend } from './backend/types';
import './styles.css';

async function pickBackend(): Promise<Backend> {
  if (import.meta.env.DEV) return new LocalBackend();
  const res = await fetch('/api/config', { credentials: 'same-origin' });
  const text = await res.text();
  let cfg;
  try { cfg = JSON.parse(text); } catch { throw new Error(`the server said: ${text.slice(0, 300)}`); }
  return new GitHubBackend(cfg);
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);

// Ask before closing or reloading the tab with unsaved changes. Drafts survive a reload
// in this browser anyway; this is a reminder that they aren't on GitHub yet.
window.addEventListener('beforeunload', (e) => {
  if (pendingChanges().count > 0) {
    e.preventDefault();
    e.returnValue = '';
  }
});
pickBackend().then(boot).catch((e) => {
  document.getElementById('root')!.textContent = `Could not start: ${e.message}`;
});
