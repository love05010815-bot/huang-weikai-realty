/**
 * 行情試算 →「請瑋凱本人看一次」：屋主按送出打這裡
 *
 * 流程跟買方預約看屋（/api/match/viewing）同一套：
 *   建一筆 estimate_request（編號 EV-XXXXXX）→ 同時在開發追蹤開一張卡 → 通知瑋凱 →
 *   回「導到官方 LINE」的連結（預填「行情諮詢 EV-XXXXXX」）→ 屋主按送出 → webhook 綁定 LINE。
 *
 * 建立當下就通知（LINE 推播＋Email＋admin 群）—— 屋主就算沒去 LINE 送那一句，瑋凱也知道有人問。
 *
 * 站上給屋主看的數字**在伺服器重算一次**再存，不收瀏覽器傳來的金額：
 * 通知裡那行「站上試算」要是他真的看到的數字，不能是誰都能亂填的欄位。
 *
 * 防濫用：看不見的 website 欄位（honeypot，有填就假裝成功）＋同一個 IP 10 分鐘 5 次。
 */
import { NextRequest, NextResponse } from "next/server";
import { OWNER, SITE_URL } from "@/config/owner";
import { createEstimateRequest } from "@/lib/estimate-request";
import {
  houseLine,
  requestConfirmText,
  requestNotifyText,
  snapshotOf,
  validateRequestContact,
} from "@/lib/estimate-request-text";
import { estimate, parseEstimateInput } from "@/lib/lvr-estimate";
import { getCachedEstimatePool } from "@/lib/lvr-estimate-data";
import { LVR_DISTRICTS } from "@/lib/lvr-parse";
import { notifyAbinAdminGroup } from "@/lib/line-notify";
import { escapeHtml, sendMail } from "@/lib/mail";
import { getAgentLineIds } from "@/lib/match/agents";
import { addFriendUrl, oaMessageUrl, pushMessages, text } from "@/lib/match/line";
import { qrDataUrl } from "@/lib/match/qr";
import { getClientIp, rateLimit } from "@/lib/rate-limit";
import { taipeiDay } from "@/lib/site-visits";

export const dynamic = "force-dynamic";

const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

export async function POST(req: NextRequest) {
  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "資料格式錯誤" }, { status: 400 });
  }

  if (str(body.website).trim()) {
    // honeypot 被填 = 機器人。回一個長得像成功的東西讓它走開，不存、不通知。
    return NextResponse.json({ code: "EV-000000", line: {} }, { status: 201 });
  }

  const limit = rateLimit(`estimate-request:${getClientIp(req)}`, 5, 10 * 60 * 1000);
  if (!limit.allowed) {
    return NextResponse.json({ error: `送出太多次了，請稍後再試，或直接來電 ${OWNER.phone}` }, { status: 429 });
  }

  const contact = validateRequestContact(body);
  if (!contact.ok) return NextResponse.json({ error: contact.error }, { status: 400 });

  const parsed = parseEstimateInput(
    { district: str(body.district), type: str(body.type), ping: str(body.ping), age: str(body.age) },
    LVR_DISTRICTS,
  );
  if (!parsed.input) {
    return NextResponse.json({ error: "試算條件不完整，請重新整理頁面再試一次" }, { status: 400 });
  }

  try {
    const pool = await getCachedEstimatePool(parsed.input.district, parsed.input.type);
    const snapshot = snapshotOf(estimate(parsed.input, pool, taipeiDay()));
    const request = await createEstimateRequest(parsed.input, contact.value, snapshot);

    // 通知失敗不能讓屋主看到錯誤 —— 這筆已經成立了。三條管道各自獨立失敗。
    const notice = requestNotifyText(request, { siteUrl: SITE_URL, leadCreated: Boolean(request.leadId) });
    try {
      for (const uid of await getAgentLineIds()) await pushMessages(uid, [text(notice)]);
    } catch (e) {
      console.error(`[estimate/request] ${request.code} LINE 通知失敗:`, e);
    }
    try {
      await sendMail({
        to: process.env.APPOINTMENT_ADMIN_EMAIL || OWNER.email,
        subject: `【屋主行情諮詢】${contact.value.name}｜${houseLine(parsed.input)}`,
        html: `<pre style="font:14px/1.6 -apple-system,'Noto Sans TC',sans-serif;white-space:pre-wrap">${escapeHtml(notice)}</pre>`,
        text: notice,
      });
    } catch (e) {
      console.error(`[estimate/request] ${request.code} 通知信失敗:`, e);
    }
    try {
      await notifyAbinAdminGroup(notice);
    } catch (e) {
      console.error(`[estimate/request] ${request.code} admin 群通知失敗:`, e);
    }

    const confirmText = requestConfirmText(request.code);
    const url = oaMessageUrl(confirmText);
    return NextResponse.json(
      {
        code: request.code,
        hasPhone: Boolean(contact.value.phone),
        line: {
          confirmText,
          oaMessageUrl: url,
          addFriendUrl: addFriendUrl(),
          // 桌機按那顆按鈕會被 LINE 導到官網首頁（深層連結只在手機有效），所以一併給 QR
          qrDataUrl: qrDataUrl(url),
        },
      },
      { status: 201 },
    );
  } catch (e) {
    console.error("[estimate/request] 建立失敗:", e);
    return NextResponse.json({ error: `目前無法送出，請稍後再試，或直接來電 ${OWNER.phone}` }, { status: 503 });
  }
}
