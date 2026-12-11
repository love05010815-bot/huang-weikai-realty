"use server";
/**
 * 短影音製作（/admin/video-maker）的動作。
 *
 * 檔案本身由瀏覽器直傳 Blob（`/api/admin/video-maker/upload` 只發權杖），這裡只記「哪個專案、哪一類、哪個檔」。
 * 每一個都先擋權限（server action 可以被直接 POST）。
 * ⚠️ 這個檔只能 export async function（"use server" 檔的每個 export 都會被登記成 action）；
 *    型別一律讓畫面從 `lib/video-maker-plan.ts` import type。
 */
import { revalidatePath } from "next/cache";
import { isCurrentUserAdmin } from "@/lib/admin-check";
import { MAKER_PREFIX, isFileKind, isMakerBlobUrl, requestBlocker, type MakerProject } from "@/lib/video-maker-plan";
import {
  addMakerFile,
  clearMakerSources,
  createMakerProject,
  getMakerProject,
  removeMakerFile,
  removeMakerProject,
  removeMakerVersion,
  setMakerRequested,
  updateMakerProject,
} from "@/lib/video-maker-store";

type Result = { ok: boolean; error?: string };
type ProjectResult = Result & { project?: MakerProject };

const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const PAGE = "/admin/video-maker";

async function reload(id: string): Promise<ProjectResult> {
  const project = await getMakerProject(id);
  if (!project) return { ok: false, error: "找不到這個專案，請重新整理" };
  revalidatePath(PAGE);
  return { ok: true, project };
}

export async function createMakerProjectAction(name: string, brief: string): Promise<ProjectResult> {
  if (!(await isCurrentUserAdmin())) return { ok: false, error: "權限不足" };
  try {
    return await reload(await createMakerProject(String(name ?? ""), String(brief ?? "")));
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

export async function updateMakerProjectAction(id: string, name: string, brief: string): Promise<ProjectResult> {
  if (!(await isCurrentUserAdmin())) return { ok: false, error: "權限不足" };
  try {
    await updateMakerProject(id, String(name ?? ""), String(brief ?? ""));
    return await reload(id);
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

/** 瀏覽器直傳完一個檔之後來記一筆。沒記成功就把那個檔從 Blob 拿掉（沒有人指著的檔只會白占空間）。 */
export async function addMakerFileAction(
  id: string,
  file: { kind: string; name: string; url: string; size: number; contentType: string },
): Promise<ProjectResult> {
  if (!(await isCurrentUserAdmin())) return { ok: false, error: "權限不足" };
  try {
    if (!isFileKind(file?.kind)) throw new Error("檔案類別不對");
    await addMakerFile(id, { ...file, kind: file.kind });
    return await reload(id);
  } catch (e) {
    const url = String(file?.url ?? "");
    if (isMakerBlobUrl(url, id, "src")) {
      try {
        const { del } = await import("@vercel/blob");
        await del(url);
      } catch (err) {
        console.error("[video-maker] 清掉沒記成功的檔失敗:", err);
      }
    }
    return { ok: false, error: msg(e) };
  }
}

export async function removeMakerFileAction(id: string, fileId: number): Promise<ProjectResult> {
  if (!(await isCurrentUserAdmin())) return { ok: false, error: "權限不足" };
  try {
    await removeMakerFile(id, Number(fileId));
    return await reload(id);
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

export async function clearMakerSourcesAction(id: string): Promise<ProjectResult & { removed?: number; bytes?: number }> {
  if (!(await isCurrentUserAdmin())) return { ok: false, error: "權限不足" };
  try {
    const r = await clearMakerSources(id);
    return { ...(await reload(id)), ...r };
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

export async function setMakerRequestedAction(id: string, on: boolean): Promise<ProjectResult> {
  if (!(await isCurrentUserAdmin())) return { ok: false, error: "權限不足" };
  try {
    if (on) {
      const p = await getMakerProject(id);
      if (!p) return { ok: false, error: "找不到這個專案，請重新整理" };
      const why = requestBlocker(p);
      if (why) return { ok: false, error: why };
    }
    await setMakerRequested(id, Boolean(on));
    return await reload(id);
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

export async function removeMakerVersionAction(id: string, verNo: number): Promise<ProjectResult> {
  if (!(await isCurrentUserAdmin())) return { ok: false, error: "權限不足" };
  try {
    await removeMakerVersion(id, Number(verNo));
    return await reload(id);
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

export async function removeMakerProjectAction(id: string): Promise<Result> {
  if (!(await isCurrentUserAdmin())) return { ok: false, error: "權限不足" };
  try {
    const found = await removeMakerProject(id);
    if (!found) return { ok: false, error: "這個專案已經不在了，請重新整理" };
    revalidatePath(PAGE);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

/** 畫面上「看做好了沒」那顆：重讀一次這個專案。 */
export async function reloadMakerProjectAction(id: string): Promise<ProjectResult> {
  if (!(await isCurrentUserAdmin())) return { ok: false, error: "權限不足" };
  try {
    return await reload(id);
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

/**
 * 「查整個 Blob 用了多少」：把整個 store 列一遍加總（照片、影片、暫存檔全部算）。
 * list 是計次的進階操作，所以只在他按的時候才查，不是每次開頁面都查。
 */
export async function blobUsageAction(): Promise<
  { ok: true; totalBytes: number; makerBytes: number; count: number; truncated: boolean } | { ok: false; error: string }
> {
  if (!(await isCurrentUserAdmin())) return { ok: false, error: "權限不足" };
  try {
    const { list } = await import("@vercel/blob");
    let cursor: string | undefined;
    let totalBytes = 0;
    let makerBytes = 0;
    let count = 0;
    let pages = 0;
    do {
      const page = await list({ limit: 1000, cursor });
      for (const b of page.blobs) {
        totalBytes += b.size;
        if (b.pathname.startsWith(MAKER_PREFIX)) makerBytes += b.size;
        count += 1;
      }
      cursor = page.hasMore ? page.cursor : undefined;
      pages += 1;
    } while (cursor && pages < 10);
    return { ok: true, totalBytes, makerBytes, count, truncated: Boolean(cursor) };
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}
