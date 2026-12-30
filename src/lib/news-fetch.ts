/**
 * 📰 房產新聞抓取 —— 只負責「從網路抓回來、分區、過濾」，不碰資料庫。
 *
 * 來源兩種：
 *   1. Google 新聞 RSS 搜尋：地區名 × 房市主題詞（海線、中部各一條查詢）＋全台關鍵字逐一查。
 *      Google 給的連結是 news.google.com 的轉址，要另外解碼才拿得到真正的網址。
 *   2. 直接訂閱的 RSS（設定在 `config/news.ts`）。
 *
 * 三道關卡，順序固定：
 *   ① 房產相關：標題或摘要要有房市／建案／租金之類的字，只提到地名的政治、運動、美食一律丟掉。
 *   ② 地區分級：先看海線地名、再看中部，都沒有就是全台。**不是**「從海線查詢來的就算海線」——
 *      Google 的地區查詢常混入台北大安區、萬華美食這種東西。
 *   ③ 去重：同一則新聞會從好幾條查詢回來，用「標題去掉標點」當 key；
 *      同標題保留較優先的地區、較好的連結（直連勝過 Google 轉址）。
 *
 * ⚠️ 全文擷取有時間預算（Vercel 函式最多 60 秒）：海線、中部先處理，來不及的只留標題與連結。
 *    Google 解碼同一天連打太多次會被 429，撞到就停止解碼、其餘保留原連結，明天再來。
 */
import { NEWS_CONFIG, NEWS_REGION_ORDER, type NewsRegion } from "@/config/news";
import { htmlToText } from "@/lib/html-to-text";

export type FetchedNews = {
  title: string;
  url: string;
  source: string;
  /** RSS 的摘要（Google 新聞沒有摘要，會是空字串） */
  summary: string;
  /** 抓到的全文，沒抓到是 null */
  content: string | null;
  /** 台北時間 `YYYY-MM-DD HH:MM:SS`，RSS 沒給日期就是 null */
  publishedAt: string | null;
  region: NewsRegion;
};

export type LogFn = (line: string) => void;

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const GOOGLE_ARTICLE_RE = /news\.google\.com\/(?:rss\/)?articles\/([^/?#]+)/;

/** Google 解碼被限流（HTTP 429）。跟一般錯誤分開，撞到就整批停止解碼。 */
export class GoogleRateLimited extends Error {
  constructor() {
    super("Google 暫時限制解碼請求");
    this.name = "GoogleRateLimited";
  }
}

// ---------------------------------------------------------------- 小工具

/** 台北時間字串 `YYYY-MM-DD HH:MM:SS`。台灣沒有日光節約時間，固定 +8。 */
export function taipeiStamp(d: Date = new Date()): string {
  return new Date(d.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 19).replace("T", " ");
}

/** 去掉標點、空白、符號並轉小寫，用來判斷「同一則新聞」。保留任何文字的字母與數字（含中文）。 */
export function normalizeTitle(title: string): string {
  return (title || "").replace(/[^\p{L}\p{N}]+/gu, "").toLowerCase();
}

/** 把 HTML 片段變成一行乾淨文字（去標籤、還原 entity、壓空白）。 */
function cleanText(fragment: string): string {
  return htmlToText(fragment).replace(/\s+/g, " ").trim();
}

function stripCdata(s: string): string {
  return s.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, "$1");
}

/** 取 XML 區塊裡某個標籤的內容（容許屬性與 CDATA）。 */
function tagText(block: string, name: string): string {
  const re = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, "i");
  const m = re.exec(block);
  return m ? stripCdata(m[1]).trim() : "";
}

/** RFC822 之類的日期 → 台北時間字串。解析不了回 null。 */
export function parseDateToTaipei(raw: string): string | null {
  let s = (raw || "").trim();
  if (!s) return null;
  // ETtoday 的 pubDate 長這樣：「Mon,14 Sep 2026 18:13:00 +0800」—— 逗號後少一個空格
  s = s.replace(/^([A-Za-z]{3}),(\S)/, "$1, $2");
  const t = Date.parse(s);
  if (Number.isNaN(t)) return null;
  return taipeiStamp(new Date(t));
}

type FetchResult = { status: number; text: string; url: string; contentType: string };

async function fetchText(url: string, timeoutMs: number, init: RequestInit = {}): Promise<FetchResult> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      signal: ctrl.signal,
      redirect: "follow",
      cache: "no-store",
      headers: {
        "user-agent": UA,
        "accept-language": "zh-TW,zh;q=0.9,en;q=0.5",
        ...(init.headers as Record<string, string> | undefined),
      },
    });
    const text = await res.text();
    return { status: res.status, text, url: res.url, contentType: res.headers.get("content-type") || "" };
  } finally {
    clearTimeout(timer);
  }
}

