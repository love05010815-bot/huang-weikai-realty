/**
 * LINE webhook 裡屬於「買方配對」的那幾句 —— 由 /api/line/webhook 在記錄完訊息之後呼叫
 *
 * 只接手三種訊息，其餘一律回 false 讓原本的流程（收件匣、AI 客服）繼續：
 *   1. 含預約編號「BK-XXXXXX」→ 這是買方從 /match 預約完被導過來送的。綁定 LINE、回確認卡、通知你。
 *   2. 「我的預約」→ 列出他的預約與狀態。
 *   3. 「找房」「配對」這種單一關鍵字 → 回配對頁入口卡。
 *   4. 「修改條件」→ 同一張卡，但先顯示他目前的條件，按鈕字樣改成「重新設定條件」。
 *   5. 「停止通知」／「恢復通知」→ 開關新物件推播（不影響預約看屋的確認訊息）。
 *      刻意只認**整句就是關鍵字**的訊息；「我想找房子在沙鹿…」這種真的在問的話留給你本人回。
 *   6. 「名片」→ 回瑋凱的名片卡。他自己打的還可以多帶物件（見 replyCard）。
 *
 * 第 3、4 種會順手用 LINE userId 建立／找出 match_buyer 並簽一個識別碼放進連結 ——
 * 這樣買方**不必等到預約**就綁得到人，換手機重填條件也不會變成兩筆（見 lib/match/token.ts）。
 *
 * 這三種都是交易性的回覆，不受 config/line-bot.ts 的 BOT_ENABLED 管 ——
 * 買方送了預約編號卻沒收到確認，比機器人多講一句話嚴重得多。
 * 回過的內容也寫進 line_bot_message，收件匣才看得到「系統回了什麼」。
 */
import { VIEWING_STATUS } from "@/config/match";
import { OWNER } from "@/config/owner";
import { getEstimateRequestByCode, linkEstimateRequest } from "@/lib/estimate-request";
import { REQUEST_CODE_RE, houseLine, requestConfirmReply, snapshotLine } from "@/lib/estimate-request-text";
import { saveMessage } from "@/lib/line-bot/store";
import { getAgentLineIds, isAgent } from "./agents";
import { agentCardMessage, pushMessages, replyMessages, text, viewingConfirmFlex, welcomeFlex } from "./line";
import { describePreference } from "./matcher";
import {
  getListing,
  getListings,
  getViewingByCode,
  listAvailableListings,
  listOpenViewings,
  listViewingsByLine,
  type MatchListing,
  setBuyerFlagsByLine,
  updateViewing,
  upsertBuyer,
} from "./store";
import { createBuyerToken } from "./token";
import { applyViewingStatus } from "./viewing-status";

type Ctx = { userId: string; text: string; replyToken: string; displayName: string | null };

const CODE_RE = /BK-[A-Z0-9]{6}/i;
const MENU_RE = /^(找房|配對|開始配對|我要找房|預約看屋)$/;
const EDIT_RE = /^(修改條件|更改條件|改條件|更新條件|修改需求|重新配對|重設條件)$/;
const STOP_RE = /^(停止通知|取消通知|不要通知|停止推播|退出配對)$/;
const RESUME_RE = /^(恢復通知|開啟通知|繼續通知|重新通知)$/;
const CARD_RE = /^(名片|聯絡方式|怎麼聯絡)$/;

/** 他自己叫名片卡時可以多帶參數：「名片 3」「名片 編號 編號」（見 replyCard） */
const AGENT_CARD_RE = /^(名片|我的名片|自我介紹)\s*(.*)$/;
/** 一張 carousel 最多 10 格，名片本身佔一格 */
const MAX_CARD_LISTINGS = 9;

/** 專員（你本人／工作帳）在官方帳號裡改狀態用的指令。買方打這些沒有用 —— 只認名單上的 userId。 */
const AGENT_CMD_RE = /^(確認|取消|完成|已完成|看屋完成|結案)\s*(BK-[A-Z0-9]{6})$/i;
const AGENT_STATUS: Record<string, string> = {
  確認: "confirmed",
  已確認: "confirmed",
  確定: "confirmed",
  取消: "cancelled",
  已取消: "cancelled",
  完成: "done",
  已完成: "done",
  看屋完成: "done",
  結案: "done",
};

