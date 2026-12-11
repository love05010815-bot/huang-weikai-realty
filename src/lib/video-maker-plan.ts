/**
 * 🎞️ 短影音製作（/admin/video-maker）—— 純規則，沒有 Prisma、沒有瀏覽器 API
 *
 * 2026-12-11：他把範本、素材、配樂放在這台電腦的資料夾，Claude 用 ffmpeg＋無頭 Chrome 剪出徵才短影音與封面。
 * 他想把「交檔」這一段搬到後台：在後台上傳 → 到 Claude 對話說一聲 → Claude 在本機做完、把成品傳回這一頁。
 *
 * 流程（跟 /admin/storyboard 同一個 pull／push 模式）：
 *   ① 他開一個專案，上傳三類檔案（影片範本／影片素材／背景音樂）＋寫需求 → 檔案**從瀏覽器直傳 Blob**
 *      （單支上百 MB，Vercel 函式 4.5MB 上限，不能經過本站的函式）
 *   ② 他按「傳好了」，到 Claude 對話說一聲（`handoffSentence`）
 *   ③ Claude：`npm run video-maker -- pull <編號>` 拉到 repo 外的 `宣傳影片/<編號>/` → 在本機剪
 *      → `npm run video-maker -- push <編號> <影片檔> <封面檔> [備註]` 傳回（每次一版，歷次都留著）
 *   ④ 他在同一頁預覽、下載、帶去影片上架；確定不用再改就按「清掉素材」把原始檔從 Blob 拿掉
 *
 * 🔴 算圖不在網站上跑（Vercel 跑不動 ffmpeg＋Chrome 好幾分鐘），所以不是全自動，一定要他開對話說一聲。
 * 🔴 Blob 跟精選好案照片共用額度：一律放在 `video-maker/<編號>/` 底下，刪除只准動這個前綴。
 *
 * 這個檔三邊共用：後台畫面（client）、server action／上傳路由、scripts/video-maker.mjs。
 * 改完跑 `npm run check:video-maker`。
 */

/** Blob 裡這個功能專用的資料夾。清理／刪除只准動這個前綴底下的東西。 */
export const MAKER_PREFIX = "video-maker/";

/** 他上傳的三類檔案 */
export const FILE_KINDS = ["template", "material", "music"] as const;
export type FileKind = (typeof FILE_KINDS)[number];

export const KIND_TEXT: Record<FileKind, string> = {
  template: "影片範本",
  material: "影片素材",
  music: "背景音樂",
};
export const KIND_HINT: Record<FileKind, string> = {
  template: "想做成什麼樣子的參考影片（別人的或你之前的成品）",
  material: "要剪進去的影片或照片，可以一次選很多支",
  music: "要配的音樂（mp3、m4a、wav）",
};
/** 檔案選擇器的 accept */
export const KIND_ACCEPT: Record<FileKind, string> = {
  template: "video/*,image/*",
  material: "video/*,image/*",
  music: "audio/*,.mp3,.m4a,.wav,.aac",
};
/** pull 下來放進哪個子資料夾（跟他原本在電腦上的資料夾同名） */
export const KIND_DIR: Record<FileKind, string> = {
  template: "影片風格範本",
  material: "素材",
  music: "背景音樂",
};

export function isFileKind(v: unknown): v is FileKind {
  return typeof v === "string" && (FILE_KINDS as readonly string[]).includes(v);
}

/** 單一檔案上限（伺服器發上傳權杖時也用這個數字擋） */
export const MAX_SOURCE_BYTES = 300 * 1024 * 1024;
/** 一個專案最多幾個原始檔 */
export const MAX_FILES_PER_PROJECT = 40;
/** 一個專案的原始檔合計上限（Blob 免費額度整個才 1GB 上下，跟照片共用） */
export const MAX_PROJECT_BYTES = 600 * 1024 * 1024;
/** 這個功能占用超過這個量，畫面就亮警告請他清 */
export const USAGE_WARN_BYTES = 500 * 1024 * 1024;

export const MAX_NAME = 80;
export const MAX_BRIEF = 4000;
export const MAX_NOTE = 200;