/** 簡單的工作池：N 個 worker 輪流從佇列拿工作，過了 deadline 就不再拿新的。 */
async function runPool<T>(items: T[], workers: number, deadline: number, work: (item: T) => Promise<void>) {
  let next = 0;
  async function worker() {
    while (next < items.length && Date.now() < deadline) {
      const item = items[next++];
      try {
        await work(item);
      } catch {
        // 單一項目失敗不影響其他項目；錯誤由 work 自己記錄
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, workers) }, () => worker()));
}

// ---------------------------------------------------------------- 分級與相關性

function regionRank(region: NewsRegion): number {
  return NEWS_REGION_ORDER.indexOf(region);
}

function placeHit(term: string, head: string, body: string, full: string): boolean {
  if (!term) return false;
  if (
    (NEWS_CONFIG.ambiguousPlaces as readonly string[]).includes(term) &&
    !NEWS_CONFIG.placeHints.some((h) => full.includes(h))
  ) {
    return false;
  }
  // 標題／摘要出現一次就算；只在內文出現的話要兩次以上，避免順帶一提的比較
  if (head.includes(term)) return true;
  return body.split(term).length - 1 >= 2;
}

/**
 * 標題或摘要有沒有「提到」任何海線地名 —— 不管模糊不模糊、有沒有提示詞。
 * 給 `enrichNews` 排優先序用：這種文章先抓全文，抓到全文才有機會補到提示詞、改判成海線。
 *
 * 2026-11-04：「八里、清水有窮人高速公路為何房市弱爆」這種標題，清水沒伴就先判成全台，
 * 全台排在抓全文佇列最後面、輪不到 → 永遠沒有內文 → 永遠改判不了。先抓它的全文就解了。
 */
export function mentionsCoastPlace(item: Pick<FetchedNews, "title" | "summary">): boolean {
  const head = `${item.title} ${item.summary}`;
  return NEWS_CONFIG.coastPlaces.some((t) => head.includes(t));
}

/** 抓全文的優先序：確定海線 → 提到海線地名但還沒確定 → 中部 → 全台。數字小的先。 */
export function enrichPriority(item: Pick<FetchedNews, "title" | "summary" | "region">): number {
  if (item.region === "coast") return 0;
  if (mentionsCoastPlace(item)) return 1;
  return item.region === "central" ? 2 : 3;
}

/** 依內容判斷地區：先海線、再中部，都沒有就是全台。 */
export function classifyRegion(item: Pick<FetchedNews, "title" | "summary" | "content">): NewsRegion {
  // 「清水模」是建材不是地名。海線不限主題之後，「落腳台中…清水模建築」會被當成台中清水。
  const strip = (t: string) => t.split("清水模").join("").split("清水混凝土").join("");
  const head = strip(`${item.title} ${item.summary}`);
  const body = strip(item.content || "");
  const full = `${head} ${body}`;
  if (NEWS_CONFIG.coastPlaces.some((t) => placeHit(t, head, body, full))) return "coast";
  if (NEWS_CONFIG.centralPlaces.some((t) => placeHit(t, head, body, full))) return "central";
  return "national";
}

/**
 * 標題或摘要有沒有房地產用語。
 *
 * 兩種算法：
 *   ① `housingTerms`／`topicTerms` 出現就算。
 *   ② `qualifiedTerms`（央行、升息、利率…）要嘛同篇提到房地產的字（`needs`），
 *      要嘛沒有 `unless` 裡的記號（只用在央行／理監事：沒提到外國央行就當台灣央行）。
 *      少了這一關，講日本央行升息的股匯市新聞一天會灌進 70 幾則。
 */
/**
 * 「一定不是房產新聞」的詞，標題或摘要有一個就擋。跟 `isHousingNews` 分開兩支——
 * 這關**不看 requireTopic**，連本身不另外判斷相關性的房產專區 RSS（`feed.filter: false`）
 * 也要擋，所以呼叫端要在 `requireTopic` 判斷之前、無條件先過這一關。見 `NEWS_CONFIG.excludeTerms`。
 */
export function isExcludedNews(title: string, summary: string): boolean {
  const head = `${title} ${summary}`;
  return (NEWS_CONFIG.excludeTerms as readonly string[]).some((t) => head.includes(t));
}

/**
 * 「這整個網站都不是新聞」的網域，看網址就擋，不看標題寫什麼。
 * 跟 `isExcludedNews` 互補：關鍵字擋得住「講到裝修的新聞」，擋不住「網站整站
 * 都是作品集、用詞每次不一樣」——後者要看網域。見 `NEWS_CONFIG.excludeHosts`。
 */
export function isExcludedHost(url: string): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return (NEWS_CONFIG.excludeHosts as readonly string[]).some((h) => host === h || host.endsWith(`.${h}`));
}