/**
 * 不帶編號的版本：他剛收到通知、人在那個聊天室，直接回「已確認」就該生效 ——
 * 要他從通知裡抄一串 BK-XXXXXX 才算數，等於把他趕回後台，那就失去意義了。
 * 對象＝最新一筆還沒結束的預約，回覆裡會講清楚改的是哪一筆。
 *
 * 刻意不收「OK」「好」這種太常用的字：他在這個聊天室打那兩個字不見得是要改狀態。
 */
const AGENT_BARE_RE = /^(確認|已確認|確定|取消|已取消|完成|已完成|看屋完成|結案)$/;

export async function handleMatchTextMessage(params: Ctx): Promise<boolean> {
  const message = params.text.trim();

  // 🔴 專員本人傳的訊息絕對不能走買方那條路。
  //    他在聊天室貼一個預約編號，下面那段會把「他」綁成那筆預約的買方、把預約改指到他身上 ——
  //    2026-09-16 之前真的會這樣。先攔下來，順便讓他可以直接用 LINE 改狀態、不必開後台。
  if (await isAgent(params.userId)) {
    return handleAgentMessage(params, message);
  }

  const code = message.match(CODE_RE)?.[0]?.toUpperCase();
  if (code) {
    await linkViewing(code, params);
    return true;
  }

  // 屋主從 /estimate「請瑋凱本人看一次」導過來送的「行情諮詢 EV-XXXXXX」（2026-11-30）
  const evCode = message.match(REQUEST_CODE_RE)?.[0]?.toUpperCase();
  if (evCode) {
    await linkEstimate(evCode, params);
    return true;
  }

  if (/^我的預約$/.test(message)) {
    await replyMyViewings(params);
    return true;
  }

  if (MENU_RE.test(message) || EDIT_RE.test(message)) {
    await replyMatchEntry(params, EDIT_RE.test(message));
    return true;
  }

  if (STOP_RE.test(message) || RESUME_RE.test(message)) {
    await switchNotify(params, RESUME_RE.test(message));
    return true;
  }

  if (CARD_RE.test(message)) {
    await replyCard(params, "", false);
    return true;
  }

  return false;
}

// ---------------------------------------------------------------- 專員（你）

/**
 * 專員傳進來的訊息。
 *
 *   「已確認」「取消」「完成」  → 改**最新一筆還沒結束**的預約（他剛收到通知，人就在那個聊天室）
 *   確認／取消／完成 BK-XXXXXX → 指定某一筆（同時有好幾筆時用）
 *   只貼一個 BK-XXXXXX        → 回那筆預約的內容（**不會**把你綁成買方）
 *   其他                      → 回 false，照原本的流程進收件匣，機器人不出聲
 *
 * 三條路都走 lib/match/viewing-status.ts，跟後台那顆下拉是同一段程式。
 */
