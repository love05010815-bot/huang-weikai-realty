/**
 * 短影音製作（/admin/video-maker）的原始檔上傳 —— 只發「瀏覽器直傳 Blob」的短期權杖。
 *
 * 範本、素材、配樂單支可能上百 MB，Vercel 函式整個請求上限 4.5MB，所以檔案**完全不經過這支路由**：
 * 瀏覽器用 `@vercel/blob/client` 的 `upload()` 直接傳到 Blob，這裡只驗身分、限制路徑與大小。
 *
 * 🔴 `onBeforeGenerateToken` 是唯一的門：
 *    ① 一定要是管理員；
 *    ② 路徑只准是 `video-maker/<這個專案的編號>/src/<檔名>` —— 同一個 Blob 裡還有精選好案的照片，
 *       不准任何人（包含寫錯的前端）往別的前綴丟東西；
 *    ③ 專案要真的存在（免得往不存在的編號底下堆孤兒檔）。
 * 上傳完成後由畫面呼叫 `addMakerFileAction` 記進資料庫；沒記成功那個 action 會把檔案刪掉。
 */
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";
import { isCurrentUserAdmin } from "@/lib/admin-check";
import {
  ALLOWED_SOURCE_TYPES,
  MAX_SOURCE_BYTES,
  isFileKind,
  isMakerId,
  isSourcePathFor,
  quotaProblem,
} from "@/lib/video-maker-plan";
import { getMakerProject } from "@/lib/video-maker-store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const body = (await request.json()) as HandleUploadBody;
    const jsonResponse = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        if (!(await isCurrentUserAdmin())) throw new Error("權限不足");

        let payload: { id?: unknown; kind?: unknown; size?: unknown } = {};
        try {
          payload = JSON.parse(clientPayload ?? "{}") as typeof payload;
        } catch {
          throw new Error("上傳資訊不完整，請重新整理再試");
        }
        const id = payload.id;
        if (!isMakerId(id) || !isFileKind(payload.kind)) throw new Error("上傳資訊不完整，請重新整理再試");
        if (!isSourcePathFor(pathname, id)) throw new Error("上傳路徑不對");

        const project = await getMakerProject(id);
        if (!project) throw new Error("找不到這個專案，請重新整理");
        const size = Number(payload.size);
        const over = quotaProblem(project, Number.isFinite(size) && size > 0 ? size : 0);
        if (over) throw new Error(over);

        return {
          allowedContentTypes: ALLOWED_SOURCE_TYPES,
          // 同名的檔（很多都叫 IMG_0001.MOV）不會互蓋
          addRandomSuffix: true,
          // 真正的大小上限在這裡；前端那一道只是先講清楚
          maximumSizeInBytes: MAX_SOURCE_BYTES,
        };
      },
    });
    return NextResponse.json(jsonResponse);
  } catch (error) {
    // 回 400 不回 500（權限、路徑這類錯誤重試幾次都一樣）
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}
