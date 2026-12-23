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
const SALE_HOSTS = new Set(["sale.591.com.tw", "m.591.com.tw", "www.591.com.tw", "591.com.tw"]);

/** 物件編號 → 物件頁網址（貼物件頁文字時沒有連結可拿，自己組） */
export const fsboUrlOf = (id: string): string => `${BASE}/home/house/detail/2/${id}.html`;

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
  // 只收「出售物件」的站。market.（社區頁）、newhouse.（建案）的網址結尾也是一串數字，
  // 2026-12-17 他第一次真的貼，三個社區頁被當成物件收進來 —— 所以改成白名單。
  if (!SALE_HOSTS.has(host)) return null;
  const last = u.pathname.split("/").filter(Boolean).pop() ?? "";
  const m = last.match(/^(?:[a-z]+-)*?(\d{6,10})(?:\.html?)?$/i);
  if (!m) return null;
  return { id: m[1], url: `https://${host}${u.pathname}` };
}

// ---------------------------------------------------------------- 三個來源站（2026-12-21 起：591＋樂屋網＋好房網）

export type FsboSite = "591" | "rakuya" | "housefun";

const SITE_DOMAIN: Record<FsboSite, string> = {
  "591": "591.com.tw",
  rakuya: "rakuya.com.tw",
  housefun: "housefun.com.tw",
};

export const FSBO_SITE_LABEL: Record<FsboSite, string> = { "591": "591", rakuya: "樂屋網", housefun: "好房網" };

const underDomain = (host: string, domain: string): boolean => host === domain || host.endsWith(`.${domain}`);

/** 主機名是三個來源站的哪一個（含子網域）；都不是回 null */
export function siteOfHost(hostname: string): FsboSite | null {
  const host = (hostname ?? "").toLowerCase();
  for (const site of Object.keys(SITE_DOMAIN) as FsboSite[]) if (underDomain(host, SITE_DOMAIN[site])) return site;
  return null;
}

/** https 網址是三個來源站的哪一個 */
export function siteOfUrl(url: string): FsboSite | null {
  try {
    const u = new URL(url);
    return u.protocol === "https:" ? siteOfHost(u.hostname) : null;
  } catch {
    return null;
  }
}

/** 這一筆是哪個站的（畫面上的「開 591／開 樂屋網」用）；認不出來當 591（舊資料全是 591） */
export const siteLabelOfUrl = (url: string): string => FSBO_SITE_LABEL[siteOfUrl(url) ?? "591"];

export type ListingLink ={ site: FsboSite; id: string; url: string; key: string };

/**
 * 是不是三個站的「單一出售物件頁」連結；是就回站別、編號、乾淨網址、去重 key（`591:…`／`rakuya:…`／`housefun:…`）。
 *
 * - 591：見 parse591Link。
 * - 樂屋網：`/sell_item/info?ehid=<英數代碼>`（出租是 rent_item，不收）。
 * - 好房網：`buy.` 站、路徑有 `/house/<數字>`。
 *
 * ⚠️ 樂屋與好房的格式是照已知的網址長相寫的，**還沒拿他真實開的頁面驗過**；
 *    外掛送來的頁面一筆都沒認到時，後台會把那一頁的連結長相印出來（linkShapes），照那個改這裡。
 */
