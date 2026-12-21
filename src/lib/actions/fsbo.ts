"use server";
/**
 * 屋主自售開發後台的動作：貼上匯入、認領（我聯繫了）、放回、改結果、存電話／備註。
 *
 * 每一個都先擋權限再做事 —— server action 可以被直接 POST。
 * 純內部工具，只 revalidate 後台自己這頁。
 *
 * ⚠️ "use server" 檔不能 `export type { }` 轉出型別（見記憶 learning_use_server_type_reexport），
 *    畫面要的型別從 lib/fsbo-text.ts import。
 */
import { revalidatePath } from "next/cache";
import { isCurrentUserAdmin } from "@/lib/admin-check";
import { OWNER } from "@/config/owner";
import {
  FSBO_OWNER,
  claimFsbo,
  dismissFsbo,
  importFsbo,
  releaseFsbo,
  sanitizeImport,
  setFsboNote,
  setFsboPhone,
  setFsboResult,
  updateFsboInfo,
  upsertFsboDetail,
  validateFsboInfo,
  type FsboInfoInput,
} from "@/lib/fsbo";
import { FSBO_STATUS, extractPhone, type FsboStatus } from "@/lib/fsbo-text";
import { taipeiDay } from "@/lib/site-visits";

type Result = { ok: boolean; error?: string };

const DENIED: Result = { ok: false, error: "權限不足" };

function describeError(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** 後台只有本人進得來：認領一律記成 "owner"，跟他自己的同事版連結是同一個人（見 lib/fsbo.ts 的 FSBO_OWNER） */
const ME = { who: FSBO_OWNER, name: OWNER.alias };

function okId(id: unknown): id is string {
  return typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);
}

export async function importFsboAction(items: unknown): Promise<Result & { added?: number; seen?: number }> {
  if (!(await isCurrentUserAdmin())) return DENIED;
  const clean = sanitizeImport(items);
  if (clean.length === 0) return { ok: false, error: "內容裡沒有讀到 591／樂屋網／好房網的出售物件連結" };
  try {
    const r = await importFsbo(clean, taipeiDay());
    revalidatePath("/admin/fsbo");
    return { ok: true, ...r };
  } catch (e) {
    return { ok: false, error: describeError(e) };
  }
}

/** 貼的是單一物件頁：新增或補上那一筆的資訊；電話是他自己複製的頁面上的，一起存 */
export async function importFsboDetailAction(item: unknown, phone: unknown): Promise<Result & { mode?: "added" | "updated"; phoneSaved?: boolean }> {
  if (!(await isCurrentUserAdmin())) return DENIED;
  const [clean] = sanitizeImport([item]);
  if (!clean) return { ok: false, error: "沒讀到物件編號，請確認是 591／樂屋網／好房網的出售物件頁" };
  const tel = extractPhone(String(phone ?? "").slice(0, 80));
  try {
    const mode = await upsertFsboDetail(clean, tel, taipeiDay());
    revalidatePath("/admin/fsbo");
    revalidatePath("/fsbo");
    return { ok: true, mode, phoneSaved: Boolean(tel) };
  } catch (e) {
    return { ok: false, error: describeError(e) };
  }
}

export async function updateFsboInfoAction(id: string, input: FsboInfoInput): Promise<Result> {
  if (!(await isCurrentUserAdmin())) return DENIED;
  if (!okId(id)) return { ok: false, error: "缺少物件 id" };
  const checked = validateFsboInfo(input);
  if (!checked.ok) return { ok: false, error: checked.error };
  try {
    await updateFsboInfo(id, checked.value);
  } catch (e) {
    return { ok: false, error: describeError(e) };
  }
  revalidatePath("/admin/fsbo");
  revalidatePath("/fsbo");
  return { ok: true };
}

export async function claimFsboAction(id: string): Promise<Result> {
  if (!(await isCurrentUserAdmin())) return DENIED;
  if (!okId(id)) return { ok: false, error: "缺少物件 id" };
  try {
    const got = await claimFsbo(id, ME.who, ME.name);
    revalidatePath("/admin/fsbo");
    return got ? { ok: true } : { ok: false, error: "這一件已經有人在聯繫了" };
  } catch (e) {
    return { ok: false, error: describeError(e) };
  }
}

export async function dismissFsboAction(id: string, status: string): Promise<Result> {
  if (!(await isCurrentUserAdmin())) return DENIED;
  if (!okId(id)) return { ok: false, error: "缺少物件 id" };
  if (status !== "agent" && status !== "gone") return { ok: false, error: "不認得的狀態" };
  try {
    const got = await dismissFsbo(id, status, ME.who, ME.name);
    revalidatePath("/admin/fsbo");
    return got ? { ok: true } : { ok: false, error: "這一件已經有人處理了" };
  } catch (e) {
    return { ok: false, error: describeError(e) };
  }
}

export async function releaseFsboAction(id: string): Promise<Result> {
  if (!(await isCurrentUserAdmin())) return DENIED;
  if (!okId(id)) return { ok: false, error: "缺少物件 id" };
  try {
    await releaseFsbo(id);
  } catch (e) {
    return { ok: false, error: describeError(e) };
  }
  revalidatePath("/admin/fsbo");
  return { ok: true };
}

export async function setFsboResultAction(id: string, status: string): Promise<Result> {
  if (!(await isCurrentUserAdmin())) return DENIED;
  if (!okId(id)) return { ok: false, error: "缺少物件 id" };
  if (!(FSBO_STATUS as readonly string[]).includes(status) || status === "open") return { ok: false, error: "不認得的狀態" };
  try {
    const done = await setFsboResult(id, status as FsboStatus);
    revalidatePath("/admin/fsbo");
    return done ? { ok: true } : { ok: false, error: "這一件還沒有人認領" };
  } catch (e) {
    return { ok: false, error: describeError(e) };
  }
}

export async function setFsboPhoneAction(id: string, raw: string): Promise<Result & { phone?: string }> {
  if (!(await isCurrentUserAdmin())) return DENIED;
  if (!okId(id)) return { ok: false, error: "缺少物件 id" };
  try {
    const phone = await setFsboPhone(id, String(raw ?? "").slice(0, 400));
    if (phone === null) return { ok: false, error: "沒讀到電話號碼，請再貼一次" };
    revalidatePath("/admin/fsbo");
    return { ok: true, phone };
  } catch (e) {
    return { ok: false, error: describeError(e) };
  }
}

export async function setFsboNoteAction(id: string, note: string): Promise<Result> {
  if (!(await isCurrentUserAdmin())) return DENIED;
  if (!okId(id)) return { ok: false, error: "缺少物件 id" };
  try {
    await setFsboNote(id, String(note ?? ""));
  } catch (e) {
    return { ok: false, error: describeError(e) };
  }
  revalidatePath("/admin/fsbo");
  return { ok: true };
}
