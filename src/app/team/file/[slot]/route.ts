/**
 * /team/file/<post591|fb>?f=zip|manual —— 同事入口的外掛安裝檔與操作手冊。
 *
 * 檔案放在 Vercel Blob（npm run team:publish 傳上去），**網址不送到瀏覽器**：每次下載都先認
 * 同事入口的 cookie（個人金鑰），再由這裡去 Blob 拿來轉交。同事被停用後連安裝檔也拿不到。
 *
 * 檔案都很小（zip 一兩百 KB、手冊幾十 KB），整包轉交不會碰到 Vercel 4.5MB 的回應上限。
 * 以後若有超過 4MB 的檔，這條路要改成轉址，不然會回 413。
 */
import { NextResponse, type NextRequest } from "next/server";
import { currentTeamMember, readFiles } from "@/lib/team-hub";
import { isBlobUrl, isFileSlot } from "@/lib/team-hub-core";

export const dynamic = "force-dynamic";

const MAX_BYTES = 4 * 1024 * 1024;

export async function GET(req: NextRequest, ctx: { params: Promise<{ slot: string }> }) {
  const { slot } = await ctx.params;
  const kind = req.nextUrl.searchParams.get("f") === "manual" ? "manual" : "zip";

  let unlocked = false;
  try {
    unlocked = Boolean(await currentTeamMember());
  } catch {
    return new NextResponse("系統暫時連不上，請稍後再試。", { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
  // 認不出是誰：帶回入口（不說這個檔存不存在）
  if (!unlocked) return NextResponse.redirect(new URL("/team", req.url), 302);
  if (!isFileSlot(slot)) return new NextResponse("找不到這個檔案。", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });

  const file = (await readFiles())[slot];
  const url = file ? (kind === "zip" ? file.zipUrl : file.manualUrl) : null;
  if (!file || !isBlobUrl(url)) {
    return new NextResponse("這個檔案還沒放上來。", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  }

  const upstream = await fetch(url);
  if (!upstream.ok) {
    console.error("[team/file] Blob 拿不到:", slot, kind, upstream.status);
    return new NextResponse("檔案暫時拿不到，請稍後再試。", { status: 502, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
  const body = await upstream.arrayBuffer();
  if (body.byteLength > MAX_BYTES) {
    console.error("[team/file] 檔案太大，這條路轉交不了:", slot, kind, body.byteLength);
    return new NextResponse("檔案太大，請跟瑋凱說一聲。", { status: 500, headers: { "content-type": "text/plain; charset=utf-8" } });
  }

  const headers: Record<string, string> = { "cache-control": "private, no-store", "x-robots-tag": "noindex" };
  if (kind === "zip") {
    headers["content-type"] = "application/zip";
    // 中文檔名：filename 給不認 UTF-8 的舊瀏覽器一個英文備援
    headers["content-disposition"] = `attachment; filename="${slot}-v${file.version.replace(/[^0-9A-Za-z.]/g, "")}.zip"; filename*=UTF-8''${encodeURIComponent(file.zipName)}`;
  } else {
    headers["content-type"] = "text/html; charset=utf-8";
  }
  return new NextResponse(body, { status: 200, headers });
}
