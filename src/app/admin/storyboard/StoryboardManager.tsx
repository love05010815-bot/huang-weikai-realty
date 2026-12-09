"use client";

/**
 * /admin/storyboard 的操作畫面（手機優先——他是在現場拿手機傳照片、看介紹詞）。
 *
 * - 每支影片的進度／結果／失敗原因印在那一支自己的列上，不用整頁一行訊息。
 * - 介紹詞好了就排在最上面（第一眼要看到的是介紹詞，不是上傳區）；每一句旁邊都有自己的「複製」。
 * - 客戶端只能 import 沒有 Prisma 的東西：規則從 `lib/shoot-plan.ts`，動作走 server action。
 */
import { useRef, useState } from "react";
import { Icon } from "@/app/admin/_ui/icons";
import {
  addShootClipAction,
  createShootProjectAction,
  reloadShootProjectAction,
  removeShootClipAction,
  removeShootProjectAction,
  setShootClipLabelAction,
  setShootRequestedAction,
  updateShootProjectAction,
} from "@/lib/actions/shoot";
import { uploadPhotos } from "@/lib/photo-upload-client";
import {
  MAX_FRAMES_PER_PROJECT,
  SPACE_LABELS,
  STATUS_TEXT,
  handoffSentence,
  LINE_MAX,
  LINE_MIN,
  projectStatus,
  resultText,
  sceneText,
  spokenLength,
  versionLabel,
  CASUAL_VERSIONS,
  exportFileName,
  exportText,
  type ClipView,
  type ProjectView,
} from "@/lib/shoot-plan";
import { grabFrames, isVideoFile } from "./frameGrab";
import styles from "./storyboard.module.css";

type Job = { key: string; name: string; state: "wait" | "busy" | "ok" | "error"; text: string };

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

