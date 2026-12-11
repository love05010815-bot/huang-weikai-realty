/**
 * 🎞️ 短影音製作的資料層（表 `vmaker_project`／`vmaker_file`／`vmaker_version`，自動建）
 *
 * 規則與流程見 `lib/video-maker-plan.ts` 檔頭。
 *
 * vmaker_project：一支要做的影片一列。狀態不存欄位，從 requested_at／started_at／最新一版的時間算（`makerStatus`）。
 * vmaker_file   ：他上傳的原始檔（範本／素材／音樂），一檔一列。檔案在 Blob 的 `video-maker/<編號>/src/`。
 * vmaker_version：Claude 傳回來的成品，一版一列（影片＋封面＋備註）。檔案在 `video-maker/<編號>/out/`。
 *
 * 🔴 刪除一律帶 project_id：只刪指定專案的東西，沒有整表刪的路。
 * 🔴 刪 Blob 前每一條網址都過 `isMakerBlobUrl(url, 這個專案, src|out)` —— 同一個 Blob 裡還有精選好案的照片、
 *    影音的自傳影片、上架的暫存檔，一個都不准碰。
 * ⚠️ 有 Prisma：客戶端元件不能 import 這支，要的東西從 `lib/video-maker-plan.ts` 拿。
 */
import { db } from "@/lib/db";
import {
  MAX_BRIEF,
  MAX_NAME,
  cleanNote,
  clearBlocker,
  guessContentType,
  isFileKind,
  isMakerBlobUrl,
  isMakerId,
  newMakerId,
  nextVersionNo,
  quotaProblem,
  type FileKind,
  type MakerFile,
  type MakerProject,
  type MakerVersion,
} from "@/lib/video-maker-plan";

let ensured = false;

