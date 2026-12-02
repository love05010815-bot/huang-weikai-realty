/**
 * GET /api/admin/pricing?lat=&lng=&district= —— 開價速算（/admin/pricing）的資料
 *
 * 回：周邊 800 公尺、近 5 年的成屋成交（含離查詢位置的距離）＋對得到建案的預售屋成交＋這一區各型態的趨勢。
 * 篩選、統計、開價都在瀏覽器算（`lib/pricing.ts`），所以改期間／距離不用再打一次。
 *
 * 🚨 只有 admin 進得來。資料本身是內政部公開的實價登錄，鎖起來是因為這是他的工作工具、不是給客戶的頁面
 *    （給客戶的是 /estimate）。
 */
import { NextResponse } from "next/server";
import { isCurrentUserAdmin } from "@/lib/admin-check";
import { buildPricingPayload } from "@/lib/pricing-data";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  if (!(await isCurrentUserAdmin())) return NextResponse.json({ error: "forbidden" }, { status: 403 });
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
    console.error("[pricing] 查詢失敗:", error);
    return NextResponse.json({ error: "成交資料暫時讀不到，請稍後再試一次。" }, { status: 500 });
  }
}