export default function StoryboardManager({ initial, initialId }: { initial: ProjectView[]; initialId: string }) {
  const [projects, setProjects] = useState<ProjectView[]>(initial);
  const [currentId, setCurrentId] = useState<string>(
    initial.some((p) => p.id === initialId) ? initialId : (initial[0]?.id ?? ""),
  );
  const [creating, setCreating] = useState(initial.length === 0);
  const [newName, setNewName] = useState("");
  const [newNotes, setNewNotes] = useState("");
  const [createMsg, setCreateMsg] = useState("");
  const [busyCreate, setBusyCreate] = useState(false);

  const current = projects.find((p) => p.id === currentId) ?? null;

  const put = (p: ProjectView) =>
    setProjects((prev) => (prev.some((x) => x.id === p.id) ? prev.map((x) => (x.id === p.id ? p : x)) : [p, ...prev]));

  async function onCreate() {
    if (!newName.trim()) {
      setCreateMsg("先幫這間房子取個名字（例如：梧棲 ○○社區 三房）");
      return;
    }
    setBusyCreate(true);
    setCreateMsg("");
    const r = await createShootProjectAction(newName, newNotes);
    setBusyCreate(false);
    if (!r.ok || !r.project) {
      setCreateMsg(`沒有建成功：${r.error ?? "原因不明"}`);
      return;
    }
    put(r.project);
    setCurrentId(r.project.id);
    setCreating(false);
    setNewName("");
    setNewNotes("");
  }

  return (
    <div className={styles.wrap}>
      <section className={styles.card}>
        <h2 className={styles.h2}>
          要拍的房子 <span className={styles.count}>共 {projects.length} 間</span>
        </h2>
        {projects.length > 0 ? (
          <ul className={styles.projList}>
            {projects.map((p) => {
              const st = projectStatus(p);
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
                    <span className={styles.projName}>{p.name}</span>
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
              <span className={styles.fieldLabel}>房子名稱</span>
              <input
                className={styles.input}
                value={newName}
                maxLength={80}
                placeholder="例如：梧棲 ○○社區 三房"
                onChange={(e) => setNewName(e.target.value)}
              />
            </label>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>這間的重點（坪數、格局、屋齡、你想強調的地方、適合誰住）</span>
              <textarea
                className={`${styles.input} ${styles.area}`}
                value={newNotes}
                maxLength={4000}
                placeholder={"例如：\n三房兩廳 32 坪、屋齡 5 年、邊間採光好\n想強調：客廳大面窗、走路 3 分鐘到國小\n適合：小家庭"}
                onChange={(e) => setNewNotes(e.target.value)}
              />
            </label>
            <div className={styles.btnRow}>
              <button type="button" className={styles.primary} disabled={busyCreate} onClick={onCreate}>
                {busyCreate ? "建立中…" : "建立，開始傳照片"}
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
            ＋ 新的房子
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
  project: ProjectView;
  onChange: (p: ProjectView) => void;
  onRemoved: () => void;
}) {
  const status = projectStatus(project);
  const frameCount = project.clips.reduce((n, c) => n + c.frames.length, 0);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [working, setWorking] = useState(false);
  const [handMsg, setHandMsg] = useState<{ ok?: string; error?: string }>({});
  const [busyHand, setBusyHand] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(project.name);
  const [notes, setNotes] = useState(project.notes);
  const [editMsg, setEditMsg] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);
  // 上傳是一支一支排隊跑的；每支傳完伺服器回最新的案子，用 ref 拿最新值免得被舊的蓋掉
  const latest = useRef(project);
  latest.current = project;

  const setJob = (key: string, patch: Partial<Job>) =>
    setJobs((prev) => prev.map((j) => (j.key === key ? { ...j, ...patch } : j)));

  async function onPick(list: FileList | null) {
    const files = list ? Array.from(list) : [];
    if (fileRef.current) fileRef.current.value = "";
    if (files.length === 0) return;
    const stamp = Date.now();
    const queue: (Job & { file: File })[] = files.map((file, i) => ({
      key: `${stamp}-${i}`,
      name: file.name || "未命名",
      state: "wait",
      text: "排隊中",
      file,
    }));
    setJobs((prev) => [...prev.filter((j) => j.state === "error"), ...queue.map(({ file: _f, ...j }) => j)]);
    setWorking(true);
    for (const job of queue) {
      try {
        let dur = 0;
        let shots: { t: number; file: File }[];
        if (isVideoFile(job.file)) {
          setJob(job.key, { state: "busy", text: "讀影片、截畫面中…" });
          const g = await grabFrames(job.file, (d, t) => setJob(job.key, { text: `截畫面 ${d}／${t}` }));
          dur = g.dur;
          shots = g.frames;
        } else {
          shots = [{ t: 0, file: job.file }];
        }
        setJob(job.key, { state: "busy", text: `上傳 0／${shots.length}` });
        const out = await uploadPhotos(
          shots.map((s) => s.file),
          (d, t) => setJob(job.key, { text: `上傳 ${d}／${t}` }),
        );
        if (out.urls.length === 0) {
          setJob(job.key, { state: "error", text: `沒有傳上去：${out.failed[0]?.error ?? "原因不明"}` });
          continue;
        }
        // 有幾張失敗時 urls 會比 shots 短，對不回秒數 → 只在全部成功時帶秒數，否則秒數填 0（圖還是有用）
        const allOk = out.urls.length === shots.length;
        const r = await addShootClipAction(latest.current.id, {
          name: job.name,
          dur,
          label: "",
          frames: out.urls.map((url, i) => ({ url, t: allOk ? shots[i].t : 0 })),
        });
        if (!r.ok || !r.project) {
          setJob(job.key, { state: "error", text: `畫面傳上去了但沒記成功：${r.error ?? "原因不明"}` });
          continue;
        }
        onChange(r.project);
        setJob(job.key, {
          state: "ok",
          text:
            out.failed.length > 0
              ? `存了 ${out.urls.length} 張（另外 ${out.failed.length} 張沒傳上去）`
              : `存了 ${out.urls.length} 張畫面`,
        });
      } catch (e) {
        setJob(job.key, { state: "error", text: e instanceof Error ? e.message : String(e) });
      }
    }
    setWorking(false);
  }

  async function onHand(on: boolean) {
    setBusyHand(true);
    setHandMsg({});
    const r = await setShootRequestedAction(project.id, on);
    setBusyHand(false);
    if (!r.ok || !r.project) {
      setHandMsg({ error: r.error ?? "沒有成功" });
      return;
    }
    onChange(r.project);
  }

  async function onCopyHand() {
    const ok = await copyText(handoffSentence(project));
    setHandMsg(ok ? { ok: "已複製，到 Claude 對話貼上送出就好" } : { error: "複製不了，請長按上面那句自己複製" });
  }

  async function onReload() {
    setBusyHand(true);
    setHandMsg({});
    const r = await reloadShootProjectAction(project.id);
    setBusyHand(false);
    if (!r.ok || !r.project) {
      setHandMsg({ error: r.error ?? "讀不到" });
      return;
    }
    onChange(r.project);
    if (!r.project.result) setHandMsg({ ok: "介紹詞還沒寫回來" });
  }

  async function onSaveEdit() {
    setEditMsg("");
    const r = await updateShootProjectAction(project.id, name, notes);
    if (!r.ok || !r.project) {
      setEditMsg(`沒有存成功：${r.error ?? "原因不明"}`);
      return;
    }
    onChange(r.project);
    setEditing(false);
  }

  async function onRemove() {
    if (!window.confirm(`把「${project.name}」整個刪掉？照片和介紹詞都會一起刪，不能復原。`)) return;
    const r = await removeShootProjectAction(project.id);
    if (!r.ok) {
      setEditMsg(`沒有刪成功：${r.error ?? "原因不明"}`);
      return;
    }
    onRemoved();
  }

  const full = frameCount >= MAX_FRAMES_PER_PROJECT;

  const resultCard = project.result ? (
    <ResultCard project={project} />
  ) : null;

  return (
    <>
      {resultCard}

      <section className={styles.card}>
        <h2 className={styles.h2}>
          <Icon name="home" size={16} /> {project.name}
          <span className={styles.count}>編號 {project.id}・{fmtDate(project.createdAt)} 建立</span>
        </h2>
        {editing ? (
          <>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>房子名稱</span>
              <input className={styles.input} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>這間的重點</span>
              <textarea className={`${styles.input} ${styles.area}`} value={notes} maxLength={4000} onChange={(e) => setNotes(e.target.value)} />
            </label>
            <div className={styles.btnRow}>
              <button type="button" className={styles.primary} onClick={onSaveEdit}>存起來</button>
              <button type="button" className={styles.ghost} onClick={() => setEditing(false)}>取消</button>
            </div>
          </>
        ) : (
          <>
            {project.notes ? <p className={styles.notes}>{project.notes}</p> : <p className={styles.hint}>還沒寫這間的重點。寫了介紹詞會比較貼這間房子（坪數、格局、你想強調的地方）。</p>}
            <div className={styles.btnRow}>
              <button type="button" className={styles.ghost} onClick={() => setEditing(true)}>改名稱／重點</button>
              <button type="button" className={styles.danger} onClick={onRemove}>刪掉這間</button>
            </div>
          </>
        )}
        {editMsg ? <p className={styles.err}>{editMsg}</p> : null}
      </section>

      <section className={styles.card}>
        <h2 className={styles.h2}>
          ① 傳全室照片／影片 <span className={styles.count}>已有 {project.clips.length} 段、{frameCount} 張畫面</span>
        </h2>
        <label className={`${styles.primary} ${working || full ? styles.off : ""}`}>
          <Icon name="upload" size={18} /> {working ? "處理中，先別關這一頁…" : "選照片／影片（可以一次選很多）"}
          <input
            ref={fileRef}
            type="file"
            accept="video/*,image/*"
            multiple
            hidden
            disabled={working || full}
            onChange={(e) => onPick(e.target.files)}
          />
        </label>
        <p className={styles.hint}>
          每個空間一張照片或一小段影片就好，全室一次傳上來。影片會自動截幾張畫面（影片本身不上傳），傳完在下面點一下是哪個空間。
          {full ? <b>　這間已經到 {MAX_FRAMES_PER_PROJECT} 張上限了，要再傳請先刪掉幾段。</b> : null}
        </p>
        {jobs.length > 0 ? (
          <ul className={styles.jobs}>
            {jobs.map((j) => (
              <li key={j.key} className={`${styles.job} ${styles[`job_${j.state}`]}`}>
                <span className={styles.jobName}>{j.name}</span>
                <span className={styles.jobText}>{j.text}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {project.clips.length > 0 ? (
          <ul className={styles.clips}>
            {project.clips.map((c) => (
              <ClipRow key={c.no} projectId={project.id} clip={c} onChange={onChange} />
            ))}
          </ul>
        ) : null}
      </section>

      <section className={styles.card}>
        <h2 className={styles.h2}>② 請 Claude 寫介紹詞</h2>
        {frameCount === 0 ? (
          <p className={styles.hint}>先傳照片，這裡才能按。</p>
        ) : status === "draft" ? (
          <>
            <button type="button" className={styles.primary} disabled={busyHand || working} onClick={() => onHand(true)}>
              全室都傳好了
            </button>
            <p className={styles.hint}>按下去之後，到 Claude 對話說一聲，每個場景的五種介紹詞寫好會出現在這一頁最上面。</p>
          </>
        ) : (
          <>
            <p className={styles.hint}>
              {status === "done"
                ? `介紹詞在 ${fmtDate(project.resultAt)} 寫好了（在這一頁最上面）。想重寫，把下面這句貼到 Claude 對話，再說你想怎麼改：`
                : "到 Claude 對話貼上這句話，介紹詞寫好會出現在這一頁最上面："}
            </p>
            <p className={styles.sentence}>{handoffSentence(project)}</p>
            <div className={styles.btnRow}>
              <button type="button" className={styles.primary} onClick={onCopyHand}>
                <Icon name="copy" size={16} /> 複製這句話
              </button>
              <button type="button" className={styles.ghost} disabled={busyHand} onClick={onReload}>
                看介紹詞好了沒
              </button>
              {status === "waiting" ? (
                <button type="button" className={styles.ghost} disabled={busyHand} onClick={() => onHand(false)}>
                  還要再補照片
                </button>
              ) : null}
            </div>
          </>
        )}
        {handMsg.ok ? <p className={styles.ok}>{handMsg.ok}</p> : null}
        {handMsg.error ? <p className={styles.err}>{handMsg.error}</p> : null}
      </section>
    </>
  );
}

// ---------------------------------------------------------------------------

function ClipRow({ projectId, clip, onChange }: { projectId: string; clip: ClipView; onChange: (p: ProjectView) => void }) {
  const [label, setLabel] = useState(clip.label);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [busy, setBusy] = useState(false);

  async function save(next: string) {
    setLabel(next);
    setMsg({});
    const r = await setShootClipLabelAction(projectId, clip.no, next);
    setMsg(r.ok ? { ok: next ? `已標「${next}」` : "已清掉" } : { error: `沒有存成功：${r.error ?? "原因不明"}` });
  }

  async function remove() {
    if (!window.confirm(`刪掉第 ${clip.no} 段（${clip.frames.length} 張畫面）？`)) return;
    setBusy(true);
    const r = await removeShootClipAction(projectId, clip.no);
    setBusy(false);
    if (!r.ok || !r.project) {
      setMsg({ error: `沒有刪成功：${r.error ?? "原因不明"}` });
      return;
    }
    onChange(r.project);
  }

  return (
    <li className={styles.clip}>
      <div className={styles.clipHead}>
        <b>第 {clip.no} 段</b>
        <span className={styles.clipMeta}>
          {clip.dur > 0 ? `影片 ${clip.dur} 秒` : "照片"}・{clip.frames.length} 張
        </span>
        <button type="button" className={styles.clipDel} disabled={busy} onClick={remove}>
          刪掉
        </button>
      </div>
      <div className={styles.strip}>
        {clip.frames.map((f) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={f.id} src={f.url} alt={`第 ${clip.no} 段 ${f.t} 秒`} loading="lazy" />
        ))}
      </div>
      <div className={styles.labels}>
        {SPACE_LABELS.map((s) => (
          <button
            key={s}
            type="button"
            className={`${styles.chip} ${label === s ? styles.chipOn : ""}`}
            onClick={() => save(label === s ? "" : s)}
          >
            {s}
          </button>
        ))}
        <input
          className={`${styles.input} ${styles.labelInput}`}
          value={(SPACE_LABELS as readonly string[]).includes(label) ? "" : label}
          maxLength={40}
          placeholder="其他（自己打）"
          onChange={(e) => setLabel(e.target.value)}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v && v !== clip.label) void save(v);
          }}
        />
      </div>
      {msg.ok ? <p className={styles.ok}>{msg.ok}</p> : null}
      {msg.error ? <p className={styles.err}>{msg.error}</p> : null}
    </li>
  );
}

// ---------------------------------------------------------------------------

function ResultCard({ project }: { project: ProjectView }) {
  const result = project.result;
  // 訊息印在被按的那一句／那個場景上（key：「s場景」或「s場景:版本」或「all」）
  const [copied, setCopied] = useState<{ key: string; ok: boolean } | null>(null);
  const [fileMsg, setFileMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!result) return null;

  // 文字檔：開頭加 BOM，Windows 記事本與 LINE 電腦版打開才不會變亂碼
  const makeFile = () =>
    new File(["﻿" + exportText({ name: project.name, result })], exportFileName(project.name), { type: "text/plain" });

  function onDownload(desktop = false) {
    const file = makeFile();
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setFileMsg({
      ok: true,
      text: desktop
        ? `已下載「${file.name}」（在電腦的「下載」資料夾）。打開 LINE 電腦版，把這個檔案拖進聊天室就傳出去了。`
        : `已下載「${file.name}」，到 LINE 聊天室按「＋」→ 檔案，選它傳出去。`,
    });
  }

  /** 手機：跳出系統的分享選單，選 LINE 就把文字檔傳過去；這支瀏覽器不支援分享檔案就改成下載。 */
  async function onShare() {
    const file = makeFile();
    const data = { files: [file], title: file.name };
    // 只在手機開分享選單。電腦版 Chrome／Edge 也「支援」分享檔案，但開的是 Windows 的分享視窗，
    // 他那台會顯示「無法為您顯示所有可分享的方式」、裡面也沒有 LINE（12/09 他截圖回報）→ 電腦一律直接下載。
    const onPhone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
    if (!onPhone) {
      onDownload(true);
      return;
    }
    if (typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare(data)) {
      try {
        await navigator.share(data);
        setFileMsg({ ok: true, text: "分享選單開過了；在裡面選 LINE、再選要傳給誰。" });
      } catch (e) {
        // 他自己按取消不算錯
        if (e instanceof DOMException && e.name === "AbortError") setFileMsg(null);
        else setFileMsg({ ok: false, text: "分享選單開不起來，改按旁邊的「下載文字檔」再從 LINE 傳。" });
      }
      return;
    }
    onDownload();
  }

  async function copy(key: string, text: string) {
    setCopied({ key, ok: await copyText(text) });
  }
  const said = (key: string) =>
    copied?.key === key ? (
      <span className={copied.ok ? styles.copied : styles.copyFail}>{copied.ok ? "已複製" : "複製不了，請長按文字"}</span>
    ) : null;

  const clipByNo = new Map(project.clips.map((c) => [c.no, c]));

  return (
    <section className={`${styles.card} ${styles.resultCard}`}>
      <h2 className={styles.h2}>
        <Icon name="video" size={16} /> 場景介紹詞
        <span className={styles.count}>
          {fmtDate(project.resultAt)} 寫好・{result.scenes.length} 個場景、每個 {CASUAL_VERSIONS} 句口語＋{(result.scenes[0]?.lines.length ?? 0) - CASUAL_VERSIONS} 句專業
        </span>
      </h2>
      {result.note ? <p className={styles.hint}>{result.note}</p> : null}
      <div className={styles.btnRow}>
        <button type="button" className={styles.primary} onClick={onShare}>
          <Icon name="upload" size={16} /> 傳到 LINE（文字檔）
        </button>
        <button type="button" className={styles.ghost} onClick={() => onDownload()}>
          下載文字檔
        </button>
        <button type="button" className={styles.ghost} onClick={() => copy("all", resultText(result))}>
          <Icon name="copy" size={14} /> 複製全部
        </button>
        {said("all")}
      </div>
      {fileMsg ? <p className={fileMsg.ok ? styles.ok : styles.err}>{fileMsg.text}</p> : null}
      <ol className={styles.scenes}>
        {result.scenes.map((sc, si) => {
          // 這個場景對應的畫面：每段拿中間那一張
          const thumbs = sc.clips
            .map((no) => clipByNo.get(no))
            .filter((c): c is ClipView => Boolean(c && c.frames.length > 0))
            .map((c) => ({ no: c.no, url: c.frames[Math.floor(c.frames.length / 2)].url }));
          return (
            <li key={si} className={styles.scene}>
              <div className={styles.sceneHead}>
                <span className={styles.sceneNo}>{si + 1}</span>
                <span className={styles.sceneName}>{sc.space}</span>
                {said(`s${si}`)}
                <button type="button" className={styles.copyBtn} onClick={() => copy(`s${si}`, sceneText(sc))}>
                  複製五版
                </button>
              </div>
              {thumbs.length > 0 ? (
                <div className={styles.strip}>
                  {thumbs.map((t) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={t.no} src={t.url} alt={`${sc.space}（第 ${t.no} 段）`} loading="lazy" />
                  ))}
                </div>
              ) : null}
              <ul className={styles.lines}>
                {sc.lines.map((line, li) => {
                  const n = spokenLength(line);
                  return (
                    <li key={li} className={styles.line}>
                      <p className={styles.lineText}>{line}</p>
                      <div className={styles.lineFoot}>
                        <span className={styles.lineMeta}>
                          <b className={li < CASUAL_VERSIONS ? styles.toneCasual : styles.tonePro}>{versionLabel(li)}</b>・{n} 字{n < LINE_MIN || n > LINE_MAX ? `（超出 ${LINE_MIN}–${LINE_MAX}）` : ""}
                        </span>
                        {said(`s${si}:${li}`)}
                        <button type="button" className={styles.copyBtn} onClick={() => copy(`s${si}:${li}`, line)}>
                          <Icon name="copy" size={14} /> 複製
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
