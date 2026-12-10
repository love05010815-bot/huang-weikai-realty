/**
 * 🎬 開箱介紹詞（/admin/storyboard）—— 純規則，沒有 Prisma、沒有瀏覽器 API
 *
 * 2026-12-09 上線時是「2～3 組拍攝分鏡＋逐字口播稿」，**同一天系統擁有者改主軸**：
 * 「我不需要分鏡了，改簡單一點。我提供照片或影片，你給我這個場景的介紹詞，大約 30–50 字，
 *   但我需要五種版本。我一樣一次提供全室的照片，你一起給我就好。」
 * → 結果的形狀從 plans（分鏡）換成 scenes（一個場景五句介紹詞）。不要改回分鏡。
 *
 * 流程（他選的：不呼叫 API、不貼 ChatGPT，拿到 Claude 對話裡寫）：
 *   ① 他在後台開一個案子、選全室的照片／影片 → **影片由瀏覽器自己截畫面**（影片本身不上傳）→ 進 Blob
 *   ② 他按「傳好了」，到 Claude 對話說一聲
 *   ③ Claude 那邊 `npm run storyboard -- pull <編號>` 把畫面拉到本機看 → 每個場景寫五種介紹詞
 *      → `npm run storyboard -- push <編號> <json>` 寫回資料庫
 *   ④ 他在同一頁（手機）看，每一句旁邊有「複製」
 *
 * 這個檔三邊共用：後台畫面（client）、server action、scripts/storyboard.mjs。
 * 改完跑 `npm run check:storyboard`。（路由、指令、表名都還叫 storyboard／shoot，沒改名。）
 */

/** 一個案子最多幾張截圖（Blob 跟精選好案照片共用，別讓空景吃掉太多） */
export const MAX_FRAMES_PER_PROJECT = 120;
/** 一支影片最多截幾張 */
export const MAX_FRAMES_PER_CLIP = 10;
const MIN_FRAMES_PER_CLIP = 3;
/** 大約每幾秒截一張 */
const SECONDS_PER_FRAME = 2.5;

/**
 * 一支影片要在哪幾秒截圖：平均分布、避開頭尾（頭尾常是手還沒拿穩）。
 * 很短的影片（不到 1.5 秒）只截中間一張。
 */
export function frameTimes(durationSec: number): number[] {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return [];
  if (durationSec < 1.5) return [round1(durationSec / 2)];
  const n = Math.min(MAX_FRAMES_PER_CLIP, Math.max(MIN_FRAMES_PER_CLIP, Math.round(durationSec / SECONDS_PER_FRAME)));
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(round1(((i + 0.5) / n) * durationSec));
  return out;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** 常用空間名，給他點選；也可以自己打 */
export const SPACE_LABELS = [
  "外觀", "門廳", "玄關", "客廳", "餐廳", "廚房", "主臥", "次臥", "衛浴", "陽台", "書房", "樓梯", "車位", "頂樓", "景觀", "公設",
] as const;

// ---------------------------------------------------------------------------
// 介紹詞結果（Claude 寫回來的 JSON）
// ---------------------------------------------------------------------------

/** 每個場景固定幾種版本（他指定五種） */
export const VERSIONS_PER_SCENE = 5;
/**
 * 五版的口吻分配（2026-12-09 他指定）：「保留目前的口吻兩個版本，另外三個版本給我專業一點的口吻」。
 * 約定：lines 前兩句＝口語（像對客戶介紹、平易近人），後三句＝專業（格局、採光、動線、建材的講法）。
 */
export const CASUAL_VERSIONS = 2;
/** 第 i 句（0 起算）的口吻標籤：「口語 1」「專業 2」 */
export function versionLabel(i: number): string {
  return i < CASUAL_VERSIONS ? `口語 ${i + 1}` : `專業 ${i - CASUAL_VERSIONS + 1}`;
}
/**
 * 他要的長度（只數要念的字）：一開始說「大約 30–50 字」，2026-12-10 改口「文案改 50 字」
 * → 每句 50 字上下，畫面上 45–55 算正常。
 */
export const LINE_TARGET = 50;
export const LINE_MIN = 45;
export const LINE_MAX = 55;
/** 「上下」的容許範圍：超出這個就退，不存進去 */
const LINE_HARD_MIN = 42;
const LINE_HARD_MAX = 58;

export type Scene = {
  /** 場景名：「客廳＋餐廳」「主臥」 */
  space: string;
  /** 這個場景對應他傳的第幾段（畫面拿來顯示縮圖；可以好幾段是同一個空間） */
  clips: number[];
  /** 五種版本的介紹詞 */
  lines: string[];
};

export type ShootResult = {
  scenes: Scene[];
  /** 整體提醒（選填） */
  note: string;
};

export type ParseOutcome = { ok: true; result: ShootResult } | { ok: false; error: string };

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** 介紹詞字數：只數真的要念的字（中英數），標點與空白不算 */
export function spokenLength(text: string): number {
  return (text.match(/[\p{L}\p{N}]/gu) ?? []).length;
}

/**
 * 驗 Claude 寫回來的介紹詞。寫進資料庫前、畫面讀出來時都過這一支 ——
 * 少一版、太長太短都直接退並說是哪一句（他是照著念的，不存半套的進去）。
 * 舊的分鏡格式（plans）在這裡不合格 → 畫面當成還沒寫。
 */
export function parseShootResult(input: unknown): ParseOutcome {
  let data: unknown = input;
  if (typeof input === "string") {
    try {
      data = JSON.parse(input);
    } catch {
      return { ok: false, error: "不是合法的 JSON" };
    }
  }
  if (!data || typeof data !== "object") return { ok: false, error: "內容是空的" };
  const raw = (data as { scenes?: unknown }).scenes;
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, error: "沒有 scenes" };
  if (raw.length > 40) return { ok: false, error: `場景太多（${raw.length} 個）` };

  const scenes: Scene[] = [];
  for (let i = 0; i < raw.length; i++) {
    const s = raw[i] as Record<string, unknown> | null;
    const where = `第 ${i + 1} 個場景`;
    if (!s || typeof s !== "object") return { ok: false, error: `${where}不是物件` };
    const space = str(s.space, 40);
    if (!space) return { ok: false, error: `${where}沒有場景名` };
    if (!Array.isArray(s.lines) || s.lines.length !== VERSIONS_PER_SCENE) {
      return { ok: false, error: `${where}（${space}）要剛好 ${VERSIONS_PER_SCENE} 種版本，這份有 ${Array.isArray(s.lines) ? s.lines.length : 0} 種` };
    }
    const lines: string[] = [];
    for (let j = 0; j < s.lines.length; j++) {
      const line = str(s.lines[j], 200);
      const n = spokenLength(line);
      const at = `${where}（${space}）第 ${j + 1} 版`;
      if (!line) return { ok: false, error: `${at}是空的` };
      if (n < LINE_HARD_MIN) return { ok: false, error: `${at}太短（${n} 字，要 ${LINE_TARGET} 字上下）` };
      if (n > LINE_HARD_MAX) return { ok: false, error: `${at}太長（${n} 字，要 ${LINE_TARGET} 字上下）` };
      if (lines.includes(line)) return { ok: false, error: `${at}跟前面的版本一模一樣` };
      lines.push(line);
    }
    const clips = Array.isArray(s.clips)
      ? [...new Set(s.clips.filter((c): c is number => Number.isInteger(c) && (c as number) > 0))]
      : [];
    scenes.push({ space, clips, lines });
  }
  return { ok: true, result: { scenes, note: str((data as { note?: unknown }).note, 800) } };
}

