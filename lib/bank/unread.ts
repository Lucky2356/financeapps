// Keep the text in the encrypted Android inbox. The settings screen only
// needs timestamps and opaque receipts, never a second copy of the message.
export type Unread = { receipt: string; at: number };
const empty: readonly Unread[] = [];
let current = { owner: "", rows: empty };
const listeners = new Set<() => void>();

export function unreadAlerts(owner: string) {
  return current.owner === owner ? current.rows : empty;
}

export function publishUnread(owner: string, rows: readonly Unread[]) {
  if (owner === current.owner && current.rows.length === rows.length &&
      current.rows.every((row, i) => row.receipt === rows[i].receipt)) return;
  current = { owner, rows: rows.map(({ receipt, at }) => ({ receipt, at })) };
  for (const listener of listeners) listener();
}

export function subscribeUnread(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