// ---------------------------------------------------------------------------
// 編號（跟開箱介紹詞同一套字母表：沒有 0／O／1／I，念給 Claude 聽不會錯）
// ---------------------------------------------------------------------------

const ID_ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function newMakerId(rand: () => number = Math.random): string {
  let s = "";
  for (let i = 0; i < 6; i++) s += ID_ABC[Math.floor(rand() * ID_ABC.length)];
  return s;
}

export function isMakerId(v: unknown): v is string {
  return typeof v === "string" && /^[A-HJ-NP-Z2-9]{6}$/.test(v);
}

// ---------------------------------------------------------------------------
// Blob 路徑
// ---------------------------------------------------------------------------

/** 檔名裡只留安全的字（中文留著，路徑分隔與控制字元拿掉），太長就截掉、保留副檔名 */
export function safeFileName(name: string): string {
  const base = String(name ?? "")
    .replace(/[\\/:*?"<>|#%\u0000-\u001f]+/g, "_")
    .replace(/\s+/g, "_")
    .replace(/^\.+/, "")
    .trim();
  if (!base) return "file";
  const dot = base.lastIndexOf(".");
  const ext = dot > 0 && base.length - dot <= 8 ? base.slice(dot) : "";
  const stem = ext ? base.slice(0, dot) : base;
  return Array.from(stem).slice(0, 60).join("") + ext.toLowerCase();
}

/** 他上傳的原始檔放哪（上傳路由只發這個前綴的權杖） */
export function sourcePrefix(id: string): string {
  return `${MAKER_PREFIX}${id}/src/`;
}
/** Claude 傳回來的成品放哪 */
export function outputPrefix(id: string): string {
  return `${MAKER_PREFIX}${id}/out/`;
}
export function sourcePath(id: string, kind: FileKind, fileName: string): string {
  return `${sourcePrefix(id)}${kind}-${safeFileName(fileName)}`;
}

/**
 * 這條網址是不是「這個專案」在我們 Blob 裡的檔（part 指定原始檔或成品）。
 * 存進資料庫前、刪除前都要過這一關 —— 不是的話一律不存、不刪。
 */
export function isMakerBlobUrl(url: unknown, id: string, part: "src" | "out"): boolean {
  if (typeof url !== "string" || !isMakerId(id)) return false;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || !/^[a-z0-9]+\.public\.blob\.vercel-storage\.com$/i.test(u.hostname)) return false;
    const want = `/${MAKER_PREFIX}${id}/${part}/`;
    const path = decodeURIComponent(u.pathname);
    return path.startsWith(want) && path.length > want.length && !path.includes("..");
  } catch {
    return false;
  }
}

/** 上傳路由用：瀏覽器要求的路徑是不是這個專案的原始檔路徑 */
export function isSourcePathFor(pathname: unknown, id: string): boolean {
  if (typeof pathname !== "string" || !isMakerId(id)) return false;
  const want = sourcePrefix(id);
  const rest = pathname.slice(want.length);
  return pathname.startsWith(want) && rest.length > 0 && !rest.includes("/") && !rest.includes("..");
}

/** 發上傳權杖時允許的內容類型（影片、音樂、圖片；其他一律不收） */
export const ALLOWED_SOURCE_TYPES = ["video/*", "audio/*", "image/*"];

/** 這個檔可不可以當原始檔（看類型與副檔名；有些瀏覽器對 .mov／.m4a 不給 type） */
export function sourceFileProblem(file: { name: string; size: number; type: string }, kind: FileKind): string | null {
  if (!(file.size > 0)) return "這個檔是空的";
  if (file.size > MAX_SOURCE_BYTES) {
    return `檔案太大（${formatBytes(file.size)}），單一檔案上限 ${formatBytes(MAX_SOURCE_BYTES)}。先用手機或剪輯軟體壓小一點。`;
  }
  const type = guessContentType(file.name, file.type);
  if (!type) return "認不得這個檔的格式（只收影片、音樂、圖片）";
  if (kind === "music" && !type.startsWith("audio/") && !type.startsWith("video/")) return "背景音樂要是聲音檔（mp3、m4a、wav）";
  if (kind !== "music" && type.startsWith("audio/")) return "這是聲音檔，請放到「背景音樂」";
  return null;
}

