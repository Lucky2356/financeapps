import type { StorageAdapter } from "./StorageAdapter";
import { DRAFT_KEY, readDraft } from "@/lib/transactions/quick-draft";

// One sealed device-only document per person. Do not copy it to another
// device, put it into exports or fall back to plaintext on storage errors.
export const EXTRAS_SLOT = "personal-extras:device";
export const privateKeys = new Set([
  "quick-add-draft",
  "tx-saved-filters",
  "bank-suggestions",
  "quick-favorites",
  "security-search-recent",
  "bank-sources",
  "bank-handled",
  "bank-recorded",
  "loli-links"
]);
type Session = {
  owner: string;
  storage?: StorageAdapter;
  values: Map<string, string>;
  savedDraft?: string;
  draftRevision?: number;
};
const sessions = new Map<string, Session>();
let generation = 0;
let pending: Promise<void> = Promise.resolve();
let latest = pending;
/** Wait for the current sealed writes before a screen may be unloaded. */
export function flushExtras(): Promise<void> {
  return latest;
}
export function closeExtras() {
  generation++;
  sessions.clear();
}
export function readExtra(owner: string, key: string) {
  return sessions.get(owner)?.values.get(key) ?? null;
}
function enqueue(s: Session, draftRevision?: number) {
  const values = Object.fromEntries(s.values);
  const next = pending.then(async () => {
    if (sessions.get(s.owner) !== s || !s.storage) throw new Error("Private storage unavailable");
    // Bank notifications can queue while a draft is still being encrypted.
    // Only an explicit draft edit may change the last successfully saved draft.
    if (draftRevision === undefined) {
      if (s.savedDraft === undefined) delete values[DRAFT_KEY];
      else values[DRAFT_KEY] = s.savedDraft;
    }
    if (Object.keys(values).length) await s.storage.setItem(EXTRAS_SLOT, values);
    else await s.storage.removeItem(EXTRAS_SLOT);
    if (draftRevision !== undefined) s.savedDraft = values[DRAFT_KEY];
  });
  // Keep the rejection observable to the caller, but let later writes retry.
  latest = next;
  pending = next.catch(() => undefined);
  return next;
}
export function writeExtra(owner: string, key: string, value: string | null) {
  let s = sessions.get(owner);
  if (!s) {
    s = { owner, values: new Map() };
    sessions.set(owner, s);
  }
  if (value === null) s.values.delete(key);
  else s.values.set(key, value);
  if (key !== DRAFT_KEY) {
    enqueue(s);
    return;
  }
  const session = s;
  const revision = (session.draftRevision ?? 0) + 1;
  session.draftRevision = revision;
  void enqueue(session, revision).catch(() => {
    if (sessions.get(owner) !== session || session.draftRevision !== revision) return;
    if (session.savedDraft === undefined) session.values.delete(key);
    else session.values.set(key, session.savedDraft);
  });
}
export async function openExtras(
  owner: string,
  storage: StorageAdapter,
  legacyKey: (key: string) => string
) {
  const ticket = ++generation;
  await pending;
  if (ticket !== generation) return;
  const stored = await storage.getItem<Record<string, unknown>>(EXTRAS_SLOT);
  if (ticket !== generation) return;
  const s: Session = { owner, storage, values: new Map() };
  const legacy: string[] = [];
  for (const key of privateKeys) {
    const original = legacyKey(key);
    let old: string | null = null;
    try {
      old = localStorage.getItem(original);
    } catch {
      /* storage unavailable */
    }
    if (old !== null) legacy.push(original);
    const value = stored?.[key] ?? (key === "security-search-recent" ? null : old);
    if (typeof value === "string") s.values.set(key, value);
  }
  const expired =
    s.values.has("quick-add-draft") && !readDraft(s.values.get("quick-add-draft")!, Date.now());
  if (expired) s.values.delete("quick-add-draft");
  s.savedDraft = s.values.get(DRAFT_KEY);
  sessions.set(owner, s);
  if (legacy.length || expired) {
    await enqueue(s);
    if (ticket === generation) for (const k of legacy) localStorage.removeItem(k);
  }
}
export async function clearExtras(storage: StorageAdapter) {
  closeExtras();
  await pending;
  await storage.removeItem(EXTRAS_SLOT);
}
