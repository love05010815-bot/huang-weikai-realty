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
import { auth } from "@/auth";
import { isCurrentUserAdmin } from "@/lib/admin-check";
import {
  claimFsbo,
  dismissFsbo,
  importFsbo,
  releaseFsbo,
  sanitizeImport,
  setFsboNote,
  setFsboPhone,
  setFsboResult,
} from "@/lib/fsbo";
import { FSBO_STATUS, type FsboStatus } from "@/lib/fsbo-text";
import { taipeiDay } from "@/lib/site-visits";

type Result = { ok: boolean; error?: string };

const DENIED: Result = { ok: false, error: "權限不足" };

function describeError(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

async function whoAmI(): Promise<{ email: string; name: string }> {
  const session = await auth();
  const u = (session?.user || {}) as { email?: string | null; name?: string | null };
  const email = (u.email || "").toLowerCase();
  return { email, name: (u.name || "").trim() || email.split("@")[0] || "我" };
}

function okId(id: unknown): id is string {
  return typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);
}

export async function importFsboAction(items: unknown): Promise<Result & { added?: number; seen?: number }> {
  if (!(await isCurrentUserAdmin())) return DENIED;
  const clean = sanitizeImport(items);
  if (clean.length === 0) return { ok: false, error: "貼上的內容裡沒有 591 物件連結" };
  try {
    const r = await importFsbo(clean, taipeiDay());
    revalidatePath("/admin/fsbo");
    return { ok: true, ...r };
  } catch (e) {
    return { ok: false, error: describeError(e) };
  }
}

export async function claimFsboAction(id: string): Promise<Result> {
  if (!(await isCurrentUserAdmin())) return DENIED;
  if (!okId(id)) return { ok: false, error: "缺少物件 id" };
  try {
    const me = await whoAmI();
    const got = await claimFsbo(id, me.email, me.name);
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
    const me = await whoAmI();
    const got = await dismissFsbo(id, status, me.email, me.name);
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