async function handleAgentMessage(params: Ctx, message: string): Promise<boolean> {
  const cmd = message.match(AGENT_CMD_RE);
  if (cmd) {
    const status = AGENT_STATUS[cmd[1]];
    const code = cmd[2].toUpperCase();
    const viewing = await getViewingByCode(code);
    if (!viewing) {
      await agentReply(params, `找不到預約編號 ${code}，請確認後再試一次。`);
      return true;
    }
    const res = await applyViewingStatus(viewing.id, status);
    if (!res.ok) {
      await agentReply(params, `${code} 改狀態失敗：${res.error ?? "請稍後再試"}`);
      return true;
    }
    const label = VIEWING_STATUS[status] ?? status;
    const tail = !viewing.lineUserId
      ? "（買方還沒綁 LINE，沒有通知他）"
      : status === "confirmed" || status === "cancelled"
        ? res.notified
          ? "，已通知買方"
          : "，但通知買方失敗，請自己跟他說一聲"
        : "";
    await agentReply(params, `${code} 已標記為「${label}」${tail}`);
    return true;
  }

  const bareCmd = message.match(AGENT_BARE_RE);
  if (bareCmd) {
    const status = AGENT_STATUS[bareCmd[1]];
    const open = await listOpenViewings(5);
    if (!open.length) {
      await agentReply(params, "目前沒有還沒結束的預約。要改某一筆請打「確認 BK-XXXXXX」。");
      return true;
    }
    const target = open[0];
    const res = await applyViewingStatus(target.id, status);
    if (!res.ok) {
      await agentReply(params, `${target.code} 改狀態失敗：${res.error ?? "請稍後再試"}`);
      return true;
    }
    const label = VIEWING_STATUS[status] ?? status;
    const who = `${target.name}｜${target.preferredAt || "時間待安排"}`;
    const tail = !target.lineUserId
      ? "（買方還沒綁 LINE，沒有通知他）"
      : status === "confirmed" || status === "cancelled"
        ? res.notified
          ? "，已通知買方"
          : "，但通知買方失敗，請自己跟他說一聲"
        : "";
    const more =
      open.length > 1
        ? `\n（另外還有 ${open.length - 1} 筆沒結束的預約沒動到，要改那些請打「確認 BK-XXXXXX」）`
        : "";
    await agentReply(params, `${target.code}（${who}）已標記為「${label}」${tail}${more}`);
    return true;
  }

  const card = message.match(AGENT_CARD_RE);
  if (card) {
    await replyCard(params, (card[2] ?? "").trim(), true);
    return true;
  }

  // 他自己貼屋主的行情諮詢編號（或自己試這條流程）→ 回那筆的內容，**不會**把他綁成屋主
  const evCode = message.match(REQUEST_CODE_RE)?.[0]?.toUpperCase();
  if (evCode) {
    const req = await getEstimateRequestByCode(evCode);
    await agentReply(
      params,
      req
        ? [
            `${req.code}｜屋主行情諮詢`,
            `房子：${houseLine(req.input)}`,
            `社區／路段：${req.contact.place || "（沒填）"}`,
            `站上試算：${snapshotLine(req.snapshot)}`,
            `稱呼：${req.contact.name}｜${req.contact.phone || "沒留電話"}`,
            req.contact.note ? `補充：${req.contact.note}` : null,
            `LINE：${req.lineUserId ? (req.lineName ?? "已綁定") : "（屋主還沒到官方 LINE 送出編號）"}`,
            "",
            "（你在專員名單裡，所以這支 LINE 送編號不會被綁成屋主；要試屋主那一面請用別支 LINE。）",
          ]
            .filter((l): l is string => l !== null)
            .join("\n")
        : `找不到行情諮詢編號 ${evCode}。`,
    );
    return true;
  }

  const bare = message.match(/^BK-[A-Z0-9]{6}$/i)?.[0]?.toUpperCase();
  if (bare) {
    const viewing = await getViewingByCode(bare);
    if (!viewing) {
      await agentReply(params, `找不到預約編號 ${bare}。`);
      return true;
    }
    const listing = await getListing(viewing.listingId);
    const lines = [
      `${viewing.code}｜${VIEWING_STATUS[viewing.status] ?? viewing.status}`,
      `物件：${listing?.title ?? viewing.listingId}`,
      `時間：${viewing.preferredAt || "待安排"}`,
      `姓名：${viewing.name}｜${viewing.phone}`,
      viewing.note ? `備註：${viewing.note}` : null,
      `改狀態：確認 ${viewing.code}／取消 ${viewing.code}／完成 ${viewing.code}`,
    ].filter((l): l is string => l !== null);
    await agentReply(params, lines.join("\n"));
    return true;
  }

  return false;
}

async function agentReply({ userId, replyToken }: Ctx, msg: string): Promise<void> {
  await replyMessages(replyToken, [text(msg)]);
  await saveMessage(userId, "assistant", msg, "bot");
}

// ---------------------------------------------------------------- 名片卡

/**
 * 回一張名片卡。
 *
 * 他自己打的時候可以多帶東西（買方打就只有單張名片）：
 *   名片              → 只有名片
 *   名片 3            → 名片＋最新上架的 3 間
 *   名片 A123 B456    → 名片＋指定編號的那幾間（找不到或已下架的自動略過）
 *
 * 🔴 這是**免費**的一條路：reply 不計費，他收到之後長按→轉傳到群組或客戶聊天室也不計費。
 *    不要改成 push 主動發給誰 —— 那就開始吃每月 200 則的額度了。
 */
