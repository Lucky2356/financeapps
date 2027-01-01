// Копия в файл и обратно: выгрузка (`/backup`, `/backup/profiles`),
// восстановление (`POST /backup`) и «Объединить» (`/backup/merge`), а также
// чтение книги из копии — строго или спасением по частям.
// Вынесено из LocalApiClient; зовётся через StoreContext. Сама склейка строк
// при объединении — в merge-records.ts.

import { photoKey, PHOTO_MAX_CHARS, isPhotoData, type StoredPhoto } from "@/lib/photos/receipt-photo";
import { convert, isSupportedCurrency } from "@/lib/currency";
import { roundMoney } from "@/lib/utils";
import { id } from "@/lib/api/local/helpers";
import { mergeBackupPositions } from "./merge-positions";
import { withRestoreJournal } from "./restore-journal";
import { mergeRecords, sameName } from "@/lib/api/local/merge-records";
import {
  DEFAULT_PROFILE,
  getActiveProfileId,
  MissingBookError,
  PROFILE_LIST_KEY,
  profileList,
  profileStateKey
} from "@/lib/api/local/profiles";
import { localStateSchema } from "@/lib/api/local/schemas";
import { quotedRate, type Conversion, type MergeApproval } from "@/lib/backup/merge-currency";
import { ARCHIVE_ARRAYS, backupDocument, rebaseAmounts } from "@/lib/api/local/settings";
import { transferKeyOf } from "@/lib/transactions/transfers";
import { exchange } from "@/lib/transactions/fx";
import { type LocalState, migrateLocalState } from "@/lib/api/local/state";
import type { StoreContext } from "@/lib/api/local/store-context";
import { apiText } from "@/lib/i18n/api-text";
import { dataText } from "@/lib/i18n/data-text";
import { LATEST_LOCAL_STATE_VERSION } from "@/lib/storage/migrations/runLocalStateMigrations";
import { STAMPED } from "@/lib/sync/row-stamps";
import type { ProfileList, UserProfile } from "@/types/profiles";

/** Книга одного профиля в том виде, в каком её отдаёт `/backup`. */
type Receipt = { id: string; photo: StoredPhoto };
export type BackupDocument = Awaited<ReturnType<typeof backupDocument>> & { receipts?: Receipt[] };

function exportedSince(document: unknown, patch: number) {
  if ((document as { archiveVersion?: unknown }).archiveVersion === 1) return true;
  const version = (document as { appVersion?: unknown }).appVersion;
  if (typeof version !== "string") return false;
  const [major, minor, revision] = version.split(".").map(Number);
  return major > 2 || (major === 2 && (minor > 19 || (minor === 19 && revision >= patch)));
}

function readReceipts(document: unknown, book: LocalState): Receipt[] {
  const { receipts = [] } = document as { receipts?: unknown };
  if (!Array.isArray(receipts)) throw new Error(apiText("api.backup.notBackup"));
  const ids = new Set(book.transactions.filter(row => row.photo === "synced").map(row => row.id));
  for (const entry of receipts) {
    if (!ids.delete(entry?.id) || !isPhotoData(entry.photo) ||
        entry.photo.data.length > PHOTO_MAX_CHARS ||
        !/^data:image\/(?:jpeg|png|webp);base64,/i.test(entry.photo.data)) {
      throw new Error(apiText("api.backup.notBackup"));
    }
  }
  if (ids.size && (receipts.length || exportedSince(document, 16)))
    throw new Error(apiText("api.backup.missingPhoto"));
  return receipts;
}

function receiptKey(entry: Receipt) {
  return photoKey(entry.id, "synced");
}

