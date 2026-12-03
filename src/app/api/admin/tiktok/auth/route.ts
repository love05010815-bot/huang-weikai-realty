/**
 * GET /api/admin/tiktok/auth —— 點「綁定 TikTok」→ 導去 TikTok 的授權頁
 *
 * 🚨 只有 admin 進得來（未登入回 403，不會把陌生人導去 TikTok 的同意頁）。
 * ⚠️ 授權頁要用**發影片的那個 TikTok 帳號**登入（他的帳號是用 IG 註冊的，電腦上選 QR code 用手機掃最快）。
 *    Sandbox 模式下，那個帳號要先加進 App 的 Target users，不然授權頁會拒絕。
 */
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { isCurrentUserAdmin } from "@/lib/admin-check";
import { getTiktokAuthUrl, isTiktokConfigured } from "@/lib/tiktok";

export const dynamic = "force-dynamic";

export const TIKTOK_OAUTH_STATE_COOKIE = "admin_tiktok_oauth_state";

export async function GET() {
  if (!(await isCurrentUserAdmin())) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  if (!isTiktokConfigured()) {
    return NextResponse.json(
      { error: "TikTok App 未設定（需環境變數 TIKTOK_CLIENT_KEY 與 TIKTOK_CLIENT_SECRET）" },
      { status: 500 },
    );
  }

  const state = randomUUID().replace(/-/g, "");
  const response = NextResponse.redirect(getTiktokAuthUrl(state));
  response.cookies.set(TIKTOK_OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/admin/tiktok/callback",
    maxAge: 10 * 60,
  });
  return response;
}
