/**
 * 🎬 開箱拍攝分鏡的資料層（表 `shoot_project`／`shoot_frame`，自動建）
 *
 * 規則與流程見 `lib/shoot-plan.ts` 檔頭。
 *
 * shoot_project：一個要拍的房子一列。`result` 是 Claude 寫回來的分鏡 JSON（過 `parseShootResult` 才存）。
 * shoot_frame  ：空景截圖，一張一列；同一支影片的截圖共用 `clip_no`。圖檔在 Vercel Blob
 *                （走精選好案那支上傳 API，同一個 store）。
 *
 * 🔴 刪除一律帶 project_id（＋clip_no）：只刪指定的那一個案子／那一支影片，沒有整表刪的路。
 * 🔴 刪列時 Blob 檔一起刪（`deleteListingPhoto` 只會刪 Blob 網域的）——空景是用完就丟的東西，
 *    別讓它一直佔著跟精選好案照片共用的額度。
 * ⚠️ 有 Prisma：客戶端元件不能 import 這支，要的東西從 `lib/shoot-plan.ts` 拿。
 */
import { db } from "@/lib/db";
import { deleteListingPhoto } from "@/lib/listing-photos";
import { isBlobUrl } from "@/lib/photo-src";
import {
  MAX_FRAMES_PER_CLIP,
  MAX_FRAMES_PER_PROJECT,
  isProjectId,
  newProjectId,
  parseShootResult,
  type ClipView,
  type ProjectView,
  type ShootResult,
} from "@/lib/shoot-plan";

let ensured = false;

export async function ensureShootTables(): Promise<void> {
  if (ensured) return;
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS shoot_project (
      id           VARCHAR(16)  NOT NULL,
      name         VARCHAR(80)  NOT NULL,
      notes        TEXT         NULL,
      requested_at DATETIME(3)  NULL,
      result       MEDIUMTEXT   NULL,
      result_at    DATETIME(3)  NULL,
      created_at   DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at   DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id)
    )
  `);
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS shoot_frame (
      id         BIGINT       NOT NULL AUTO_INCREMENT,
      project_id VARCHAR(16)  NOT NULL,
      clip_no    INT          NOT NULL,
      clip_name  VARCHAR(200) NOT NULL,
      label      VARCHAR(40)  NOT NULL DEFAULT '',
      t_sec      DOUBLE       NOT NULL DEFAULT 0,
      dur_sec    DOUBLE       NOT NULL DEFAULT 0,
      url        VARCHAR(500) NOT NULL,
      created_at DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id),
      KEY idx_shoot_frame_project (project_id, clip_no)
    )
  `);
  ensured = true;
}

type ProjectRow = {
  id: string;
  name: string;
  notes: string | null;
  requested_at: Date | null;
  result: string | null;
  result_at: Date | null;
  created_at: Date;
};
type FrameRow = {
  id: bigint | number;
  project_id: string;
  clip_no: number;
  clip_name: string;
  label: string;
  t_sec: number;
  dur_sec: number;
  url: string;
};

const iso = (d: Date | null): string | null => (d ? new Date(d).toISOString() : null);

function readResult(raw: string | null): ShootResult | null {
  if (!raw) return null;
  const r = parseShootResult(raw);
  return r.ok ? r.result : null;
}

function groupClips(frames: FrameRow[]): ClipView[] {
  const map = new Map<number, ClipView>();
  for (const f of frames) {
    const no = Number(f.clip_no);
    let clip = map.get(no);
    if (!clip) {
      clip = { no, name: f.clip_name, label: f.label ?? "", dur: Number(f.dur_sec) || 0, frames: [] };
      map.set(no, clip);
    }
    clip.frames.push({ id: Number(f.id), t: Number(f.t_sec) || 0, url: f.url });
  }
  return [...map.values()].sort((a, b) => a.no - b.no);
}

function toView(p: ProjectRow, frames: FrameRow[]): ProjectView {
  return {
    id: p.id,
    name: p.name,
    notes: p.notes ?? "",
    requestedAt: iso(p.requested_at),
    resultAt: iso(p.result_at),
    result: readResult(p.result),
    clips: groupClips(frames),
    createdAt: iso(p.created_at) ?? "",
  };
}