// Merge never replaces a different local receipt or changes a device-only photo
// into a synced photo. Reject ambiguity while the two archives are still intact.
async function mergeReceipts(ctx: StoreContext, book: LocalState, receipts: Receipt[]) {
  if (!receipts.length) return;
  const byId = new Map(receipts.map(entry => [entry.id, entry]));
  book.transactions = book.transactions.map(row => {
    if (!byId.has(row.id)) return row;
    if (row.photo === "device") throw new Error(apiText("api.merge.unreadable"));
    byId.delete(row.id);
    return row.photo === "synced" ? row : { ...row, photo: "synced" as const };
  });
  if (byId.size) throw new Error(apiText("api.merge.unreadable"));
  for (const entry of receipts) {
    const key = receiptKey(entry);
    const local = await ctx.storage.getItem<StoredPhoto>(key);
    if (isPhotoData(local)) {
      if (!isPhotoData(entry.photo) || local.data !== entry.photo.data)
        throw new Error(apiText("api.merge.unreadable"));
    } else await ctx.storage.setItem(key, entry.photo);
  }
}

/**
 * Все профили устройства разом — что отдаёт `/backup/profiles` и что
 * принимает `/backup/merge` наравне с книгой одного профиля.
 *
 * Нужно «Объединить» при подключении. Раньше оно брало обычный `/backup`, а тот
 * выгружает только ТЕКУЩИЙ профиль. Остальные стирались очисткой и пропадали
 * насовсем: копия перед очисткой не переживает подключения — новый ключ
 * сносит всё, что запечатано прежним (EncryptingStorageAdapter.clear). Профиль
 * «Бизнес» со своим «Бизнес-счётом» после «Объединить» исчезал без следа.
 *
 * Текущий профиль — первым. Пример тоже едет: в нём, бывает, ведут и свои
 * записи, и выбрасывать их молча нельзя.
 */
export type ProfilesBackup = {
  format: "profiles";
  savedAt: string;
  activeProfileId: string;
  profiles: Array<{ profile: UserProfile; backup: BackupDocument }>;
};

/** Build the archive without marking a cancelled or failed save as successful. */
export async function exportBackup(ctx: StoreContext, state: LocalState) {
  const payload = await backupDocument({ ...state, lastBackupAt: new Date().toISOString() });
  const receipts: Array<{ id: string; photo: StoredPhoto }> = [];
  for (const row of state.transactions) {
    if (row.photo !== "synced") continue;
    const photo = await ctx.storage.getItem<StoredPhoto>(photoKey(row.id, "synced"));
    if (!isPhotoData(photo)) throw new Error(apiText("api.backup.missingPhoto"));
    receipts.push({ id: row.id, photo });
  }
  return { ...payload, ...(receipts.length ? { receipts } : {}) };
}

export async function restoreBackup(ctx: StoreContext, body: unknown) {
  const payload = (body as { backup?: unknown })?.backup;
  // Scheduled backups and folder sync write the document inside an envelope
  // (`{ exportedAt, backup }`); the button writes it bare. Accept either, so
  // any file the app itself produced can be restored.
  const document =
    payload && typeof payload === "object" && "backup" in payload
      ? (payload as { backup?: unknown }).backup
      : payload;
  // Never apply startup salvage implicitly to an explicit restore.
  assertNotNewer(document);
  const readable = readableState(document);
  if (!readable) throw new Error(apiText("api.backup.notBackup"));
  const restored = migrateLocalState(readable);

  // The key does not travel in the file (see `backup`), so a copy carries an
  // empty one. Writing that over the key set on THIS machine would quietly
  // switch the AI features off on every restore, and the owner would go
  // looking for the fault in the wrong place. The machine keeps its own.
  const current = await ctx.state().catch(error => {
    if (error instanceof MissingBookError) return null;
    throw error;
  });
  restored.aiApiKey = current && restored.aiProvider === current.aiProvider ? current.aiApiKey ?? "" : "";

  // С новой отметкой, как и «Вернуть» местную копию (restoreLocalCopy):
  // восстановление — это правка, сделанная СЕЙЧАС. С отметками из файла
  // возвращённая операция «обед» оставалась старше следа своего удаления на
  // компьютере, и первая же синхронизация удаляла её снова — а счёт при этом
  // оставался с остатком из копии: 4900 при пустом списке операций вместо
  // 5000. Отметку получают только строки, которые восстановление и правда
  // меняет; совпавшие с нынешними сохраняют свою, так что старая книга
  // целиком «свежей» не становится.
  const photos = readReceipts(document, restored);
  if (!photos.length) await ctx.save(restored);
  else await withRestoreJournal(ctx, [await getActiveProfileId(ctx)], photos.map(receiptKey), async () => {
    for (const entry of photos) await ctx.storage.setItem(receiptKey(entry), entry.photo);
    await ctx.save(restored);
  });
  return { restored: true };
}