/** 海線不限主題那批裡的選舉、車禍新聞。有房產用語的不算雜訊。見 `NEWS_CONFIG.coastExcludeTerms`。 */
/** 車禍、傷亡搶救、火警：三個區都擋，有房產用語也擋。見 `NEWS_CONFIG.accidentTerms`／`fireTerms`。 */
export function isAccidentNews(title: string, summary: string): boolean {
  const head = `${title} ${summary}`;
  const has = (list: readonly string[]) => list.some((t) => head.includes(t));
  if (has(NEWS_CONFIG.accidentTerms)) return true;
  // 火警：住家、工廠失火不要；都更／建案工地失火是房市新聞，照收。
  return has(NEWS_CONFIG.fireTerms) && !has(NEWS_CONFIG.fireKeepTerms);
}

export function isCoastNoise(title: string, summary: string): boolean {
  const head = `${title} ${summary}`;
  if (!(NEWS_CONFIG.coastExcludeTerms as readonly string[]).some((t) => head.includes(t))) return false;
  return !isHousingNews(title, summary);
}

export function isHousingNews(title: string, summary: string): boolean {
  const head = `${title} ${summary}`;
  const terms: readonly string[] = [...NEWS_CONFIG.housingTerms, ...NEWS_CONFIG.topicTerms];
  if (terms.some((t) => head.includes(t))) return true;
  return NEWS_CONFIG.qualifiedTerms.some((q) => {
    if (!head.includes(q.term)) return false;
    if (q.needs.some((n) => head.includes(n))) return true;
    if (!q.unless) return false;
    // 明講是台灣央行就收，即使同句拿美日做對照（「美升息1碼…我央行利率連10凍」）
    if (q.evenIf?.some((t) => head.includes(t))) return true;
    return !q.unless.some((x) => head.includes(x));
  });
}

export function isGoogleLink(url: string): boolean {
  return GOOGLE_ARTICLE_RE.test(url || "");
}

// ---------------------------------------------------------------- RSS 解析

type RawItem = { title: string; link: string; description: string; pubDate: string; source: string };

/** 把 RSS 2.0 的 XML 拆成一筆一筆。不用 XML 套件 —— 新聞 RSS 的結構很固定，正規表達式夠用。 */
export function parseRssItems(xml: string): RawItem[] {
  const out: RawItem[] = [];
  const re = /<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const b = m[1];
    let link = tagText(b, "link").replace(/\s+/g, "");
    if (!/^https?:/i.test(link)) {
      const guid = tagText(b, "guid");
      if (/^https?:/i.test(guid)) link = guid.trim();
    }
    out.push({
      title: cleanText(tagText(b, "title")),
      link,
      description: tagText(b, "description"),
      pubDate: tagText(b, "pubDate") || tagText(b, "dc:date"),
      source: cleanText(tagText(b, "source")),
    });
  }
  return out;
}

function googleNewsUrl(query: string, days: number): string {
  const q = `${query} when:${days}d`;
  return `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant`;
}

type Query = { region: NewsRegion; label: string; query: string; days: number };

function buildQueries(): Query[] {
  const topics = NEWS_CONFIG.topicTerms.join(" OR ");
  const list: Query[] = [
    {
      region: "coast",
      label: "海線在地",
      query: `(${NEWS_CONFIG.coastPlaces.join(" OR ")}) (${topics})`,
      days: NEWS_CONFIG.regionDays.coast,
    },
    // 海線不限主題：一個地名一條查詢（Google 新聞一條最多回 100 則，全部 OR 在一起會被截掉）。
    // 收不收由 `add()` 決定 —— 標題判得出是海線才收，「清水模」「苗栗海線」這種不會因此混進來。
    ...NEWS_CONFIG.coastPlaces.map(
      (place): Query => ({
        region: "coast",
        label: `海線不限主題／${place}`,
        query: place,
        days: NEWS_CONFIG.regionDays.coast,
      }),
    ),
    {
      region: "central",
      label: "中部房市",
      query: `(${NEWS_CONFIG.centralPlaces.join(" OR ")}) (${topics})`,
      days: NEWS_CONFIG.regionDays.central,
    },
  ];
  for (const kw of NEWS_CONFIG.nationalKeywords) {
    list.push({ region: "national", label: `全台／${kw}`, query: kw, days: NEWS_CONFIG.regionDays.national });
  }
  return list;
}

/** Google 新聞的標題格式是「標題 - 媒體名稱」，把媒體名拆出來。 */
function splitGoogleTitle(title: string, source: string): { title: string; source: string } {
  if (source && title.endsWith(` - ${source}`)) {
    return { title: title.slice(0, -(source.length + 3)).trim(), source };
  }
  const idx = title.lastIndexOf(" - ");
  if (idx > 0) return { title: title.slice(0, idx).trim(), source: source || title.slice(idx + 3).trim() };
  return { title, source };
}

// ---------------------------------------------------------------- 第一步：抓清單

export type CollectResult = { items: FetchedNews[]; counts: Record<NewsRegion, number> };

/**
 * 抓所有來源，回傳去重、分級、過濾後的清單（還沒有全文，也還沒進資料庫）。
 * 每個來源獨立 try，一個來源掛掉不影響其他。
 */
