/** A full-screen loading state: a turning status ring and what's happening. */
export function Loading({ title, detail }: { title: string; detail?: string }) {
  return (
    <div className="splash loading" role="status" aria-live="polite">
      <svg className="load-ring" width="56" height="56" viewBox="0 0 56 56" aria-hidden="true">
        <circle cx="28" cy="28" r="22" fill="none" stroke="var(--line-strong)" strokeWidth="5" />
        <circle cx="28" cy="28" r="22" fill="none" stroke="var(--st-built, var(--accent))" strokeWidth="5" strokeDasharray="30 108" strokeLinecap="round" />
        <circle cx="28" cy="28" r="22" fill="none" stroke="var(--st-leaning, var(--accent))" strokeWidth="5" strokeDasharray="22 116" strokeDashoffset="-38" strokeLinecap="round" />
        <circle cx="28" cy="28" r="22" fill="none" stroke="var(--st-open, var(--accent))" strokeWidth="5" strokeDasharray="16 122" strokeDashoffset="-68" strokeLinecap="round" />
      </svg>
      <p className="load-title">{title}</p>
      {detail && <p className="muted small">{detail}</p>}
    </div>
  );
}

/** A small inline spinner for panels. */
export function LoadingInline({ label }: { label: string }) {
  return <p className="pad muted loading-inline" role="status"><span className="spin" aria-hidden="true" />{label}</p>;
}
