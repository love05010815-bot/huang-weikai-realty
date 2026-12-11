"use client";
/**
 * 影片上架表單 —— 選一支影片、打一次標題說明，發到勾好的平台。
 *
 * YouTube（瀏覽器直接傳給 YouTube）＋官網影音（用 YouTube 連結建一筆）
 * ＋ Facebook 粉專／Instagram Reels（先暫存到 Blob、平台自己來抓、發完就刪）
 * ＋ TikTok（瀏覽器直接傳，進他 App 的草稿匣）。
 * 權限還沒到位的那一列灰著、寫明還差什麼、附重新綁定的連結 —— 不要整列消失
 * （記憶 learning_silent_failure_pattern：條件顯示寧可灰掉）。
 *
 * 每一家各跑各的：一家失敗不擋其他家。
 * 每個平台的結果印在**那一列**，不是整頁一行訊息。
 *
 * 顏色一律 CIS／var(--adm-*)，不寫死色碼（記憶 feedback_admin_theme_tokens）。
 */
import { useEffect, useRef, useState } from "react";
import { upload } from "@vercel/blob/client";
import { CIS } from "@/app/admin/_components/cis";
import { CATEGORY_META, VIDEO_CATEGORIES, type VideoCategory } from "@/lib/videos";
import {
  advanceInstagramPublishAction,
  beginFacebookPublishAction,
  beginInstagramPublishAction,
  beginTiktokUploadAction,
  beginYoutubeUploadAction,
  checkFacebookPublishAction,
  checkTiktokUploadAction,
  cleanupPublishTempAction,
  finishYoutubePublishAction,
  relayTiktokChunkAction,
} from "@/lib/actions/video-publish";
import {
  PUBLISH_TEMP_PREFIX,
  facebookAsReel,
  instagramBlocker,
  tiktokFailReason,
  type PublishTarget,
  type PublishTargets,
  type VideoMeta,
} from "@/lib/video-publish-plan";
import styles from "@/app/admin/listings/listings-admin.module.css";

const inputStyle = { background: CIS.bg, borderColor: CIS.cardBorder, color: CIS.text };

type Step =
  | { kind: "idle" }
  | { kind: "working"; text: string; percent: number | null }
  | { kind: "ok"; text: string; href?: string }
  | { kind: "warn"; text: string; href?: string }
  | { kind: "error"; text: string };

const IDLE: Step = { kind: "idle" };

const PRIVACY_LABEL: Record<string, string> = { public: "公開", unlisted: "不公開（有連結才看得到）", private: "私人" };

/** 暫存到 Blob 的上限（跟影音後台自傳影片同一道門，伺服器那邊也擋） */
const TEMP_MAX_BYTES = 200 * 1024 * 1024;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** 把檔案 PUT 到 YouTube 給的上傳網址，邊傳邊回報進度。成功回 YouTube 的影片編號 */
function putToYoutube(url: string, file: File, onProgress: (percent: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", file.type);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.floor((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const id = (JSON.parse(xhr.responseText) as { id?: string }).id;
          if (id) return resolve(id);
        } catch {
          /* 落到下面 */
        }
        return reject(new Error("YouTube 收下了檔案，但沒回影片編號。到 YouTube 工作室看一下有沒有這支。"));
      }
      let msg = `YouTube 回 ${xhr.status}`;
      try {
        const j = JSON.parse(xhr.responseText) as { error?: { message?: string } };
        if (j.error?.message) msg = j.error.message;
      } catch {
        /* 不是 JSON 就用預設訊息 */
      }
      reject(new Error(msg));
    };
    xhr.onerror = () => reject(new Error("傳到一半斷線了（網路不穩，或瀏覽器擋了跨網域上傳）。重按一次會從頭傳。"));
    xhr.send(file);
  });
}

/** 讀影片的長寬與秒數（決定 FB 發成 Reels 還是一般影片）。讀不到回 null，不擋上架 */
function readVideoMeta(file: File): Promise<VideoMeta | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    let settled = false;
    const done = (meta: VideoMeta | null) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      resolve(meta);
    };
    v.preload = "metadata";
    v.onloadedmetadata = () =>
      done(
        v.videoWidth && Number.isFinite(v.duration)
          ? { width: v.videoWidth, height: v.videoHeight, seconds: v.duration }
          : null,
      );
    v.onerror = () => done(null);
    setTimeout(() => done(null), 8000);
    v.src = url;
  });
}