async function replyCard(params: Ctx, arg: string, forAgent: boolean): Promise<void> {
  let listings: MatchListing[] = [];
  let note = "";
  try {
    const wantLatest = /^\d+$/.test(arg) ? Number(arg) : 0;
    if (wantLatest > 0) {
      // listAvailableListings 已經是最新上架的在前
      listings = (await listAvailableListings()).slice(0, Math.min(wantLatest, MAX_CARD_LISTINGS));
      if (!listings.length) note = "目前庫裡沒有在售的物件，先給你單張名片。";
    } else if (arg) {
      const ids = arg.split(/[\s,，、]+/).filter(Boolean).slice(0, MAX_CARD_LISTINGS);
      listings = await getListings(ids);
      const missing = ids.length - listings.length;
      if (missing > 0) note = `有 ${missing} 個編號找不到或已下架，沒放進卡片。`;
    }
  } catch (e) {
    // 撈物件失敗不該讓整張名片發不出去 —— 至少把名片給他
    console.error("[match/webhook] 名片卡取物件失敗（只回名片）:", e);
    note = "物件資料讀取失敗，先給你單張名片。";
  }

  const hint = forAgent
    ? "長按這張卡 →「轉傳」，就能貼到群組或客戶的聊天室。\n要帶物件可以打「名片 3」（最新 3 間）或「名片 編號 編號」。"
    : "";
  const tail = [note, hint].filter(Boolean).join("\n\n");

  await replyMessages(params.replyToken, [agentCardMessage(listings), ...(tail ? [text(tail)] : [])]);
  await saveMessage(
    params.userId,
    "assistant",
    `［系統］名片卡${listings.length ? `＋${listings.length} 間物件` : ""}`,
    "bot",
  );
}

/**
 * 回配對頁入口卡。
 *
 * 這裡用 LINE userId 建立／找出買方（upsertBuyer 的 uq_match_buyer_line 保證同一個人只有一筆），
 * 再簽一個識別碼放進連結。他在網頁填的條件會直接寫回這一筆 ——
 * **不必等他預約看屋才綁得到人**，也不會因為換手機而分裂成兩筆。
 * 拿不到識別碼（資料庫掛了、沒設簽章密鑰）照樣把卡發出去，只是連結不認人。
 */
async function replyMatchEntry({ userId, replyToken, displayName }: Ctx, editing: boolean): Promise<void> {
  let token: string | null = null;
  let summary: string | null = null;
  try {
    const buyer = await upsertBuyer({ lineUserId: userId, displayName, followed: true });
    token = createBuyerToken(buyer.id);
    summary = buyer.preference ? describePreference(buyer.preference) : null;
  } catch (e) {
    console.error("[match/webhook] 取買方識別碼失敗（照樣回入口卡）:", e);
  }
  await replyMessages(replyToken, [welcomeFlex({ token, summary, mode: editing ? "edit" : "new" })]);
  await saveMessage(userId, "assistant", editing ? "［系統］更新條件入口卡" : "［系統］配對頁入口卡", "bot");
}

/**
 * 開關新物件推播。只動 notify，不動 followed ——
 * 「我不想一直收到新物件」跟「我封鎖了這個帳號」是兩件事，後台要分得出來。
 * 預約看屋的確認、你手動改狀態的通知都不受這個開關影響。
 */
async function switchNotify({ userId, replyToken }: Ctx, on: boolean): Promise<void> {
  let msg: string;
  try {
    const buyer = await setBuyerFlagsByLine(userId, { notify: on });
    if (!buyer) {
      msg = "您目前還沒有設定購屋條件，所以不會收到新物件通知。輸入「找房」就可以開始配對。";
    } else {
      msg = on
        ? "已重新開啟新物件通知 🔔\n有符合您條件的物件進來時會第一時間通知您。"
        : "已停止新物件通知 🔕\n需要時輸入「恢復通知」就會再開啟；您的預約看屋確認訊息不受影響。";
    }
  } catch (e) {
    console.error("[match/webhook] 切換通知失敗:", e);
    msg = "系統忙碌中，請稍後再試一次，或直接在此留言告訴我們。";
  }
  await replyMessages(replyToken, [text(msg)]);
  await saveMessage(userId, "assistant", msg, "bot");
}