export async function collectNews(log: LogFn): Promise<CollectResult> {
  const now = Date.now();
  const found = new Map<string, FetchedNews>();

  function add(item: FetchedNews, days: number, requireTopic: boolean): "added" | "dup" | "old" | "irrelevant" | "invalid" {
    if (!item.title || !/^https?:/i.test(item.url)) return "invalid";
    if (item.publishedAt) {
      const t = Date.parse(item.publishedAt.replace(" ", "T") + "+08:00");
      if (!Number.isNaN(t) && t < now - days * 86_400_000) return "old";
    }
    // 整站都不是新聞的網域，先擋（看網址，不看標題），再看關鍵字 ——
    // 有些網域 Google 給的來源名稱、標題用詞每次不一樣，關鍵字追不完。
    if (isExcludedHost(item.url)) return "irrelevant";
    // 裝修設計這類「一定不是房產新聞」的擋在最前面，不管 requireTopic ——
    // 房產專區 RSS（requireTopic=false）也可能混進案例展示或風格特輯。
    if (isExcludedNews(item.title, item.summary)) return "irrelevant";
    if (isAccidentNews(item.title, item.summary)) return "irrelevant";
    item.region = classifyRegion(item);
    // 2026-11-26 他說「只要是海線新聞，不論房市、交通、建設等都抓進來」——
    // 標題或摘要判得出是海線的，不用過房產相關性那一關；中部、全台照舊要是房產新聞。
    if (requireTopic && item.region !== "coast" && !isHousingNews(item.title, item.summary)) return "irrelevant";
    // 海線不限主題，但選舉與車禍不要（有房產用語的不在此限）。
    if (item.region === "coast" && isCoastNoise(item.title, item.summary)) return "irrelevant";
    const key = normalizeTitle(item.title);
    const existing = found.get(key);
    if (!existing) {
      found.set(key, item);
      return "added";
    }
    if (regionRank(item.region) < regionRank(existing.region)) existing.region = item.region;
    if (isGoogleLink(existing.url) && !isGoogleLink(item.url)) {
      found.set(key, { ...item, region: existing.region });
    }
    return "dup";
  }

  const tasks: Array<() => Promise<void>> = [];

  for (const q of buildQueries()) {
    tasks.push(async () => {
      try {
        const res = await fetchText(googleNewsUrl(q.query, q.days), 12_000);
        if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
        const raws = parseRssItems(res.text);
        let added = 0;
        let skipped = 0;
        for (const r of raws) {
          const st = splitGoogleTitle(r.title, r.source);
          const result = add(
            {
              title: st.title,
              url: r.link,
              source: st.source,
              summary: "",
              content: null,
              publishedAt: parseDateToTaipei(r.pubDate),
              region: "national",
            },
            q.days,
            true,
          );
          if (result === "added") added += 1;
          if (result === "irrelevant") skipped += 1;
        }
        log(`Google 新聞（${q.label}）：${raws.length} 則，新增 ${added} 則，非房產相關略過 ${skipped} 則`);
      } catch (e) {
        log(`Google 新聞（${q.label}）抓取失敗：${e instanceof Error ? e.message : String(e)}`);
      }
    });
  }

  for (const feed of NEWS_CONFIG.rssFeeds) {
    tasks.push(async () => {
      try {
        const res = await fetchText(feed.url, 12_000);
        if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
        const raws = parseRssItems(res.text);
        let added = 0;
        let skipped = 0;
        for (const r of raws) {
          const result = add(
            {
              title: r.title,
              url: r.link,
              source: feed.name,
              summary: cleanText(r.description).slice(0, 500),
              content: null,
              publishedAt: parseDateToTaipei(r.pubDate),
              region: "national",
            },
            NEWS_CONFIG.regionDays.national,
            feed.filter,
          );
          if (result === "added") added += 1;
          if (result === "irrelevant") skipped += 1;
        }
        log(`RSS ${feed.name}：${raws.length} 則，新增 ${added} 則${feed.filter ? `，非房產相關略過 ${skipped} 則` : ""}`);
      } catch (e) {
        log(`RSS ${feed.name} 抓取失敗：${e instanceof Error ? e.message : String(e)}`);
      }
    });
  }

  await Promise.allSettled(tasks.map((t) => t()));

  const items = [...found.values()];
  const counts = countByRegion(items);
  log(`地區分布（依標題）：海線 ${counts.coast} 則、中部 ${counts.central} 則、全台 ${counts.national} 則`);
  return { items, counts };
}

export function countByRegion(items: Pick<FetchedNews, "region">[]): Record<NewsRegion, number> {
  const counts: Record<NewsRegion, number> = { coast: 0, central: 0, national: 0 };
  for (const it of items) counts[it.region] += 1;
  return counts;
}

// ---------------------------------------------------------------- Google 轉址解碼

