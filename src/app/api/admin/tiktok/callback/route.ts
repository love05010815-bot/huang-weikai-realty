/**
 * GET /api/admin/tiktok/callback —— TikTok 授權回呼
 *
 * 🚨 admin ＋ state 兩道都過才換權杖。
 *    換完導回 /admin/inbox/videos?tiktok=bound|fail，失敗原因帶在網址上、頁面會印出來 ——
 *    不然綁失敗只會看到一個沒反應的畫面。
 *    綁成功順手把影片觀看數的 30 分鐘快取丟掉，回去那一頁就是含 TikTok 的新數字。
 */
import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { revalidateTag } from "next/cache";
import { isCurrentUserAdmin } from "@/lib/admin-check";
import { exchangeTiktokCode } from "@/lib/tiktok";
import { VIDEO_STATS_TAG } from "@/lib/video-stats";
import { TIKTOK_OAUTH_STATE_COOKIE } from "../auth/route";

export const dynamic = "force-dynamic";

function stateMatches(received: string | null, expected: string | undefined): boolean {
  if (!received || !expected) return false;
  const a = Buffer.from(received, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

function redirectAndClear(back: URL): NextResponse {
  const response = NextResponse.redirect(back);
  response.cookies.set(TIKTOK_OAUTH_STATE_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/admin/tiktok/callback",
    maxAge: 0,
  });
  return response;
}

export async function GET(req: NextRequest) {
  const back = new URL("/admin/inbox/videos", req.url);

  if (!(await isCurrentUserAdmin())) {
    return redirectAndClear(new URL("/admin", req.url));
  }

  const err =
    req.nextUrl.searchParams.get("error_description") || req.nextUrl.searchParams.get("error");
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");

  if (!stateMatches(state, req.cookies.get(TIKTOK_OAUTH_STATE_COOKIE)?.value)) {
    back.searchParams.set("tiktok", "state_invalid");
    return redirectAndClear(back);
  }

  if (err || !code) {
    back.searchParams.set("tiktok", "fail");
    if (err) back.searchParams.set("why", err.slice(0, 160));
    return redirectAndClear(back);
  }

  const result = await exchangeTiktokCode(code);
  back.searchParams.set("tiktok", result.ok ? "bound" : "fail");
  if (!result.ok && result.error) back.searchParams.set("why", result.error.slice(0, 200));
  if (result.ok) revalidateTag(VIDEO_STATS_TAG, "max");
  return redirectAndClear(back);
}