/**
 * Добавить к текущим данным записи из копии — «Объединить» при подключении.
 *
 * Устройство со своими записями подключается к другому: ключ и данные
 * приезжают оттуда, а свои записи, снятые копией до подключения, ложатся
 * сюда ДОБАВКОЙ. Ничего из уже лежащего здесь не заменяется (как именно —
 * см. mergeRecords в merge-records.ts).
 *
 * Копия бывает двух видов: книга одного профиля (обычный `/backup`) и все
 * профили разом (`/backup/profiles`, ProfilesBackup). Вторую шлёт «Объединить»
 * — иначе профили, кроме текущего, терялись.
 */
export async function mergeBackup(
  ctx: StoreContext,
  body: unknown
): Promise<{ merged: number; conversions?: Conversion[] }> {
  const approval = (body as { approval?: MergeApproval })?.approval;
  const payload = (body as { backup?: unknown })?.backup;
  const document =
    payload && typeof payload === "object" && "backup" in payload
      ? (payload as { backup?: unknown }).backup
      : payload;
  // После подключения ключи у прежней и полученной книг совпадают.
  // Служба уже записала общую книгу, а отложенное обновление интерфейса
  // могло ещё не сбросить кэш. Сливать с ним нельзя — затрём чужие записи.
  ctx.invalidateStateCache();
  if (isProfilesBackup(document)) return mergeProfiles(ctx, document, approval);

  const incoming = readMergeDocument(document);
  const receipts = readReceipts(document, incoming);
  const state = await ctx.state();
  const conversions: Conversion[] = [];
  const targetId = await getActiveProfileId(ctx);
  prepareMerge(state, incoming, { id: targetId, name: "" }, conversions);
  if (!applyConversions([{ incoming, targetId }], conversions, approval))
    return { merged: 0, conversions };
  const added = mergeRecords(state, incoming);
  if (!receipts.length) await ctx.save(state);
  else await withRestoreJournal(ctx, [targetId], receipts.map(receiptKey), async () => {
    await mergeReceipts(ctx, state, receipts);
    await ctx.save(state);
  });
  return { merged: added };
}

function prepareMerge(
  target: LocalState,
  incoming: LocalState,
  profile: Pick<UserProfile, "id" | "name">,
  conversions: Conversion[]
) {
  // Одинаковый id счёта или долга должен обозначать одну валюту в обеих книгах.
  const currencies = new Map(
    [...target.accounts, ...target.liabilities].map((row) => [row.id, row.currency])
  );
  for (const row of [...incoming.accounts, ...incoming.liabilities]) {
    const currency = currencies.get(row.id);
    if (currency && currency !== row.currency) throw new Error(apiText("api.merge.currencyConflict"));
  }
  // Detect ambiguous holdings before saving any of the profiles.
  mergeBackupPositions(target, incoming, { added: 0 });
  if (target.currency === incoming.currency) return;
  conversions.push({
    profile: profile.name,
    id: profile.id,
    from: incoming.currency,
    to: target.currency
  });
}