/** 把 news.google.com/rss/articles/... 解成真正的新聞網址。被限流丟 GoogleRateLimited。 */
export async function decodeGoogleUrl(url: string): Promise<string> {
  const id = GOOGLE_ARTICLE_RE.exec(url)?.[1];
  if (!id) return url;
  const page = await fetchText(`https://news.google.com/articles/${id}`, 8_000);
  if (page.status === 429) throw new GoogleRateLimited();
  if (page.status !== 200) throw new Error(`HTTP ${page.status}`);
  const sig = /data-n-a-sg="([^"]+)"/.exec(page.text)?.[1];
  const ts = /data-n-a-ts="([^"]+)"/.exec(page.text)?.[1];
  if (!sig || !ts) throw new Error("找不到解碼參數");

  const req = [
    "Fbv4je",
    `["garturlreq",[["X","X",["X","X"],null,null,1,1,"US:en",null,1,null,null,null,null,null,0,1],"X","X",1,[1,1,1],1,1,null,0,0,null,0],"${id}",${ts},"${sig}"]`,
  ];
  const res = await fetchText("https://news.google.com/_/DotsSplashUi/data/batchexecute", 8_000, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded;charset=UTF-8" },
    body: "f.req=" + encodeURIComponent(JSON.stringify([[req]])),
  });
  if (res.status === 429) throw new GoogleRateLimited();
  if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
  const chunk = res.text.split("\n\n")[1];
  const outer = JSON.parse(chunk) as unknown[][];
  const inner = JSON.parse(String(outer[0][2])) as unknown[];
  const real = inner[1];
  if (typeof real !== "string" || !/^https?:/i.test(real)) throw new Error("解碼結果不是網址");
  return real;
}

// ---------------------------------------------------------------- 全文擷取

/** 從新聞頁 HTML 抓出主文。沒有第三方套件：先找 <article>，再退回 <body> 的段落。 */
export function extractMainText(html: string): string {
  let h = html.replace(/<(script|style|noscript|iframe|svg|template)[^>]*>[\s\S]*?<\/\1>/gi, "");
  h = h.replace(/<(nav|header|footer|aside|form)[^>]*>[\s\S]*?<\/\1>/gi, "");
  const article = /<article[^>]*>([\s\S]*?)<\/article>/i.exec(h)?.[1];
  const scope = article ?? (/<body[^>]*>([\s\S]*?)<\/body>/i.exec(h)?.[1] ?? h);
  const paras = [...scope.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)]
    .map((m) => cleanText(m[1]))
    .filter((p) => p.length >= 15);
  let text = paras.join("\n");
  if (text.length < 100) {
    text = htmlToText(scope)
      .split("\n")
      .map((s) => s.trim())
      .filter((s) => s.length >= 15)
      .join("\n");
  }
  return text.slice(0, NEWS_CONFIG.maxContentChars);
}

/**
 * 抓一篇的全文，**順便把頁面自己寫的發布日期帶回來**。
 *
 * 2026-10-28 他抓到一則三立 2023-08 的舊聞，後台顯示 10/27：Google 新聞的 RSS 把舊文
 * 重新推送、pubDate 給的是「Google 重推的時間」，而我們拿到整頁 HTML 只挖內文、
 * 日期還是信 RSS 的。頁面的 JSON-LD 明明寫著 2023 —— 拿到頁面之後，日期就該以頁面為準。
 */
async function fetchArticlePage(url: string): Promise<{ text: string; publishedAt: string | null }> {
  const res = await fetchText(url, 8_000);
  if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
  if (!/html|xml/i.test(res.contentType)) return { text: "", publishedAt: null };
  return { text: extractMainText(res.text), publishedAt: extractPublishedAt(res.text) };
}

/**
 * RSS 給的日期 vs 頁面自己寫的日期，該信哪個。
 *
 * **只往回修、不往後推，而且要差超過一天才動。**
 * - 頁面比 RSS 早超過 24 小時 → Google 把舊文當新聞重推，以頁面為準
 * - 差不到一天 → 時區、更新時間那種雜訊，不動（RSS 的通常比較準到分）
 * - 頁面比 RSS 晚 → 多半是 dateModified 之類混進來，不信，維持 RSS
 * - RSS 根本沒日期 → 頁面有就用頁面
 */
export function correctedPublishedAt(rssDate: string | null, pageDate: string | null): string | null {
  if (!pageDate) return rssDate;
  if (!rssDate) return pageDate;
  const rss = Date.parse(rssDate.replace(" ", "T") + "+08:00");
  const page = Date.parse(pageDate.replace(" ", "T") + "+08:00");
  if (Number.isNaN(rss) || Number.isNaN(page)) return rssDate;
  return rss - page > 86_400_000 ? pageDate : rssDate;
}

/**
 * 抓完全文、日期校正過之後，再過一次各地區的時間窗（海線 3 天、其餘 1 天）。
 * `collectNews` 那一關是用 RSS 日期過的，舊文被 Google 重推時會混過去；這裡用校正後的日期再擋一次。
 * 沒日期的留著（跟 collectNews 一樣，不知道就不判它死刑）。
 */