export async function ensureMakerTables(): Promise<void> {
  if (ensured) return;
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS vmaker_project (
      id           VARCHAR(16)  NOT NULL,
      name         VARCHAR(80)  NOT NULL,
      brief        TEXT         NULL,
      requested_at DATETIME(3)  NULL,
      started_at   DATETIME(3)  NULL,
      cleared_at   DATETIME(3)  NULL,
      created_at   DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at   DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id)
    )
  `);
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS vmaker_file (
      id           BIGINT       NOT NULL AUTO_INCREMENT,
      project_id   VARCHAR(16)  NOT NULL,
      kind         VARCHAR(16)  NOT NULL,
      name         VARCHAR(200) NOT NULL,
      url          VARCHAR(600) NOT NULL,
      size_bytes   BIGINT       NOT NULL DEFAULT 0,
      content_type VARCHAR(80)  NOT NULL DEFAULT '',
      created_at   DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id),
      KEY idx_vmaker_file_project (project_id, kind)
    )
  `);
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS vmaker_version (
      id          BIGINT       NOT NULL AUTO_INCREMENT,
      project_id  VARCHAR(16)  NOT NULL,
      ver_no      INT          NOT NULL,
      video_url   VARCHAR(600) NOT NULL,
      cover_url   VARCHAR(600) NOT NULL DEFAULT '',
      video_bytes BIGINT       NOT NULL DEFAULT 0,
      cover_bytes BIGINT       NOT NULL DEFAULT 0,
      note        VARCHAR(400) NOT NULL DEFAULT '',
      created_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id),
      UNIQUE KEY uq_vmaker_version (project_id, ver_no)
    )
  `);
  ensured = true;
}

type ProjectRow = {
  id: string;
  name: string;
  brief: string | null;
  requested_at: Date | null;
  started_at: Date | null;
  cleared_at: Date | null;
  created_at: Date;
};
type FileRow = {
  id: bigint | number;
  project_id: string;
  kind: string;
  name: string;
  url: string;
  size_bytes: bigint | number;
  content_type: string;
  created_at: Date;
};
type VersionRow = {
  project_id: string;
  ver_no: number;
  video_url: string;
  cover_url: string;
  video_bytes: bigint | number;
  cover_bytes: bigint | number;
  note: string;
  created_at: Date;
};

const iso = (d: Date | null): string | null => (d ? new Date(d).toISOString() : null);

function toFile(f: FileRow): MakerFile {
  return {
    id: Number(f.id),
    kind: isFileKind(f.kind) ? f.kind : "material",
    name: f.name,
    url: f.url,
    size: Number(f.size_bytes) || 0,
    contentType: f.content_type ?? "",
    createdAt: iso(f.created_at) ?? "",
  };
}
function toVersion(v: VersionRow): MakerVersion {
  return {
    no: Number(v.ver_no),
    videoUrl: v.video_url,
    coverUrl: v.cover_url ?? "",
    videoSize: Number(v.video_bytes) || 0,
    coverSize: Number(v.cover_bytes) || 0,
    note: v.note ?? "",
    createdAt: iso(v.created_at) ?? "",
  };
}
function toProject(p: ProjectRow, files: FileRow[], versions: VersionRow[]): MakerProject {
  return {
    id: p.id,
    name: p.name,
    brief: p.brief ?? "",
    requestedAt: iso(p.requested_at),
    startedAt: iso(p.started_at),
    clearedAt: iso(p.cleared_at),
    createdAt: iso(p.created_at) ?? "",
    files: files.map(toFile),
    versions: versions.map(toVersion).sort((a, b) => b.no - a.no),
  };
}

const PROJECT_COLS = "id, name, brief, requested_at, started_at, cleared_at, created_at";
const FILE_COLS = "id, project_id, kind, name, url, size_bytes, content_type, created_at";
const VERSION_COLS = "project_id, ver_no, video_url, cover_url, video_bytes, cover_bytes, note, created_at";

/** 全部專案（新的在前）。一個人用、數量少，不分頁。 */
export async function listMakerProjects(): Promise<MakerProject[]> {
  await ensureMakerTables();
  const projects = await db.$queryRawUnsafe<ProjectRow[]>(
    `SELECT ${PROJECT_COLS} FROM vmaker_project ORDER BY created_at DESC LIMIT 200`,
  );
  if (projects.length === 0) return [];
  const files = await db.$queryRawUnsafe<FileRow[]>(`SELECT ${FILE_COLS} FROM vmaker_file ORDER BY project_id, kind, id`);
  const versions = await db.$queryRawUnsafe<VersionRow[]>(`SELECT ${VERSION_COLS} FROM vmaker_version ORDER BY project_id, ver_no`);
  const group = <T extends { project_id: string }>(rows: T[]) => {
    const m = new Map<string, T[]>();
    for (const r of rows) {
      const list = m.get(r.project_id);
      if (list) list.push(r);
      else m.set(r.project_id, [r]);
    }
    return m;
  };
  const fBy = group(files);
  const vBy = group(versions);
  return projects.map((p) => toProject(p, fBy.get(p.id) ?? [], vBy.get(p.id) ?? []));
}

export async function getMakerProject(id: string): Promise<MakerProject | null> {
  if (!isMakerId(id)) return null;
  await ensureMakerTables();
  const rows = await db.$queryRawUnsafe<ProjectRow[]>(`SELECT ${PROJECT_COLS} FROM vmaker_project WHERE id = ?`, id);
  if (rows.length === 0) return null;
  const files = await db.$queryRawUnsafe<FileRow[]>(`SELECT ${FILE_COLS} FROM vmaker_file WHERE project_id = ? ORDER BY kind, id`, id);
  const versions = await db.$queryRawUnsafe<VersionRow[]>(
    `SELECT ${VERSION_COLS} FROM vmaker_version WHERE project_id = ? ORDER BY ver_no`,
    id,
  );
  return toProject(rows[0], files, versions);
}

async function mustGet(id: string): Promise<MakerProject> {
  if (!isMakerId(id)) throw new Error("編號不對");
  const p = await getMakerProject(id);
  if (!p) throw new Error(`找不到編號 ${id} 的專案，請重新整理`);
  return p;
}

const cut = (s: string, n: number): string => Array.from(s).slice(0, n).join("");

export async function createMakerProject(name: string, brief: string): Promise<string> {
  const clean = cut(name.trim(), MAX_NAME);
  if (!clean) throw new Error("請先幫這支影片取個名字");
  await ensureMakerTables();
  // 編號撞到就重抽（撞到不能蓋掉別的專案）
  for (let i = 0; i < 5; i++) {
    const id = newMakerId();
    const hit = await db.$queryRaw<{ id: string }[]>`SELECT id FROM vmaker_project WHERE id = ${id}`;
    if (hit.length > 0) continue;
    await db.$executeRaw`INSERT INTO vmaker_project (id, name, brief) VALUES (${id}, ${clean}, ${cut(brief.trim(), MAX_BRIEF)})`;
    return id;
  }
  throw new Error("編號產生失敗，請再按一次");
}

export async function updateMakerProject(id: string, name: string, brief: string): Promise<void> {
  if (!isMakerId(id)) throw new Error("編號不對");
  const clean = cut(name.trim(), MAX_NAME);
  if (!clean) throw new Error("名字不能空白");
  await ensureMakerTables();
  await db.$executeRaw`UPDATE vmaker_project SET name = ${clean}, brief = ${cut(brief.trim(), MAX_BRIEF)} WHERE id = ${id}`;
}

export type NewMakerFile = { kind: FileKind; name: string; url: string; size: number; contentType: string };

/** 記一個剛直傳上 Blob 的原始檔。網址不在這個專案的 src/ 底下就不記。 */
export async function addMakerFile(id: string, f: NewMakerFile): Promise<void> {
  const p = await mustGet(id);
  if (!isFileKind(f.kind)) throw new Error("檔案類別不對");
  if (!isMakerBlobUrl(f.url, id, "src")) throw new Error("這個檔不在這個專案的資料夾裡，沒有記下來");
  if (p.files.some((x) => x.url === f.url)) return;
  const size = Number.isFinite(f.size) ? Math.max(0, Math.round(Number(f.size))) : 0;
  const over = quotaProblem(p, size);
  if (over) throw new Error(over);
  const name = cut(String(f.name ?? "").trim() || "未命名", 200);
  const type = cut(guessContentType(name, String(f.contentType ?? "")), 80);
  await db.$executeRaw`
    INSERT INTO vmaker_file (project_id, kind, name, url, size_bytes, content_type)
    VALUES (${id}, ${f.kind}, ${name}, ${f.url}, ${size}, ${type})`;
}

async function delBlobs(urls: string[]): Promise<void> {
  if (urls.length === 0) return;
  try {
    const { del } = await import("@vercel/blob");
    await del(urls);
  } catch (e) {
    // 資料庫那一列已經刪了，Blob 沒刪到只是多占一點空間 —— 記下來，不要讓整個動作失敗
    console.error("[video-maker] 刪 Blob 檔失敗:", e);
  }
}

/** 刪一個原始檔（只刪這個專案的這一個）。 */
export async function removeMakerFile(id: string, fileId: number): Promise<boolean> {
  if (!isMakerId(id) || !Number.isInteger(fileId)) throw new Error("編號不對");
  await ensureMakerTables();
  const rows = await db.$queryRaw<{ url: string }[]>`SELECT url FROM vmaker_file WHERE project_id = ${id} AND id = ${fileId}`;
  if (rows.length === 0) return false;
  await db.$executeRaw`DELETE FROM vmaker_file WHERE project_id = ${id} AND id = ${fileId}`;
  await delBlobs(rows.map((r) => r.url).filter((u) => isMakerBlobUrl(u, id, "src")));
  return true;
}

/** 成品做出來之後，把這個專案的原始檔全部清掉（成品留著）。回清了幾個、幾 bytes。 */
export async function clearMakerSources(id: string): Promise<{ removed: number; bytes: number }> {
  const p = await mustGet(id);
  const why = clearBlocker(p);
  if (why) throw new Error(why);
  await db.$executeRaw`DELETE FROM vmaker_file WHERE project_id = ${id}`;
  await db.$executeRaw`UPDATE vmaker_project SET cleared_at = CURRENT_TIMESTAMP(3) WHERE id = ${id}`;
  await delBlobs(p.files.map((f) => f.url).filter((u) => isMakerBlobUrl(u, id, "src")));
  return { removed: p.files.length, bytes: p.files.reduce((s, f) => s + f.size, 0) };
}

/** 他按「傳好了」／「再想想」。 */
export async function setMakerRequested(id: string, on: boolean): Promise<void> {
  if (!isMakerId(id)) throw new Error("編號不對");
  await ensureMakerTables();
  if (on) await db.$executeRaw`UPDATE vmaker_project SET requested_at = CURRENT_TIMESTAMP(3) WHERE id = ${id}`;
  else await db.$executeRaw`UPDATE vmaker_project SET requested_at = NULL, started_at = NULL WHERE id = ${id}`;
}

/** Claude 把檔案拉走了（scripts/video-maker.mjs pull 用）→ 畫面變「製作中」。 */
export async function markMakerStarted(id: string): Promise<void> {
  if (!isMakerId(id)) throw new Error("編號不對");
  await ensureMakerTables();
  await db.$executeRaw`UPDATE vmaker_project SET started_at = CURRENT_TIMESTAMP(3) WHERE id = ${id}`;
}

export type NewMakerVersion = { videoUrl: string; coverUrl: string; videoSize: number; coverSize: number; note: string };

/** 記一版成品（scripts/video-maker.mjs push 用）。網址要在這個專案的 out/ 底下。回版號。 */
export async function addMakerVersion(id: string, v: NewMakerVersion): Promise<number> {
  const p = await mustGet(id);
  if (!isMakerBlobUrl(v.videoUrl, id, "out")) throw new Error("影片網址不在這個專案的成品資料夾裡");
  if (v.coverUrl && !isMakerBlobUrl(v.coverUrl, id, "out")) throw new Error("封面網址不在這個專案的成品資料夾裡");
  const no = nextVersionNo(p.versions.map((x) => x.no));
  await db.$executeRaw`
    INSERT INTO vmaker_version (project_id, ver_no, video_url, cover_url, video_bytes, cover_bytes, note)
    VALUES (${id}, ${no}, ${v.videoUrl}, ${v.coverUrl || ""}, ${Math.max(0, Math.round(v.videoSize || 0))},
            ${Math.max(0, Math.round(v.coverSize || 0))}, ${cleanNote(v.note)})`;
  return no;
}

/** 刪一版成品（只刪這個專案的這一版，檔案一起刪）。 */
export async function removeMakerVersion(id: string, verNo: number): Promise<boolean> {
  if (!isMakerId(id) || !Number.isInteger(verNo)) throw new Error("編號不對");
  await ensureMakerTables();
  const rows = await db.$queryRaw<{ video_url: string; cover_url: string }[]>`
    SELECT video_url, cover_url FROM vmaker_version WHERE project_id = ${id} AND ver_no = ${verNo}`;
  if (rows.length === 0) return false;
  await db.$executeRaw`DELETE FROM vmaker_version WHERE project_id = ${id} AND ver_no = ${verNo}`;
  await delBlobs([rows[0].video_url, rows[0].cover_url].filter((u) => isMakerBlobUrl(u, id, "out")));
  return true;
}

/** 刪整個專案（只刪這一個編號：它的原始檔、成品、Blob 檔）。 */
export async function removeMakerProject(id: string): Promise<boolean> {
  if (!isMakerId(id)) throw new Error("編號不對");
  const p = await getMakerProject(id);
  if (!p) return false;
  await db.$executeRaw`DELETE FROM vmaker_file WHERE project_id = ${id}`;
  await db.$executeRaw`DELETE FROM vmaker_version WHERE project_id = ${id}`;
  await db.$executeRaw`DELETE FROM vmaker_project WHERE id = ${id}`;
  await delBlobs([
    ...p.files.map((f) => f.url).filter((u) => isMakerBlobUrl(u, id, "src")),
    ...p.versions.flatMap((v) => [v.videoUrl, v.coverUrl]).filter((u) => isMakerBlobUrl(u, id, "out")),
  ]);
  return true;
}