/** 全部案子（新的在前）。一個人用、數量少，不分頁。 */
export async function listShootProjects(): Promise<ProjectView[]> {
  await ensureShootTables();
  const projects = await db.$queryRawUnsafe<ProjectRow[]>(
    `SELECT id, name, notes, requested_at, result, result_at, created_at FROM shoot_project ORDER BY created_at DESC LIMIT 200`,
  );
  if (projects.length === 0) return [];
  const frames = await db.$queryRawUnsafe<FrameRow[]>(
    `SELECT id, project_id, clip_no, clip_name, label, t_sec, dur_sec, url FROM shoot_frame ORDER BY project_id, clip_no, t_sec, id`,
  );
  const byProject = new Map<string, FrameRow[]>();
  for (const f of frames) {
    const list = byProject.get(f.project_id);
    if (list) list.push(f);
    else byProject.set(f.project_id, [f]);
  }
  return projects.map((p) => toView(p, byProject.get(p.id) ?? []));
}

export async function getShootProject(id: string): Promise<ProjectView | null> {
  if (!isProjectId(id)) return null;
  await ensureShootTables();
  const rows = await db.$queryRaw<ProjectRow[]>`
    SELECT id, name, notes, requested_at, result, result_at, created_at FROM shoot_project WHERE id = ${id}`;
  if (rows.length === 0) return null;
  const frames = await db.$queryRaw<FrameRow[]>`
    SELECT id, project_id, clip_no, clip_name, label, t_sec, dur_sec, url FROM shoot_frame
    WHERE project_id = ${id} ORDER BY clip_no, t_sec, id`;
  return toView(rows[0], frames);
}

export async function createShootProject(name: string, notes: string): Promise<string> {
  const clean = name.trim().slice(0, 80);
  if (!clean) throw new Error("請先幫這間房子取個名字");
  await ensureShootTables();
  // 編號撞到就重抽（32^6 種，幾乎不會，但撞到不能蓋掉別的案子）
  for (let i = 0; i < 5; i++) {
    const id = newProjectId();
    const hit = await db.$queryRaw<{ id: string }[]>`SELECT id FROM shoot_project WHERE id = ${id}`;
    if (hit.length > 0) continue;
    await db.$executeRaw`INSERT INTO shoot_project (id, name, notes) VALUES (${id}, ${clean}, ${notes.trim().slice(0, 4000)})`;
    return id;
  }
  throw new Error("編號產生失敗，請再按一次");
}

export async function updateShootProject(id: string, name: string, notes: string): Promise<void> {
  if (!isProjectId(id)) throw new Error("編號不對");
  const clean = name.trim().slice(0, 80);
  if (!clean) throw new Error("名字不能空白");
  await ensureShootTables();
  await db.$executeRaw`UPDATE shoot_project SET name = ${clean}, notes = ${notes.trim().slice(0, 4000)} WHERE id = ${id}`;
}

export type NewClip = { name: string; dur: number; label: string; frames: { t: number; url: string }[] };

/** 加一支影片的截圖（或一張照片）。回這支的 clip_no。 */
export async function addShootClip(id: string, clip: NewClip): Promise<number> {
  if (!isProjectId(id)) throw new Error("編號不對");
  const frames = (clip.frames ?? []).filter((f) => isBlobUrl(f.url)).slice(0, MAX_FRAMES_PER_CLIP);
  if (frames.length === 0) throw new Error("沒有可以存的截圖");
  await ensureShootTables();
  const exists = await db.$queryRaw<{ id: string }[]>`SELECT id FROM shoot_project WHERE id = ${id}`;
  if (exists.length === 0) throw new Error("找不到這個案子，請重新整理");
  const stat = await db.$queryRaw<{ n: bigint | number; top: number | null }[]>`
    SELECT COUNT(*) AS n, MAX(clip_no) AS top FROM shoot_frame WHERE project_id = ${id}`;
  const have = Number(stat[0]?.n ?? 0);
  if (have + frames.length > MAX_FRAMES_PER_PROJECT) {
    throw new Error(`一個案子最多 ${MAX_FRAMES_PER_PROJECT} 張截圖，現在已經 ${have} 張`);
  }
  const no = Number(stat[0]?.top ?? 0) + 1;
  const name = String(clip.name ?? "").slice(0, 200) || "未命名";
  const label = String(clip.label ?? "").trim().slice(0, 40);
  const dur = Number.isFinite(clip.dur) ? Math.max(0, Number(clip.dur)) : 0;
  for (const f of frames) {
    const t = Number.isFinite(f.t) ? Math.round(Math.max(0, Number(f.t)) * 10) / 10 : 0;
    await db.$executeRaw`
      INSERT INTO shoot_frame (project_id, clip_no, clip_name, label, t_sec, dur_sec, url)
      VALUES (${id}, ${no}, ${name}, ${label}, ${t}, ${dur}, ${f.url})`;
  }
  // 又補了空景 → 之前寫的分鏡不算數了嗎？不動它：他可能只是補一個角度，分鏡要不要重出由他說。
  return no;
}