export function parseListingLink(href: string, base: string = BASE): ListingLink | null {
  let u: URL;
  try {
    u = new URL((href ?? "").trim(), base);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.toLowerCase();
  const site = siteOfHost(host);
  if (site === "591") {
    const l = parse591Link(u.href);
    return l ? { site, id: l.id, url: l.url, key: `591:${l.id}` } : null;
  }
  if (site === "rakuya") {
    if (host !== "www.rakuya.com.tw" && host !== "rakuya.com.tw" && host !== "m.rakuya.com.tw") return null;
    if (!/^\/sell_item\/info\/?$/i.test(u.pathname)) return null;
    const id = (u.searchParams.get("ehid") ?? "").toLowerCase();
    if (!/^[0-9a-z]{6,24}$/.test(id)) return null;
    return { site, id, url: `https://www.rakuya.com.tw/sell_item/info?ehid=${id}`, key: `rakuya:${id}` };
  }
  if (site === "housefun") {
    if (host !== "buy.housefun.com.tw") return null;
    const seg = u.pathname.split("/").filter(Boolean);
    const at = seg.findIndex((s) => s.toLowerCase() === "house");
    const id = at >= 0 ? (seg[at + 1] ?? "").replace(/[.]html?$/i, "") : "";
    if (!/^[0-9]{5,10}$/.test(id)) return null;
    return { site, id, url: `https://${host}${u.pathname}`, key: `housefun:${id}` };
  }
  return null;
}

/**
 * 卡片照片的網址：只收三個來源站自己網域的圖（擋掉追蹤像素、data: 佔位圖、別站的圖）。
 * 列表是延遲載入，真正的圖常在 data-src／data-original，src 是佔位圖 —— 呼叫端要依序試。
 */
export function parseListingImage(src: string, base: string = BASE): string {
  let u: URL;
  try {
    u = new URL((src ?? "").trim(), base);
  } catch {
    return "";
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return "";
  const host = u.hostname.toLowerCase();
  if (!siteOfHost(host)) return "";
  if (!/[.](jpe?g|png|webp)(?:$|[!?@_])/i.test(u.pathname + u.search)) return "";
  const out = `https://${host}${u.pathname}${u.search}`;
  return out.length <= 500 ? out : "";
}

/** 只收 591 圖床的那一版（check 腳本與舊呼叫端在用） */
export function parse591Image(src: string): string {
  const out = parseListingImage(src);
  return out && siteOfUrl(out) === "591" ? out : "";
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
  // 591 給屋主的是轉接號碼「0900-000-123轉7654321」，分機少了打不通，要一起留
  const mobile = t.match(/(?<!\d)(09\d{2}[\s-]?\d{3}[\s-]?\d{3})(?!\d)(?:\s*轉\s*(\d{3,10}))?/);
  if (mobile) {
    const d = mobile[1].replace(/\D/g, "");
    return `${d.slice(0, 4)}-${d.slice(4, 7)}-${d.slice(7)}${mobile[2] ? `轉${mobile[2]}` : ""}`;
  }
  const land = t.match(/(?<!\d)\(?0\d{1,2}\)?[\s-]?\d{3,4}[\s-]?\d{3,4}(?!\d)/);
  if (land) {
    const d = land[0].replace(/[)\s]/g, "-").replace(/[^\d-]/g, "").replace(/-+/g, "-");
    if (d.replace(/\D/g, "").length >= 9) return d;
  }
  return "";
}

/** 電話 → tel: 連結。分機用逗號（撥號後停兩秒再按分機） */
export function telHref(phone: string): string {
  const [main, ext] = phone.split("轉");
  const d = (main ?? "").replace(/[^\d+]/g, "");
  const e = (ext ?? "").replace(/\D/g, "");
  return `tel:${d}${e ? `,${e}` : ""}`;
}

const PHONE_ANY = /(?<!\d)(?:09\d{2}[\s-]?\d{3}[\s-]?\d{3}|\(?0\d{1,2}\)?[\s-]?\d{3,4}[\s-]?\d{3,4})(?!\d)(?:\s*轉\s*\d{3,10})?/g;

/**
 * 把文字裡的電話拿掉。物件的標題與摘要是**還沒認領的人也看得到**的（同事版卡片），
 * 電話只能待在 owner_phone 那一欄 —— 不然「先按我來打才看得到電話」就破功了。
 */
export function stripPhones(text: string): string {
  return (text ?? "")
    .replace(/[\uFF10-\uFF19]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(PHONE_ANY, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/(?:\s*｜\s*){2,}/g, " ｜ ")
    .replace(/^\s*｜\s*|\s*｜\s*$/g, "")
    .trim();
}

// ---------------------------------------------------------------- 物件頁整頁文字 → 一筆

/** 物件頁（不是列表）整頁複製的純文字裡有這一行；括號裡就是物件編號 */
const DETAIL_MARK = /當前房屋[（(] *S?([0-9]{5,10}) *[)）]/;

/** 貼進來的是不是 591「單一物件頁」；是就回物件編號 */
export function detailIdOf(text: string): string | null {
  return (text ?? "").match(DETAIL_MARK)?.[1] ?? null;
}

/** lib/rival-parser.ts 的 RivalRow 裡這裡用得到的欄位（不直接 import：check 腳本用 node 跑，不認沒副檔名的相對路徑） */
export type DetailRowLike = {
  title: string;
  community: string;
  price: number | null;
  area: number | null;
  floor: number | null;
  totalFloor: number | null;
  layout: string;
  ageText: string;
  buildingType: string;
};

export type FsboDetail = FsboParsed & { phone: string };

/** 整頁文字裡屋主的電話：優先帶「轉」分機的（591 的轉接號碼），沒有才拿第一支手機；不拿市話（頁尾有客服電話） */
export function pickPagePhone(fullText: string): string {
  const t = (fullText ?? "").replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  const relay = t.match(/(?<!\d)09\d{2}[\s-]?\d{3}[\s-]?\d{3}\s*轉\s*\d{3,10}/);
  const anyMobile = t.match(/(?<!\d)09\d{2}[\s-]?\d{3}[\s-]?\d{3}(?!\d)/);
  return relay ? extractPhone(relay[0]) : anyMobile ? extractPhone(anyMobile[0]) : "";
}

/**
 * 物件頁解析結果 → 這裡的一筆。電話從整頁文字撈（優先拿帶「轉」分機的那支＝591 給屋主的轉接號碼；
 * 沒有才拿第一支手機；**不拿市話** —— 頁尾有 591 客服電話）。
 */
export function detailToFsbo(id: string, row: DetailRowLike | null, fullText: string): FsboDetail {
  const parts = row
    ? [
        row.community,
        row.buildingType,
        row.layout,
        row.area !== null ? `${row.area}坪` : "",
        row.floor !== null && row.totalFloor !== null ? `${row.floor}F/${row.totalFloor}F` : "",
        row.ageText ? `屋齡 ${row.ageText}` : "",
      ].filter(Boolean)
    : [];
  const t = (fullText ?? "").replace(/[\uFF10-\uFF19]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  const relay = t.match(/(?<!\d)09\d{2}[\s-]?\d{3}[\s-]?\d{3}\s*轉\s*\d{3,10}/);
  const anyMobile = t.match(/(?<!\d)09\d{2}[\s-]?\d{3}[\s-]?\d{3}(?!\d)/);
  const phone = relay ? extractPhone(relay[0]) : anyMobile ? extractPhone(anyMobile[0]) : "";
  return {
    key: `591:${id}`,
    url: fsboUrlOf(id),
    title: cut(stripPhones(row?.title || row?.community || ""), 120),
    priceWan: row?.price ?? null,
    ping: row?.area ?? null,
    summary: cut(stripPhones(parts.join(" ｜ ")), 500),
    image: "",
    phone,
  };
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

type Draft = { key: string; url: string; anchorTexts: string[]; body: string[]; image: string };

/** <img> 的屬性 → 照片標記（依序試延遲載入的屬性，最後才是 src）；不是 591 的圖就丟掉 */
function imgMarker(attrs: string, base: string = BASE): string {
  const found = new Map<string, string>();
  for (const m of attrs.matchAll(/([a-z-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    found.set(m[1].toLowerCase(), m[2] ?? m[3] ?? m[4] ?? "");
  }
  for (const name of IMG_ATTRS) {
    const url = parseListingImage(decodeEntities(found.get(name) ?? ""), base);
    if (url) return ` ${IMG_OPEN}${url}${IMG_CLOSE} `;
  }
  return " ";
}

function finish(d: Draft): FsboParsed {
  const lines = tidyLines(d.body.join("\n"));
  // 去掉連續重複的行（圖片 alt 與標題常是同一句）
  const uniq = lines.filter((l, i) => l !== lines[i - 1]);
  const summary = cut(stripPhones(uniq.join(" ｜ ")), 500);
  // 標題：這一筆裡最長那個連結的第一行；沒有就拿摘要第一行
  const anchorLines = d.anchorTexts.map((a) => tidyLines(a)[0] ?? "").filter((l) => l.length >= 2);
  const title = cut(stripPhones(anchorLines.sort((a, b) => b.length - a.length)[0] ?? uniq[0] ?? ""), 120);
  return {
    key: d.key,
    url: d.url,
    title,
    priceWan: findPriceWan(summary),
    ping: findPing(summary),
    summary,
    image: d.image,
  };
}

/**
 * 物件頁整頁複製的 html 裡挑一張照片：591 圖床上、路徑帶 house 的第一張（物件照片都在 /house/ 底下）；
 * 沒有帶 house 的就不拿 —— 頁面上還有 logo、廣告、推薦物件的圖，拿錯比沒有糟。
 */
export function pickDetailImage(html: string, base: string = BASE): string {
  for (const m of (html ?? "").matchAll(/<img\b([^>]*)>/gi)) {
    const marker = imgMarker(m[1], base);
    const url = marker.trim().slice(1, -1);
    if (url && /\/house\//i.test(url)) return url;
  }
  return "";
}

/** 剪貼簿的 text/html → 物件清單。同一個編號出現很多次（圖片連結、標題連結）併成一筆。 */
export function parseFsboHtml(html: string, base: string = BASE): FsboParsed[] {
  let s = (html ?? "").replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, " ");
  s = s.replace(/<a\b([^>]*)>/gi, (_, attrs: string) => {
    const m = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const link = m ? parseListingLink(decodeEntities(m[1] ?? m[2] ?? m[3] ?? ""), base) : null;
    return link ? `${OPEN}${link.key}${SEP}${link.url}${SEP}` : "";
  });
  s = s.replace(/<\/a\s*>/gi, CLOSE);
  s = s.replace(/<img\b([^>]*)>/gi, (_, attrs: string) => imgMarker(attrs, base));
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
      const key = s.slice(i + 1, a);
      const url = s.slice(a + 1, b);
      if (!cur || cur.key !== key) {
        cur = drafts.get(key) ?? { key, url, anchorTexts: [], body: [], image: "" };
        drafts.set(key, cur);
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
      const link = parseListingLink(raw);
      if (!link || out.has(link.key)) continue;
      const rest = line.replace(/https?:\/\/[^\s"'<>）)]+/gi, " ").replace(/\s+/g, " ").trim();
      out.set(link.key, {
        key: link.key,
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

// ---------------------------------------------------------------- 外掛「送進後台」送來的一頁

/**
 * 外掛在他**自己開著的那一頁**上按一下送來的內容（tools/post591-extension/fsbo-capture.js）。
 * 等同他手動 Ctrl+A、Ctrl+C：外掛不翻頁、不點「顯示電話」、不另外打那個站任何一次。
 */
export type FsboCapture = {
  /** 那一頁的網址 */
  url: string;
  /** document.title */
  title: string;
  /** document.body.innerText */
  text: string;
  /** document.body 的 html（去掉 script／style） */
  html: string;
  ogTitle: string;
  ogDesc: string;
  ogImage: string;
};

const SITE_WORDS = "591|樂屋網|好房網|房屋交易|HouseFun|rakuya";
const TITLE_TAIL = new RegExp(`\\s*[-|｜–—_]\\s*[^-|｜–—_]*(?:${SITE_WORDS})[^-|｜–—_]*$`, "i");

/** 頁面標題去掉結尾的站名（「○○透天 - 樂屋網」→「○○透天」） */
export function cleanPageTitle(title: string): string {
  let t = (title ?? "").replace(/\s+/g, " ").trim();
  for (let i = 0; i < 3 && TITLE_TAIL.test(t); i += 1) t = t.replace(TITLE_TAIL, "").trim();
  return t;
}

const LABELED_PRICE = /(?:總價|售價|開價)[^\d\n]{0,12}(\d[\d,]*(?:\.\d+)?)\s*萬/;
const LABELED_PING = /(?:總建坪|建坪|權狀坪數|登記坪數|總坪數|坪數)[^\d\n]{0,12}(\d+(?:\.\d+)?)\s*坪/;

/**
 * 外掛送來的是「單一物件頁」→ 這裡的一筆。編號從網址來（比從文字裡找可靠）。
 * 開價／坪數的順位：591 專用解析（row）＞ 頁面的 og 標題與描述 ＞ 內文裡有「總價」「建坪」字樣的那一個。
 * **不拿內文裡第一個「○○萬」** —— 頁面上還有推薦物件、貸款試算，拿錯比沒有糟。
 */
export function captureToDetail(link: ListingLink, cap: FsboCapture, row: DetailRowLike | null): FsboDetail {
  const base = detailToFsbo(link.id, row, cap.text);
  const og = `${cap.ogTitle} ${cap.ogDesc}`;
  const num = (m: RegExpMatchArray | null) => {
    const n = m ? Number(m[1].replace(/,/g, "")) : NaN;
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const ogImage = parseListingImage(cap.ogImage, cap.url);
  return {
    key: link.key,
    url: link.url,
    title: base.title || cut(stripPhones(cleanPageTitle(cap.ogTitle || cap.title)), 120),
    priceWan: base.priceWan ?? findPriceWan(og) ?? num(cap.text.match(LABELED_PRICE)),
    ping: base.ping ?? findPing(og) ?? num(cap.text.match(LABELED_PING)),
    summary: base.summary || cut(stripPhones(cap.ogDesc.replace(/\s+/g, " ").trim()), 500),
    image: (link.site === "591" ? pickDetailImage(cap.html, cap.url) : "") || ogImage,
    phone: base.phone,
  };
}

/**
 * 那一頁上「同一個站」的連結長相（數字換成 N、英數代碼換成 X），由多到少取前幾個。
 * 一筆物件都沒認到的時候印給他看 —— 他把這幾行貼給我，就知道 parseListingLink 該怎麼改。
 */
export function linkShapes(html: string, base: string, max = 6): string[] {
  const site = siteOfUrl(base);
  if (!site) return [];
  const count = new Map<string, number>();
  for (const m of (html ?? "").matchAll(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    let u: URL;
    try {
      u = new URL(decodeEntities(m[1] ?? m[2] ?? ""), base);
    } catch {
      continue;
    }
    if (siteOfHost(u.hostname) !== site) continue;
    const path = u.pathname.replace(/\d{4,}/g, "N");
    const query = [...u.searchParams.keys()].slice(0, 3).join("&");
    const shape = `${u.hostname}${path}${query ? `?${query}` : ""}`.slice(0, 90);
    count.set(shape, (count.get(shape) ?? 0) + 1);
  }
  return [...count.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([shape, n]) => `${shape} ×${n}`);
}

// ---------------------------------------------------------------- 仲介刊登不收（2026-12-23）

/** 標題上仲介才會寫的字（專任委託的簡稱、房仲自稱）。「仲介勿擾」是屋主寫的，不在這裡。 */
const AGENT_TITLE = /專簽|專任|專約|專賣|獨家|一般約|房仲/;
/** 卡片上的仲介欄位：好房網每張仲介卡都有「經紀人員」、樂屋網的店鋪卡有「進入店鋪」 */
const AGENT_FIELD = /經紀人員|經紀業|營業員|進入店鋪|加盟店|直營店/;
/** 好房網卡片的「○○坪 / 3房 / 永慶不動產」那一格，或直接出現的品牌名 */
const AGENT_BRAND =
  /\/\s*[^｜/]{2,10}(?:房屋|不動產)\s*(?:｜|$)|(?:永慶|信義|住商|台慶|永義|有巢氏|太平洋|東森|中信|台灣|大家|群義|全國|21世紀)(?:房屋|不動產)/;
/** 一筆的摘要可能黏到下一張卡或頁尾，只看這一張卡的範圍 */
const CARD_END = /立即預約|第一頁|找房卡住|正在搜索/;

/**
 * 列表上的這一筆是不是仲介刊登 —— 是的話回原因（印給他看），不是回 null。
 * 2026-12-23：他在好房網、樂屋網的「全部物件」列表按了按鈕，57 筆仲介物件全進來。
 * 列表頁讀進來的一律過這一關；他自己開單一物件頁送進來的不擋（那是他親手挑的）。
 * 沒有記號的一律放行（寧可多收一筆讓他按「仲介刊登」，不要把屋主的丟掉）。
 */
export function agentListingReason(p: { title: string; summary: string }): string | null {
  const title = p.title ?? "";
  const tm = title.replace(/(?:仲介|房仲)(?:勿[擾電]|免|請勿)|(?:謝絕|拒絕?|不要|婉拒)(?:仲介|房仲)/g, "").match(AGENT_TITLE);
  if (tm) return `標題有「${tm[0]}」`;
  const card = (p.summary ?? "").split(CARD_END)[0].slice(0, 360);
  const fm = card.match(AGENT_FIELD);
  if (fm) return `卡片上有「${fm[0]}」`;
  const bm = card.match(AGENT_BRAND);
  if (bm) return `卡片上有仲介品牌「${bm[0].replace(/[／/｜\s]/g, "")}」`;
  return null;
}

/** 貼上事件的入口：有 html 就用 html（才有連結），不然退純文字 */
export function parseFsboPaste(html: string, text: string): FsboParsed[] {
  const fromHtml = html ? parseFsboHtml(html) : [];
  if (fromHtml.length > 0) return fromHtml;
  return parseFsboPlain(text);
}