/**
 * 把其中一塊直接 PUT 給 TikTok。
 * 回 "blocked" 表示瀏覽器連不上（多半是跨網域被擋），由呼叫的人改走「官網代傳」。
 */
function putChunkToTiktok(
  url: string,
  file: File,
  range: { start: number; end: number },
  onProgress: (loaded: number) => void,
): Promise<"ok" | "blocked"> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", file.type || "video/mp4");
    xhr.setRequestHeader("Content-Range", `bytes ${range.start}-${range.end}/${file.size}`);
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () =>
      xhr.status === 201 || xhr.status === 206
        ? resolve("ok")
        : reject(new Error(`TikTok 不收這一塊（${xhr.status}）。重按一次會重新開一個上傳。`));
    xhr.onerror = () => resolve("blocked");
    xhr.send(file.slice(range.start, range.end + 1));
  });
}

type MetaResult = { ok: boolean; fetched: boolean };

export default function PublishForm({
  youtubeChannel,
  targets,
  preset,
}: {
  youtubeChannel: string | null;
  targets: PublishTargets;
  /** 從「短影音製作」帶過來的成品（/admin/videos/publish?vm=<編號>&v=<版號>）：開頁面就自己把檔案抓進來 */
  preset?: { url: string; fileName: string; title: string } | null;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [meta, setMeta] = useState<VideoMeta | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<VideoCategory>("knowledge");
  const [privacy, setPrivacy] = useState("public");
  const [toYoutube, setToYoutube] = useState(Boolean(youtubeChannel));
  const [toSite, setToSite] = useState(true);
  // 三家預設不勾：發出去就是公開貼文，要他自己點頭
  const [toFb, setToFb] = useState(false);
  const [toIg, setToIg] = useState(false);
  const [toTt, setToTt] = useState(false);
  const [busy, setBusy] = useState(false);
  const [yt, setYt] = useState<Step>(IDLE);
  const [site, setSite] = useState<Step>(IDLE);
  const [fb, setFb] = useState<Step>(IDLE);
  const [ig, setIg] = useState<Step>(IDLE);
  const [tt, setTt] = useState<Step>(IDLE);

  // 開頁面時順手清掉放超過兩小時的暫存影片（上次傳到一半關掉分頁、或平台當時還沒抓完的那種）
  useEffect(() => {
    void cleanupPublishTempAction(null).catch(() => null);
  }, []);

  // 從「短影音製作」帶成品過來：把 Blob 上那支影片抓進瀏覽器、當成他自己選的檔，後面的流程完全一樣
  const [presetNote, setPresetNote] = useState<{ kind: "working" | "ok" | "error"; text: string } | null>(null);
  const presetUrl = preset?.url ?? "";
  const presetName = preset?.fileName ?? "";
  const presetTitle = preset?.title ?? "";
  useEffect(() => {
    if (!presetUrl) return;
    let dead = false;
    setPresetNote({ kind: "working", text: "正在把「短影音製作」做好的影片帶過來…" });
    setTitle((t) => t || presetTitle);
    fetch(presetUrl)
      .then((r) => {
        if (!r.ok) throw new Error(`讀不到那支影片（${r.status}）`);
        return r.blob();
      })
      .then((b) => {
        if (dead) return;
        const f = new File([b], presetName || "video.mp4", { type: b.type || "video/mp4" });
        setFile(f);
        setMeta(null);
        void readVideoMeta(f).then((m) => !dead && setMeta(m));
        setPresetNote({ kind: "ok", text: "已經帶入「短影音製作」做好的影片，不用再選檔。要換別支，直接在上面重選。" });
      })
      .catch((e) => {
        if (!dead) setPresetNote({ kind: "error", text: `沒帶成功：${errText(e)}。回「短影音製作」下載影片，再從上面選檔。` });
      });
    return () => {
      dead = true;
    };
  }, [presetUrl, presetName, presetTitle]);

  const useYt = toYoutube && Boolean(youtubeChannel);
  const useFb = toFb && targets.facebook.ready;
  const useIg = toIg && targets.instagram.ready;
  const useTt = toTt && targets.tiktok.ready;
  const igBlock = file ? instagramBlocker(meta, file.size) : null;
  const tooBigForTemp = Boolean(file && (useFb || useIg) && file.size > TEMP_MAX_BYTES);
  const anyTarget = useYt || useFb || useIg || useTt;
  const canSend = Boolean(file && title.trim() && anyTarget && !busy && !(useIg && igBlock) && !tooBigForTemp);

  const resetSteps = () => {
    for (const set of [setYt, setSite, setFb, setIg, setTt]) set(IDLE);
  };

  /** 暫存檔：FB／IG 要、或 TikTok 直傳被擋時才傳；同一次上架只傳一次 */
  const tempUrl = useRef<Promise<string> | null>(null);
  function ensureTemp(f: File, onProgress: (percent: number) => void): Promise<string> {
    if (!tempUrl.current) {
      tempUrl.current = upload(`${PUBLISH_TEMP_PREFIX}${f.name}`, f, {
        access: "public",
        handleUploadUrl: "/api/admin/videos/upload",
        clientPayload: "video",
        onUploadProgress: ({ percentage }) => onProgress(Math.round(percentage)),
      }).then((b) => b.url);
    }
    return tempUrl.current;
  }

  /** 回 true＝YouTube（與官網那筆）都照預期完成 */
  async function runYoutube(f: File): Promise<boolean> {
    setYt({ kind: "working", text: "向 YouTube 開上傳…", percent: null });
    const begun = await beginYoutubeUploadAction({
      title,
      description,
      privacy,
      size: f.size,
      mime: f.type || "video/mp4",
    });
    if (!begun.ok) {
      setYt({ kind: "error", text: begun.error });
      return false;
    }
    setYt({ kind: "working", text: "上傳中", percent: 0 });
    const videoId = await putToYoutube(begun.uploadUrl, f, (percent) => setYt({ kind: "working", text: "上傳中", percent }));

    setYt({ kind: "working", text: "傳完了，跟 YouTube 確認中…", percent: null });
    if (toSite) setSite({ kind: "working", text: "等 YouTube 確認…", percent: null });
    const done = await finishYoutubePublishAction({
      videoId,
      title,
      // 官網的一句話說明只放第一行，整段說明太長
      summary: description.split("\n")[0] ?? "",
      category,
      addToSite: toSite,
    });
    if (!done.ok) {
      setYt({
        kind: "warn",
        text: `檔案已傳上 YouTube，但確認時出錯：${done.error}`,
        href: `https://www.youtube.com/watch?v=${videoId}`,
      });
      if (toSite) setSite({ kind: "error", text: "沒建。到影音後台貼 YouTube 網址就能補。" });
      return false;
    }
    const actual = PRIVACY_LABEL[done.privacy] ?? done.privacy;
    setYt(
      done.privacy === privacy
        ? { kind: "ok", text: `發好了（${actual}）`, href: done.youtubeUrl }
        : {
            kind: "warn",
            text: `傳上去了，但 YouTube 把它設成「${actual}」，不是你選的「${PRIVACY_LABEL[privacy]}」。到 YouTube 工作室可以手動改。`,
            href: done.youtubeUrl,
          },
    );
    if (toSite) {
      setSite(
        done.siteAdded
          ? { kind: "ok", text: "已加進官網影音（上架中）", href: "/videos" }
          : { kind: "warn", text: done.siteNote ?? "沒建" },
      );
    }
    return done.privacy === privacy && (!toSite || done.siteAdded);
  }

  /** fetched＝Facebook 確定把檔案抓走了（或確定不會再來抓），暫存檔可以刪 */
  async function runFacebook(url: string): Promise<MetaResult> {
    setFb({ kind: "working", text: "交給 Facebook，它正在抓影片檔…", percent: null });
    const begun = await beginFacebookPublishAction({ blobUrl: url, title, description, asReel: facebookAsReel(meta) });
    if (!begun.ok) {
      setFb({ kind: "error", text: begun.error });
      return { ok: false, fetched: true };
    }
    let fetched = false;
    for (let i = 0; i < 36; i++) {
      await sleep(5000);
      const st = await checkFacebookPublishAction(begun.videoId);
      if (!st.ok) continue; // 偶爾問不到，下一輪再問
      fetched = fetched || st.fetched;
      if (st.state === "error") {
        setFb({ kind: "error", text: `Facebook 退件：${st.detail || "沒有說原因"}` });
        return { ok: false, fetched: true };
      }
      if (st.state === "published") {
        setFb({ kind: "ok", text: "發好了", href: st.permalink ?? undefined });
        return { ok: true, fetched: true };
      }
      setFb({ kind: "working", text: "Facebook 轉檔中（通常一兩分鐘）…", percent: null });
    }
    setFb({ kind: "warn", text: "已經交給 Facebook，但三分鐘了還在轉檔。晚點到粉專看有沒有出現；沒出現再重發一次。" });
    return { ok: false, fetched };
  }

  async function runInstagram(url: string): Promise<MetaResult> {
    setIg({ kind: "working", text: "交給 Instagram，它正在抓影片檔…", percent: null });
    const begun = await beginInstagramPublishAction({ blobUrl: url, title, description });
    if (!begun.ok) {
      setIg({ kind: "error", text: begun.error });
      return { ok: false, fetched: true };
    }
    let misses = 0;
    for (let i = 0; i < 60; i++) {
      await sleep(5000);
      const st = await advanceInstagramPublishAction(begun.containerId);
      if (!st.ok) {
        // 連續三次都被拒就不是偶發，照實印（例如發佈那一步沒權限、今天發太多）
        misses += 1;
        if (misses >= 3) {
          setIg({ kind: "error", text: st.error });
          return { ok: false, fetched: true };
        }
        continue;
      }
      misses = 0;
      if (st.state === "error") {
        setIg({ kind: "error", text: `Instagram 退件：${st.detail || "沒有說原因"}` });
        return { ok: false, fetched: true };
      }
      if (st.state === "published") {
        setIg({ kind: "ok", text: "發好了（Reels）", href: st.permalink ?? undefined });
        return { ok: true, fetched: true };
      }
      setIg({ kind: "working", text: "Instagram 轉檔中（通常一兩分鐘）…", percent: null });
    }
    setIg({ kind: "warn", text: "已經交給 Instagram，但五分鐘了還沒轉完，這次沒有發出去。晚點重發一次。" });
    return { ok: false, fetched: false };
  }

  /** FB、IG 共用一份暫存檔。回 true＝勾的都成功，而且檔案確定都被抓走了 */
  async function runMeta(f: File): Promise<boolean> {
    const show = (s: Step) => {
      if (useFb) setFb(s);
      if (useIg) setIg(s);
    };
    let url: string;
    try {
      url = await ensureTemp(f, (percent) => show({ kind: "working", text: "先暫存影片（發完會刪）", percent }));
    } catch (e) {
      show({ kind: "error", text: `暫存影片失敗：${errText(e)}` });
      return false;
    }
    const guard = (run: Promise<MetaResult>, set: (s: Step) => void) =>
      run.catch((e): MetaResult => {
        set({ kind: "error", text: errText(e) });
        return { ok: false, fetched: false };
      });
    const skip: MetaResult = { ok: true, fetched: true };
    const [a, b] = await Promise.all([
      useFb ? guard(runFacebook(url), setFb) : skip,
      useIg ? guard(runInstagram(url), setIg) : skip,
    ]);
    return a.ok && b.ok && a.fetched && b.fetched;
  }

  async function runTiktok(f: File): Promise<boolean> {
    setTt({ kind: "working", text: "向 TikTok 開上傳…", percent: null });
    const mime = f.type || "video/mp4";
    const begun = await beginTiktokUploadAction({ size: f.size, mime });
    if (!begun.ok) {
      setTt({ kind: "error", text: begun.error });
      return false;
    }
    let relay = false;
    for (const range of begun.plan.ranges) {
      const pct = (loaded: number) =>
        setTt({
          kind: "working",
          text: relay ? "上傳中（經官網轉交）" : "上傳中",
          percent: Math.min(99, Math.floor(((range.start + loaded) / f.size) * 100)),
        });
      pct(0);
      if (!relay) {
        const r = await putChunkToTiktok(begun.uploadUrl, f, range, pct);
        if (r === "ok") continue;
        // 只有第一塊就連不上才改走代傳；傳到一半斷掉是網路問題，照實講
        if (range.start !== 0) throw new Error("傳到一半斷線了。重按一次會從頭傳。");
        relay = true;
      }
      const url = await ensureTemp(f, (p) =>
        setTt({ kind: "working", text: "瀏覽器直傳被擋，改由官網轉交：先暫存影片", percent: p }),
      );
      pct(0);
      const r = await relayTiktokChunkAction({
        blobUrl: url,
        uploadUrl: begun.uploadUrl,
        start: range.start,
        end: range.end,
        total: f.size,
        mime,
      });
      if (!r.ok) {
        setTt({ kind: "error", text: r.error });
        return false;
      }
    }
    setTt({ kind: "working", text: "傳完了，等 TikTok 收進草稿匣…", percent: null });
    for (let i = 0; i < 36; i++) {
      await sleep(5000);
      const st = await checkTiktokUploadAction(begun.publishId);
      if (!st.ok) continue;
      if (st.status === "FAILED") {
        setTt({ kind: "error", text: tiktokFailReason(st.failReason ?? undefined) });
        return false;
      }
      if (st.status === "SEND_TO_USER_INBOX" || st.status === "PUBLISH_COMPLETE") {
        setTt({ kind: "ok", text: "已送進 TikTok 草稿匣。打開手機 TikTok →「收件匣」的通知，點進去補說明、按發佈。" });
        return true;
      }
    }
    setTt({ kind: "warn", text: "檔案傳給 TikTok 了，但三分鐘了還沒收到「進草稿匣」的回覆。晚點看手機 TikTok 的收件匣通知。" });
    return false;
  }

  async function send() {
    if (!file || !canSend) return;
    const f = file;
    setBusy(true);
    tempUrl.current = null;
    resetSteps();
    try {
      // FB／IG 是平台自己來抓檔，丟出去之後可以同時等；
      // YouTube 與 TikTok 是這台電腦直傳，一個一個來（同時傳只是互搶頻寬）
      const metaDone = useFb || useIg ? runMeta(f) : Promise.resolve(true);
      const ytOk = useYt
        ? await runYoutube(f).catch((e) => {
            setYt({ kind: "error", text: errText(e) });
            if (toSite) setSite(IDLE);
            return false;
          })
        : true;
      const ttOk = useTt
        ? await runTiktok(f).catch((e) => {
            setTt({ kind: "error", text: errText(e) });
            return false;
          })
        : true;
      const metaOk = await metaDone;

      // 暫存檔：確定都被抓走了才刪。沒把握的留著（平台抓到一半檔案不見會整支失敗），兩小時後自動清
      // （runMeta／runTiktok 裡才會填 tempUrl，TS 看不到那邊的賦值，所以明寫型別）
      const pending = tempUrl.current as Promise<string> | null;
      const temp = pending ? await pending.catch(() => null) : null;
      if (temp && metaOk) await cleanupPublishTempAction(temp).catch(() => null);

      if (ytOk && ttOk && metaOk) {
        // 全部成功才清表單；有任何一格沒過就留著，他才看得到剛剛填了什麼
        setFile(null);
        setMeta(null);
        setTitle("");
        setDescription("");
        if (fileRef.current) fileRef.current.value = "";
      }
    } finally {
      setBusy(false);
    }
  }

  const stepView = (s: Step) => {
    if (s.kind === "idle") return null;
    const color =
      s.kind === "ok"
        ? "var(--adm-success)"
        : s.kind === "warn"
          ? "var(--adm-warn)"
          : s.kind === "error"
            ? "var(--adm-danger)"
            : CIS.textSub;
    return (
      <div className={styles.hint} style={{ color }} role="status">
        {s.kind === "working" && s.percent !== null ? `${s.text} ${s.percent}%` : s.text}
        {"href" in s && s.href ? (
          <>
            {" "}
            <a href={s.href} target="_blank" rel="noopener noreferrer" style={{ color: CIS.blue }}>
              打開看 →
            </a>
          </>
        ) : null}
      </div>
    );
  };

  const platformRow = (
    name: string,
    opts: {
      checked: boolean;
      onChange?: (v: boolean) => void;
      disabled?: boolean;
      note: string;
      /** 這一列現在不能勾時的下一步（重新綁定） */
      action?: { href: string; label: string };
      /** 這支影片在這一家會遇到的事（紅字以外的提醒） */
      caution?: string | null;
      step?: Step;
    },
  ) => (
    <div className={styles.row} style={{ background: CIS.card, borderColor: CIS.cardBorder }}>
      <div className={styles.rowBody}>
        <label
          style={{
            display: "flex",
            gap: 10,
            alignItems: "center",
            fontWeight: 800,
            minHeight: 32,
            // 只淡掉名稱那一行：底下「還差哪一步」跟重新綁定的連結要看得清楚
            opacity: opts.disabled ? 0.55 : 1,
          }}
        >
          <input
            type="checkbox"
            checked={opts.checked}
            disabled={opts.disabled || busy}
            onChange={(e) => opts.onChange?.(e.target.checked)}
            style={{ width: 20, height: 20 }}
          />
          {name}
        </label>
        <div className={styles.hint} style={{ color: CIS.textMute }}>
          {opts.note}
          {opts.action ? (
            <>
              {" "}
              <a href={opts.action.href} style={{ color: CIS.blue, fontWeight: 700, whiteSpace: "nowrap" }}>
                {opts.action.label}
              </a>
            </>
          ) : null}
        </div>
        {opts.caution ? (
          <div className={styles.hint} style={{ color: "var(--adm-warn)" }}>
            {opts.caution}
          </div>
        ) : null}
        {opts.step ? stepView(opts.step) : null}
      </div>
    </div>
  );

  const targetRow = (
    name: string,
    target: PublishTarget,
    checked: boolean,
    onChange: (v: boolean) => void,
    step: Step,
    caution: string | null,
  ) =>
    platformRow(name, {
      checked: checked && target.ready,
      onChange,
      disabled: !target.ready,
      note: target.note,
      action: target.ready ? undefined : target.action,
      caution: checked && target.ready ? caution : null,
      step,
    });

  return (
    <>
      <div className={styles.form} style={{ background: CIS.card, borderColor: CIS.cardBorder }}>
        <div className={styles.formGrid}>
          <div className={`${styles.field} ${styles.fieldWide}`}>
            <label className={styles.label} style={{ color: CIS.textSub }} htmlFor="pub-file">
              影片檔
            </label>
            <input
              id="pub-file"
              ref={fileRef}
              type="file"
              accept="video/mp4,video/quicktime,video/webm"
              className={styles.input}
              style={inputStyle}
              disabled={busy}
              onChange={(e) => {
                const picked = e.target.files?.[0] ?? null;
                setPresetNote(null);
                setFile(picked);
                setMeta(null);
                resetSteps();
                if (picked) void readVideoMeta(picked).then(setMeta);
              }}
            />
            <div className={styles.hint} style={{ color: CIS.textMute }}>
              {file
                ? `${file.name}　${(file.size / 1024 / 1024).toFixed(1)} MB${
                    meta ? `　${meta.height > meta.width ? "直式" : "橫式"} ${Math.round(meta.seconds)} 秒` : ""
                  }`
                : "選剪好的成品檔（MP4）。YouTube、TikTok 是從這台電腦直接傳過去；Facebook、Instagram 會先暫存在官網幾分鐘，發完就刪。"}
            </div>
            {presetNote ? (
              <div
                className={styles.hint}
                style={{ color: presetNote.kind === "error" ? "var(--adm-danger)" : presetNote.kind === "ok" ? "var(--adm-success)" : CIS.textSub }}
              >
                {presetNote.text}
              </div>
            ) : null}
          </div>

          <div className={`${styles.field} ${styles.fieldWide}`}>
            <label className={styles.label} style={{ color: CIS.textSub }} htmlFor="pub-title">
              標題（{Array.from(title).length}／100）
            </label>
            <input
              id="pub-title"
              className={styles.input}
              style={inputStyle}
              value={title}
              maxLength={200}
              disabled={busy}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className={`${styles.field} ${styles.fieldWide}`}>
            <label className={styles.label} style={{ color: CIS.textSub }} htmlFor="pub-desc">
              說明
            </label>
            <textarea
              id="pub-desc"
              className={styles.textarea}
              style={{ ...inputStyle, minHeight: 160, boxSizing: "border-box" }}
              value={description}
              disabled={busy}
              onChange={(e) => setDescription(e.target.value)}
            />
            <div className={styles.hint} style={{ color: CIS.textMute }}>
              整段會放進 YouTube 的說明欄；Facebook、Instagram 的貼文是「標題＋說明」（#標籤寫在說明裡）；官網影音只取第一行；TikTok
              的說明要在 App 裡自己打。
            </div>
          </div>

          <div className={styles.field}>
            <label className={styles.label} style={{ color: CIS.textSub }} htmlFor="pub-category">
              官網分類
            </label>
            <select
              id="pub-category"
              className={styles.select}
              style={inputStyle}
              value={category}
              disabled={busy}
              onChange={(e) => setCategory(e.target.value as VideoCategory)}
            >
              {VIDEO_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_META[c].label}
                </option>
              ))}
            </select>
          </div>

          <div className={styles.field}>
            <label className={styles.label} style={{ color: CIS.textSub }} htmlFor="pub-privacy">
              YouTube 公開設定
            </label>
            <select
              id="pub-privacy"
              className={styles.select}
              style={inputStyle}
              value={privacy}
              disabled={busy}
              onChange={(e) => setPrivacy(e.target.value)}
            >
              {Object.entries(PRIVACY_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <h2 className={styles.rowTitle} style={{ margin: "18px 0 8px", color: CIS.text }}>
        發到哪裡
      </h2>
      <div className={styles.list}>
        {platformRow("YouTube", {
          checked: useYt,
          onChange: setToYoutube,
          disabled: !youtubeChannel,
          note: youtubeChannel
            ? `頻道：${youtubeChannel}。直式、3 分鐘內的影片 YouTube 會自動當成 Shorts。`
            : "YouTube 還沒綁定。到「留言收件匣」綁定頻道後，這裡就能勾。",
          step: yt,
        })}
        {platformRow("官網影音", {
          checked: toSite && useYt,
          onChange: setToSite,
          disabled: !useYt,
          note: "YouTube 發完後，自動用那條連結在官網影音建一筆（上架中、日期是今天）。要先勾 YouTube。",
          step: site,
        })}
        {targetRow(
          "Facebook 粉專",
          targets.facebook,
          toFb,
          setToFb,
          fb,
          tooBigForTemp
            ? "這支超過 200MB，沒辦法發到 Facebook／Instagram。"
            : meta && !facebookAsReel(meta)
              ? "這支不是「直式、3～90 秒」，會發成粉專的一般影片（不是 Reels）。"
              : null,
        )}
        {targetRow(
          "Instagram",
          targets.instagram,
          toIg,
          setToIg,
          ig,
          tooBigForTemp ? "這支超過 200MB，沒辦法發到 Facebook／Instagram。" : igBlock ? `${igBlock}，這支發不了。` : null,
        )}
        {targetRow("TikTok", targets.tiktok, toTt, setToTt, tt, null)}
      </div>

      <div className={styles.formActions}>
        <button
          type="button"
          className={styles.btn}
          style={{ borderColor: CIS.blue, color: CIS.text, background: "rgba(var(--adm-brand-rgb), 0.12)" }}
          disabled={!canSend}
          onClick={send}
        >
          {busy ? "上架中，請不要關掉這一頁…" : "開始上架"}
        </button>
        {!canSend && !busy ? (
          <span className={styles.hint} style={{ color: CIS.textMute }}>
            {!file
              ? "先選影片檔"
              : !title.trim()
                ? "先打標題"
                : !anyTarget
                  ? "至少勾一個平台"
                  : "上面黃字那一家先取消勾選，或換一支影片"}
          </span>
        ) : null}
      </div>
    </>
  );
}