/** 一個場景的五版排成純文字（給「複製五版」用） */
export function sceneText(scene: Scene): string {
  return [`【${scene.space}】`, ...scene.lines.map((l, i) => `${versionLabel(i)}｜${l}`)].join("\n");
}

/** 全部場景排成純文字（給「複製全部」用，貼到備忘錄也看得懂） */
export function resultText(result: ShootResult): string {
  return result.scenes.map(sceneText).join("\n\n");
}

/**
 * 導出成文字檔的內容（2026-12-09 他要「導出成文字檔傳送到 LINE」）。
 * 開頭帶房子名稱；純文字、不放網址與編號以外的東西，貼到哪裡都看得懂。
 */
export function exportText(p: { name: string; result: ShootResult }): string {
  const head = [`${p.name}｜開箱介紹詞`, `${p.result.scenes.length} 個場景，每個 ${CASUAL_VERSIONS} 句口語＋${VERSIONS_PER_SCENE - CASUAL_VERSIONS} 句專業`];
  const parts = [head.join("\n"), resultText(p.result)];
  if (p.result.note) parts.push(`※ ${p.result.note}`);
  return parts.join("\n\n") + "\n";
}

/** 文字檔檔名：房子名稱去掉檔名不能用的字 */
export function exportFileName(name: string): string {
  const safe = name.replace(/[\\/:*?"<>|\s]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
  return `${safe || "開箱"}_介紹詞.txt`;
}

/** 案子編號：6 碼、不含容易看錯的 0/O/1/I */
export function newProjectId(rand: () => number = Math.random): string {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 6; i++) s += abc[Math.floor(rand() * abc.length)];
  return s;
}

export function isProjectId(v: unknown): v is string {
  return typeof v === "string" && /^[A-HJ-NP-Z2-9]{6}$/.test(v);
}

// ---------------------------------------------------------------------------
// 畫面與 action 之間傳的資料
// ---------------------------------------------------------------------------

export type FrameView = { id: number; t: number; url: string };
export type ClipView = {
  no: number;
  /** 原檔名（只給他自己認） */
  name: string;
  /** 他標的空間名；沒標是空字串 */
  label: string;
  /** 影片長度（秒）；照片是 0 */
  dur: number;
  frames: FrameView[];
};
export type ProjectView = {
  id: string;
  name: string;
  notes: string;
  /** 他按「傳好了」的時間；還沒按是 null */
  requestedAt: string | null;
  /** 介紹詞寫回來的時間 */
  resultAt: string | null;
  result: ShootResult | null;
  clips: ClipView[];
  createdAt: string;
};

export type ProjectStatus = "draft" | "waiting" | "done";

/** 狀態從資料算，不另外存欄位 */
export function projectStatus(p: Pick<ProjectView, "requestedAt" | "result">): ProjectStatus {
  if (p.result) return "done";
  return p.requestedAt ? "waiting" : "draft";
}

export const STATUS_TEXT: Record<ProjectStatus, string> = {
  draft: "還在傳照片",
  waiting: "等介紹詞",
  done: "介紹詞好了",
};

/** 他到 Claude 對話要說的那句話 */
export function handoffSentence(p: Pick<ProjectView, "id" | "name">): string {
  return `開箱介紹詞「${p.name}」（編號 ${p.id}）照片傳好了，幫我寫介紹詞`;
}