export async function setShootClipLabel(id: string, clipNo: number, label: string): Promise<void> {
  if (!isProjectId(id) || !Number.isInteger(clipNo)) throw new Error("編號不對");
  await ensureShootTables();
  await db.$executeRaw`
    UPDATE shoot_frame SET label = ${label.trim().slice(0, 40)} WHERE project_id = ${id} AND clip_no = ${clipNo}`;
}

/** 刪一支影片的截圖（只刪這個案子的這一支）。回刪了幾張。 */
export async function removeShootClip(id: string, clipNo: number): Promise<number> {
  if (!isProjectId(id) || !Number.isInteger(clipNo)) throw new Error("編號不對");
  await ensureShootTables();
  const rows = await db.$queryRaw<{ url: string }[]>`
    SELECT url FROM shoot_frame WHERE project_id = ${id} AND clip_no = ${clipNo}`;
  if (rows.length === 0) return 0;
  await db.$executeRaw`DELETE FROM shoot_frame WHERE project_id = ${id} AND clip_no = ${clipNo}`;
  for (const r of rows) await deleteListingPhoto(r.url);
  return rows.length;
}

/** 刪整個案子（只刪這一個編號：它的截圖、圖檔、分鏡）。 */
export async function removeShootProject(id: string): Promise<boolean> {
  if (!isProjectId(id)) throw new Error("編號不對");
  await ensureShootTables();
  const hit = await db.$queryRaw<{ id: string }[]>`SELECT id FROM shoot_project WHERE id = ${id}`;
  if (hit.length === 0) return false;
  const rows = await db.$queryRaw<{ url: string }[]>`SELECT url FROM shoot_frame WHERE project_id = ${id}`;
  await db.$executeRaw`DELETE FROM shoot_frame WHERE project_id = ${id}`;
  await db.$executeRaw`DELETE FROM shoot_project WHERE id = ${id}`;
  for (const r of rows) await deleteListingPhoto(r.url);
  return true;
}

/** 他按「傳好了」／「再想想」。 */
export async function setShootRequested(id: string, on: boolean): Promise<void> {
  if (!isProjectId(id)) throw new Error("編號不對");
  await ensureShootTables();
  if (on) await db.$executeRaw`UPDATE shoot_project SET requested_at = CURRENT_TIMESTAMP(3) WHERE id = ${id}`;
  else await db.$executeRaw`UPDATE shoot_project SET requested_at = NULL WHERE id = ${id}`;
}

/** 把介紹詞寫回去（scripts/storyboard.mjs push 用）。先驗過才存。 */
export async function saveShootResult(id: string, input: unknown): Promise<ShootResult> {
  if (!isProjectId(id)) throw new Error("編號不對");
  const parsed = parseShootResult(input);
  if (!parsed.ok) throw new Error(`介紹詞內容不合格：${parsed.error}`);
  await ensureShootTables();
  const n = await db.$executeRaw`
    UPDATE shoot_project SET result = ${JSON.stringify(parsed.result)}, result_at = CURRENT_TIMESTAMP(3) WHERE id = ${id}`;
  if (Number(n) === 0) throw new Error(`找不到編號 ${id} 的案子`);
  return parsed.result;
}