// Проверить весь набор до создания первого профиля. При повторном запросе
// смена валюты или состава профилей требует нового подтверждения.
function applyConversions(
  entries: { incoming: LocalState; targetId: string }[],
  conversions: Conversion[],
  approval?: MergeApproval
) {
  if (!conversions.length) return true;
  if (
    !approval?.rates ||
    !Number.isFinite(approval.quotedAt) ||
    Math.abs(Date.now() - approval.quotedAt) > 15 * 60_000 ||
    JSON.stringify(conversions) !== JSON.stringify(approval.conversions) ||
    conversions.some((quote) => quotedRate(quote, approval.rates) === null)
  ) return false;
  for (const { id, from, to } of conversions) {
    const entry = entries.find((item) => item.targetId === id);
    if (!entry) throw new Error(apiText("api.merge.unreadable"));
    // Для старых движений нет суммы в валюте счёта. Если она совпадала
    // с валютой цели, сохранить точную сумму до округления в новой валюте.
    const book = entry.incoming;
    const accounts = new Map(book.accounts.map((account) => [account.id, account.currency]));
    book.goalMovements = (book.goalMovements ?? []).map((move) => {
      const currency = accounts.get(move.accountId);
      if (!currency || !isSupportedCurrency(currency) || move.accountDelta !== undefined) return move;
      if (currency !== from && currency !== to) return move;
      return {
        ...move,
        accountCurrency: currency,
        accountDelta: -roundMoney(convert(move.amount, from, currency, approval.rates))
      };
    });
    rebaseAmounts(entry.incoming, from, to, approval.rates);
    entry.incoming.currency = to;
    if (!localStateSchema.safeParse(entry.incoming).success)
      throw new Error(apiText("api.merge.unreadable"));
  }
  return true;
}

/**
 * Все профили копии — по своим местам.
 *
 * Каждый профиль копии ищет себе пару среди здешних — по id (так совпадают
 * «Основной» двух устройств и профили, уже приехавшие прошлым объединением),
 * затем по имени. Нашёлся — записи добавляются к нему; нет — профиль
 * заводится заново, с тем же id, именем и цветом.
 *
 * Открытый профиль копии — так же, как остальные. Прежде он ложился в
 * открытый профиль здесь, какой бы тот ни был: открыт на ноутбуке «Бизнес»
 * или «Пример» — и при подключении его счета и операции вливались в общий
 * «Основной» и разъезжались по всем устройствам семьи, а сам профиль
 * пропадал. «Основной» в «Основной» попадает и так — по общему id.
 *
 * Сначала читается ВСЁ, и только потом пишется: копия, у которой третий
 * профиль не прочитался, не должна успеть влить первые два, а потом упасть —
 * повтор тогда начинался бы с половины.
 */
async function mergeProfiles(ctx: StoreContext, bundle: ProfilesBackup, approval?: MergeApproval) {
  const local = await profileList(ctx);
  const entries = bundle.profiles.map(({ profile, backup }) => {
    const incoming = readMergeDocument(backup, profile.name);
    return {
      profile,
      targetId: matchingProfile(local, profile)?.id ?? profile.id,
      incoming,
      receipts: readReceipts(backup, incoming)
    };
  });
  const conversions: Conversion[] = [];
  const seen = new Set<string>();
  for (const { profile, incoming, targetId } of entries) {
    if (seen.has(targetId)) throw new Error(apiText("api.merge.unreadable"));
    seen.add(targetId);
    const target = matchingProfile(local, profile);
    if (!target) continue;
    const existing = await readProfileState(ctx, target);
    if (existing) prepareMerge(existing, incoming, target, conversions);
  }
  if (!applyConversions(entries, conversions, approval)) return { merged: 0, conversions };
  const activeId = await getActiveProfileId(ctx);
  const photos = entries.flatMap(entry => entry.receipts.map(receiptKey));
  return withRestoreJournal(ctx, [...seen], [...new Set(photos)], async () => {
    let added = 0;
    for (const { profile, incoming, targetId, receipts } of entries) {
      const actual = await profileForMerge(ctx, profile);
      if (actual !== targetId) throw new Error(apiText("api.merge.unreadable"));
      added += await mergeIntoProfile(ctx, actual, incoming, receipts);
    }
    // Книги пишутся через «текущий профиль» — по пути он переключался. Вернуть
    // прежний обязательно, даже если что-то упало: иначе человек после
    // подключения оказался бы в чужом профиле и решил, что его записи пропали.
    const list = await profileList(ctx);
    await ctx.storage.setItem(PROFILE_LIST_KEY, {
      ...list,
      activeProfileId: activeId
    } satisfies ProfileList);
    ctx.invalidateStateCache();
    return { merged: added };
  });
}

