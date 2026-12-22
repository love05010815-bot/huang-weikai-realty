/**
 * 成交文（後台 /admin/deal-post）的規則。純函式、不碰 DOM，客戶端與 check 腳本共用。
 *
 * 兩件事：
 *  ① **FB 文案**：他打一段成交的敘述 → 產一段固定指令讓他貼進自己的 ChatGPT（免費路線，同照片美化）。
 *  ② **正方形海報**：他傳跟客戶的合照 → 瀏覽器 canvas 畫 1080×1080。這裡只放排版用的計算
 *     （照片怎麼裁、字怎麼縮），實際下筆在 `src/app/admin/deal-post/draw.ts`。
 *
 * 🔴 2026-12-21 他指定：海報上只印「區域／社區名／成交年月」。門牌、樓層、客戶姓名、成交價一律不放，
 *    文案也一樣（指令裡寫死，敘述裡有也要拿掉）。
 *
 * 改完跑 `npm run check:deal-post`。
 */

/** 文案與署名要用到的他的資料。頁面從 `@/config/owner` 組好傳進來（lib 不直接 import，check 腳本才跑得動）。 */
export type OwnerInfo = { name: string; alias: string; title: string; company: string; phone: string; lineId: string };

/** 海報邊長（px）。FB／IG 正方形貼文的建議尺寸。 */
export const POSTER_SIZE = 1080;

export type DateStyle = "roc" | "ad";
export type Tone = "warm" | "pro" | "lively";
export type PosterStyle = "festive" | "luxe" | "pop";

export type DealInput = {
  /** 行政區，例：梧棲、梧棲區。 */
  area: string;
  /** 社區名，可空（透天、土地沒有社區名）。 */
  community: string;
  /** 成交年月，`YYYY-MM`（<input type="month"> 的值）。 */
  month: string;
  dateStyle: DateStyle;
  /** 他自己打的成交敘述。 */
  story: string;
  tone: Tone;
  /** 文案最後要不要附 LINE 與電話。 */
  withContact: boolean;
};

export const DEFAULT_INPUT: DealInput = {
  area: "",
  community: "",
  month: "",
  dateStyle: "roc",
  story: "",
  tone: "warm",
  withContact: true,
};

/** 海線常用的行政區，給輸入框當建議；打別的也可以。 */
export const AREA_SUGGESTIONS = ["梧棲區", "清水區", "沙鹿區", "龍井區", "大甲區", "大肚區", "外埔區", "大安區", "北屯區"] as const;

export const TONES: { v: Tone; label: string; brief: string }[] = [
  { v: "warm", label: "溫馨感謝", brief: "像在跟朋友分享一件開心的事，重點放在跟客戶之間的信任與感謝" },
  { v: "pro", label: "專業穩重", brief: "沉穩、有條理，帶出這次成交的關鍵做法（定價、曝光、溝通），但不賣弄術語" },
  { v: "lively", label: "活潑輕鬆", brief: "輕快、有畫面感，句子短，可以帶一點幽默，但不要喊口號" },
];

export const POSTER_STYLES: { v: PosterStyle; label: string; hint: string }[] = [
  { v: "festive", label: "喜氣紅金", hint: "紅底金字、彩帶，最有成交的喜氣" },
  { v: "luxe", label: "質感墨綠金", hint: "照片滿版、深色漸層、金色細線" },
  { v: "pop", label: "活潑拍立得", hint: "亮色幾何圖案、照片像拍立得斜貼" },
];

export const HEADLINES = ["賀成交", "恭喜成交", "感謝委託", "圓滿交屋", "成家囉"] as const;

/** `YYYY-MM` → { y, m }；格式不對回 null。 */
export function parseMonth(month: string): { y: number; m: number } | null {
  const hit = /^(\d{4})-(\d{1,2})$/.exec(month.trim());
  if (!hit) return null;
  const y = Number(hit[1]);
  const m = Number(hit[2]);
  if (y < 1912 || m < 1 || m > 12) return null;
  return { y, m };
}

