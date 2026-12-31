/**
 * 同事工具入口（/team）上面列哪些工具 —— **要分享新工具給同事，只改這個檔**，部署後同事那條連結就多一張卡片。
 *
 * 三種卡片：
 *   open      直接開的頁面（純前端、不分人，例如租件圖片排版）。**那一頁自己要認入口的 cookie**
 *             （currentTeamMember，見 app/rental-sheet/page.tsx），不然同事離職後還是開得了
 *   personal  認人的工具（買方建檔）。入口已經知道是誰，直接帶他自己的金鑰開
 *   extension Chrome 外掛（591、FB）：下載最新版 zip＋操作手冊。授權碼仍是一人一組，不在這裡發
 *
 * ⚠️ 這裡只能放「同事可以用」的東西。後台 /admin/* 的網址放進來同事也開不了（Google 白名單），
 *    要開後台工具給同事得另外做公開版（像 /rental-sheet 那樣）。
 * ⚠️ 屋主建檔、成交紀錄、開發物件追蹤是他的客戶個資與業績，不放。
 * ⚠️ 這個檔會進瀏覽器，不要寫金鑰、授權碼、任何人的電話。
 */
import type { FileSlot } from "@/lib/team-hub-core";

/**
 * 入口的名字（2026-12-28 他指定：「同事工具」改成「太平洋房屋梧棲新市鎮店內小工具」）。
 * 畫面上分兩段印，窄螢幕只會在兩段中間換行；手機桌面圖示底下放不下全名，用短的那個。
 */
export const TEAM_HUB_NAME_PARTS = ["太平洋房屋梧棲新市鎮", "店內小工具"] as const;
export const TEAM_HUB_NAME = TEAM_HUB_NAME_PARTS.join("");
export const TEAM_HUB_SHORT_NAME = "店內小工具";

/**
 * 🔴 測試期間的暫時開關（2026-12-28 他說「測試期間租件排版先設公開」）：true＝ /rental-sheet 不認人、誰都能開。
 * **他通知「測試結束」時改成 false**，那一頁就回到「要先從個人入口進來過」（離職的同事開不了）。
 * 不要自己改回 false，也不要忘了這件事 —— 已記在 TODO_BOARD。
 */
export const RENTAL_SHEET_OPEN_DURING_TEST = true;

export type TeamTool =
  | { id: string; kind: "open"; title: string; desc: string; href: string; emoji: string }
  | { id: string; kind: "personal"; title: string; desc: string; path: "/intake" | "/fsbo"; emoji: string }
  | { id: string; kind: "extension"; title: string; desc: string; slot: FileSlot; emoji: string };

export type TeamGroup = { title: string; hint?: string; tools: TeamTool[] };

export const TEAM_GROUPS: TeamGroup[] = [
  {
    title: "帶看與開發",
    tools: [
      {
        id: "intake",
        kind: "personal",
        title: "買方建檔",
        desc: "接到買方馬上建檔，自動配對在售物件、傳專屬連結給客人。",
        path: "/intake",
        emoji: "🤝",
      },
      {
        id: "pricing",
        kind: "open",
        title: "開價速算",
        desc: "打地址或社區名，看周邊 300 公尺同類型的實價登錄，算開價數字與屋主實拿。",
        href: "/pricing",
        emoji: "💰",
      },
      // 2026-12-30 他說「後台競品分析也做到同事工具內」。跟後台 /admin/compare 同一個元件。
      {
        id: "compare",
        kind: "open",
        title: "競品分析",
        desc: "貼上同社區在賣的 591 物件，產出可以傳給屋主的四段分析。要自己複製貼上，資料不會上傳。",
        href: "/compare",
        emoji: "📊",
      },
      // 2026-12-31 他說「開發物件追蹤也幫我做到同事手冊」。同一個元件，但資料**各看各的**（他當場選的），見 app/leads/page.tsx。
      {
        id: "leads",
        kind: "open",
        title: "開發物件追蹤",
        desc: "看到的連結或地址丟進來，記什麼時候聯繫、找到屋主沒、進度到哪。只有你自己看得到。",
        href: "/leads",
        emoji: "🎯",
      },
      // 🔴 自售屋主認領（/fsbo）先不放：2026-12-28 他說「自售屋主認領先不要放給同事用，我還沒確認好」。
      //    等他說可以了再把下面這張卡片打開，不要自己加回去。
      // {
      //   id: "fsbo",
      //   kind: "personal",
      //   title: "自售屋主認領",
      //   desc: "屋主自售物件卡片牆，先按「我來打」再打電話，不會兩個人打到同一位屋主。",
      //   path: "/fsbo",
      //   emoji: "📞",
      // },
    ],
  },
  {
    title: "租賃",
    tools: [
      {
        id: "rental-sheet",
        kind: "open",
        title: "租件圖片排版",
        desc: "租約附件「房屋內部傢俱項目」：放照片、勾傢俱，列印或存成 PDF。照片不會上傳。",
        href: "/rental-sheet",
        emoji: "🖼️",
      },
      // 2026-12-28 他說「把這個功能也建立在同事工具裡」。跟後台 /admin/deposit-receipt 同一個元件。
      {
        id: "deposit-receipt",
        kind: "open",
        title: "定金收據（線上簽名）",
        desc: "租賃定金收據：現場填好，承租人在手機螢幕上簽名，存成圖片雙方各留一份。客人資料不會上傳。",
        href: "/deposit-receipt",
        emoji: "🧾",
      },
    ],
  },
  {
    title: "買賣文件",
    tools: [
      // 2026-12-30 他說「這份檔案也做到後台跟同事工具裡，一樣要可以線上簽名」。跟後台 /admin/poa 同一個元件。
      {
        id: "poa",
        kind: "open",
        title: "授權書（線上簽名）",
        desc: "不動產買賣授權書：現場填好，授權人與代理人在螢幕上簽名，存成圖片或 PDF。客人資料不會上傳。",
        href: "/poa",
        emoji: "✍️",
      },
    ],
  },
  {
    title: "廣告刊登（Chrome 外掛，要用電腦）",
    hint: "外掛的授權碼一人一組、綁一台電腦，跟瑋凱拿。",
    tools: [
      {
        id: "post591",
        kind: "extension",
        title: "591 刊登助手",
        desc: "貼上物件資料，自動填好 591／樂屋網的刊登表單。",
        slot: "post591",
        emoji: "🏠",
      },
      {
        id: "fb",
        kind: "extension",
        title: "FB 社團廣告助手",
        desc: "一版廣告，逐一發到勾好的 FB 社團，可排程。",
        slot: "fb",
        emoji: "📣",
      },
    ],
  },
];

/** 官網上本來就公開的工具：同事自己用、也可以直接傳給客戶 */
export const TEAM_PUBLIC_LINKS: { title: string; href: string }[] = [
  { title: "賣方實拿速算", href: "/seller-net" },
  { title: "我的房子行情多少", href: "/estimate" },
  { title: "海線實價登錄", href: "/lvr" },
  { title: "國中小學區查詢", href: "/school" },
  { title: "海線建案地圖", href: "/map" },
  { title: "全部免費小工具", href: "/tools" },
];