function matchingProfile(list: ProfileList, profile: UserProfile) {
  return (
    list.profiles.find((existing) => existing.id === profile.id) ??
    list.profiles.find((existing) => sameName(existing.name, profile.name))
  );
}

/** Здешний профиль для профиля из копии — найденный или заведённый. */
async function profileForMerge(ctx: StoreContext, profile: UserProfile): Promise<string> {
  const list = await profileList(ctx);
  const same = matchingProfile(list, profile);
  if (same) return same.id;
  const created: UserProfile = {
    id: profile.id || id("profile"),
    name: profile.name.trim().slice(0, 40) || dataText("data.profile.default"),
    color: profile.color || DEFAULT_PROFILE.color,
    createdAt: profile.createdAt || new Date().toISOString()
  };
  list.profiles.push(created);
  await ctx.storage.setItem(PROFILE_LIST_KEY, list);
  return created.id;
}

/**
 * Влить книгу в профиль `profileId`. Пишется тем же save, что и любая правка
 * (с отметками времени — чтобы добавленное уехало на другие устройства),
 * поэтому профиль на время делается текущим.
 */
async function mergeIntoProfile(
  ctx: StoreContext,
  profileId: string,
  incoming: LocalState,
  receipts: Receipt[]
): Promise<number> {
  const list = await profileList(ctx);
  if (list.activeProfileId !== profileId) {
    await ctx.storage.setItem(PROFILE_LIST_KEY, {
      ...list,
      activeProfileId: profileId
    } satisfies ProfileList);
    ctx.invalidateStateCache();
  }
  // Книги у профиля здесь нет вовсе — она едет целиком, вместе с
  // настройками (валюта, тема): добавлять не к чему. Есть ли она, смотрим по
  // перечню ключей: чтение пустого места завело бы начальную книгу, и записи
  // пришлось бы склеивать с категориями по умолчанию без всякой нужды.
  if (!(await ctx.storage.keys()).includes(profileStateKey(profileId))) {
    await mergeReceipts(ctx, incoming, receipts);
    await ctx.save({ ...incoming, aiApiKey: "" });
    return countRows(incoming);
  }
  const state = await ctx.state();
  if (state.currency !== incoming.currency) throw new Error(apiText("api.merge.currencyConflict"));
  const added = mergeRecords(state, incoming);
  await mergeReceipts(ctx, state, receipts);
  await ctx.save(state);
  return added;
}

/**
 * Все профили устройства — для «Объединить» при подключении (ProfilesBackup).
 *
 * Отметку «копия снята» (lastBackupAt), в отличие от `/backup`, не ставит:
 * эту выгрузку человек в файл не сохранял, и сказать ему «копия есть» было
 * бы неправдой.
 */