/** 今天是哪個月（`YYYY-MM`），給成交年月當預設值。 */
export function currentMonth(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

/** 成交年月的顯示字：民國「115 年 12 月」／西元「2026 年 12 月」。讀不懂回空字串。 */
export function monthLabel(month: string, style: DateStyle): string {
  const p = parseMonth(month);
  if (!p) return "";
  return style === "roc" ? `${p.y - 1911} 年 ${p.m} 月` : `${p.y} 年 ${p.m} 月`;
}

/** 海報上的短版日期：「115.12」／「2026.12」。 */
export function monthShort(month: string, style: DateStyle): string {
  const p = parseMonth(month);
  if (!p) return "";
  const mm = String(p.m).padStart(2, "0");
  return style === "roc" ? `${p.y - 1911}.${mm}` : `${p.y}.${mm}`;
}

/** 行政區統一成帶「區」的寫法：「梧棲」→「梧棲區」；已經有區／鄉／鎮／市就不動。 */
export function normalizeArea(area: string): string {
  const a = area.replace(/\s+/g, "").replace(/^(台中市|臺中市)/, "");
  if (!a) return "";
  return /[區鄉鎮市]$/.test(a) ? a : `${a}區`;
}

/**
 * 社區名裡不該出現的東西：門牌與樓層。他指定海報只印「區域／社區名」，
 * 手滑把「○○社區 12 樓」「中山路 100 號」打進來，這裡會講。
 */
export function communityWarning(community: string): string | null {
  const c = community.trim();
  if (!c) return null;
  if (/\d+\s*(樓|F\b|f\b)|[一二三四五六七八九十]+樓/.test(c)) return "社區名裡有樓層，海報會印出來。請只留社區名。";
  if (/\d+\s*(號|巷|弄)|(路|街|大道)\s*\d|[路街]\S*段/.test(c)) return "這看起來是門牌，海報會印出來。請只留社區名。";
  return null;
}

/** 海報要印的字，全部從輸入算出來；畫的人不用再判斷空值。 */
export type PosterText = {
  headline: string;
  /** 主要地點：有社區名就是社區名，沒有就是行政區。 */
  place: string;
  /** 次要地點：有社區名時放行政區，否則空字串。 */
  placeSub: string;
  /** 「115 年 12 月」。 */
  date: string;
  /** 「115.12」。 */
  dateShort: string;
  /** 署名（預設不印，他沒選聯絡方式）；空字串＝不印。 */
  signature: string;
};

export function posterText(
  input: Pick<DealInput, "area" | "community" | "month" | "dateStyle">,
  headline: string,
  signature: string,
): PosterText {
  const area = normalizeArea(input.area);
  const community = input.community.trim();
  return {
    headline: headline.trim() || HEADLINES[0],
    place: community || area,
    placeSub: community ? area : "",
    date: monthLabel(input.month, input.dateStyle),
    dateShort: monthShort(input.month, input.dateStyle),
    signature: signature.trim(),
  };
}

/** 還缺什麼才能出海報／出指令。空陣列＝可以。 */
export function missingForPoster(input: DealInput, hasPhoto: boolean): string[] {
  const out: string[] = [];
  if (!normalizeArea(input.area)) out.push("區域");
  if (!parseMonth(input.month)) out.push("成交年月");
  if (!hasPhoto) out.push("合照");
  return out;
}

/** 敘述少於這個字數，ChatGPT 只能硬掰，所以不給複製。 */
export const MIN_STORY = 20;

export function missingForPrompt(input: DealInput): string[] {
  const out: string[] = [];
  if (!normalizeArea(input.area)) out.push("區域");
  if (!parseMonth(input.month)) out.push("成交年月");
  if (input.story.trim().length < MIN_STORY) out.push(`成交敘述（至少 ${MIN_STORY} 個字）`);
  return out;
}

/** 貼進 ChatGPT 的指令。 */
export function buildPrompt(input: DealInput, OWNER: OwnerInfo): string {
  const area = normalizeArea(input.area);
  const community = input.community.trim();
  const tone = TONES.find((t) => t.v === input.tone) ?? TONES[0];
  const where = community ? `台中市${area}「${community}」` : `台中市${area}`;
  const tags = [`#${area}房屋`, community ? `#${community}` : `#${area}買房`, "#成交", `#${OWNER.company}`, `#${OWNER.name}`];

  const lines = [
    `你是台灣房仲「${OWNER.name}」（${OWNER.title}）的社群小編。他剛成交一個案子，請幫他寫一篇要發在 Facebook 粉絲專頁的成交文。`,
    "",
    "【這次成交】",
    `- 地點：${where}`,
    `- 成交年月：${monthLabel(input.month, input.dateStyle)}`,
    "",
    "【他自己的敘述】（以這段為準）",
    input.story.trim(),
    "",
    "【寫法】",
    `1. 用${OWNER.alias}的第一人稱「我」來寫，語氣：${tone.label}——${tone.brief}。`,
    "2. 開頭兩行是鉤子：Facebook 在「查看更多」之前只看得到前兩三行，要讓人想點開。不要用「賀成交」三個字當開頭（海報上已經有了）。",
    "3. 中段講這次成交的故事：只能用上面敘述裡有的內容，可以整理順序、補上銜接的句子，**不可以編出敘述裡沒有的情節、對話或數字**。",
    "4. 接著是感謝：謝謝屋主或買方的信任。",
    "5. 再用一兩句話，對「正在考慮買房或賣房的人」說話，內容要跟這次的故事有關，不要講空話。",
    input.withContact
      ? `6. 最後一段是聯絡方式，照這樣寫：歡迎私訊粉專，或加 LINE ${OWNER.lineId}、來電 ${OWNER.phone}。`
      : "6. 最後一句請讀者私訊粉專，不要寫電話或 LINE。",
    `7. 文末放 5 到 8 個 hashtag，一定要有：${tags.join(" ")}，其餘依內容補。`,
    "8. 全文 250 到 400 個中文字（不含 hashtag）。每段之間空一行。",
    // 2026-12-22 他說「成交文案要加一些 EMOJI 的圖案」。原本寫「可以放、不超過 8 個」，
    // 模型看到「可以」就幾乎不放——所以寫成一定要、給下限，並指定放哪裡。
    "9. 一定要用 emoji 圖案，讓貼文看起來活潑：**每一段的開頭都要有一個 emoji**，段落中間遇到重點（感謝、開心、鑰匙、房子、握手這類）再點綴幾個。" +
      "版本一全文 8 到 14 個、版本二 5 到 8 個。挑跟內容有關的（例如 🎉🏠🔑🤝🙏✨💪📍📩），同一個不要連用三次以上，也不要一整排連續貼。",
    "",
    "【絕對不可以】",
    "- 不可以出現門牌、路名加號碼、樓層、戶別。敘述裡有也要拿掉，只說到社區或行政區。",
    "- 不可以出現客戶的姓名。敘述裡有也要拿掉，一律寫「屋主」「買方」「這對夫妻」這類稱呼。",
    "- 不可以出現成交價、開價、底價、每坪單價、服務費等任何金額。",
    "- 不可以出現「保證」「穩賺」「必漲」「零風險」「最後機會」「最高價」「最快」「第一名」「全台第一」這類保證或誇大的字眼。",
    "- 不可以替他加任何頭銜、獎項、成交件數或業績數字。",
    "- 不可以批評其他房仲或同業。",
    "",
    "【請這樣交稿】",
    "給我兩個版本，分別標「版本一」「版本二」：版本一照上面的字數完整寫；版本二濃縮成 120 到 180 字的短版。",
    "兩個版本都是可以直接複製貼上的純文字，不要用 Markdown 的粗體或標題符號，也不要在前後加說明。",
  ];
  return lines.join("\n");
}

/* ───────── 海報排版用的計算 ───────── */

export type Rect = { x: number; y: number; w: number; h: number };

/**
 * 照片要鋪滿一個框（cover）：回傳「從原圖的哪一塊取」。
 * zoom ≥ 1（1＝剛好鋪滿）；fx／fy 是 0–1 的取景位置（0.5＝置中，0＝貼左／上）。
 */
export function coverSource(imgW: number, imgH: number, boxW: number, boxH: number, zoom = 1, fx = 0.5, fy = 0.5): Rect {
  if (imgW <= 0 || imgH <= 0 || boxW <= 0 || boxH <= 0) return { x: 0, y: 0, w: 0, h: 0 };
  const z = Math.max(1, zoom);
  const scale = Math.max(boxW / imgW, boxH / imgH) * z;
  const w = boxW / scale;
  const h = boxH / scale;
  const cx = Math.min(1, Math.max(0, fx));
  const cy = Math.min(1, Math.max(0, fy));
  return { x: (imgW - w) * cx, y: (imgH - h) * cy, w, h };
}

/**
 * 把字縮到塞得進 maxWidth：從 max 開始每次小 2px，到 min 為止。
 * measure(size) 回傳那個字級下的寬度（canvas 的 measureText）。
 */
export function fitFont(measure: (size: number) => number, maxWidth: number, max: number, min: number): number {
  for (let size = max; size > min; size -= 2) {
    if (measure(size) <= maxWidth) return size;
  }
  return min;
}

/** 下載檔名：`成交海報_梧棲區_某某社區_115.12.jpg`。檔名不能有的字元換成底線。 */
export function posterFileName(input: Pick<DealInput, "area" | "community" | "month" | "dateStyle">): string {
  const parts = ["成交海報", normalizeArea(input.area), input.community.trim(), monthShort(input.month, input.dateStyle)]
    .filter(Boolean)
    .map((s) => s.replace(/[\\/:*?"<>|\s]+/g, "_"));
  return `${parts.join("_")}.jpg`;
}