export function dropStaleItems(items: FetchedNews[], now: number = Date.now()): { kept: FetchedNews[]; dropped: FetchedNews[] } {
  const kept: FetchedNews[] = [];
  const dropped: FetchedNews[] = [];
  for (const it of items) {
    const t = it.publishedAt ? Date.parse(it.publishedAt.replace(" ", "T") + "+08:00") : NaN;
    const limit = now - NEWS_CONFIG.regionDays[it.region] * 86_400_000;
    (!Number.isNaN(t) && t < limit ? dropped : kept).push(it);
  }
  return { kept, dropped };
}

// ---------------------------------------------------------------- 貼一條連結進來

/** `<meta property="og:title" content="…">` 這種，屬性順序反過來也要讀得到。 */
function metaContent(html: string, key: string): string {
  const k = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${k}["'][^>]*\\scontent=["']([^"']*)["']`, "i"),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*\\s(?:property|name)=["']${k}["']`, "i"),
  ];
  for (const re of patterns) {
    const m = re.exec(html);
    if (m?.[1]) return cleanText(m[1]);
  }
  return "";
}

/**
 * 去掉標題尾巴的分類與站名：
 * 「青埔…啟動實質招商 | 房市話題 | 房市 | 經濟日報」→「青埔…啟動實質招商」。
 * 一次剝一段，最多三段；剝到剩不到 8 個字就停手（免得把真標題吃掉）。
 */
function trimTitleTail(raw: string): string {
  let t = raw.trim();
  for (let i = 0; i < 3; i += 1) {
    const m = /^(.*\S)\s*[|｜]\s*[^|｜]{1,20}$/.exec(t) || /^(.{8,}\S)\s+[-–—]\s+[^-–—]{1,12}$/.exec(t);
    if (!m || m[1].trim().length < 8) break;
    t = m[1].trim();
  }
  return t;
}

/** 標題：og:title 最準，再退回 <title>、<h1>。三種都會剝掉站名尾巴。 */
export function extractTitle(html: string): string {
  const og = metaContent(html, "og:title");
  if (og) return trimTitleTail(og);
  const t = tagText(html, "title");
  if (t) return trimTitleTail(t);
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1];
  return h1 ? trimTitleTail(cleanText(h1)) : "";
}

/** 來源：og:site_name 最準，沒有就用網域（去掉 www 與 .com.tw 這類尾巴）。 */
export function extractSource(html: string, url: string): string {
  const site = metaContent(html, "og:site_name");
  if (site) return site;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/**
 * 挑第一個看得懂的 JSON-LD `datePublished`（單一物件、陣列、或 `@graph` 包住的都要找得到）。
 *
 * 2026-09-29 查一篇 SETN 舊聞才發現：這篇完全沒有 `article:published_time`
 * 這類 meta，也沒有 `<time datetime>`，但頁面自己的 JSON-LD 裡好好放著
 * `"datePublished": "2018-10-29 13:37 +00:00"`——現代新聞網站常把日期放
 * 結構化資料，不放傳統 meta，之前完全沒看這裡，撈到的日期比想像中少。
 */
function extractJsonLdDate(html: string): string | null {
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    let data: unknown;
    try {
      data = JSON.parse(m[1]);
    } catch {
      continue;
    }
    const top = Array.isArray(data) ? data : [data];
    for (const node of top) {
      const graphField = node && typeof node === "object" ? (node as Record<string, unknown>)["@graph"] : undefined;
      const candidates = Array.isArray(graphField) ? graphField : [node];
      for (const c of candidates) {
        const raw = c && typeof c === "object" ? (c as Record<string, unknown>).datePublished : undefined;
        if (typeof raw === "string" && raw.trim()) {
          const parsed = parseDateToTaipei(raw);
          if (parsed) return parsed;
        }
      }
    }
  }
  return null;
}

/** 發布時間：JSON-LD 的 datePublished 最結構化，其次各家 meta 名稱不一，挑第一個解得出來的。 */
export function extractPublishedAt(html: string): string | null {
  const ld = extractJsonLdDate(html);
  if (ld) return ld;
  for (const key of ["article:published_time", "pubdate", "publishdate", "date", "og:published_time"]) {
    const raw = metaContent(html, key);
    const parsed = raw ? parseDateToTaipei(raw) : null;
    if (parsed) return parsed;
  }
  const dt = /<time[^>]+datetime=["']([^"']+)["']/i.exec(html)?.[1];
  return dt ? parseDateToTaipei(dt) : null;
}

export class BlockedHostError extends Error {}

/**
 * 這個網址是不是「不准程式自動抓」的站（目前只有 591，見 NEWS_CONFIG.blockedHosts 的說明）。
 * 🔴 兩條路都要查：貼連結進來（fetchArticleByUrl）**和排程抓全文（enrichNews）**。
 *    2026-10-28 live 實測才發現排程那條一直沒查 —— Google 解碼出 591 的新聞頁就直接去抓了。
 */
export function isBlockedHost(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return NEWS_CONFIG.blockedHosts.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

/**
 * 貼一條抖音／TikTok 連結進來，把那支影片的**說明欄文案**抓成一筆 FetchedNews。
 *
 * 🔴 **只拿得到說明欄那段字，拿不到他在影片裡講的話。**
 *    口播在聲音軌裡，讀網頁讀不到 —— 要拿口播稿當題材，只能他自己在 App 裡
 *    複製文案（或看字幕打下來）再用「自己貼文案」那條路。這一點畫面上要講清楚，
 *    不然他會以為是系統抓壞了。
 *
 * 兩個平台走不同路：
 * - **TikTok** 用它自己公開的 oEmbed 端點（`/oembed?url=`）。那是 TikTok 給第三方
 *   嵌影片用的官方介面，回 JSON（title 就是說明欄文案），不是去爬網頁。
 *   ⚠️ tiktok.com 的 robots.txt 對 AI agent 是 `Disallow: /`，所以這條路只走官方端點。
 * - **抖音** 沒有公開 oEmbed，讀頁面的 og:description。短網址（v.douyin.com）會先跟著轉址。
 *   抖音常常回人機驗證頁，抓不到就照實說、請他自己貼，不要硬鑽。
 */
export async function fetchShortVideoByUrl(raw: string): Promise<FetchedNews> {
  const input = (raw || "").trim();
  let target: URL;
  try {
    target = new URL(input);
  } catch {
    throw new Error("這不是一個看得懂的網址。");
  }
  const host = target.hostname.toLowerCase();
  const isTikTok = host === "tiktok.com" || host.endsWith(".tiktok.com");

  const hint = "　→ 用下面的「自己貼影片文案」把文字貼進來，結果一模一樣。";
  let title = "";
  let url = input;
  let author = "";

  if (isTikTok) {
    // 官方 oEmbed：公開、免金鑰，回 { title, author_name, ... }
    const api = `https://www.tiktok.com/oembed?url=${encodeURIComponent(input)}`;
    const res = await fetchText(api, 12_000);
    if (res.status !== 200) throw new Error(`TikTok 回 HTTP ${res.status}，拿不到這支影片的文案。${hint}`);
    try {
      const json = JSON.parse(res.text) as { title?: string; author_name?: string };
      title = (json.title || "").trim();
      author = (json.author_name || "").trim();
    } catch {
      throw new Error(`TikTok 回的東西看不懂（可能影片已刪或設成私人）。${hint}`);
    }
    if (!title) throw new Error(`這支影片沒有說明欄文字，拿不到東西。${hint}`);
  } else {
    const res = await fetchText(input, 12_000);
    if (res.status !== 200) throw new Error(`抖音回 HTTP ${res.status}，拿不到這支影片的文案。${hint}`);
    url = res.url || input;
    title = (metaContent(res.text, "og:description") || metaContent(res.text, "description") || extractTitle(res.text)).trim();
    // 抖音擋程式時回的是驗證頁，標題會變成「驗證碼」「抖音」這種殼，不要當成功
    if (!title || /驗證|验证|安全检查|請稍候|请稍候/.test(title) || title.length < 4) {
      throw new Error(`抖音擋住了程式讀取（它常常這樣），拿不到文案。${hint}`);
    }
  }

  const item: FetchedNews = {
    title: trimTitleTail(title).slice(0, 180),
    url,
    source: isTikTok ? (author ? `TikTok @${author}` : "TikTok") : "抖音",
    summary: "",
    // 說明欄那段字就是我們拿得到的全部，同時當標題與內文用
    content: title.slice(0, NEWS_CONFIG.maxContentChars),
    publishedAt: null,
    region: "national",
  };
  item.region = classifyRegion(item);
  return item;
}