const EXT_TYPES: Record<string, string> = {
  mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm",
  mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", wav: "audio/wav", ogg: "audio/ogg",
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic",
};

/** 瀏覽器給的 type 能用就用，不能用就看副檔名；都認不得回空字串 */
export function guessContentType(name: string, browserType: string): string {
  const t = String(browserType ?? "").toLowerCase();
  if (/^(video|audio|image)\//.test(t)) return t;
  const ext = String(name ?? "").toLowerCase().split(".").pop() ?? "";
  return EXT_TYPES[ext] ?? "";
}

// ---------------------------------------------------------------------------
// 畫面與 action 之間傳的資料
// ---------------------------------------------------------------------------

export type MakerFile = {
  id: number;
  kind: FileKind;
  /** 原檔名（給他自己認） */
  name: string;
  url: string;
  size: number;
  contentType: string;
  createdAt: string;
};

export type MakerVersion = {
  /** 第幾版（1 起算，刪掉中間的不重編） */
  no: number;
  videoUrl: string;
  /** 封面可以沒有 */
  coverUrl: string;
  videoSize: number;
  coverSize: number;
  /** 這一版改了什麼（「第二版：片尾換標語」） */
  note: string;
  createdAt: string;
};

export type MakerProject = {
  id: string;
  name: string;
  /** 需求：要帶入的文字、長度、電話… */
  brief: string;
  /** 他按「傳好了」的時間（null＝還沒按） */
  requestedAt: string | null;
  /** Claude 把檔案拉走開始做的時間 */
  startedAt: string | null;
  /** 素材被清掉的時間（null＝沒清過） */
  clearedAt: string | null;
  createdAt: string;
  files: MakerFile[];
  /** 新的在前 */
  versions: MakerVersion[];
};

// ---------------------------------------------------------------------------
// 狀態
// ---------------------------------------------------------------------------

export type MakerStatus = "draft" | "waiting" | "working" | "done";

export const STATUS_TEXT: Record<MakerStatus, string> = {
  draft: "還在傳檔案",
  waiting: "等待製作",
  working: "製作中",
  done: "已完成",
};

const ms = (iso: string | null | undefined): number => {
  if (!iso) return NaN;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : NaN;
};

/**
 * 狀態不存欄位，從三個時間算出來：
 *   ・最新一版成品比「傳好了」新（或他根本沒按過就有成品）→ 已完成
 *   ・按了「傳好了」之後 Claude 拉過檔 → 製作中
 *   ・按了「傳好了」、還沒人拉 → 等待製作
 *   ・都沒有 → 還在傳檔案
 * 做完之後他改需求再按一次「傳好了」（要改版）→ 回到等待製作，舊版本照樣留著。
 */
export function makerStatus(p: Pick<MakerProject, "requestedAt" | "startedAt" | "versions">): MakerStatus {
  const req = ms(p.requestedAt);
  const latest = p.versions.reduce((m, v) => Math.max(m, ms(v.createdAt) || 0), 0);
  if (Number.isNaN(req)) return p.versions.length > 0 ? "done" : "draft";
  if (p.versions.length > 0 && latest >= req) return "done";
  const started = ms(p.startedAt);
  return !Number.isNaN(started) && started >= req ? "working" : "waiting";
}

/** 能不能按「傳好了」：至少要有一個原始檔或寫了需求（改版時素材可能已經清掉，只寫需求也行） */
export function requestBlocker(p: Pick<MakerProject, "files" | "brief" | "versions">): string | null {
  if (p.files.length === 0 && p.versions.length === 0) return "先上傳至少一個檔案（範本、素材或音樂）";
  if (p.files.length === 0 && !p.brief.trim()) return "素材已經清掉了，要改版請在需求欄寫要改什麼";
  return null;
}

/** 能不能清素材：有成品才准清（還沒做出來就清，Claude 就沒東西可做了） */
export function clearBlocker(p: Pick<MakerProject, "files" | "requestedAt" | "startedAt" | "versions">): string | null {
  if (p.files.length === 0) return "沒有素材可以清";
  if (p.versions.length === 0) return "成品還沒做出來，先不要清（清掉就沒東西可做了）";
  const st = makerStatus(p);
  if (st === "waiting" || st === "working") return "正在等改版，素材先留著";
  return null;
}

/** 下一版的版號：現有最大版號＋1（刪掉中間的也不回收號碼） */
export function nextVersionNo(existing: number[]): number {
  return existing.reduce((m, n) => (Number.isInteger(n) && n > m ? n : m), 0) + 1;
}

export function cleanNote(note: unknown): string {
  return Array.from(String(note ?? "").replace(/\s+/g, " ").trim()).slice(0, MAX_NOTE).join("");
}

/** 他到 Claude 對話要說的那句話 */
export function handoffSentence(p: Pick<MakerProject, "id" | "name" | "versions">): string {
  return p.versions.length > 0
    ? `短影音製作「${p.name}」（編號 ${p.id}）要改版，需求寫好了，幫我重做`
    : `短影音製作「${p.name}」（編號 ${p.id}）檔案傳好了，幫我做影片跟封面`;
}

// ---------------------------------------------------------------------------
// 用量
// ---------------------------------------------------------------------------

export type MakerUsage = { sourceBytes: number; outputBytes: number; totalBytes: number; sourceCount: number };

export function projectUsage(p: Pick<MakerProject, "files" | "versions">): MakerUsage {
  const sourceBytes = p.files.reduce((s, f) => s + (f.size || 0), 0);
  const outputBytes = p.versions.reduce((s, v) => s + (v.videoSize || 0) + (v.coverSize || 0), 0);
  return { sourceBytes, outputBytes, totalBytes: sourceBytes + outputBytes, sourceCount: p.files.length };
}

export function totalUsage(projects: Pick<MakerProject, "files" | "versions">[]): MakerUsage {
  return projects.map(projectUsage).reduce(
    (a, b) => ({
      sourceBytes: a.sourceBytes + b.sourceBytes,
      outputBytes: a.outputBytes + b.outputBytes,
      totalBytes: a.totalBytes + b.totalBytes,
      sourceCount: a.sourceCount + b.sourceCount,
    }),
    { sourceBytes: 0, outputBytes: 0, totalBytes: 0, sourceCount: 0 },
  );
}

/** 再加這個檔會不會超過專案上限；會就回原因 */
export function quotaProblem(p: Pick<MakerProject, "files">, addBytes: number): string | null {
  if (p.files.length >= MAX_FILES_PER_PROJECT) return `一個專案最多 ${MAX_FILES_PER_PROJECT} 個檔，先刪掉用不到的`;
  const have = p.files.reduce((s, f) => s + (f.size || 0), 0);
  if (have + addBytes > MAX_PROJECT_BYTES) {
    return `這個專案的檔案合計會超過 ${formatBytes(MAX_PROJECT_BYTES)}（現在 ${formatBytes(have)}）。Blob 空間跟精選好案照片共用，先刪掉用不到的或把檔案壓小。`;
  }
  return null;
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0 MB";
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

/** 成品下載時的檔名：「<專案名>_v2.mp4」 */
export function outputFileName(p: Pick<MakerProject, "name">, v: Pick<MakerVersion, "no">, what: "video" | "cover", url: string): string {
  const m = /\.([a-z0-9]{2,5})(?:$|\?)/i.exec(url);
  const ext = m ? m[1].toLowerCase() : what === "video" ? "mp4" : "jpg";
  const stem = safeFileName(p.name).replace(/\.+$/, "") || "短影音";
  return `${stem}_v${v.no}${what === "cover" ? "_封面" : ""}.${ext}`;
}

/** 帶去影片上架那一頁的網址 */
export function publishHref(id: string, versionNo: number): string {
  return `/admin/videos/publish?vm=${id}&v=${versionNo}`;
}