export async function exportAllProfiles(ctx: StoreContext): Promise<ProfilesBackup> {
  const list = await profileList(ctx);
  const ordered = [
    ...list.profiles.filter((profile) => profile.id === list.activeProfileId),
    ...list.profiles.filter((profile) => profile.id !== list.activeProfileId)
  ];
  const profiles: ProfilesBackup["profiles"] = [];
  for (const profile of ordered) {
    // A cached book can outlive its storage entry. Check every profile on disk
    // before allowing an automatic backup to rotate the previous generation.
    const state = await readProfileState(ctx, profile);
    if (!state) throw new Error(apiText("api.profile.unreadable", { name: profile.name }));
    profiles.push({ profile: { ...profile }, backup: await exportBackup(ctx, state) });
  }
  return {
    format: "profiles",
    savedAt: new Date().toISOString(),
    activeProfileId: list.activeProfileId,
    profiles
  };
}

/**
 * Книга НЕ текущего профиля — только прочитать: ни переключения, ни записи.
 *
 * Не прочиталась даже по частям — ошибка, а не пропуск: следом за выгрузкой
 * идёт очистка, и молча оставить профиль за бортом значило бы стереть его.
 */
async function readProfileState(
  ctx: StoreContext,
  profile: UserProfile
): Promise<LocalState | null> {
  const raw = await ctx.storage.getItem<unknown>(profileStateKey(profile.id));
  if (raw == null) return null;
  const parsed = readableState(raw);
  if (parsed) return migrateLocalState(parsed);
  throw new Error(apiText("api.profile.unreadable", { name: profile.name }));
}
export function isProfilesBackup(value: unknown): value is ProfilesBackup {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    record.format === "profiles" &&
    typeof record.activeProfileId === "string" &&
    Array.isArray(record.profiles) &&
    record.profiles.some(entry => entry?.profile?.id === record.activeProfileId) &&
    record.profiles.every((entry: unknown) => {
      const item = entry as { profile?: Partial<UserProfile>; backup?: unknown } | null;
      return (
        typeof item?.profile?.id === "string" &&
        !!item.profile.id.trim() &&
        typeof item.profile.name === "string" &&
        typeof item.backup === "object" &&
        item.backup !== null
      );
    })
  );
}

function readMergeDocument(document: unknown, profileName?: string): LocalState {
  assertNotNewer(document);
  const parsed = readableState(document);
  if (parsed) return migrateLocalState(parsed);
  throw new Error(
    profileName
      ? apiText("api.merge.unreadableProfile", { name: profileName })
      : apiText("api.merge.unreadable")
  );
}

/** Сколько строк в книге — ответ объединения, когда книга легла целиком. */
function countRows(state: LocalState): number {
  const record = state as unknown as Record<string, unknown>;
  return STAMPED.reduce((sum, [collection]) => {
    const rows = record[collection];
    return sum + (Array.isArray(rows) ? rows.length : 0);
  }, 0);
}

/**
 * Копия от более новой версии приложения — так и сказать.
 *
 * Схема такой копии этой версии неизвестна, строгий разбор её не принимает, а
 * спасение по частям не трогает номер схемы — и человек слышал «файл не похож
 * на резервную копию» про свой же файл, снятый на обновлённом телефоне. Дело
 * не в файле, а в версии: обновить приложение — и копия откроется.
 */
export function assertNotNewer(document: unknown): void {
  const version = (document as { schemaVersion?: unknown } | null)?.schemaVersion;
  if (typeof version === "number" && version > LATEST_LOCAL_STATE_VERSION)
    throw new Error(apiText("api.backup.newerVersion", { version }));
}

