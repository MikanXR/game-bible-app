/** Small line icons for the view tabs. 16px, drawn in the current text colour. */
const PATHS: Record<string, JSX.Element> = {
  // A hub with three nodes
  map: <><circle cx="8" cy="8" r="2.2" /><circle cx="8" cy="2.6" r="1.4" /><circle cx="13" cy="11" r="1.4" /><circle cx="3" cy="11" r="1.4" /><path d="M8 5.8V4M9.9 9.1l1.9 1.1M6.1 9.1 4.2 10.2" /></>,
  // A dashed ring: still to settle
  open: <><circle cx="8" cy="8" r="5.6" strokeDasharray="2.4 2" /><circle cx="8" cy="8" r="1.4" /></>,
  // Three columns under a lintel
  pillars: <><path d="M2 3.2h12M2.5 13.6h11" /><path d="M4 5.2v6.6M8 5.2v6.6M12 5.2v6.6" /></>,
  // An open book
  glossary: <><path d="M8 4.2C6.6 3.2 4.6 2.8 2.2 3v9.4c2.4-.2 4.4.2 5.8 1.2 1.4-1 3.4-1.4 5.8-1.2V3c-2.4-.2-4.4.2-5.8 1.2Z" /><path d="M8 4.2v9.4" /></>,
  // A tick in a seal
  decisions: <><path d="M8 1.8l1.6 1.2 2-.1.6 1.9 1.6 1.2-.6 1.9.6 1.9-1.6 1.2-.6 1.9-2-.1L8 14.2l-1.6-1.2-2 .1-.6-1.9-1.6-1.2.6-1.9-.6-1.9 1.6-1.2.6-1.9 2 .1Z" /><path d="m5.7 8.1 1.6 1.6 3-3.2" /></>,
  // A flask
  playtests: <><path d="M6 2h4M6.6 2v4L3 12.6c-.5.9.1 1.9 1.1 1.9h7.8c1 0 1.6-1 1.1-1.9L9.4 6V2" /><path d="M4.6 10h6.8" /></>,
  // A clock with a backwards arrow
  changes: <><path d="M2.6 8a5.4 5.4 0 1 0 1.6-3.8" /><path d="M2.4 2.6v2.6H5" /><path d="M8 5.2V8l2 1.3" /></>,
  // An archive box
  cut: <><rect x="2" y="3" width="12" height="3" rx=".6" /><path d="M3 6v6.4c0 .6.4 1 1 1h8c.6 0 1-.4 1-1V6M6.4 8.6h3.2" /></>,
};

export function ViewIcon({ name }: { name: string }) {
  const p = PATHS[name];
  if (!p) return null;
  return (
    <svg className="view-icon" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
      strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{p}</svg>
  );
}
