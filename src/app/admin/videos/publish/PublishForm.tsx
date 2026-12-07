"use client";
/**
 * 影片上架表單 —— 選一支影片、打一次標題說明，發到勾好的平台。
 *
 * 目前能發的：YouTube（瀏覽器直接傳給 YouTube，不經過本站）＋官網影音（用 YouTube 連結建一筆）。
 * Facebook／Instagram／TikTok 三列先灰著、寫明還差什麼 —— 不要整列消失，
 * 不然他會以為這頁只管 YouTube（記憶 learning_silent_failure_pattern：條件顯示寧可灰掉）。
 *
 * 每個平台的結果印在**那一列**，不是整頁一行訊息。
 *
 * 顏色一律 CIS／var(--adm-*)，不寫死色碼（記憶 feedback_admin_theme_tokens）。
 */
import { useRef, useState } from "react";
import { CIS } from "@/app/admin/_components/cis";
import { CATEGORY_META, VIDEO_CATEGORIES, type VideoCategory } from "@/lib/videos";
import { beginYoutubeUploadAction, finishYoutubePublishAction } from "@/lib/actions/video-publish";
import styles from "@/app/admin/listings/listings-admin.module.css";

const inputStyle = { background: CIS.bg, borderColor: CIS.cardBorder, color: CIS.text };

type Step =
  | { kind: "idle" }
  | { kind: "working"; text: string; percent: number | null }
  | { kind: "ok"; text: string; href?: string }
  | { kind: "warn"; text: string; href?: string }
  | { kind: "error"; text: string };

const PRIVACY_LABEL: Record<string, string> = { public: "公開", unlisted: "不公開（有連結才看得到）", private: "私人" };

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

export default function PublishForm({ youtubeChannel }: { youtubeChannel: string | null }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<VideoCategory>("knowledge");
  const [privacy, setPrivacy] = useState("public");
  const [toYoutube, setToYoutube] = useState(Boolean(youtubeChannel));
  const [toSite, setToSite] = useState(true);
  const [busy, setBusy] = useState(false);
  const [yt, setYt] = useState<Step>({ kind: "idle" });
  const [site, setSite] = useState<Step>({ kind: "idle" });

  const canSend = Boolean(file && title.trim() && toYoutube && youtubeChannel && !busy);

  async function send() {
    if (!file || !canSend) return;
    setBusy(true);
    setSite({ kind: "idle" });
    setYt({ kind: "working", text: "向 YouTube 開上傳…", percent: null });
    try {
      const begun = await beginYoutubeUploadAction({
        title,
        description,
        privacy,
        size: file.size,
        mime: file.type || "video/mp4",
      });
      if (!begun.ok) {
        setYt({ kind: "error", text: begun.error });
        return;
      }
      setYt({ kind: "working", text: "上傳中", percent: 0 });
      const videoId = await putToYoutube(begun.uploadUrl, file, (percent) =>
        setYt({ kind: "working", text: "上傳中", percent }),
      );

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
        setYt({ kind: "warn", text: `檔案已傳上 YouTube，但確認時出錯：${done.error}`, href: `https://www.youtube.com/watch?v=${videoId}` });
        if (toSite) setSite({ kind: "error", text: "沒建。到影音後台貼 YouTube 網址就能補。" });
        return;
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
      if (done.privacy === privacy && (!toSite || done.siteAdded)) {
        // 全部成功才清表單；有任何一格沒過就留著，他才看得到剛剛填了什麼
        setFile(null);
        setTitle("");
        setDescription("");
        if (fileRef.current) fileRef.current.value = "";
      }
    } catch (e) {
      setYt({ kind: "error", text: e instanceof Error ? e.message : String(e) });
      if (toSite) setSite({ kind: "idle" });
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
    opts: { checked: boolean; onChange?: (v: boolean) => void; disabled?: boolean; note: string; step?: Step },
  ) => (
    <div
      className={styles.row}
      style={{ background: CIS.card, borderColor: CIS.cardBorder, opacity: opts.disabled ? 0.6 : 1 }}
    >
      <div className={styles.rowBody}>
        <label style={{ display: "flex", gap: 10, alignItems: "center", fontWeight: 800, minHeight: 32 }}>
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
        </div>
        {opts.step ? stepView(opts.step) : null}
      </div>
    </div>
  );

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
                setFile(e.target.files?.[0] ?? null);
                setYt({ kind: "idle" });
                setSite({ kind: "idle" });
              }}
            />
            <div className={styles.hint} style={{ color: CIS.textMute }}>
              {file
                ? `${file.name}　${(file.size / 1024 / 1024).toFixed(1)} MB`
                : "選剪好的成品檔（MP4）。檔案是從這台電腦直接傳給 YouTube，不會存在官網。"}
            </div>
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
              整段會放進 YouTube 的說明欄；官網影音的一句話說明只取第一行。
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
          checked: toYoutube,
          onChange: setToYoutube,
          disabled: !youtubeChannel,
          note: youtubeChannel
            ? `頻道：${youtubeChannel}。直式、3 分鐘內的影片 YouTube 會自動當成 Shorts。`
            : "YouTube 還沒綁定。到「留言收件匣」綁定頻道後，這裡就能勾。",
          step: yt,
        })}
        {platformRow("官網影音", {
          checked: toSite && toYoutube,
          onChange: setToSite,
          disabled: !toYoutube || !youtubeChannel,
          note: "YouTube 發完後，自動用那條連結在官網影音建一筆（上架中、日期是今天）。要先勾 YouTube。",
          step: site,
        })}
        {platformRow("Facebook 粉專", {
          checked: false,
          disabled: true,
          note: "還沒接：要先在 Meta 開發者後台加「pages_manage_posts」權限並重新綁定。",
        })}
        {platformRow("Instagram", {
          checked: false,
          disabled: true,
          note: "還沒接：要先在 Meta 開發者後台加「instagram_content_publish」權限並重新綁定。",
        })}
        {platformRow("TikTok", {
          checked: false,
          disabled: true,
          note: "還沒接：要先在 TikTok 開發者後台加「Content Posting API」與 video.upload 權限並重新綁定。接上後是傳進你 TikTok App 的草稿匣，你在 App 裡按發佈。",
        })}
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
            {!youtubeChannel
              ? "YouTube 還沒綁定"
              : !file
                ? "先選影片檔"
                : !title.trim()
                  ? "先打標題"
                  : "至少要勾 YouTube"}
          </span>
        ) : null}
      </div>
    </>
  );
}