/**
 * 貼一條新聞連結進來，抓成一筆 FetchedNews。
 *
 * 跟排程抓取共用同一套擷取邏輯（extractMainText、classifyRegion），差別只在
 * 這是他手動指定的一篇 —— 所以**不過房產相關性那一關**：他都特地貼了，就是他要的。
 * Google 新聞的轉址會先解開，存進資料庫的是真正的原文網址。
 */
export async function fetchArticleByUrl(raw: string): Promise<FetchedNews> {
  const input = (raw || "").trim();
  if (!/^https?:\/\//i.test(input)) throw new Error("請貼完整的網址（要以 http:// 或 https:// 開頭）。");

  let target: URL;
  try {
    target = new URL(input);
  } catch {
    throw new Error("這不是一個看得懂的網址。");
  }
  const host = target.hostname.toLowerCase();
  if (isBlockedHost(input)) {
    throw new BlockedHostError(`${host} 不允許程式自動抓取，請改用「貼內文」把文字自己貼進來。`);
  }
  if (isExcludedHost(input)) {
    throw new Error(`${host} 整站是作品集不是新聞，這個工具不收這類連結。`);
  }

  // Google 新聞的連結先解回原文，不然抓到的是轉址頁
  let url = input;
  if (isGoogleLink(url)) {
    try {
      url = await decodeGoogleUrl(url);
    } catch {
      // 解不開就照原樣抓，頂多內文抓不到，不要整支失敗
    }
  }

  const res = await fetchText(url, 12_000);
  if (res.status !== 200) {
    throw new Error(`那個網站回 HTTP ${res.status}，抓不到內容。可以改用「貼內文」自己把文字貼進來。`);
  }
  if (!/html/i.test(res.contentType)) throw new Error("那個網址不是網頁（可能是 PDF 或圖片），抓不到內文。");

  const html = res.text;
  const title = extractTitle(html);
  if (!title) throw new Error("抓不到標題，這頁可能要登入才看得到。可以改用「貼內文」自己貼。");

  const item: FetchedNews = {
    title,
    url: res.url || url,
    source: extractSource(html, res.url || url),
    summary: metaContent(html, "og:description") || metaContent(html, "description"),
    content: extractMainText(html) || null,
    publishedAt: extractPublishedAt(html),
    region: "national",
  };
  item.region = classifyRegion(item);
  return item;
}

// ---------------------------------------------------------------- 第二步：解碼＋全文（有時間預算）

export type EnrichResult = { decoded: number; withText: number; targets: number; googleBlocked: boolean; backdated: number };

/**
 * 解開 Google 轉址、抓全文。海線、中部先處理，其餘依時間新到舊；過了 deadline 就不再開新的工作。
 * 就地修改 items（url 換成真網址、content 填入全文）。
 */
export async function enrichNews(items: FetchedNews[], deadline: number, log: LogFn): Promise<EnrichResult> {
  // 提到海線地名但還沒確定的（清水、大肚沒伴）排在中部前面：先拿到內文才有機會改判成海線
  const ordered = [...items].sort(
    (a, b) => enrichPriority(a) - enrichPriority(b) || (b.publishedAt || "").localeCompare(a.publishedAt || ""),
  );
  const targets = ordered.slice(0, NEWS_CONFIG.maxFullText);
  const result: EnrichResult = { decoded: 0, withText: 0, targets: targets.length, googleBlocked: false, backdated: 0 };
  const googleTotal = targets.filter((t) => isGoogleLink(t.url)).length;
  log(`處理 ${targets.length} 則的連結與全文（海線、中部優先；其中 ${googleTotal} 則要解 Google 轉址）…`);

  await runPool(targets, 4, deadline, async (it) => {
    if (isGoogleLink(it.url)) {
      if (result.googleBlocked) return;
      try {
        it.url = await decodeGoogleUrl(it.url);
        result.decoded += 1;
      } catch (e) {
        if (e instanceof GoogleRateLimited) result.googleBlocked = true;
        return;
      }
    }
    if (it.content) return;
    // 591 的條款禁止程式抓取：只留標題與連結，不去碰它的頁面（貼連結那條路本來就擋，這條一度漏了）
    if (isBlockedHost(it.url)) return;
    try {
      const page = await fetchArticlePage(it.url);
      if (page.text.length >= 100) {
        it.content = page.text;
        result.withText += 1;
      }
      // 頁面自己寫的日期比 RSS 早超過一天 → Google 把舊文當新聞重推了，以頁面為準
      const fixed = correctedPublishedAt(it.publishedAt, page.publishedAt);
      if (fixed !== it.publishedAt) {
        it.publishedAt = fixed;
        result.backdated += 1;
      }
    } catch {
      // 抓不到全文不是錯誤：只留標題與連結
    }
  });

  let msg = `Google 轉址解碼成功 ${result.decoded}/${googleTotal} 則，取得全文 ${result.withText}/${targets.length} 則`;
  if (result.backdated) msg += `，${result.backdated} 則依頁面日期往回修正`;
  if (result.googleBlocked) msg += "（Google 暫時限制解碼，其餘保留原連結）";
  if (Date.now() >= deadline) msg += "（時間用完，其餘只留標題）";
  log(msg);
  return result;
}

/** 抓到全文後再分一次級：只會往更優先的地區升級，不會降級。 */
export function reclassifyWithContent(items: FetchedNews[], log: LogFn): void {
  let upgraded = 0;
  for (const it of items) {
    const next = classifyRegion(it);
    if (regionRank(next) < regionRank(it.region)) {
      it.region = next;
      upgraded += 1;
    }
  }
  const counts = countByRegion(items);
  if (upgraded) log(`依全文重新分級：${upgraded} 則升級為海線或中部`);
  log(`最終地區分布：海線 ${counts.coast} 則、中部 ${counts.central} 則、全台 ${counts.national} 則`);
}
