/**
 * GET /api/team/pricing?lat=&lng=&district= —— 同事版開價速算（/pricing）的資料
 *
 * 跟 /api/admin/pricing 回一樣的東西（同一個 buildPricingPayload），差別只在誰進得來：
 * 這裡認**同事的個人入口**（lib/team-hub.ts 的 cookie，每次都重新查；停用的同事拿不到）。
 * 資料本身是內政部公開的實價登錄，沒有任何客戶個資。
 */
import { NextResponse } from "next/server";
import { buildPricingPayload } from "@/lib/pricing-data";
import { currentTeamMember } from "@/lib/team-hub";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  let ok = false;
  try {
    ok = Boolean(await currentTeamMember());
  } catch {
    return NextResponse.json({ error: "系統暫時連不上，請稍後再試一次。" }, { status: 500 });
  }
  if (!ok) return NextResponse.json({ error: "請重新從你的店內小工具入口進來一次。" }, { status: 403 });

  const url = new URL(req.url);
  const lat = Number(url.searchParams.get("lat"));
  const lng = Number(url.searchParams.get("lng"));
  // 臺中市的範圍；亂填的座標不查
  if (!(lat > 23.9 && lat < 24.5 && lng > 120.4 && lng < 121.5)) {
    return NextResponse.json({ error: "座標不在臺中市範圍內" }, { status: 400 });
  }
  try {
    return NextResponse.json(await buildPricingPayload({ lat, lng }, url.searchParams.get("district") || "", url.origin));
  } catch (error) {
    console.error("[team pricing] 查詢失敗:", error);
    return NextResponse.json({ error: "成交資料暫時讀不到，請稍後再試一次。" }, { status: 500 });
  }
}