async function linkViewing(code: string, { userId, replyToken, displayName }: { userId: string; replyToken: string; displayName: string | null }): Promise<void> {
  const viewing = await getViewingByCode(code);
  if (!viewing) {
    const msg = `找不到預約編號 ${code}，請確認後再試一次，或直接留言告訴我們想看的物件。`;
    await replyMessages(replyToken, [text(msg)]);
    await saveMessage(userId, "assistant", msg, "bot");
    return;
  }

  const listings = await getListings(viewing.listingIds);
  const listing = listings[0] ?? null;
  const buyer = await upsertBuyer({ id: viewing.buyerId, lineUserId: userId, displayName, name: viewing.name, phone: viewing.phone, followed: true });
  const firstLink = viewing.lineUserId !== userId;
  const updated = await updateViewing(viewing.id, {
    lineUserId: userId,
    buyerId: buyer.id,
    linked: true,
    status: viewing.status === "pending" ? "linked" : viewing.status,
  });

  await replyMessages(replyToken, [
    viewingConfirmFlex(updated ?? viewing, listings),
    text("已完成綁定 ✅ 專員會盡快與您聯繫確認看屋時間。"),
  ]);
  const what = listings.length > 1 ? `共 ${listings.length} 間` : (listing?.title ?? viewing.listingId);
  await saveMessage(userId, "assistant", `［系統］預約確認卡 ${code}（${what}／${viewing.preferredAt}）`, "bot");

  // 建立預約時已經完整通知過你了（/api/match/viewing），這裡只補一句「他綁好 LINE 了」，
  // 讓你知道可以直接在官方帳號聊天室找到他。
  if (firstLink) {
    const who = displayName ? `${displayName}（${viewing.name}）` : viewing.name;
    for (const uid of await getAgentLineIds()) {
      await pushMessages(uid, [text(`✅ ${code} 買方已綁定 LINE：${who}\n${what}｜${viewing.preferredAt || "時間待安排"}`)]);
    }
  }
}

/**
 * 屋主送出「行情諮詢 EV-XXXXXX」→ 記下是哪一支 LINE、回確認（reply，不計費）、通知瑋凱可以去聊天室找他。
 * 建立當下已經完整通知過一次（/api/estimate/request），這裡只補「他綁好 LINE 了」。
 */
async function linkEstimate(code: string, { userId, replyToken, displayName }: Ctx): Promise<void> {
  const req = await getEstimateRequestByCode(code);
  if (!req) {
    const msg = `找不到行情諮詢編號 ${code}，請確認後再試一次，或直接在這裡留言告訴我們房子的狀況。`;
    await replyMessages(replyToken, [text(msg)]);
    await saveMessage(userId, "assistant", msg, "bot");
    return;
  }

  const { firstLink } = await linkEstimateRequest(req, userId, displayName);
  const msg = requestConfirmReply(req, OWNER.alias);
  await replyMessages(replyToken, [text(msg)]);
  await saveMessage(userId, "assistant", `［系統］行情諮詢確認 ${code}（${houseLine(req.input)}）`, "bot");

  if (firstLink) {
    const who = displayName ? `${displayName}（${req.contact.name}）` : req.contact.name;
    for (const uid of await getAgentLineIds()) {
      await pushMessages(uid, [
        text(`✅ ${code} 屋主已加官方 LINE：${who}\n${houseLine(req.input)}${req.contact.place ? `｜${req.contact.place}` : ""}\n到官方帳號聊天室找這個名字就能直接回他。`),
      ]);
    }
  }
}

async function replyMyViewings({ userId, replyToken }: { userId: string; replyToken: string }): Promise<void> {
  const list = await listViewingsByLine(userId, 5);
  let msg: string;
  if (!list.length) {
    msg = "目前沒有預約紀錄。輸入「找房」可以開始配對物件喔！";
  } else {
    const rows: string[] = [];
    for (const v of list) {
      const listing = await getListing(v.listingId);
      rows.push(`• ${v.code}｜${listing?.title ?? v.listingId}\n  ${v.preferredAt || "時間待安排"}｜${VIEWING_STATUS[v.status] ?? v.status}`);
    }
    msg = `您的預約：\n${rows.join("\n")}`;
  }
  await replyMessages(replyToken, [text(msg)]);
  await saveMessage(userId, "assistant", msg, "bot");
}
