import { priorityInfo } from '../schema';

/** A small coloured tag for a node's priority. */
export function PriorityTag({ p }: { p: string }) {
  return <span className={`pill prio small pr-${p}`} title="Priority">{priorityInfo(p).label}</span>;
}
