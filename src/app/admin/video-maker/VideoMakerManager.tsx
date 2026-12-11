"use client";

/**
 * /admin/video-maker 的操作畫面。
 *
 * - 檔案從瀏覽器直傳 Blob（`upload()`，不經過本站的函式），每個檔的進度／結果／失敗原因印在它自己那一列。
 * - 成品回來了就排在最上面（第一眼要看到的是影片，不是上傳區）。
 * - 不能按的按鈕灰著並寫原因，不整顆消失。
 * - 客戶端只能 import 沒有 Prisma 的東西：規則從 `lib/video-maker-plan.ts`，動作走 server action。
 */
import { useRef, useState } from "react";
import { upload } from "@vercel/blob/client";
import { Icon } from "@/app/admin/_ui/icons";
import {
  addMakerFileAction,
  blobUsageAction,
  clearMakerSourcesAction,
  createMakerProjectAction,
  reloadMakerProjectAction,
  removeMakerFileAction,
  removeMakerProjectAction,
  removeMakerVersionAction,
  setMakerRequestedAction,
  updateMakerProjectAction,
} from "@/lib/actions/video-maker";
import {
  FILE_KINDS,
  KIND_ACCEPT,
  KIND_HINT,
  KIND_TEXT,
  MAX_BRIEF,
  MAX_NAME,
  MAX_SOURCE_BYTES,
  STATUS_TEXT,
  USAGE_WARN_BYTES,
  clearBlocker,
  formatBytes,
  guessContentType,
  handoffSentence,
  makerStatus,
  outputFileName,
  projectUsage,
  publishHref,
  quotaProblem,
  requestBlocker,
  sourceFileProblem,
  sourcePath,
  totalUsage,
  type FileKind,
  type MakerProject,
  type MakerVersion,
} from "@/lib/video-maker-plan";
import styles from "./videoMaker.module.css";

type Job = { key: string; kind: FileKind; name: string; state: "wait" | "busy" | "ok" | "error"; text: string; percent?: number };
type Msg = { ok?: string; error?: string };

const UPLOAD_URL = "/api/admin/video-maker/upload";
/** 超過這個大小就分塊傳（斷線只重傳那一塊） */
const MULTIPART_FROM = 20 * 1024 * 1024;

function fmtDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export default function VideoMakerManager({ initial, initialId }: { initial: MakerProject[]; initialId: string }) {
  const [projects, setProjects] = useState<MakerProject[]>(initial);
  const [currentId, setCurrentId] = useState<string>(
    initial.some((p) => p.id === initialId) ? initialId : (initial[0]?.id ?? ""),
  );
  const [creating, setCreating] = useState(initial.length === 0);
  const [newName, setNewName] = useState("");
  const [newBrief, setNewBrief] = useState("");
  const [createMsg, setCreateMsg] = useState("");
  const [busyCreate, setBusyCreate] = useState(false);
  const [store, setStore] = useState<{ busy: boolean; text?: string; error?: string }>({ busy: false });

  const current = projects.find((p) => p.id === currentId) ?? null;
  const usage = totalUsage(projects);

  const put = (p: MakerProject) =>
    setProjects((prev) => (prev.some((x) => x.id === p.id) ? prev.map((x) => (x.id === p.id ? p : x)) : [p, ...prev]));

  async function onCreate() {
    if (!newName.trim()) {
      setCreateMsg("先幫這支影片取個名字（例如：徵才短影音 12 月版）");
      return;
    }
    setBusyCreate(true);
    setCreateMsg("");
    const r = await createMakerProjectAction(newName, newBrief);
    setBusyCreate(false);
    if (!r.ok || !r.project) {
      setCreateMsg(`沒有建成功：${r.error ?? "原因不明"}`);
      return;
    }
    put(r.project);
    setCurrentId(r.project.id);
    setCreating(false);
    setNewName("");
    setNewBrief("");
  }

  async function onCheckStore() {
    setStore({ busy: true });
    const r = await blobUsageAction();
    if (!r.ok) return setStore({ busy: false, error: `查不到：${r.error}` });
    setStore({
      busy: false,
      text: `整個檔案空間（照片＋影片全部）現在用了 ${formatBytes(r.totalBytes)}、共 ${r.count} 個檔${
        r.truncated ? "（檔案太多，只算了前一萬個）" : ""
      }；其中短影音製作 ${formatBytes(r.makerBytes)}。免費方案大約 1 GB。`,
    });
  }

  return (
    <div className={styles.wrap}>
      <section className={`${styles.card} ${usage.totalBytes > USAGE_WARN_BYTES ? styles.warnCard : ""}`}>
        <h2 className={styles.h2}>
          <Icon name="package" size={18} /> 占用空間
        </h2>
        <p className={styles.usageLine}>
          短影音製作目前占用 <b>{formatBytes(usage.totalBytes)}</b>
          <span className={styles.usageSub}>
            （上傳的原始檔 {formatBytes(usage.sourceBytes)}／{usage.sourceCount} 個、成品 {formatBytes(usage.outputBytes)}）
          </span>
        </p>
        <p className={styles.hint}>
          這裡的檔案跟精選好案照片放在同一個空間。{usage.totalBytes > USAGE_WARN_BYTES ? <b>已經用掉不少了，</b> : null}
          影片做好、確定不用再改，就到那個專案按「清掉素材」把原始檔拿掉（成品會留著）。
        </p>
        <div className={styles.btnRow}>
          <button type="button" className={styles.ghost} disabled={store.busy} onClick={onCheckStore}>
            {store.busy ? "查詢中…" : "查整個空間用了多少"}
          </button>
        </div>
        {store.text ? <p className={styles.ok}>{store.text}</p> : null}
        {store.error ? <p className={styles.err}>{store.error}</p> : null}
      </section>

      <section className={styles.card}>
        <h2 className={styles.h2}>
          影片專案 <span className={styles.count}>共 {projects.length} 個</span>
        </h2>
        {projects.length > 0 ? (
          <ul className={styles.projList}>
            {projects.map((p) => {
              const st = makerStatus(p);
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    className={`${styles.projBtn} ${p.id === currentId && !creating ? styles.projOn : ""}`}
                    onClick={() => {
                      setCurrentId(p.id);
                      setCreating(false);
                    }}
                  >
                    <span className={styles.projName}>
                      {p.name}
                      <span className={styles.projMeta}>
                        編號 {p.id}・{formatBytes(projectUsage(p).totalBytes)}
                      </span>
                    </span>
                    <span className={`${styles.badge} ${styles[`badge_${st}`]}`}>{STATUS_TEXT[st]}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
        {creating ? (
          <div className={styles.createBox}>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>影片名稱</span>
              <input
                className={styles.input}
                value={newName}
                maxLength={MAX_NAME}
                placeholder="例如：徵才短影音 12 月版"
                onChange={(e) => setNewName(e.target.value)}
              />
            </label>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>需求（要帶入的文字、影片長度、電話、想要的感覺…之後還能改）</span>
              <textarea
                className={`${styles.input} ${styles.area}`}
                value={newBrief}
                maxLength={MAX_BRIEF}
                placeholder={"例如：\n長度 30 秒左右、直式\n開頭大字：海線房仲徵才\n要帶入：無經驗可、保障底薪\n片尾：電話 09xx-xxx-xxx、LINE ID\n風格照範本，節奏快一點"}
                onChange={(e) => setNewBrief(e.target.value)}
              />
            </label>
            <div className={styles.btnRow}>
              <button type="button" className={styles.primary} disabled={busyCreate} onClick={onCreate}>
                {busyCreate ? "建立中…" : "建立，開始傳檔案"}
              </button>
              {projects.length > 0 ? (
                <button type="button" className={styles.ghost} onClick={() => setCreating(false)}>
                  取消
                </button>
              ) : null}
            </div>
            {createMsg ? <p className={styles.err}>{createMsg}</p> : null}
          </div>
        ) : (
          <button type="button" className={styles.ghost} onClick={() => setCreating(true)}>
            ＋ 新的影片
          </button>
        )}
      </section>

      {current && !creating ? (
        <ProjectPanel
          key={current.id}
          project={current}
          onChange={put}
          onRemoved={() => {
            const rest = projects.filter((p) => p.id !== current.id);
            setProjects(rest);
            setCurrentId(rest[0]?.id ?? "");
            if (rest.length === 0) setCreating(true);
          }}
        />
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------

function ProjectPanel({
  project,
  onChange,
  onRemoved,
}: {
  project: MakerProject;
  onChange: (p: MakerProject) => void;
  onRemoved: () => void;
}) {
  const status = makerStatus(project);
  const use = projectUsage(project);
  // 上傳是一個一個排隊傳的，過程中專案內容會變 —— 用 ref 拿最新的那份來算額度
  const latest = useRef(project);
  latest.current = project;

  const [jobs, setJobs] = useState<Job[]>([]);
  const [working, setWorking] = useState(false);
  const [handMsg, setHandMsg] = useState<Msg>({});
  const [busyHand, setBusyHand] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(project.name);
  const [brief, setBrief] = useState(project.brief);
  const [editMsg, setEditMsg] = useState<Msg>({});
  const [fileMsg, setFileMsg] = useState<Record<number, string>>({});
  const [busyFile, setBusyFile] = useState<number | null>(null);
  const [clearMsg, setClearMsg] = useState<Msg>({});
  const [busyClear, setBusyClear] = useState(false);
  const [delMsg, setDelMsg] = useState("");

  const sentence = handoffSentence(project);
  const reqBlock = requestBlocker(project);
  const clrBlock = clearBlocker(project);
  const newest = project.versions[0] ?? null;
  const older = project.versions.slice(1);

  const setJob = (key: string, patch: Partial<Job>) =>
    setJobs((prev) => prev.map((j) => (j.key === key ? { ...j, ...patch } : j)));

  async function onPick(kind: FileKind, list: FileList | null) {
    const files = Array.from(list ?? []);
    if (files.length === 0 || working) return;
    const batch: Job[] = files.map((f, i) => ({
      key: `${Date.now()}-${kind}-${i}`,
      kind,
      name: f.name,
      state: "wait",
      text: `排隊中（${formatBytes(f.size)}）`,
    }));
    setJobs((prev) => [...prev.filter((j) => j.state === "error"), ...batch]);
    setWorking(true);
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const key = batch[i].key;
      const bad = sourceFileProblem(f, kind) ?? quotaProblem(latest.current, f.size);
      if (bad) {
        setJob(key, { state: "error", text: bad });
        continue;
      }
      try {
        setJob(key, { state: "busy", text: "上傳中", percent: 0 });
        const contentType = guessContentType(f.name, f.type);
        const blob = await upload(sourcePath(project.id, kind, f.name), f, {
          access: "public",
          handleUploadUrl: UPLOAD_URL,
          clientPayload: JSON.stringify({ id: project.id, kind, size: f.size }),
          contentType,
          multipart: f.size > MULTIPART_FROM,
          onUploadProgress: ({ percentage }) => setJob(key, { percent: Math.round(percentage) }),
        });
        setJob(key, { text: "傳完了，記錄中…", percent: 100 });
        const r = await addMakerFileAction(project.id, { kind, name: f.name, url: blob.url, size: f.size, contentType });
        if (!r.ok || !r.project) throw new Error(r.error ?? "沒有記成功");
        latest.current = r.project;
        onChange(r.project);
        setJob(key, { state: "ok", text: `好了（${formatBytes(f.size)}）` });
      } catch (e) {
        setJob(key, { state: "error", text: `沒傳成功：${errText(e)}。這一個再選一次就好，其他的不受影響。` });
      }
    }
    setWorking(false);
  }

  async function onRemoveFile(fileId: number) {
    setBusyFile(fileId);
    setFileMsg((m) => ({ ...m, [fileId]: "" }));
    const r = await removeMakerFileAction(project.id, fileId);
    setBusyFile(null);
    if (!r.ok || !r.project) return setFileMsg((m) => ({ ...m, [fileId]: `沒刪掉：${r.error ?? "原因不明"}` }));
    onChange(r.project);
  }

  async function onHandoff(on: boolean) {
    setBusyHand(true);
    setHandMsg({});
    const r = await setMakerRequestedAction(project.id, on);
    setBusyHand(false);
    if (!r.ok || !r.project) return setHandMsg({ error: `沒有送出：${r.error ?? "原因不明"}` });
    onChange(r.project);
    if (on) {
      const copied = await copyText(handoffSentence(r.project));
      setHandMsg({ ok: copied ? "已送出，下面那句話也複製好了，貼到 Claude 對話就行。" : "已送出。把下面那句話貼到 Claude 對話。" });
    }
  }

  async function onRefresh() {
    setBusyHand(true);
    setHandMsg({});
    const r = await reloadMakerProjectAction(project.id);
    setBusyHand(false);
    if (!r.ok || !r.project) return setHandMsg({ error: `讀不到：${r.error ?? "原因不明"}` });
    onChange(r.project);
    const st = makerStatus(r.project);
    setHandMsg(st === "done" ? { ok: "做好了，成品在最上面。" } : { ok: `現在是「${STATUS_TEXT[st]}」。` });
  }

  async function onSaveEdit() {
    setEditMsg({});
    const r = await updateMakerProjectAction(project.id, name, brief);
    if (!r.ok || !r.project) return setEditMsg({ error: `沒存到：${r.error ?? "原因不明"}` });
    onChange(r.project);
    setEditing(false);
    setEditMsg({ ok: "存好了" });
  }

  async function onClear() {
    if (clrBlock) return;
    if (!window.confirm(`把「${project.name}」上傳的 ${project.files.length} 個原始檔（${formatBytes(use.sourceBytes)}）清掉？\n成品會留著。清掉之後要再改版就得重新上傳素材。`)) return;
    setBusyClear(true);
    setClearMsg({});
    const r = await clearMakerSourcesAction(project.id);
    setBusyClear(false);
    if (!r.ok || !r.project) return setClearMsg({ error: `沒清掉：${r.error ?? "原因不明"}` });
    onChange(r.project);
    setClearMsg({ ok: `清掉 ${r.removed ?? 0} 個檔，空出 ${formatBytes(r.bytes ?? 0)}。` });
  }

  async function onDeleteProject() {
    if (!window.confirm(`刪掉「${project.name}」整個專案？上傳的檔案與做好的成品（${formatBytes(use.totalBytes)}）都會一起刪掉，救不回來。\n成品要留的話先下載。`)) return;
    setDelMsg("");
    const r = await removeMakerProjectAction(project.id);
    if (!r.ok) return setDelMsg(`沒刪掉：${r.error ?? "原因不明"}`);
    onRemoved();
  }

  return (
    <>
      {newest ? (
        <section className={`${styles.card} ${styles.resultCard}`}>
          <h2 className={styles.h2}>
            <Icon name="video" size={18} /> 成品
            <span className={styles.count}>
              第 {newest.no} 版・{fmtDate(newest.createdAt)}
            </span>
          </h2>
          <VersionView project={project} version={newest} big onChange={onChange} />
          {older.length > 0 ? (
            <details className={styles.older}>
              <summary>之前的版本（{older.length} 個）</summary>
              <ul className={styles.verList}>
                {older.map((v) => (
                  <li key={v.no} className={styles.verItem}>
                    <div className={styles.verHead}>
                      <b>第 {v.no} 版</b>
                      <span className={styles.count}>{fmtDate(v.createdAt)}</span>
                    </div>
                    <VersionView project={project} version={v} onChange={onChange} />
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </section>
      ) : null}

      <section className={styles.card}>
        <h2 className={styles.h2}>
          {project.name}
          <span className={`${styles.badge} ${styles[`badge_${status}`]}`}>{STATUS_TEXT[status]}</span>
          <span className={styles.count}>編號 {project.id}</span>
        </h2>
        <p className={styles.statusLine}>
          {status === "draft" ? "檔案傳完、需求寫好，按下面的「傳好了」。" : null}
          {status === "waiting" ? `${fmtDate(project.requestedAt)} 送出，等 Claude 開始做。記得到 Claude 對話貼下面那句話——網站不會自己通知。` : null}
          {status === "working" ? `Claude 在 ${fmtDate(project.startedAt)} 把檔案拿走了，正在這台電腦上剪，做好會出現在這一頁最上面。` : null}
          {status === "done" ? "做好了。要改就改需求、再按一次「要改版」。" : null}
        </p>

        {editing ? (
          <div>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>影片名稱</span>
              <input className={styles.input} value={name} maxLength={MAX_NAME} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>需求</span>
              <textarea className={`${styles.input} ${styles.area}`} value={brief} maxLength={MAX_BRIEF} onChange={(e) => setBrief(e.target.value)} />
            </label>
            <div className={styles.btnRow}>
              <button type="button" className={styles.primary} onClick={onSaveEdit}>
                存起來
              </button>
              <button
                type="button"
                className={styles.ghost}
                onClick={() => {
                  setEditing(false);
                  setName(project.name);
                  setBrief(project.brief);
                }}
              >
                取消
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className={styles.fieldLabel}>需求</div>
            <p className={styles.notes}>{project.brief || "（還沒寫。要帶入的文字、長度、電話、想要的感覺都寫在這裡）"}</p>
            <div className={styles.btnRow}>
              <button type="button" className={styles.ghost} onClick={() => setEditing(true)}>
                <Icon name="edit" size={15} /> 改名稱／需求
              </button>
            </div>
          </>
        )}
        {editMsg.ok ? <p className={styles.ok}>{editMsg.ok}</p> : null}
        {editMsg.error ? <p className={styles.err}>{editMsg.error}</p> : null}
      </section>

      <section className={styles.card}>
        <h2 className={styles.h2}>
          <Icon name="upload" size={18} /> 上傳檔案
          <span className={styles.count}>
            已傳 {project.files.length} 個・{formatBytes(use.sourceBytes)}
          </span>
        </h2>
        <p className={styles.hint}>
          檔案直接從這台裝置傳到雲端，單一檔案上限 {formatBytes(MAX_SOURCE_BYTES)}。大檔請用 Wi-Fi、傳的時候不要關這一頁。
          {project.clearedAt && project.files.length === 0 ? `（${fmtDate(project.clearedAt)} 清過一次素材）` : ""}
        </p>
        {FILE_KINDS.map((kind) => {
          const mine = project.files.filter((f) => f.kind === kind);
          const myJobs = jobs.filter((j) => j.kind === kind);
          return (
            <div key={kind} className={styles.kind}>
              <div className={styles.kindHead}>
                <b>{KIND_TEXT[kind]}</b>
                <span className={styles.count}>{mine.length > 0 ? `${mine.length} 個` : "還沒有"}</span>
              </div>
              <p className={styles.kindHint}>{KIND_HINT[kind]}</p>
              {mine.length > 0 ? (
                <ul className={styles.files}>
                  {mine.map((f) => (
                    <li key={f.id} className={styles.file}>
                      <a className={styles.fileName} href={f.url} target="_blank" rel="noreferrer">
                        {f.name}
                      </a>
                      <span className={styles.fileSize}>{formatBytes(f.size)}</span>
                      <button
                        type="button"
                        className={styles.fileDel}
                        disabled={busyFile === f.id || working}
                        onClick={() => onRemoveFile(f.id)}
                      >
                        {busyFile === f.id ? "刪除中…" : "刪除"}
                      </button>
                      {fileMsg[f.id] ? <span className={styles.fileErr}>{fileMsg[f.id]}</span> : null}
                    </li>
                  ))}
                </ul>
              ) : null}
              {myJobs.length > 0 ? (
                <ul className={styles.jobs}>
                  {myJobs.map((j) => (
                    <li key={j.key} className={`${styles.job} ${styles[`job_${j.state}`]}`}>
                      <span className={styles.jobName}>{j.name}</span>
                      <span className={styles.jobText}>
                        {j.text}
                        {j.state === "busy" && typeof j.percent === "number" ? ` ${j.percent}%` : ""}
                      </span>
                      {j.state === "busy" ? (
                        <span className={styles.bar}>
                          <span className={styles.barFill} style={{ width: `${j.percent ?? 0}%` }} />
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}
              <label className={`${styles.pick} ${working ? styles.off : ""}`}>
                <Icon name="add" size={16} /> {working ? "上傳中，等一下…" : `選${KIND_TEXT[kind]}`}
                <input
                  type="file"
                  hidden
                  multiple
                  accept={KIND_ACCEPT[kind]}
                  disabled={working}
                  onChange={(e) => {
                    const picked = e.target.files;
                    void onPick(kind, picked).finally(() => {
                      e.target.value = "";
                    });
                  }}
                />
              </label>
            </div>
          );
        })}

        <div className={styles.clearBox}>
          <button type="button" className={styles.ghost} disabled={Boolean(clrBlock) || busyClear || working} onClick={onClear}>
            <Icon name="cleanup" size={15} /> {busyClear ? "清理中…" : `清掉素材（空出 ${formatBytes(use.sourceBytes)}）`}
          </button>
          {clrBlock ? <p className={styles.hint}>現在不能清：{clrBlock}</p> : <p className={styles.hint}>成品會留著，只拿掉上面這些上傳的原始檔。</p>}
          {clearMsg.ok ? <p className={styles.ok}>{clearMsg.ok}</p> : null}
          {clearMsg.error ? <p className={styles.err}>{clearMsg.error}</p> : null}
        </div>
      </section>

      <section className={styles.card}>
        <h2 className={styles.h2}>
          <Icon name="send" size={18} /> 交給 Claude 做
        </h2>
        <p className={styles.hint}>
          影片是 Claude 在這台電腦上剪的，<b>網站不會自己開始</b>：按「傳好了」之後，到 Claude 對話貼這句話。
        </p>
        <p className={styles.sentence}>{sentence}</p>
        <div className={styles.btnRow}>
          {status === "waiting" || status === "working" ? (
            <>
              <button
                type="button"
                className={styles.primary}
                onClick={async () => setHandMsg((await copyText(sentence)) ? { ok: "複製好了，貼到 Claude 對話。" } : { error: "複製不了，請長按上面那句話自己複製。" })}
              >
                <Icon name="copy" size={16} /> 複製這句話
              </button>
              <button type="button" className={styles.ghost} disabled={busyHand} onClick={onRefresh}>
                <Icon name="refresh" size={15} /> 看做好了沒
              </button>
              {status === "waiting" ? (
                <button type="button" className={styles.ghost} disabled={busyHand} onClick={() => onHandoff(false)}>
                  還沒好，先收回
                </button>
              ) : null}
            </>
          ) : (
            <button type="button" className={styles.primary} disabled={Boolean(reqBlock) || busyHand || working} onClick={() => onHandoff(true)}>
              {busyHand ? "送出中…" : status === "done" ? "要改版（需求改好了）" : "傳好了，請 Claude 製作"}
            </button>
          )}
        </div>
        {reqBlock && (status === "draft" || status === "done") ? <p className={styles.hint}>現在還不能按：{reqBlock}</p> : null}
        {handMsg.ok ? <p className={styles.ok}>{handMsg.ok}</p> : null}
        {handMsg.error ? <p className={styles.err}>{handMsg.error}</p> : null}
      </section>

      <section className={styles.card}>
        <button type="button" className={styles.danger} disabled={working} onClick={onDeleteProject}>
          刪掉這個專案（含檔案與成品）
        </button>
        {delMsg ? <p className={styles.err}>{delMsg}</p> : null}
      </section>
    </>
  );
}

// ---------------------------------------------------------------------------

function VersionView({
  project,
  version,
  big,
  onChange,
}: {
  project: MakerProject;
  version: MakerVersion;
  big?: boolean;
  onChange: (p: MakerProject) => void;
}) {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  // Blob 網址加 ?download=1 就會當附件下載（跨網域的 <a download> 沒有用）
  const dl = (url: string) => `${url}${url.includes("?") ? "&" : "?"}download=1`;

  async function onDelete() {
    if (!window.confirm(`刪掉第 ${version.no} 版的影片與封面？救不回來，要留的話先下載。`)) return;
    setBusy(true);
    setMsg("");
    const r = await removeMakerVersionAction(project.id, version.no);
    setBusy(false);
    if (!r.ok || !r.project) return setMsg(`沒刪掉：${r.error ?? "原因不明"}`);
    onChange(r.project);
  }

  return (
    <div className={styles.version}>
      {version.note ? <p className={styles.verNote}>{version.note}</p> : null}
      {big ? (
        <div className={styles.media}>
          <video className={styles.player} src={version.videoUrl} poster={version.coverUrl || undefined} controls playsInline preload="metadata" />
          {version.coverUrl ? (
            <a className={styles.coverBox} href={version.coverUrl} target="_blank" rel="noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className={styles.cover} src={version.coverUrl} alt={`第 ${version.no} 版封面`} />
              <span className={styles.coverTag}>封面</span>
            </a>
          ) : null}
        </div>
      ) : null}
      <div className={styles.btnRow}>
        <a className={big ? styles.primary : styles.ghost} href={dl(version.videoUrl)} download={outputFileName(project, version, "video", version.videoUrl)}>
          <Icon name="download" size={16} /> 下載影片（{formatBytes(version.videoSize)}）
        </a>
        {version.coverUrl ? (
          <a className={styles.ghost} href={dl(version.coverUrl)} download={outputFileName(project, version, "cover", version.coverUrl)}>
            <Icon name="image" size={15} /> 下載封面
          </a>
        ) : null}
        {!big ? (
          <a className={styles.ghost} href={version.videoUrl} target="_blank" rel="noreferrer">
            <Icon name="play" size={15} /> 看影片
          </a>
        ) : null}
        <a className={styles.ghost} href={publishHref(project.id, version.no)}>
          <Icon name="rocket" size={15} /> 帶去影片上架
        </a>
        <button type="button" className={styles.fileDel} disabled={busy} onClick={onDelete}>
          {busy ? "刪除中…" : "刪掉這一版"}
        </button>
      </div>
      {msg ? <p className={styles.err}>{msg}</p> : null}
    </div>
  );
}
