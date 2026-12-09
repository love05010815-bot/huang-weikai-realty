/**
 * 🎬 開箱拍攝分鏡（/admin/storyboard）—— 純規則，沒有 Prisma、沒有瀏覽器 API
 *
 * 2026-12-09 系統擁有者：「我拍 1 分鐘的房屋開箱短影音，拍之前要 2～3 組拍攝分鏡＋逐字口播稿。
 * 我先把要拍的房屋空間影片（空景）給你看，後台要有地方讓我上傳。」
 *
 * 流程（他選的：分鏡不呼叫 API、不貼 ChatGPT，拿到 Claude 對話裡寫）：
 *   ① 他在後台開一個案子、選空景影片／照片 → **瀏覽器自己從影片截畫面**（影片本身不上傳）→ 截圖進 Blob
 *   ② 他按「傳好了」，到 Claude 對話說一聲
 *   ③ Claude 那邊 `npm run storyboard -- pull <編號>` 把截圖拉到本機看 → 寫 2～3 組分鏡
 *      → `npm run storyboard -- push <編號> <json>` 寫回資料庫
 *   ④ 他在同一頁（手機）看分鏡、照著拍
 *
 * 這個檔三邊共用：後台畫面（client）、server action、scripts/storyboard.mjs。
 * 改完跑 `npm run check:storyboard`。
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
// 分鏡結果（Claude 寫回來的 JSON）
// ---------------------------------------------------------------------------

export type Shot = {
  /** 「0–5 秒」 */
  time: string;
  /** 在哪個空間拍 */
  space: string;
  /** 怎麼拍：站哪、鏡頭怎麼動、拍到什麼 */
  shot: string;
  /** 逐字口播稿 */
  line: string;
  /** 小提醒（選填） */
  tip: string;
};

export type Plan = {
  /** 「A｜像帶朋友看房」 */
  title: string;
  /** 一兩句說這一組的走法 */
  idea: string;
  shots: Shot[];
  /** 貼文說明（選填） */
  caption: string;
};

export type ShootResult = {
  plans: Plan[];
  /** 整體提醒（選填） */
  note: string;
};

export type ParseOutcome = { ok: true; result: ShootResult } | { ok: false; error: string };

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

/**
 * 驗 Claude 寫回來的分鏡。寫進資料庫前、畫面讀出來時都過這一支 ——
 * 缺台詞、缺拍法都直接退，不存半套的進去（他是拿著手機在現場照著拍的）。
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
  const rawPlans = (data as { plans?: unknown }).plans;
  if (!Array.isArray(rawPlans) || rawPlans.length === 0) return { ok: false, error: "沒有 plans" };
  if (rawPlans.length > 4) return { ok: false, error: `最多 4 組，這份有 ${rawPlans.length} 組` };

  const plans: Plan[] = [];
  for (let i = 0; i < rawPlans.length; i++) {
    const p = rawPlans[i] as Record<string, unknown> | null;
    const where = `第 ${i + 1} 組`;
    if (!p || typeof p !== "object") return { ok: false, error: `${where}不是物件` };
    const title = str(p.title, 60);
    if (!title) return { ok: false, error: `${where}沒有標題` };
    if (!Array.isArray(p.shots) || p.shots.length === 0) return { ok: false, error: `${where}沒有鏡頭` };
    if (p.shots.length > 20) return { ok: false, error: `${where}鏡頭太多（${p.shots.length} 個）` };
    const shots: Shot[] = [];
    for (let j = 0; j < p.shots.length; j++) {
      const s = p.shots[j] as Record<string, unknown> | null;
      const at = `${where}第 ${j + 1} 個鏡頭`;
      if (!s || typeof s !== "object") return { ok: false, error: `${at}不是物件` };
      const shot = str(s.shot, 400);
      const line = str(s.line, 600);
      if (!shot) return { ok: false, error: `${at}沒有寫怎麼拍` };
      if (!line) return { ok: false, error: `${at}沒有口播稿` };
      shots.push({ time: str(s.time, 30), space: str(s.space, 30), shot, line, tip: str(s.tip, 300) });
    }
    plans.push({ title, idea: str(p.idea, 400), shots, caption: str(p.caption, 1200) });
  }
  return { ok: true, result: { plans, note: str((data as { note?: unknown }).note, 800) } };
}

/** 口播稿字數：只數真的要念的字（中英數），標點與空白不算 */
export function spokenLength(text: string): number {
  return (text.match(/[\p{L}\p{N}]/gu) ?? []).length;
}

/** 一組的口播總字數 */
export function planSpokenLength(plan: Plan): number {
  return plan.shots.reduce((sum, s) => sum + spokenLength(s.line), 0);
}

/**
 * 字數換成大概幾秒。他平常講話偏快（成片還會再加速），抓每秒 4.5 個字；
 * 只是給他一個「會不會超過一分鐘」的概念，不是精準值。
 */
export function estimateSeconds(chars: number): number {
  return Math.round(chars / 4.5);
}

/** 整組口播稿接成一段文字（給「複製整份口播稿」用） */
export function planScriptText(plan: Plan): string {
  return plan.shots.map((s) => s.line).join("\n");
}

/** 整組分鏡排成純文字（給「複製整組分鏡」用，貼到備忘錄也看得懂） */
export function planFullText(plan: Plan): string {
  const lines: string[] = [plan.title];
  if (plan.idea) lines.push(plan.idea);
  plan.shots.forEach((s, i) => {
    lines.push("");
    lines.push(`【鏡頭 ${i + 1}】${[s.time, s.space].filter(Boolean).join("｜")}`);
    lines.push(`拍法：${s.shot}`);
    lines.push(`口播：${s.line}`);
    if (s.tip) lines.push(`提醒：${s.tip}`);
  });
  if (plan.caption) {
    lines.push("");
    lines.push("【貼文說明】");
    lines.push(plan.caption);
  }
  return lines.join("\n");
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
  /** 分鏡寫回來的時間 */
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
  draft: "還在傳空景",
  waiting: "等分鏡",
  done: "分鏡好了",
};

/** 他到 Claude 對話要說的那句話 */
export function handoffSentence(p: Pick<ProjectView, "id" | "name">): string {
  return `開箱分鏡「${p.name}」（編號 ${p.id}）空景傳好了，幫我出分鏡`;
}
