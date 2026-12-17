/**
 * 🏠 屋主自售開發（/admin/fsbo）—— 純文字處理（沒有 Prisma，客戶端元件與 check 腳本都能 import）
 *
 * 591 禁止程式自動抓取（見記憶 learning_591_no_scraping），所以資料只有一條路進來：
 * **人在瀏覽器裡打開 591 的屋主自售列表，Ctrl+A、Ctrl+C，貼進這一頁。**
 *
 * 純文字的剪貼簿沒有連結，但瀏覽器同時會放一份 `text/html` —— 每張卡片的 <a href> 都在裡面。
 * 這裡就是靠那些連結切出每一筆：物件編號當去重的 key、連結之間的文字當那一筆的摘要。
 *
 * 🔴 這個檔不准用 `@/` 別名 import（check 腳本是 node 直接跑，不認別名），
 *    也不准 import lib/fsbo.ts（有 Prisma）。
 */

export type FsboParsed = {
  /** 去重用："591:19284756" */
  key: string;
  /** 物件頁網址（去掉 query 與 hash） */
  url: string;
  title: string;
  priceWan: number | null;
  ping: number | null;
  /** 卡片上的文字，原樣留著 —— 欄位沒解析到的時候，人還看得到 */
  summary: string;
  /** 卡片上第一張照片的網址（591 自己的圖床）；沒讀到是空字串。畫面直接連過去顯示，我們不下載、不轉存 */
  image: string;
};

/** 物件的處理狀態。open＝還沒人聯繫；contacting＝有人在聯繫；其餘＝已結束 */
export const FSBO_STATUS = ["open", "contacting", "signed", "refused", "agent", "gone"] as const;
export type FsboStatus = (typeof FSBO_STATUS)[number];

export const FSBO_STATUS_LABEL: Record<FsboStatus, string> = {
  open: "還沒人聯繫",
  contacting: "聯繫中",
  signed: "已簽委託",
  refused: "屋主婉拒",
  agent: "其實是仲介",
  gone: "已下架／已售",
};

/** 「有人在聯繫」分頁裡可以選的結果（open 要走「放回未聯繫」，不放在下拉裡） */
export const FSBO_RESULT_OPTIONS: FsboStatus[] = ["contacting", "signed", "refused", "agent", "gone"];

export type FsboTab = "open" | "contacting" | "done";

export function tabOf(status: FsboStatus): FsboTab {
  if (status === "open") return "open";
  if (status === "contacting") return "contacting";
  return "done";
}

/** 切字串但不切壞 emoji（同 owners-text.ts 的 cut） */
export function cut(s: string, n: number): string {
  const clean = s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "");
  const out = clean.slice(0, n);
  return /[\uD800-\uDBFF]$/.test(out) ? out.slice(0, -1) : out;
}

// ---------------------------------------------------------------- 連結 → 物件編號

const BASE = "https://sale.591.com.tw";

/**
 * 是不是 591 的「單一物件頁」連結；是就回編號與乾淨網址。
 * 列表頁、篩選連結、社區頁都不算 —— 判準是**路徑最後一段是一串 6～10 位數字**
 * （`/home/house/detail/2/19284756.html`、`/19284756`、`/sale-detail-19284756.html` 都收）。
 */
