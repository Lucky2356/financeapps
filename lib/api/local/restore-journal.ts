import type { StoreContext } from "./store-context";
import { profileList, profileStateKey, PROFILE_LIST_KEY } from "./profiles";
import type { ProfileList } from "@/types/profiles";

// The journal uses the same encrypted adapter as local snapshots and is excluded
// from replication. Its deletion commits a complete multi-profile restore.
const RESTORE_JOURNAL = "restore-in-progress:device";
type Journal = {
  list: ProfileList;
  previous: Array<{ id: string; value: unknown }>;
  photos?: Array<{ key: string; value: unknown }>;
};

export async function recoverInterruptedRestore(ctx: StoreContext) {
  const marker = await ctx.storage.getItem<Journal>(RESTORE_JOURNAL);
  if (!marker) return;
  // An unavailable file must not prevent restoring the other books or the
  // previously active profile. Keep the journal for recovery after a restart.
  const failures: unknown[] = [];
  async function restore(key: string, value: unknown) {
    try {
      if (value == null) await ctx.storage.removeItem(key);
      else await ctx.storage.setItem(key, value);
    } catch (error) {
      failures.push(error);
    }
  }
  for (const { key, value } of marker.photos ?? []) await restore(key, value);
  for (const { id, value } of marker.previous) await restore(profileStateKey(id), value);
  await restore(PROFILE_LIST_KEY, marker.list);
  ctx.invalidateStateCache();
  if (failures.length) throw failures[0];
  await ctx.storage.removeItem(RESTORE_JOURNAL);
}

export async function withRestoreJournal<T>(
  ctx: StoreContext,
  profileIds: string[],
  photoKeys: string[],
  commit: () => Promise<T>
): Promise<T> {
  // Do not overwrite an outstanding recovery point if rollback itself failed.
  await recoverInterruptedRestore(ctx);
  const previous: Journal["previous"] = [];
  const photos = [];
  for (const id of profileIds) {
    previous.push({ id, value: await ctx.storage.getItem(profileStateKey(id)) });
  }
  for (const key of photoKeys) photos.push({ key, value: await ctx.storage.getItem(key) });
  const list = structuredClone(await profileList(ctx));
  await ctx.storage.setItem<Journal>(RESTORE_JOURNAL, { list, previous, photos });
  try {
    const result = await commit();
    await ctx.storage.removeItem(RESTORE_JOURNAL);
    return result;
  } catch (error) {
    await recoverInterruptedRestore(ctx);
    throw error;
  }
}