/** Backups are explicit replacements. Never silently discard a malformed row. */
export function readableState(raw: unknown) {
  // Defaults are useful for migration, but explicit backups must never silently
  // turn a missing ledger into an intentional empty one.
  if (!raw || typeof raw !== "object") return null;
  const source = raw as Record<string, unknown>;
  if (!["transactions", "accounts", "categories"].every(key => Array.isArray(source[key]))) return null;
  if (source.schemaVersion === LATEST_LOCAL_STATE_VERSION) {
    const investments = source.investments as Record<string, unknown> | undefined;
    if (!["liabilities", "goals", "budgets", "recurringTransactions", "plans", "rules", "netWorthSnapshots",
      "realizedInvestmentEvents", "marketAlerts", "expectedDividends", "targetAllocations", "planNotes"]
      .every(key => Array.isArray(source[key])) || !source.currencyRates || !source.currency ||
      !Array.isArray(investments?.portfolio) || !Array.isArray(investments.watchlist)) return null;
    if (exportedSince(source, 18) &&
      (!ARCHIVE_ARRAYS.every(key => Array.isArray(source[key])) || !Array.isArray(investments.purchaseDebits))) return null;
  }
  let parsed = localStateSchema.safeParse(raw);
  if (!parsed.success && parsed.error.issues.every(issue => issue.code === "too_big" &&
      issue.path[0] === "transactions" && issue.path[2] === "tags" && issue.path.length === 4)) {
    // Older writers did not limit tags. Trim metadata, never remove the transaction.
    const book = raw as { transactions: Array<{ tags?: string[] }> };
    parsed = localStateSchema.safeParse({
      ...book,
      transactions: book.transactions.map(row => row.tags
        ? { ...row, tags: row.tags.map(tag => tag.slice(0, 40)) }
        : row)
    });
  }
  if (!parsed.success) return null;
  const state = parsed.data;
  const accounts = new Map(state.accounts.map(account => [account.id, account.currency]));
  const categories = new Set(state.categories.map(category => category.id));
  for (const [field] of STAMPED) {
    const rows = (state as Record<string, unknown>)[field];
    if (!Array.isArray(rows)) continue;
    const ids = new Set<string>();
    for (const item of rows) {
      if (typeof item?.id !== "string") continue;
      if (ids.has(item.id)) return null;
      ids.add(item.id);
    }
  }
  const liabilities = new Set(state.liabilities.map(item => item.id));
  // Historical payments may outlive a deliberately removed debt.
  for (const deletion of state.deletions) {
    if (deletion.collection === "liabilities") liabilities.add(deletion.key);
  }
  const transfers = new Map<string, typeof state.transactions>();
  const splits = new Map<string, number>();
  for (const row of state.transactions) {
    if (!accounts.has(row.account.id) || !categories.has(row.category.id)) return null;
    if (row.liabilityId && !liabilities.has(row.liabilityId)) return null;
    const transferId = transferKeyOf(row);
    if (transferId) {
      if (row.splitGroupId || row.liabilityId) return null;
      const pair = transfers.get(transferId) ?? [];
      pair.push(row);
      transfers.set(transferId, pair);
    }
    if (row.splitGroupId) splits.set(row.splitGroupId, (splits.get(row.splitGroupId) ?? 0) + 1);
  }
  for (const count of splits.values()) if (count < 2) return null;
  for (const pair of transfers.values()) {
    if (pair.length !== 2 || pair[0].type === pair[1].type || pair[0].account.id === pair[1].account.id)
      return null;
    const [debit, credit] = pair[0].type === "EXPENSE" ? pair : [pair[1], pair[0]];
    const from = accounts.get(debit.account.id)!;
    const to = accounts.get(credit.account.id)!;
    if (from === to) {
      if (debit.amount !== credit.amount) return null;
      continue;
    }
    // Old currency transfers lack a recorded rate. Today's quote must never
    // invalidate a historical booking. Either leg may have been edited last.
    const rate = debit.transferRate;
    if (rate !== credit.transferRate) return null;
    if (rate === undefined) continue;
    const reverse = from === "RUB" || to === "RUB" ? rate : 1 / rate;
    if (exchange(debit.amount, from, to, rate) === credit.amount ||
        exchange(credit.amount, to, from, reverse) === debit.amount) continue;
    // A user-specified target rounds the amount to send UP to the next cent.
    const needed = to === "RUB" ? credit.amount / rate : credit.amount * reverse;
    if (Math.ceil(needed * 100 - 1e-6) / 100 !== debit.amount) return null;
  }
  return state;
}
