"use server";
/**
 * 開箱拍攝分鏡（/admin/storyboard）的動作。
 *
 * 截圖本身由瀏覽器打 `/api/admin/listings/photo` 傳上 Blob，這裡只記「哪個案子、哪支影片、第幾秒、哪張圖」。
 * 每一個都先擋權限（server action 可以被直接 POST）。
 * ⚠️ 這個檔只能 export async function（"use server" 檔的每個 export 都會被登記成 action）；
 *    型別一律讓畫面從 `lib/shoot-plan.ts` import type。
 */
import { revalidatePath } from "next/cache";
import { isCurrentUserAdmin } from "@/lib/admin-check";
import { deleteListingPhoto } from "@/lib/listing-photos";
import type { ProjectView } from "@/lib/shoot-plan";
import {
  addShootClip,
  createShootProject,
  getShootProject,
  removeShootClip,
  removeShootProject,
  setShootClipLabel,
  setShootRequested,
  updateShootProject,
} from "@/lib/shoot-store";

type Result = { ok: boolean; error?: string };
type ProjectResult = Result & { project?: ProjectView };

const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

async function reload(id: string): Promise<ProjectResult> {
  const project = await getShootProject(id);
  if (!project) return { ok: false, error: "找不到這個案子，請重新整理" };
  revalidatePath("/admin/storyboard");
  return { ok: true, project };
}

export async function createShootProjectAction(name: string, notes: string): Promise<ProjectResult> {
  if (!(await isCurrentUserAdmin())) return { ok: false, error: "權限不足" };
  try {
    const id = await createShootProject(String(name ?? ""), String(notes ?? ""));
    return await reload(id);
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

export async function updateShootProjectAction(id: string, name: string, notes: string): Promise<ProjectResult> {
  if (!(await isCurrentUserAdmin())) return { ok: false, error: "權限不足" };
  try {
    await updateShootProject(id, String(name ?? ""), String(notes ?? ""));
    return await reload(id);
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

export async function addShootClipAction(
  id: string,
  clip: { name: string; dur: number; label: string; frames: { t: number; url: string }[] },
): Promise<ProjectResult> {
  if (!(await isCurrentUserAdmin())) return { ok: false, error: "權限不足" };
  try {
    await addShootClip(id, clip);
    return await reload(id);
  } catch (e) {
    // 沒記成功：剛傳上去的那幾張沒有人指著，順手清掉（只會刪 Blob 網域的）
    for (const f of clip?.frames ?? []) await deleteListingPhoto(String(f?.url ?? ""));
    return { ok: false, error: msg(e) };
  }
}

export async function setShootClipLabelAction(id: string, clipNo: number, label: string): Promise<Result> {
  if (!(await isCurrentUserAdmin())) return { ok: false, error: "權限不足" };
  try {
    await setShootClipLabel(id, Number(clipNo), String(label ?? ""));
    revalidatePath("/admin/storyboard");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

export async function removeShootClipAction(id: string, clipNo: number): Promise<ProjectResult> {
  if (!(await isCurrentUserAdmin())) return { ok: false, error: "權限不足" };
  try {
    await removeShootClip(id, Number(clipNo));
    return await reload(id);
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

export async function removeShootProjectAction(id: string): Promise<Result> {
  if (!(await isCurrentUserAdmin())) return { ok: false, error: "權限不足" };
  try {
    const found = await removeShootProject(id);
    if (!found) return { ok: false, error: "這個案子已經不在了，請重新整理" };
    revalidatePath("/admin/storyboard");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

export async function setShootRequestedAction(id: string, on: boolean): Promise<ProjectResult> {
  if (!(await isCurrentUserAdmin())) return { ok: false, error: "權限不足" };
  try {
    await setShootRequested(id, Boolean(on));
    return await reload(id);
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

/** 畫面上「看分鏡好了沒」那顆：重讀一次這個案子。 */
export async function reloadShootProjectAction(id: string): Promise<ProjectResult> {
  if (!(await isCurrentUserAdmin())) return { ok: false, error: "權限不足" };
  try {
    return await reload(id);
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}
