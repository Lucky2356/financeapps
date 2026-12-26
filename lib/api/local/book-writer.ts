import type { StorageAdapter } from "@/lib/storage/StorageAdapter";

// Serializing a single client is insufficient: each window has a separate
// snapshot. Recheck the revision INSIDE the lock, before any read-modify-write.
type Queue = { tail: Promise<unknown>; revision: number };
const queues = new WeakMap<StorageAdapter, Queue>();
const key = "finance-book-revision";

function marker() {
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return null;
  }
}

export function bookWriter(storage: StorageAdapter, invalidate: () => void) {
  const queue = queues.get(storage) ?? { tail: Promise.resolve(), revision: 0 };
  queues.set(storage, queue);
  const browser = typeof window !== "undefined";
  let revision = queue.revision;
  let token = browser ? marker() : "";
  return function serialize<T>(operation: () => Promise<T>): Promise<T> {
    async function run() {
      const current = browser ? marker() : "";
      if (
        revision !== queue.revision ||
        current === null ||
        current !== token ||
        current.startsWith("pending:")
      )
        invalidate();
      revision = ++queue.revision;
      if (!browser) return operation();
      // No profile IDs or financial information in localStorage. A crash
      // between the IndexedDB commit and unlock must invalidate other caches.
      const id = crypto.randomUUID?.() ?? String(Date.now()) + Math.random();
      try {
        window.localStorage.setItem(key, "pending:" + id);
      } catch {
        invalidate();
      }
      try {
        return await operation();
      } finally {
        try {
          window.localStorage.setItem(key, id);
          token = id;
        } catch {
          token = null;
        }
      }
    }
    const locked = async (): Promise<T> =>
      browser && navigator.locks ? navigator.locks.request("finance-book-write", run) : run();
    const next = queue.tail.then(locked, locked);
    queue.tail = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  };
}
