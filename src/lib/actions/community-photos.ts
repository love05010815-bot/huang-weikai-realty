"use server";
/**
 * 社區外觀照（/admin/deals「社區外觀照」分頁）的動作：設定／移除。
 *
 * 照片本身先由瀏覽器打 `/api/admin/listings/photo` 傳上 Blob，這裡只把「哪個社區用哪張」記進資料庫。
 * 每一個都先擋權限（server action 可以被直接 POST）。
 * 存完把前台 /deals 的快取打掉，他一傳完前台就看得到。
 * ⚠️ 這個檔只能 export async function（"use server" 檔的每個 export 都會被登記成 action）。
 */
import { revalidatePath, revalidateTag } from "next/cache";
import { isCurrentUserAdmin } from "@/lib/admin-check";
import { removeCommunityPhoto, setCommunityPhoto } from "@/lib/community-photos";
import { deleteListingPhoto } from "@/lib/listing-photos";
import { TRACK_RECORD_TAG } from "@/lib/track-record";

type Result = { ok: boolean; error?: string };

function refresh() {
  // 第二個參數照這個專案既有的寫法（見 actions/video-stats.ts）
  revalidateTag(TRACK_RECORD_TAG, "max");
  revalidatePath("/deals");
  revalidatePath("/admin/deals");
}

export async function saveCommunityPhotoAction(name: string, url: string): Promise<Result> {
  if (!(await isCurrentUserAdmin())) return { ok: false, error: "權限不足" };
  try {
    await setCommunityPhoto(String(name ?? ""), String(url ?? ""));
  } catch (e) {
    // 沒記成功：剛傳上去的那張沒有人指著它，順手清掉（只會刪 Blob 網域的）
    await deleteListingPhoto(String(url ?? ""));
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  refresh();
  return { ok: true };
}

export async function removeCommunityPhotoAction(name: string): Promise<Result> {
  if (!(await isCurrentUserAdmin())) return { ok: false, error: "權限不足" };
  try {
    const found = await removeCommunityPhoto(String(name ?? ""));
    if (!found) return { ok: false, error: "這個社區本來就沒有照片，請重新整理" };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  refresh();
  return { ok: true };
}