export function parse591Link(href: string): { id: string; url: string } | null {
  let u: URL;
  try {
    u = new URL(href.trim(), BASE);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.toLowerCase();
  if (host !== "591.com.tw" && !host.endsWith(".591.com.tw")) return null;
  const last = u.pathname.split("/").filter(Boolean).pop() ?? "";
  const m = last.match(/^(?:[a-z]+-)*?(\d{6,10})(?:\.html?)?$/i);
  if (!m) return null;
  return { id: m[1], url: `https://${host}${u.pathname}` };
}

/**
 * 卡片照片的網址：只收 591 自己網域的圖（擋掉追蹤像素、data: 佔位圖、別站的圖）。
 * 591 列表是延遲載入，真正的圖常在 data-src／data-original，src 是佔位圖 —— 呼叫端要依序試。
 */
export function parse591Image(src: string): string {
  let u: URL;
  try {
    u = new URL(src.trim(), BASE);
  } catch {
    return "";
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return "";
  const host = u.hostname.toLowerCase();
  if (host !== "591.com.tw" && !host.endsWith(".591.com.tw")) return "";
  if (!/[.](jpe?g|png|webp)(?:$|[!?@_])/i.test(u.pathname + u.search)) return "";
  const out = `https://${host}${u.pathname}${u.search}`;
  return out.length <= 500 ? out : "";
}

// ---------------------------------------------------------------- 欄位

/** 開價（萬）。「38.5 萬/坪」是單價，跳過 */
export function findPriceWan(text: string): number | null {
  const re = /(\d[\d,]*(?:\.\d+)?)\s*萬(?!\s*元?\s*[/／]\s*坪)/g;
  for (const m of text.matchAll(re)) {
    const n = Number(m[1].replace(/,/g, ""));
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

/** 坪數：第一個「數字＋坪」 */
export function findPing(text: string): number | null {
  const m = text.match(/(\d+(?:\.\d+)?)\s*坪/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * 從貼進來的任何文字裡撈第一支電話（他在 591 點「查看電話」後複製的可能帶姓名、空白、橫線）。
 * 手機 → 0912-345-678；市話原樣只留數字與橫線。撈不到回空字串。
 */
export function extractPhone(text: string): string {
  const t = (text ?? "").replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  const mobile = t.match(/(?<!\d)09\d{2}[\s-]?\d{3}[\s-]?\d{3}(?!\d)/);
  if (mobile) {
    const d = mobile[0].replace(/\D/g, "");
    return `${d.slice(0, 4)}-${d.slice(4, 7)}-${d.slice(7)}`;
  }
  const land = t.match(/(?<!\d)\(?0\d{1,2}\)?[\s-]?\d{3,4}[\s-]?\d{3,4}(?!\d)/);
  if (land) {
    const d = land[0].replace(/[)\s]/g, "-").replace(/[^\d-]/g, "").replace(/-+/g, "-");
    if (d.replace(/\D/g, "").length >= 9) return d;
  }
  return "";
}

// ---------------------------------------------------------------- 貼上的內容 → 一筆一筆

const OPEN = "\u0001";
const SEP = "\u0002";
const CLOSE = "\u0003";
const IMG_OPEN = "\u0004";
const IMG_CLOSE = "\u0005";
const IMG_RE = /\u0004([^\u0005]*)\u0005/g;
const IMG_ATTRS = ["data-src", "data-original", "data-lazy-src", "src"];

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => safeCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => safeCodePoint(Number(d)));
}

function safeCodePoint(n: number): string {
  try {
    return Number.isFinite(n) && n > 0 ? String.fromCodePoint(n) : "";
  } catch {
    return "";
  }
}

function tidyLines(text: string): string[] {
  return text
    .split("\n")
    .map((l) => l.replace(/[ \t 　]+/g, " ").trim())
    .filter(Boolean);
}

type Draft = { id: string; url: string; anchorTexts: string[]; body: string[]; image: string };

/** <img> 的屬性 → 照片標記（依序試延遲載入的屬性，最後才是 src）；不是 591 的圖就丟掉 */
function imgMarker(attrs: string): string {
  const found = new Map<string, string>();
  for (const m of attrs.matchAll(/([a-z-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    found.set(m[1].toLowerCase(), m[2] ?? m[3] ?? m[4] ?? "");
  }
  for (const name of IMG_ATTRS) {
    const url = parse591Image(decodeEntities(found.get(name) ?? ""));
    if (url) return ` ${IMG_OPEN}${url}${IMG_CLOSE} `;
  }
  return " ";
}

function finish(d: Draft): FsboParsed {
  const lines = tidyLines(d.body.join("\n"));
  // 去掉連續重複的行（圖片 alt 與標題常是同一句）
  const uniq = lines.filter((l, i) => l !== lines[i - 1]);
  const summary = cut(uniq.join(" ｜ "), 500);
  // 標題：這一筆裡最長那個連結的第一行；沒有就拿摘要第一行
  const anchorLines = d.anchorTexts.map((a) => tidyLines(a)[0] ?? "").filter((l) => l.length >= 2);
  const title = cut(anchorLines.sort((a, b) => b.length - a.length)[0] ?? uniq[0] ?? "", 120);
  return {
    key: `591:${d.id}`,
    url: d.url,
    title,
    priceWan: findPriceWan(summary),
    ping: findPing(summary),
    summary,
    image: d.image,
  };
}

/** 剪貼簿的 text/html → 物件清單。同一個編號出現很多次（圖片連結、標題連結）併成一筆。 */
export function parseFsboHtml(html: string): FsboParsed[] {
  let s = (html ?? "").replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, " ");
  s = s.replace(/<a\b([^>]*)>/gi, (_, attrs: string) => {
    const m = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const link = m ? parse591Link(decodeEntities(m[1] ?? m[2] ?? m[3] ?? "")) : null;
    return link ? `${OPEN}${link.id}${SEP}${link.url}${SEP}` : "";
  });
  s = s.replace(/<\/a\s*>/gi, CLOSE);
  s = s.replace(/<img\b([^>]*)>/gi, (_, attrs: string) => imgMarker(attrs));
  s = s.replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article|\/ul)\b[^>]*>/gi, "\n");
  s = s.replace(/<[^>]+>/g, " ");
  s = decodeEntities(s);

  const drafts = new Map<string, Draft>();
  let cur: Draft | null = null;
  let anchorBuf: string | null = null;

  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === OPEN) {
      const a = s.indexOf(SEP, i);
      const b = a < 0 ? -1 : s.indexOf(SEP, a + 1);
      if (a < 0 || b < 0) break;
      const id = s.slice(i + 1, a);
      const url = s.slice(a + 1, b);
      if (!cur || cur.id !== id) {
        cur = drafts.get(id) ?? { id, url, anchorTexts: [], body: [], image: "" };
        drafts.set(id, cur);
      }
      anchorBuf = "";
      i = b + 1;
      continue;
    }
    if (ch === CLOSE) {
      if (cur && anchorBuf !== null && anchorBuf.trim()) cur.anchorTexts.push(anchorBuf);
      anchorBuf = null;
      i += 1;
      continue;
    }
    let j = i;
    while (j < s.length && s[j] !== OPEN && s[j] !== CLOSE) j += 1;
    // 照片只認「在這一筆的連結裡面」的那張 —— 連結外面的圖分不出是哪一張卡的，寧可不放
    const inAnchor = anchorBuf !== null;
    const target = cur;
    const chunk = s.slice(i, j).replace(IMG_RE, (_, u: string) => {
      if (target && inAnchor && !target.image) target.image = u;
      return " ";
    });
    if (cur) {
      cur.body.push(chunk);
      if (anchorBuf !== null) anchorBuf += chunk;
    }
    i = j;
  }

  return [...drafts.values()].map(finish);
}

/** 沒有 html 的時候（手機、或他只貼了幾條網址）：一行一條 591 物件連結，同一行其餘的字當標題 */
export function parseFsboPlain(text: string): FsboParsed[] {
  const out = new Map<string, FsboParsed>();
  for (const line of (text ?? "").split(/\r?\n/)) {
    const urls = line.match(/https?:\/\/[^\s"'<>）)]+/gi) ?? [];
    for (const raw of urls) {
      const link = parse591Link(raw);
      if (!link || out.has(`591:${link.id}`)) continue;
      const rest = line.replace(/https?:\/\/[^\s"'<>）)]+/gi, " ").replace(/\s+/g, " ").trim();
      out.set(`591:${link.id}`, {
        key: `591:${link.id}`,
        url: link.url,
        title: cut(rest, 120),
        priceWan: findPriceWan(rest),
        ping: findPing(rest),
        summary: cut(rest, 500),
        image: "",
      });
    }
  }
  return [...out.values()];
}

/** 貼上事件的入口：有 html 就用 html（才有連結），不然退純文字 */
export function parseFsboPaste(html: string, text: string): FsboParsed[] {
  const fromHtml = html ? parseFsboHtml(html) : [];
  if (fromHtml.length > 0) return fromHtml;
  return parseFsboPlain(text);
}
