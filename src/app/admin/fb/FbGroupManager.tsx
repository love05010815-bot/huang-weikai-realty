"use client";

/**
 * /admin/fb —— 社團廣告發佈的操作介面。
 *
 * 流程：寫廣告（文案＋圖片）→ 加社團、勾社團 → 「開始發佈」把整批資料交給 Chrome 外掛
 *       （tools/fb-group-poster 的 bridge.js 在這頁監聽 postMessage）→ 外掛在 FB 逐一填好，你自己按發佈。
 *       外掛把進度寫回來，這頁即時顯示；整批結束寫進發佈紀錄。
 *
 * 🔴 資料（含廣告圖片）只存在瀏覽器 IndexedDB（idb.ts），不進資料庫、不上雲。
 * 🔴 圖片交給外掛時轉成 dataURL 放進 payload；存進 IndexedDB 前先縮到長邊 1600px，控制大小。
 */
import { useCallback, useEffect, useRef, useState } from "react";
// 🔴 只 import 純邏輯，不要 import `@/config/fb-tail`：這支會被同事版外掛整包編進去（tools/fb-group-poster/app），
//    那裡面是黃瑋凱本人的尾段（電話、證號）。他的尾段由 FbAdminManager 用 props 傳進來。
import { truncatedLinks, withTail } from "@/lib/fb-tail-core";
import FbSchedule from "./FbSchedule";
import { idbGet, idbSet } from "./idb";
import styles from "./fb.module.css";

type AdImage = { name: string; dataUrl: string };
type Ad = { id: string; title: string; text: string; images: AdImage[]; updatedAt: number };
type GroupResult = { status: string; message: string; at: string };
type Group = { id: string; name: string; url: string; note: string; enabled: boolean; lastResult: GroupResult | null; identityIds?: string[] };
/**
 * 外掛從 Facebook「你的社團」抓回來的一筆（還沒進清單，等他勾）。
 * ⚠️ 這裡的 id 是 **FB 的社團代號**，跟 Group.id（本機亂數）不是同一件事，不要混用。
 */
type ScanGroup = { id: string; name: string; url: string };
type ScanState = { status: "scanning" | "done"; found?: number; groups?: ScanGroup[]; error?: string; stopped?: boolean; at?: number };
/**
 * 發文身分：貼文最後會掛在誰名下。
 * kind="page" 粉專（同一個 FB 帳號底下切換，外掛可以自己切）
 * kind="account" 另一個 FB 帳號（要你自己換 Chrome 使用者／登入，工具只負責認人、不碰密碼）
 */
type Identity = { id: string; name: string; kind: "page" | "account"; note: string; fbUid?: string };
/** tailText＝固定尾段，每則廣告自動接在文案後面（預設值在 config/fb-tail.ts） */
/**
 * autoPost：外掛填好後自己按「發佈」、自動換下一個（他 2026-10-06 要的）。
 * 每個社團之間等多久：autoGapMode "fixed"＝固定 autoGapSec 秒；"random"＝每次在 autoGapMin～autoGapMax 秒之間隨機抽
 * （他 10/07 要的「不固定的秒數間隔」，比較不像機器）。
 */
type Settings = {
  pageName: string;
  locale: "zh-TW" | "en";
  dailyLimit: number;
  tailText: string;
  autoPost: boolean;
  autoGapSec: number;
  autoGapMode: "fixed" | "random";
  autoGapMin: number;
  autoGapMax: number;
  /** 刪除貼文：每一則先停下來問（預設不問，面板倒數 3 秒可按停）；每個社團之間等幾秒 */
  delConfirmEach: boolean;
  delGapSec: number;
};
type ResultRow = { groupId: string; groupName: string; status: string; message: string; at: string; deleted?: number };
/** kind 沒填＝發佈（舊紀錄）；"delete"＝刪除貼文那一批（2026-11-05 起） */
type HistoryJob = { id: string; at: number; kind?: "post" | "delete"; adTitle: string; adSnippet?: string; identityName?: string; total: number; results: ResultRow[]; status: string };
type Progress = {
  kind?: "post" | "delete";
  identityUid?: string;
  status: "running" | "done" | "stopped";
  total: number;
  index: number;
  results: ResultRow[];
  today: number;
  dailyLimit: number;
  groupIds: string[];
  groupNames: Record<string, string>;
  finishedAt?: number;
  // 🔴 這三個是背景程式存的（chrome.storage.local，一路活到整批結束），不是這一頁自己記的：
  //    發佈頁跑好幾小時，Chrome 可能把這個分頁收掉、他也可能中途整理頁面，React 重新掛載一次，
  //    單純存在這頁記憶體裡的東西（用過的 currentAdTitle 等 ref）就會不見，寫發佈紀錄時只抓得到空字串
  //    （他 2026-10-14 的兩筆紀錄：標題、身分都是空的，就是撞到這個）。改成信任背景程式這邊，不管這頁重新掛載幾次都還在。
  identityName?: string;
  adTitle?: string;
  adSnippet?: string;
};

/** 預設設定；固定尾段的預設值由外面給（後台＝黃瑋凱的那段、同事版＝空白讓同事自己填） */
const defaultSettings = (tail: string): Settings => ({
  pageName: "",
  locale: "zh-TW",
  dailyLimit: 10,
  tailText: tail,
  autoPost: true,
  autoGapSec: 20,
  autoGapMode: "fixed",
  autoGapMin: 20,
  autoGapMax: 60,
  delConfirmEach: false,
  delGapSec: 5,
});

export type ImportDraft = { title: string; text: string; missing: string[] };
/** 「從愛屋帶入」打哪裡：後台走 /api/admin/fb/*（Google 登入）、同事版走 weikaihouse.com/api/fb-ext/*（授權碼） */
export type FbImportApi = {
  houseol(input: string): Promise<{ ok: boolean; error?: string; caseId?: string; photos?: string[]; photoNote?: string; draft?: ImportDraft }>;
  photo(url: string): Promise<{ ok: boolean; error?: string; dataUrl?: string }>;
};
const postJson = async (url: string, body: unknown) =>
  (await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
const ADMIN_IMPORT_API: FbImportApi = {
  houseol: (input) => postJson("/api/admin/fb/houseol", { input }),
  photo: (url) => postJson("/api/admin/fb/houseol-photo", { url }),
};

export type FbGroupManagerProps = {
  /** admin＝weikaihouse.com 的後台頁；extension＝同事版外掛自己的 app.html */
  mode?: "admin" | "extension";
  /** 固定尾段第一次的預設值 */
  defaultTail?: string;
  /** 載入舊設定時的補丁（後台用來把截斷的網址換掉）；同事版不用 */
  migrateTail?: (tail: string) => string;
  /** 同事版：授權碼有效才給發佈／抓社團／帶入；後台永遠 true */
  licensed?: boolean;
  /** 沒授權時按按鈕要講的話 */
  licenseHint?: string;
  importApi?: FbImportApi;
};
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const STATUS_LABEL: Record<string, [string, string]> = {
  posted: ["已發佈", "ok"],
  pending: ["待審核", "warn"],
  ready: ["已填好", "info"],
  filling: ["填寫中", "info"],
  failed: ["失敗", "bad"],
  skipped: ["跳過", "muted"],
  stopped: ["已停止", "muted"],
  waiting: ["等待中", "muted"],
  // 刪除貼文那一批用的
  deleted: ["已刪除", "ok"],
  notfound: ["沒找到", "warn"],
  nodelete: ["刪不了", "bad"],
  uncertain: ["不確定", "warn"],
  scanning: ["查找中", "info"],
  found: ["找到了", "info"],
};
/**
 * 刪除貼文比對用的「文案開頭」：跟外掛 content.js 的 postSnippet() 同一套——第一行有內容的、去掉表情符號與控制字元、取前 20 字。
 * 發佈紀錄存的 adSnippet（40 字、沒去表情符號）也餵得進去，外掛那邊會再 normText 一次。
 */
function matchSnippetOf(text: string): string {
  const line =
    String(text || "")
      .split("\n")
      .map((s) => s.replace(/[\p{S}\p{C}\p{M}]/gu, "").replace(/\s+/g, " ").trim())
      .find((s) => s.length >= 4) || "";
  return line.slice(0, 20);
}
/** 發佈／刪除紀錄留幾批（2026-12-07 從 100 拉到 300：刪除要靠舊的發佈紀錄知道「這篇發到過哪些社團」，他一天發兩三批、100 批只撐一個月） */
const HISTORY_MAX = 300;
/** 同一批被重複寫進紀錄的（同類型、同結束時間）只留第一筆——清掉 2026-12-07 以前重新整理造成的重複 */
function dedupeHistory(h: HistoryJob[]): HistoryJob[] {
  const seen = new Set<string>();
  return h.filter((j) => {
    const k = (j.kind ?? "post") + "|" + j.at;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
const fmt = (ms: number | string) => (ms ? new Date(ms).toLocaleString("zh-TW", { hour12: false }) : "");
/** 文案開頭那幾個字，給發佈紀錄分辨「這批到底是哪篇」用（同一份標題底下他常常改來改去）。跟 content.js 的 postSnippet() 同一個想法。 */
function adSnippetOf(text: string): string {
  const line = String(text || "")
    .split("\n")
    .map((s) => s.replace(/\s+/g, " ").trim())
    .find((s) => s.length >= 2);
  if (!line) return "";
  return line.length > 40 ? line.slice(0, 40) + "…" : line;
}

function normalizeGroupUrl(raw: string): string {
  let url = String(raw || "").trim();
  if (!url) return "";
  if (!/^https?:\/\//i.test(url)) url = "https://" + url;
  try {
    const u = new URL(url);
    if (!/(^|\.)(facebook|fb)\.com$/i.test(u.hostname)) return "";
    const m = u.pathname.match(/\/groups\/([^/?#]+)/i);
    if (!m) return "";
    return `https://www.facebook.com/groups/${m[1]}/`;
  } catch {
    return "";
  }
}

/** 社團網址裡的代號——沒抓到名稱時的退路，也用來判斷舊資料是不是被那個代號當名稱存下來的。 */
function idFromGroupUrl(url: string): string {
  return url.replace("https://www.facebook.com/groups/", "").replace(/\/$/, "");
}
/** 名稱看起來還是代號本身，還沒被他自己改過、也還沒被掃到的真名字補正過。 */
function needsNameFix(g: Group): boolean {
  return g.name.trim() === idFromGroupUrl(g.url);
}
/** 這個社團已經發出去（或送審中）。發佈頁「勾選未發佈的」反過來挑：沒發過、跳過（含到每日上限被跳過的）、失敗的都算未發佈。 */
function isPosted(g: Group): boolean {
  return !!g.lastResult && (g.lastResult.status === "posted" || g.lastResult.status === "pending");
}

/**
 * 縮圖：長邊超過 max 就用 canvas 縮，回新的 dataURL。
 * 自己選的檔案與從愛屋型錄抓回來的照片共用這一支 —— 兩邊都要存進 IndexedDB，大小規矩要一樣。
 * ⚠️ 只吃 dataURL（同源），不要餵它 http 的圖：跨網域的圖畫進 canvas 會污染，toDataURL 直接丟例外。
 */
async function resizeDataUrl(dataUrl: string, max = 1600, quality = 0.85): Promise<string> {
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("圖片讀取失敗"));
      i.src = dataUrl;
    });
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    if (scale >= 1 && dataUrl.length < 900_000) return dataUrl; // 已經夠小
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return dataUrl;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", quality);
  } catch {
    return dataUrl;
  }
}

async function fileToResizedDataUrl(file: File, max = 1600, quality = 0.85): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
  return resizeDataUrl(dataUrl, max, quality);
}

export default function FbGroupManager({
  mode = "admin",
  defaultTail = "",
  migrateTail,
  licensed = true,
  licenseHint = "先在最上面貼授權碼、按「儲存並驗證」",
  importApi = ADMIN_IMPORT_API,
}: FbGroupManagerProps) {
  const [tab, setTab] = useState<"publish" | "schedule" | "posts" | "groups" | "history" | "delete" | "settings">("publish");
  const [ads, setAds] = useState<Ad[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [identities, setIdentities] = useState<Identity[]>([]);
  // 發佈頁選的「用哪個身分發」。宣告在這裡（不在發佈區）是因為「抓社團」區也要拿它當預設：抓回來的社團標給哪個身分
  const [pubIdentityId, setPubIdentityId] = useState<string>("");
  const [settings, setSettings] = useState<Settings>(() => defaultSettings(defaultTail));
  const [history, setHistory] = useState<HistoryJob[]>([]);
  const [loaded, setLoaded] = useState(false);

  const [extVersion, setExtVersion] = useState("");
  const [progress, setProgress] = useState<Progress | null>(null);
  const [running, setRunning] = useState(false);
  // 刪除貼文那一批的進度（背景程式存 chrome.storage.local 的 fbq:delprogress，bridge 轉成 fbq:del-progress）
  const [delProgress, setDelProgress] = useState<Progress | null>(null);
  const [delRunning, setDelRunning] = useState(false);
  const wroteDelHistoryFor = useRef<number | null>(null);
  const [toast, setToast] = useState<{ msg: string; type: string } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wroteHistoryFor = useRef<number | null>(null);
  const currentAdTitle = useRef("");
  const currentAdSnippet = useRef("");
  const currentIdentityName = useRef("");

  const showToast = useCallback((msg: string, type = "info") => {
    setToast({ msg, type });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4000);
  }, []);

  // ── 載入 ──
  useEffect(() => {
    (async () => {
      setAds(await idbGet<Ad[]>("ads", []));
      setGroups(await idbGet<Group[]>("groups", []));
      const stored = await idbGet<Partial<Settings>>("settings", {});
      const s = { ...defaultSettings(defaultTail), ...stored };
      // 後台：他 9/18 之前存的尾段裡有三條被截斷的死連結（樂屋／FB粉專／YouTube）→ 開頁時換成完整網址
      if (migrateTail) s.tailText = migrateTail(s.tailText);
      // 自動發佈預設開：他的後台 2026-10-06 起（「全部自動發布，發完再檢查」）、同事版 1.4.4 起（10/07 他說「同事也預設開」）。
      // 存過的照存的（上面展開 stored 就蓋掉預設了）；同事從 1.3.x 升上來沒存過這格，所以會直接變成開。
      setSettings(s);
      // 舊資料只有單一「粉專名稱」→ 自動升級成第一個發文身分，不用他重打
      let ids = await idbGet<Identity[]>("identities", []);
      if (!ids.length && s.pageName.trim()) {
        ids = [{ id: uid(), name: s.pageName.trim(), kind: "page", note: "從舊設定的粉專名稱自動帶入" }];
        await idbSet("identities", ids);
      }
      setIdentities(ids);
      setHistory(dedupeHistory(await idbGet<HistoryJob[]>("history", [])));
      setLoaded(true);
    })();
  }, []);
  useEffect(() => {
    if (loaded) idbSet("ads", ads);
  }, [ads, loaded]);
  useEffect(() => {
    if (loaded) idbSet("groups", groups);
  }, [groups, loaded]);
  useEffect(() => {
    if (loaded) idbSet("identities", identities);
  }, [identities, loaded]);
  useEffect(() => {
    if (loaded) idbSet("settings", settings);
  }, [settings, loaded]);
  useEffect(() => {
    if (loaded) idbSet("history", history);
  }, [history, loaded]);

  // ── 外掛偵測 ──
  useEffect(() => {
    const read = () => setExtVersion(document.documentElement.getAttribute("data-fbq-ext") || "");
    read();
    const t = setTimeout(read, 1200);
    const obs = new MutationObserver(read);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-fbq-ext"] });
    return () => {
      clearTimeout(t);
      obs.disconnect();
    };
  }, []);

  // ── 進度／抓回來的社團：外掛透過 bridge → postMessage 傳回來 ──
  useEffect(() => {
    function onMsg(ev: MessageEvent) {
      if (ev.source !== window || !ev.data) return;
      if (ev.data.type === "fbq:progress") {
        const p: Progress | null = ev.data.progress;
        setProgress(p);
        // 2026-12-28 他截圖：排程寫「現在有一批正在跑」，實際上沒在跑。進度（storage.local）關 Chrome 也留著，
        // 任務（storage.session）關 Chrome 就沒了 → 進度永遠停在 running，排程一直等它。
        // 外掛回「其實沒有任務」（running === false，只有主動問才會帶）就不算在跑，順手叫外掛把進度收掉（已發的照樣寫進發佈紀錄）。
        const stale = !!p && p.status === "running" && ev.data.running === false;
        if (stale) window.postMessage({ type: "fbq:stop" }, window.location.origin);
        setRunning(!!p && p.status === "running" && !stale);
      } else if (ev.data.type === "fbq:scan-state") {
        setScan((ev.data.scan as ScanState | null) || null);
      } else if (ev.data.type === "fbq:del-progress") {
        const p: Progress | null = ev.data.progress;
        setDelProgress(p);
        const stale = !!p && p.status === "running" && ev.data.running === false;
        if (stale) window.postMessage({ type: "fbq:del-stop" }, window.location.origin);
        setDelRunning(!!p && p.status === "running" && !stale);
      }
    }
    window.addEventListener("message", onMsg);
    // 重新整理後跟外掛要目前進度與上次抓到的社團
    window.postMessage({ type: "fbq:progress-get" }, window.location.origin);
    window.postMessage({ type: "fbq:scan-get" }, window.location.origin);
    window.postMessage({ type: "fbq:del-progress-get" }, window.location.origin);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  // 畫面寫「正在跑」的時候每分鐘跟外掛對一次：那一批其實已經不在了（Chrome 重開過、Facebook 分頁被關掉）就收掉，排程才不會空等
  useEffect(() => {
    if (!running && !delRunning) return;
    const t = window.setInterval(() => {
      if (running) window.postMessage({ type: "fbq:progress-get" }, window.location.origin);
      if (delRunning) window.postMessage({ type: "fbq:del-progress-get" }, window.location.origin);
    }, 60_000);
    return () => window.clearInterval(t);
  }, [running, delRunning]);

  // 刪除那一批：外掛學到身分的 FB 成員代號就記到身分上（下一批直接開「成員在此社團的貼文」頁，不用再搜）
  useEffect(() => {
    const uid = delProgress?.identityUid;
    const name = delProgress?.identityName;
    if (!uid || !name) return;
    setIdentities((prev) => prev.map((i) => (i.name === name && i.fbUid !== uid ? { ...i, fbUid: uid } : i)));
  }, [delProgress?.identityUid, delProgress?.identityName]);

  // 刪除那一批結束 → 寫進紀錄（kind=delete）、社團「上次結果」改成已刪除（每個 finishedAt 只寫一次）
  useEffect(() => {
    if (!loaded || !delProgress || delProgress.status === "running" || !delProgress.finishedAt) return;
    if (wroteDelHistoryFor.current === delProgress.finishedAt) return;
    wroteDelHistoryFor.current = delProgress.finishedAt;
    // 🔴 這一頁每次重新整理都會跟外掛要一次「上一批的結果」，ref 重開就歸零 → 同一批被重寫一筆。
    //    他 2026-12-07 的紀錄：11/6 那批刪除重複 13 筆、100 筆上限被塞滿，較舊的發佈紀錄整個被擠掉。已經記過的（同 finishedAt）就不再寫。
    if (history.some((j) => j.kind === "delete" && j.at === delProgress.finishedAt)) return;
    const results = delProgress.results || [];
    setHistory((h) =>
      [
        {
          id: uid(),
          at: delProgress.finishedAt || Date.now(),
          kind: "delete" as const,
          adTitle: delProgress.adTitle || "",
          adSnippet: delProgress.adSnippet || undefined,
          identityName: delProgress.identityName || undefined,
          total: delProgress.total,
          results,
          status: delProgress.status,
        },
        ...h,
      ].slice(0, HISTORY_MAX),
    );
    setGroups((gs) =>
      gs.map((g) => {
        const r = results.find((x) => x.groupId === g.id && (x.deleted || 0) > 0);
        return r ? { ...g, lastResult: { status: "deleted", message: r.message, at: r.at } } : g;
      }),
    );
    const n = results.reduce((s, r) => s + (r.deleted || 0), 0);
    showToast(delProgress.status === "stopped" ? `已停止（刪了 ${n} 則）` : `刪除完成：共刪 ${n} 則`, delProgress.status === "stopped" ? "warn" : "ok");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [delProgress, loaded]);

  // 整批結束 → 寫紀錄、更新社團「上次結果」（每個 finishedAt 只寫一次）
  useEffect(() => {
    if (!loaded || !progress || progress.status === "running" || !progress.finishedAt) return;
    if (wroteHistoryFor.current === progress.finishedAt) return;
    wroteHistoryFor.current = progress.finishedAt;
    // 同上：重新整理後外掛會再回一次上一批的結果，已經記過的不再寫（也不再把社團「上次結果」蓋回那一批的舊結果）
    if (history.some((j) => (j.kind ?? "post") === "post" && j.at === progress.finishedAt)) return;
    const results = progress.results || [];
    // adTitle／adSnippet／identityName：背景程式存的優先，這頁自己的 ref 只當同一次沒重新整理過時的備援
    // （見上面 Progress 型別那段註解）。
    setHistory((h) =>
      [
        {
          id: uid(),
          at: progress.finishedAt || Date.now(),
          adTitle: progress.adTitle || currentAdTitle.current,
          adSnippet: progress.adSnippet || currentAdSnippet.current || undefined,
          identityName: progress.identityName || currentIdentityName.current || undefined,
          total: progress.total,
          results,
          status: progress.status,
        },
        ...h,
      ].slice(0, HISTORY_MAX),
    );
    setGroups((gs) => gs.map((g) => {
      const r = results.find((x) => x.groupId === g.id);
      return r ? { ...g, lastResult: { status: r.status, message: r.message, at: r.at } } : g;
    }));
    showToast(progress.status === "stopped" ? "已停止" : "整批完成", progress.status === "stopped" ? "warn" : "ok");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progress]);

  // ── 廣告文案 ──
  const [editingAdId, setEditingAdId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftText, setDraftText] = useState("");
  const [draftImages, setDraftImages] = useState<AdImage[]>([]);
  /** 拖著調順序：被拖的那張 index；放開或拖出去都清掉 */
  const [dragImgIndex, setDragImgIndex] = useState<number | null>(null);
  const editingAd = ads.find((a) => a.id === editingAdId) || null;

  /* 從愛屋連結、或太平洋的分享連結／S 編號（2026-10-14 起）／合約書上的委託編號（2026-11-02 起，AA／AK／AD 開頭，查同步表對回 S 編號）
   * 帶入這一戶的資料（案名／開價（出租是月租＋押金）／路名／格局／坪數／樓別／屋齡／車位／環境特色）。
   * 真正去抓型錄的是 `/api/admin/fb/houseol`（伺服器端，網域擋在 lib 裡）。 */
  const [impInput, setImpInput] = useState("");
  const [impBusy, setImpBusy] = useState(false);
  const [impMissing, setImpMissing] = useState<string[]>([]);
  /** 上次帶入那一戶的型錄照片網址（還沒抓圖，等他按「帶入型錄照片」） */
  const [impPhotos, setImpPhotos] = useState<string[]>([]);
  /** 上次帶入時照片清單沒抓到的原因（官網照片 API 沒回應那種）；有這個就叫他再按一次「帶入」，別當成這戶沒照片 */
  const [impPhotoNote, setImpPhotoNote] = useState("");
  const [picBusy, setPicBusy] = useState(false);
  const [picDone, setPicDone] = useState(0);
  const [picTotal, setPicTotal] = useState(0);

  function newAd() {
    setEditingAdId(null);
    setDraftTitle("");
    setDraftText("");
    setDraftImages([]);
    setImpMissing([]);
    setImpPhotoNote("");
  }
  function editAd(a: Ad) {
    setEditingAdId(a.id);
    setDraftTitle(a.title);
    setDraftText(a.text);
    setDraftImages(a.images);
    setImpMissing([]);
    setImpPhotoNote("");
  }
  async function importFromHouseol() {
    const input = impInput.trim();
    if (!input) return showToast("先貼太平洋分享連結（prim.pacific.com.tw/s/…）或愛屋連結，或直接打 S 編號／委託編號（AA／AK／AD 開頭）／案號", "warn");
    if (!licensed) return showToast(`🔒 ${licenseHint}`, "bad");
    // 打字打到一半被蓋掉最嘔，先問過
    if ((draftText.trim() || draftTitle.trim()) && !confirm("帶入會蓋掉現在這篇的標題與內容，確定嗎？")) return;
    setImpBusy(true);
    setImpMissing([]);
    try {
      const j = await importApi.houseol(input);
      if (!j.ok || !j.draft) return showToast(j.error || "帶入失敗", "bad");
      setDraftTitle(j.draft.title);
      setDraftText(j.draft.text);
      setImpMissing(j.draft.missing || []);
      setImpPhotos(Array.isArray(j.photos) ? j.photos : []);
      setImpPhotoNote(j.photoNote || "");
      setPicDone(0);
      if (j.photoNote) showToast(`文案帶入了，但照片清單沒抓到：${j.photoNote}。再按一次「帶入」就會補上`, "warn");
      else showToast(`已帶入 ${j.caseId || ""}，記得看一下再存`, "ok");
    } catch (e) {
      showToast(`連不上伺服器：${e instanceof Error ? e.message : String(e)}`, "bad");
    } finally {
      setImpBusy(false);
    }
  }
  /**
   * 把型錄照片一張一張抓回來放進這篇文案。
   * 🔴 一次叫伺服器抓完 12 張會超時（2026-09-17 在 map-listings 踩過）—— 迴圈放這裡，一張一個請求，
   *    每抓好一張畫面就多一張縮圖，看得到進度。
   * 🔴 `setDraftImages` 一定要用函式版：迴圈裡連續改同一個 state，用閉包裡那份會讓後面幾張蓋掉前面的。
   * 圖片只存在他自己的瀏覽器（IndexedDB），跟他自己選的檔案走同一條路。
   */
  async function importPhotos() {
    const room = 10 - draftImages.length;
    if (room <= 0) return showToast("已經有 10 張了，先移掉幾張再帶", "warn");
    const list = impPhotos.slice(0, room);
    if (!list.length) return showToast(impPhotoNote ? `照片清單沒抓到：${impPhotoNote}。再按一次「帶入」` : "這一戶的型錄上沒有照片", "warn");
    if (!licensed) return showToast(`🔒 ${licenseHint}`, "bad");
    setPicBusy(true);
    setPicDone(0);
    setPicTotal(list.length);
    let failed = 0;
    for (let i = 0; i < list.length; i++) {
      try {
        const j = await importApi.photo(list[i]);
        if (!j.ok || !j.dataUrl) {
          failed++;
          continue;
        }
        const small = await resizeDataUrl(j.dataUrl);
        setDraftImages((prev) => (prev.length >= 10 ? prev : [...prev, { name: `型錄-${i + 1}`, dataUrl: small }]));
        setPicDone(i + 1);
      } catch {
        failed++;
      }
    }
    setPicBusy(false);
    const got = list.length - failed;
    showToast(failed ? `帶入 ${got} 張，${failed} 張失敗` : `已帶入 ${got} 張照片`, failed ? "warn" : "ok");
  }

  async function onPickImages(files: FileList | null) {
    if (!files) return;
    const room = 10 - draftImages.length;
    const picked = [...files].slice(0, Math.max(0, room));
    if (picked.length < files.length) showToast("最多 10 張圖片", "warn");
    const next: AdImage[] = [];
    for (const f of picked) {
      if (!/^image\//.test(f.type)) continue;
      next.push({ name: f.name, dataUrl: await fileToResizedDataUrl(f) });
    }
    setDraftImages((prev) => [...prev, ...next]);
  }
  /** 拖著把第 from 張換到第 to 張的位置；發佈會照這個順序一張一張上傳 */
  function moveImage(from: number, to: number) {
    if (from === to) return;
    setDraftImages((prev) => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  }
  function saveAd() {
    if (!draftText.trim() && !draftImages.length) return showToast("請先輸入內容或加圖片", "warn");
    const now = Date.now();
    if (editingAd) {
      setAds((prev) => prev.map((a) => (a.id === editingAd.id ? { ...a, title: draftTitle.trim() || "未命名文案", text: draftText, images: draftImages, updatedAt: now } : a)));
    } else {
      const a: Ad = { id: uid(), title: draftTitle.trim() || "未命名文案", text: draftText, images: draftImages, updatedAt: now };
      setAds((prev) => [a, ...prev]);
      setEditingAdId(a.id);
      setPubAdId(a.id);
    }
    showToast("文案已儲存", "ok");
  }
  function deleteAd(a: Ad) {
    if (!confirm(`刪除「${a.title}」？`)) return;
    setAds((prev) => prev.filter((x) => x.id !== a.id));
    if (editingAdId === a.id) newAd();
    showToast("已刪除", "ok");
  }

  // ── 社團 ──
  const [gName, setGName] = useState("");
  const [gUrl, setGUrl] = useState("");
  const [gNote, setGNote] = useState("");
  const [gBulk, setGBulk] = useState("");
  function addGroup() {
    const url = normalizeGroupUrl(gUrl);
    if (!url) return showToast("社團網址格式不正確，需要像 facebook.com/groups/xxxx", "bad");
    if (groups.some((g) => g.url === url)) return showToast("這個社團已經在清單裡", "warn");
    const g: Group = { id: uid(), name: gName.trim() || url.replace("https://www.facebook.com/groups/", "").replace(/\/$/, ""), url, note: gNote.trim(), enabled: true, lastResult: null };
    setGroups((prev) => [...prev, g]);
    setChecked((c) => new Set(c).add(g.id));
    setGName("");
    setGUrl("");
    setGNote("");
    showToast(`已新增：${g.name}`, "ok");
  }
  function bulkAddGroups() {
    let added = 0;
    const errors: string[] = [];
    const next = [...groups];
    const newChecked = new Set(checked);
    for (const line of gBulk.split(/\r?\n/)) {
      const t = line.trim();
      if (!t) continue;
      let name = "";
      let u = t;
      const m = t.match(/^(.*?)\s*[|,\t]\s*(\S*(?:facebook|fb)\.com\S*)$/i);
      if (m) {
        name = m[1];
        u = m[2];
      }
      const url = normalizeGroupUrl(u);
      if (!url) {
        errors.push(t);
        continue;
      }
      if (next.some((g) => g.url === url)) continue;
      const g: Group = { id: uid(), name: name.trim() || idFromGroupUrl(url), url, note: "", enabled: true, lastResult: null };
      next.push(g);
      newChecked.add(g.id);
      added++;
    }
    setGroups(next);
    setChecked(newChecked);
    setGBulk(errors.join("\n"));
    showToast(`新增 ${added} 個${errors.length ? `，${errors.length} 行格式不對` : ""}`, errors.length ? "warn" : "ok");
  }
  /* ── 從 FB 抓我加入的社團 ──
   * 外掛在他自己的 Chrome 裡開「你的社團」分頁、往下捲、收集社團名稱與網址回傳，
   * 這裡只負責讓他逐一勾選再加進清單。🔴 抓到的東西只留在瀏覽器，不進資料庫。 */
  const [scan, setScan] = useState<ScanState | null>(null);
  const [scanPick, setScanPick] = useState<Set<string>>(new Set());
  const [scanFilter, setScanFilter] = useState("");
  const scanning = scan?.status === "scanning";
  const groupByUrl = new Map(groups.map((g) => [g.url, g]));
  const scanGroups = scan?.groups || [];
  /**
   * 抓回來的社團標給哪個身分。FB 的「你的社團」是**現在登入的那個帳號**加入的社團，不同帳號加入的社團不一樣，
   * 所以抓回來就直接標給那個身分，發佈頁切到別的身分才不會整批都跑出來。
   * 沒特別選就跟著發佈頁選的身分（通常就是他現在登入的那個）。
   */
  const [scanIdentityPick, setScanIdentityPick] = useState<string>("");
  const scanIdentity = identities.find((i) => i.id === scanIdentityPick) || identities.find((i) => i.id === pubIdentityId) || null;
  /**
   * 掃到的社團「已經標給別的身分」時怎麼辦：
   *   "both"  也標給這次的身分（預設）——他 2026-10-09 看到帳號「黃小凱」抓到 142 個、32 個跟另一個身分重複被反灰，
   *           說「不同身分抓到的社團有重複，應該不能反灰，也要讓新的身分標註他也有這個社團」：FB 列在這個身分的
   *           「你的社團」裡就是它真的有加入，兩個身分都標、切到哪個都看得到。
   *   "leave" 不動它們（只標新抓到的跟沒標身分的）
   *   "move"  改標給這次的身分、拿掉原本的（原本標錯時用，例如 FB 沒切成粉專就抓）
   */
  const [scanSharedMode, setScanSharedMode] = useState<"leave" | "move" | "both">("both");
  /**
   * 這筆掃到的社團該怎麼處理：
   * "new" 還沒在清單裡；"update" 已經在清單裡，但這次掃到的可以順手更新它——名稱還是舊版 bug 存的代號（fixName）、
   * 還沒標給這次掃描的身分（tagIdentity）、或要從別的身分改標過來（moveIdentity）；"locked" 已經在清單裡、也沒東西要改，不能重複加
   * （sharedLeft＝它是因為「已標給別的身分、這次不動」才鎖住的，清單上標出來讓他知道）。
   */
  type ScanAction = { kind: "new" | "update" | "locked"; fixName: boolean; tagIdentity: boolean; moveIdentity: boolean; sharedLeft: boolean };
  function scanActionable(s: ScanGroup): ScanAction {
    const existing = groupByUrl.get(normalizeGroupUrl(s.url));
    if (!existing) return { kind: "new", fixName: false, tagIdentity: false, moveIdentity: false, sharedLeft: false };
    const newName = s.name.trim();
    const fixName = needsNameFix(existing) && !!newName && newName !== idFromGroupUrl(existing.url);
    const cur = existing.identityIds || [];
    const notMine = !!scanIdentity && !cur.includes(scanIdentity.id);
    const shared = notMine && cur.length > 0; // 已經標給別的身分
    const tagIdentity = notMine && (!shared || scanSharedMode === "both");
    const moveIdentity = shared && scanSharedMode === "move";
    const sharedLeft = shared && scanSharedMode === "leave";
    return { kind: fixName || tagIdentity || moveIdentity ? "update" : "locked", fixName, tagIdentity, moveIdentity, sharedLeft };
  }
  function scanActionLabel(a: ScanAction): string {
    const who = scanIdentity?.name || "(未命名)";
    return [a.fixName ? "補正名稱" : "", a.tagIdentity ? `標給「${who}」` : "", a.moveIdentity ? `改標給「${who}」` : ""].filter(Boolean).join("＋");
  }
  const scanNew = scanGroups.filter((s) => scanActionable(s).kind === "new");
  const scanUpdatable = scanGroups.filter((s) => scanActionable(s).kind === "update");
  const scanSharedLeft = scanGroups.filter((s) => scanActionable(s).sharedLeft).length;
  const scanShown = scanFilter.trim() ? scanGroups.filter((s) => s.name.toLowerCase().includes(scanFilter.trim().toLowerCase())) : scanGroups;

  // 抓回新的一批 → 預設幫他勾「還沒在清單裡」的，還有「已經在清單裡但可以順手更新」的（補名稱／標身分）
  const scanSeenAt = useRef<number>(0);
  useEffect(() => {
    if (!scan || scan.status !== "done" || !scan.groups || !scan.at || scanSeenAt.current === scan.at) return;
    scanSeenAt.current = scan.at;
    setScanPick(new Set(scan.groups.filter((s) => scanActionable(s).kind !== "locked").map((s) => s.id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scan]);

  async function startScan() {
    if (!extVersion) return showToast("沒偵測到外掛：請先安裝／更新「FB 社團廣告助手」，裝好後按 F5 重新整理這頁", "bad");
    if (!licensed) return showToast(`🔒 ${licenseHint}`, "bad");
    setScanPick(new Set());
    // 等外掛回話再說「已開分頁」：同事版沒授權時背景程式會拒絕，不能假裝開了
    const ack = await askExt("scan-start", { type: "fbq:scan-start", locale: settings.locale });
    if (!ack.ok) return showToast(ack.error || "外掛沒回應。到 chrome://extensions 按那張卡片的 ↻，回來重新整理這頁再試", "bad");
    setScan({ status: "scanning", found: 0 });
    showToast("已開一個 Facebook 分頁去抓，讓它留在前景跑完", "ok");
  }
  function clearScan() {
    window.postMessage({ type: "fbq:scan-clear" }, window.location.origin);
    setScan(null);
    setScanPick(new Set());
    setScanFilter("");
  }
  function importScanned() {
    const picked = scanGroups.filter((s) => scanPick.has(s.id));
    if (!picked.length) return showToast("沒有勾選任何社團", "warn");
    const next = [...groups];
    const newChecked = new Set(checked);
    let added = 0;
    let fixed = 0;
    let tagged = 0;
    let moved = 0;
    let dup = 0;
    for (const s of picked) {
      const url = normalizeGroupUrl(s.url);
      if (!url) continue;
      const idx = next.findIndex((g) => g.url === url);
      if (idx !== -1) {
        // 已經在清單裡——順手更新：名稱還是舊版 bug 存的代號就補成真名字（他自己改過的名稱不動）；
        // 還沒標給這次掃描的身分就補上（這個社團確實在這個帳號的「你的社團」裡）。其他欄位一律不碰。
        const a = scanActionable(s);
        if (a.kind !== "update") {
          dup++;
          continue;
        }
        let g = next[idx];
        if (a.fixName) {
          g = { ...g, name: s.name.trim() };
          fixed++;
        }
        if (a.tagIdentity && scanIdentity) {
          g = { ...g, identityIds: [...(g.identityIds || []), scanIdentity.id] };
          tagged++;
        } else if (a.moveIdentity && scanIdentity) {
          // 「改標給」：原本標錯身分——拿掉舊的、只留這次的
          g = { ...g, identityIds: [scanIdentity.id] };
          moved++;
        }
        next[idx] = g;
        continue;
      }
      const g: Group = {
        id: uid(),
        name: s.name.trim() || idFromGroupUrl(url),
        url,
        note: "從 FB 抓回來的",
        enabled: true,
        lastResult: null,
        identityIds: scanIdentity ? [scanIdentity.id] : [],
      };
      next.push(g);
      newChecked.add(g.id);
      added++;
    }
    setGroups(next);
    setChecked(newChecked);
    setScanPick(new Set());
    const parts = [`加入 ${added} 個`];
    if (fixed) parts.push(`補正 ${fixed} 個名稱`);
    if (tagged && scanIdentity) parts.push(`${tagged} 個標給「${scanIdentity.name || "(未命名)"}」`);
    if (moved && scanIdentity) parts.push(`${moved} 個改標給「${scanIdentity.name || "(未命名)"}」`);
    if (dup) parts.push(`${dup} 個本來就在清單裡`);
    if (scanSharedLeft) parts.push(`${scanSharedLeft} 個已標給別的身分、沒動`);
    showToast(parts.join("，"), added || fixed || tagged || moved ? "ok" : "warn");
  }

  function updateGroup(id: string, patch: Partial<Group>) {
    setGroups((prev) => prev.map((g) => (g.id === id ? { ...g, ...patch } : g)));
  }
  function removeGroup(id: string) {
    const g = groups.find((x) => x.id === id);
    if (g && !confirm(`刪除「${g.name}」？`)) return;
    setGroups((prev) => prev.filter((x) => x.id !== id));
    setChecked((c) => {
      const n = new Set(c);
      n.delete(id);
      return n;
    });
  }
  // 一次把「沒標身分」的社團全部標給某個身分——好幾個帳號、幾十個社團時一個一個勾太慢。
  // 只動沒標的；已經標過的（不管標誰）一律不碰。
  const [bulkTagPick, setBulkTagPick] = useState<string>("");
  const bulkTagIdentity = identities.find((i) => i.id === bulkTagPick) || identities.find((i) => i.id === pubIdentityId) || null;
  const untaggedGroups = groups.filter((g) => !g.identityIds || g.identityIds.length === 0);
  function tagUntaggedTo(it: Identity) {
    if (!untaggedGroups.length) return;
    const who = it.name || "(未命名)";
    const n = untaggedGroups.length;
    if (!confirm(`把沒標身分的 ${n} 個社團全部標給「${who}」？標了以後它們就只在這個身分底下出現（每個社團的「哪個身分」之後還是可以再改）。`)) return;
    setGroups((prev) => prev.map((g) => (!g.identityIds || g.identityIds.length === 0 ? { ...g, identityIds: [it.id] } : g)));
    // 從發佈頁按的話，剛標過來的社團順手勾起來（他就是為了發它們才標的）
    if (it.id === pubIdentityId) setChecked((c) => new Set([...c, ...untaggedGroups.filter((g) => g.enabled).map((g) => g.id)]));
    showToast(`已把 ${n} 個社團標給「${who}」`, "ok");
  }
  function bulkTagUntagged() {
    if (bulkTagIdentity) tagUntaggedTo(bulkTagIdentity);
  }
  // 反過來：把某個身分從所有社團拿掉——標錯時用（例如 FB 沒切成粉專身分就抓，把帳號的社團整批標給了粉專），
  // 一次清掉再重抓，不用 33 個一個一個取消勾。
  const taggedWithBulk = bulkTagIdentity ? groups.filter((g) => (g.identityIds || []).includes(bulkTagIdentity.id)) : [];
  function bulkUntag() {
    if (!bulkTagIdentity || !taggedWithBulk.length) return;
    const who = bulkTagIdentity.name || "(未命名)";
    const n = taggedWithBulk.length;
    const willBeBlank = taggedWithBulk.filter((g) => (g.identityIds || []).length === 1).length;
    const warn = willBeBlank ? `\n\n其中 ${willBeBlank} 個拿掉後就沒標任何身分＝不會出現在任何身分的發佈頁，要再標給別的身分才會出現。` : "";
    if (!confirm(`把「${who}」從 ${n} 個社團拿掉？${warn}`)) return;
    const id = bulkTagIdentity.id;
    setGroups((prev) => prev.map((g) => ((g.identityIds || []).includes(id) ? { ...g, identityIds: (g.identityIds || []).filter((x) => x !== id) } : g)));
    showToast(`已把「${who}」從 ${n} 個社團拿掉`, "ok");
  }

  // ── 發佈 ──
  const [pubAdId, setPubAdId] = useState<string>("");
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const checkedInit = useRef(false);
  const pubIdentity = identities.find((i) => i.id === pubIdentityId) || null;
  /**
   * 發佈頁列哪些社團：兩個以上身分時**只列標給這個身分的**（他 2026-10-09 說「切到不同身分時下方只出現該身分的社團，
   * 不要出現另一個身分的」——之前「沒標身分的每個身分都出現」就是混在一起的來源），沒標身分的不列在任何身分底下，
   * 下面另外提示有幾個、可一鍵標給目前身分。只有一個身分（或還沒建身分）時不用標，全部都列。
   */
  const groupsForIdentity = (idId: string) => (identities.length <= 1 ? groups : groups.filter((g) => !!idId && (g.identityIds || []).includes(idId)));
  const visibleGroups = groupsForIdentity(pubIdentityId);
  const hiddenUntagged = identities.length > 1 ? untaggedGroups.length : 0;
  useEffect(() => {
    if (!loaded || checkedInit.current) return;
    checkedInit.current = true;
    if (!pubAdId && ads[0]) setPubAdId(ads[0].id);
    if (!pubIdentityId && identities[0]) setPubIdentityId(identities[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);
  // 換身分 → 重新預選那個身分底下、啟用中的社團（不同帳號加入的社團不一樣）
  useEffect(() => {
    if (!loaded) return;
    setChecked(new Set(groupsForIdentity(pubIdentityId).filter((g) => g.enabled).map((g) => g.id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pubIdentityId, loaded]);
  const pubAd = ads.find((a) => a.id === pubAdId) || null;
  /** 真正會貼到 FB 的內容＝這一戶的文案 ＋ 固定尾段。預覽跟發佈用同一個值，看到什麼就發什麼。 */
  const finalText = pubAd ? withTail(pubAd.text, settings.tailText) : "";
  const checkedCount = visibleGroups.filter((g) => checked.has(g.id)).length;

  // 進度區的每一列可以直接當「下一次要發哪些」的勾選（他 2026-10-07 要的：中斷停止後，下次能自己選從哪邊、哪幾個開始）。
  // 勾的就是上面「3. 勾選社團」那個 checked，所以勾完按「開始發佈」就接著發，不用另外一條流程。
  const pickFrom = (i: number) => {
    if (!progress) return;
    const ids = progress.groupIds.slice(i);
    setChecked(new Set(ids));
    showToast(`已勾 ${ids.length} 個（從「${progress.groupNames[ids[0]] || ids[0]}」到最後），按上面的「▶ 開始發佈」接著發`, "ok");
  };
  const pickUnfinished = () => {
    if (!progress) return;
    const ids = progress.groupIds.filter((id, i) => {
      const r = progress.results[i];
      return !r || (r.status !== "posted" && r.status !== "pending");
    });
    setChecked(new Set(ids));
    showToast(ids.length ? `已勾 ${ids.length} 個還沒發成功的，按上面的「▶ 開始發佈」接著發` : "這一批都發出去了，沒有要補的", ids.length ? "ok" : "warn");
  };

  async function launch() {
    if (!extVersion) return showToast("沒偵測到外掛：請先安裝「FB 社團廣告助手」，裝好後按 F5 重新整理這頁", "bad");
    if (!pubAd) return showToast("請先選一版廣告文案", "warn");
    if (!pubAd.text.trim() && !pubAd.images.length) return showToast("這版文案沒有內容", "warn");
    if (!pubIdentity) return showToast("請先選發文身分（沒有的話到「設定」新增）", "warn");
    const picked = visibleGroups.filter((g) => checked.has(g.id));
    if (!picked.length) return showToast("請至少勾選一個社團", "warn");
    if (
      pubIdentity.kind === "account" &&
      !confirm(`這批要用「${pubIdentity.name}」這個帳號發。請先確認 Chrome 目前登入的就是它（工具不會、也不能替你切換帳號）。現在就是這個帳號嗎？`)
    )
      return;
    // 固定尾段裡有被截斷的連結就先問一次 —— 發出去是死連結，客戶點不到
    const bad = truncatedLinks(finalText);
    if (bad.length && !confirm(`固定尾段裡有 ${bad.length} 條連結是截斷的（… 結尾），發出去客戶點不開：\n\n${bad.join("\n")}\n\n到「設定 → 固定尾段」貼完整網址比較好。仍要照發嗎？`))
      return;

    const ack = await launchJob(pubAd, pubIdentity, picked);
    if (ack.ok) {
      showToast("已交給外掛，正在開第一個社團…到那個分頁操作", "ok");
    } else {
      // 同事版沒授權、後台資料格式不對…外掛會講原因；完全沒回話才是外掛沒載好
      showToast(ack.error || "外掛沒回應。到 chrome://extensions 按那張卡片的 ↻，回來重新整理這頁再試", "bad");
    }
  }
  /**
   * 把一批（哪篇文案、哪個身分、哪些社團）交給外掛。手動按「開始發佈」和「⏰ 排程」時間到了都走這裡。
   * unattended＝排程發的：沒有人在旁邊按「發佈」，所以一律自動發佈（不看設定裡那個開關）。
   */
  async function launchJob(
    ad: { title: string; text: string; images: { dataUrl: string }[] },
    identity: { name: string; kind: "page" | "account" },
    picked: { id: string; name: string; url: string }[],
    unattended = false,
  ): Promise<{ ok: boolean; error?: string }> {
    currentAdTitle.current = ad.title;
    currentAdSnippet.current = adSnippetOf(ad.text);
    currentIdentityName.current = identity.name;
    const payload = {
      v: 1,
      pageName: identity.name, // 舊版外掛只認 pageName，留著相容
      identity: { name: identity.name, kind: identity.kind },
      locale: settings.locale,
      dailyLimit: settings.dailyLimit,
      autoPost: unattended || !!settings.autoPost,
      autoGapSec: Math.max(0, Number(settings.autoGapSec) || 0),
      autoGapMode: settings.autoGapMode === "random" ? "random" : "fixed",
      autoGapMin: Math.max(0, Number(settings.autoGapMin) || 0),
      autoGapMax: Math.max(0, Number(settings.autoGapMax) || 0),
      requirePageIdentity: true,
      // title／snippet 只給背景程式存進「發佈進度」、讓發佈紀錄認得出這批是哪篇文案，不是外掛填表要用的東西
      ad: { text: withTail(ad.text, settings.tailText), images: ad.images.map((im) => im.dataUrl), title: ad.title, snippet: currentAdSnippet.current },
      groups: picked.map((g) => ({ id: g.id, name: g.name, url: g.url })),
    };
    const ack = await askExt("launch", { type: "fbq:launch", payload });
    if (ack.ok) setRunning(true);
    return ack;
  }
  /** 丟訊息給外掛（bridge.js 轉給背景程式）並等它回 fbq:ack；5 秒沒回就當沒裝好 */
  function askExt(action: string, msg: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        window.removeEventListener("message", onAck);
        resolve({ ok: false });
      }, 5000);
      function onAck(ev: MessageEvent) {
        if (ev.source !== window || !ev.data || ev.data.type !== "fbq:ack" || ev.data.action !== action) return;
        clearTimeout(timer);
        window.removeEventListener("message", onAck);
        resolve({ ok: !!ev.data.ok, error: typeof ev.data.error === "string" ? ev.data.error : undefined });
      }
      window.addEventListener("message", onAck);
      window.postMessage(msg, window.location.origin);
    });
  }
  async function stop() {
    window.postMessage({ type: "fbq:stop" }, window.location.origin);
    showToast("已送出停止", "warn");
  }

  // ── 刪除貼文（2026-11-05 他說「物件賣出就必須刪除發過的文章，粉專要進社團一個一個編輯刪除太花時間」）──
  // 來源二選一：發佈紀錄的某一批（最準：那批當時發到哪些社團、文案開頭是什麼都記著）／廣告文案（自己勾社團）。
  // 外掛在每個社團找「這個身分發的、開頭跟文案一樣」的貼文，兩個條件都對才刪；審核中的貼文不在牆上，刪不到。
  const [delSourceKey, setDelSourceKey] = useState<string>(""); // "h:<紀錄id>" ／ "a:<文案id>"
  const [delIdentityId, setDelIdentityId] = useState<string>("");
  const [delChecked, setDelChecked] = useState<Set<string>>(new Set());
  const delHistoryJobs = history.filter((j) => (j.kind ?? "post") === "post" && !!j.adSnippet && j.results.some((r) => r.status === "posted" || r.status === "pending"));
  const delSourceJob = delSourceKey.startsWith("h:") ? delHistoryJobs.find((j) => j.id === delSourceKey.slice(2)) || null : null;
  const delSourceAd = delSourceKey.startsWith("a:") ? ads.find((a) => a.id === delSourceKey.slice(2)) || null : null;
  const delIdentity = identities.find((i) => i.id === delIdentityId) || null;
  // 第三種來源「自己打關鍵字」（2026-11-05 他說：同事重裝過外掛、舊紀錄跟文案都沒了，要能打關鍵字找自己發過的文來刪）：
  // 外掛一樣只看這個身分發的貼文、文字含關鍵字的才刪，所以關鍵字要能指到那一戶（案名＋格局那種），別只打「三房」。
  const delIsKeyword = delSourceKey === "k";
  const [delKeyword, setDelKeyword] = useState<string>("");
  const delKeywordNorm = delKeyword.replace(/[\p{S}\p{C}\p{M}]/gu, "").replace(/\s+/g, " ").trim().slice(0, 20);
  /** 這次要比對的字（外掛那邊再 normText 一次、取前 20 字、看貼文文字有沒有「包含」它） */
  const delSnippet = delIsKeyword ? delKeyword.trim() : delSourceJob ? String(delSourceJob.adSnippet || "").replace(/…$/, "") : delSourceAd ? matchSnippetOf(delSourceAd.text) : "";
  const delSnippetShown = delIsKeyword ? delKeywordNorm : matchSnippetOf(delSnippet);
  /** 這次列哪些社團：紀錄那批＝當時發過的那些（帶當時的結果）；文案＝這個身分底下的社團 */
  // 🔴 2026-12-07 他回報「11/6 安排刪聯悅聚，海線人動起來還有那篇」：同一篇廣告分好幾批發，從「紀錄某一批」刪只列那一批的社團，
  //    11/2 另一批發到的社團根本不在清單裡。現在把「同一篇（開頭一樣）、同一個身分」的每一批都算進來：
  //    delEverPosted＝這篇在哪些社團發成功過（任何一批）；紀錄來源的清單＝選的那批＋其他批；文案來源的預勾也看它，不再只看社團「上次結果」。
  const delEverPosted = new Map<string, { status: string; name: string }>();
  let delOtherBatches = 0; // 除了選的那一批，還有幾批發過同一篇
  if (!delIsKeyword && delSnippetShown) {
    for (const j of history) {
      if ((j.kind ?? "post") !== "post" || !j.adSnippet) continue;
      if (matchSnippetOf(String(j.adSnippet).replace(/…$/, "")) !== delSnippetShown) continue;
      if (delIdentity && j.identityName && j.identityName !== delIdentity.name) continue;
      let hit = false;
      for (const r of j.results) {
        if (r.status !== "posted" && r.status !== "pending") continue;
        hit = true;
        const cur = delEverPosted.get(r.groupId);
        if (!cur || (cur.status !== "posted" && r.status === "posted")) delEverPosted.set(r.groupId, { status: r.status, name: r.groupName });
      }
      if (hit && (!delSourceJob || j.id !== delSourceJob.id)) delOtherBatches++;
    }
  }
  /** 「這個身分的全部社團都找一遍」：不管紀錄上有沒有發過，全部列出來全勾（紀錄被清過、換過電腦、手動發的都刪得到；沒這篇的社團只會回「沒找到」） */
  const [delWide, setDelWide] = useState(false);
  type DelGroup = { id: string; name: string; url: string; status: string; missing: boolean; other?: boolean };
  const delGroups: DelGroup[] = (() => {
    const out: DelGroup[] = [];
    const have = new Set<string>();
    const push = (g: DelGroup) => {
      if (have.has(g.id)) return;
      have.add(g.id);
      out.push(g);
    };
    if (delSourceJob) {
      for (const r of delSourceJob.results) {
        const g = groups.find((x) => x.id === r.groupId);
        const ever = delEverPosted.get(r.groupId);
        push({ id: r.groupId, name: g?.name || r.groupName, url: g?.url || "", status: r.status === "posted" || r.status === "pending" ? r.status : ever?.status || r.status, missing: !g });
      }
      for (const [gid, ever] of delEverPosted) {
        const g = groups.find((x) => x.id === gid);
        push({ id: gid, name: g?.name || ever.name, url: g?.url || "", status: ever.status, missing: !g, other: true });
      }
    }
    if (!delSourceJob || delWide) {
      for (const g of groupsForIdentity(delIdentityId)) push({ id: g.id, name: g.name, url: g.url, status: delEverPosted.get(g.id)?.status || g.lastResult?.status || "", missing: false });
    }
    return out;
  })();
  // 預勾：紀錄那批／文案＝這篇在那個社團發成功過（任何一批）或上次結果是已發佈／待審核；關鍵字、「全部都找一遍」＝有網址的全勾（外掛沒找到就記「沒找到」，不會亂刪）
  const delDefaultIds = (list: DelGroup[]) =>
    list.filter((g) => !g.missing && (delIsKeyword ? g.url !== "" : g.status === "posted" || g.status === "pending" || delEverPosted.has(g.id))).map((g) => g.id);
  const delAllIds = (list: DelGroup[]) => list.filter((g) => !g.missing && g.url !== "").map((g) => g.id);
  // 換來源：紀錄那批 → 身分跟著那批、預勾當時發成功的；文案 → 預勾上次結果是已發佈的
  useEffect(() => {
    if (!loaded) return;
    if (delSourceJob) {
      const byName = identities.find((i) => i.name === delSourceJob.identityName);
      if (byName && byName.id !== delIdentityId) setDelIdentityId(byName.id);
      else if (!byName && !delIdentityId && identities[0]) setDelIdentityId(identities[0].id);
    } else if (!delIdentityId && identities[0]) setDelIdentityId(identities[0].id);
    setDelWide(false);
    setDelChecked(new Set(delDefaultIds(delGroups)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [delSourceKey, loaded]);
  // 身分換了（含「選了紀錄那批 → 身分跟著那批」那一下）：其他批次要照新身分重算，所以紀錄來源也要重勾
  useEffect(() => {
    if (!loaded) return;
    setDelChecked(new Set(delWide ? delAllIds(delGroups) : delDefaultIds(delGroups)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [delIdentityId]);
  // 按了「全部社團都找一遍」：清單長出來之後全勾
  useEffect(() => {
    if (!loaded || !delWide) return;
    setDelChecked(new Set(delAllIds(delGroups)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [delWide]);
  const delPicked = delGroups.filter((g) => delChecked.has(g.id) && !g.missing && g.url);

  async function launchDelete() {
    if (!extVersion) return showToast("沒偵測到外掛：請先安裝「FB 社團廣告助手」，裝好後按 F5 重新整理這頁", "bad");
    if (!delSourceJob && !delSourceAd && !delIsKeyword) return showToast("請先選要刪哪一篇（發佈紀錄的某一批、一版文案，或自己打關鍵字）", "warn");
    if (!delIdentity) return showToast("請選發文身分（貼文是誰發的，就用誰刪）", "warn");
    if (delIsKeyword && delKeywordNorm.length < 2) return showToast("關鍵字至少 2 個字（表情符號不算）", "warn");
    if (!delIsKeyword && delSnippetShown.length < 4) return showToast("這篇文案的開頭太短（去掉表情符號後不到 4 個字），外掛認不出是哪一則，請換一篇或改文案第一行", "warn");
    if (!delPicked.length) return showToast("請至少勾選一個社團", "warn");
    const how = delIsKeyword ? `文字含「${delSnippetShown}」` : `開頭是「${delSnippetShown}」`;
    if (
      !confirm(
        `要在 ${delPicked.length} 個社團裡，刪掉「${delIdentity.name}」發的、${how}的貼文。\n\n` +
          (delIsKeyword ? `⚠ 關鍵字模式：這個身分發過、只要文字含這幾個字的都會刪（同一戶的不同版本文案也算）。關鍵字太籠統會刪到別戶。\n\n` : "") +
          `刪掉的貼文（含底下的留言和心情）無法復原。外掛只刪作者和文字都對的，別人的貼文不會碰。\n\n確定開始？`,
      )
    )
      return;
    if (delIdentity.kind === "account" && !confirm(`這批要用「${delIdentity.name}」這個帳號刪。請先確認 Chrome 目前登入的就是它。現在就是這個帳號嗎？`)) return;
    const payload = {
      v: 1,
      identity: { name: delIdentity.name, kind: delIdentity.kind },
      identityUid: delIdentity.fbUid || "",
      locale: settings.locale,
      match: { snippet: delSnippet, query: delSnippetShown.slice(0, 12), kind: delIsKeyword ? "keyword" : "snippet" },
      adTitle: delIsKeyword ? `關鍵字：${delSnippetShown}` : delSourceJob ? delSourceJob.adTitle : delSourceAd ? delSourceAd.title : "",
      adSnippet: delIsKeyword ? delSnippetShown : delSourceJob ? delSourceJob.adSnippet || "" : delSourceAd ? adSnippetOf(delSourceAd.text) : "",
      confirmEach: !!settings.delConfirmEach,
      gapSec: Math.max(0, Number(settings.delGapSec) || 0),
      groups: delPicked.map((g) => ({ id: g.id, name: g.name, url: g.url })),
    };
    const ack = await askExt("del-launch", { type: "fbq:del-launch", payload });
    if (ack.ok) {
      setDelRunning(true);
      showToast("已交給外掛，刪除開在另一個視窗…那個視窗別縮小、別整個蓋住", "ok");
    } else {
      showToast(ack.error || "外掛沒回應。到 chrome://extensions 按那張卡片的 ↻（刪除貼文要 1.6.0 以上），回來重新整理這頁再試", "bad");
    }
  }
  async function stopDelete() {
    window.postMessage({ type: "fbq:del-stop" }, window.location.origin);
    showToast("已送出停止", "warn");
  }
  /** 發佈紀錄裡的某一批 →「刪除貼文」頁、來源選好、社團預勾當時發成功的 */
  function deleteFromJob(j: HistoryJob) {
    setDelSourceKey("h:" + j.id);
    setTab("delete");
  }

  const badge = (status: string) => {
    const [label, cls] = STATUS_LABEL[status] || [status, "muted"];
    return <span className={`${styles.badge} ${styles["b_" + cls] || ""}`}>{label}</span>;
  };

  if (!loaded) return <p className={styles.hint}>載入中…</p>;

  const tabs: [typeof tab, string][] = [
    ["publish", "🚀 發佈"],
    ["schedule", "⏰ 排程"],
    ["posts", "📝 廣告文案"],
    ["groups", "👥 社團清單"],
    ["history", "📜 發佈紀錄"],
    ["delete", "🗑️ 刪除貼文"],
    ["settings", "⚙️ 設定"],
  ];
  const missing: string[] = [];
  if (!ads.length) missing.push("到「廣告文案」寫一版廣告");
  if (!groups.length) missing.push("到「社團清單」加入社團");
  if (!identities.length) missing.push("到「設定」新增發文身分（粉專或帳號，可以多個）");
  if (!extVersion && mode === "admin") missing.push("安裝「FB 社團廣告助手」外掛（裝法在設定頁）");
  if (!licensed) missing.push("在最上面貼授權碼、按「儲存並驗證」");

  return (
    <div className={styles.wrap}>
      <div className={styles.statusbar}>
        <span>
          <span className={`${styles.dot} ${extVersion ? styles.dotOn : ""}`} />
          {extVersion ? `外掛已安裝 v${extVersion}` : "未偵測到外掛"}
        </span>
        {mode === "extension" && !licensed && <span className={styles.warnText}>🔒 {licenseHint}</span>}
        <span>今日已發：<b>{progress?.today ?? 0}</b> / {settings.dailyLimit > 0 ? settings.dailyLimit : "不限"}</span>
      </div>

      <div className={styles.tabs}>
        {tabs.map(([k, label]) => (
          <button key={k} type="button" className={`${styles.chip} ${tab === k ? styles.chipOn : ""}`} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </div>

      {/* ── 排程 ──（一直掛著、只是不在這個分頁時藏起來：計時器在裡面，卸載了時間到就不會發） */}
      <div hidden={tab !== "schedule"}>
        <FbSchedule
          loaded={loaded}
          ads={ads}
          identities={identities}
          groupsForIdentity={groupsForIdentity}
          dailyLimit={settings.dailyLimit}
          extVersion={extVersion}
          busy={running || delRunning}
          progress={progress}
          launchJob={(ad, identity, picked) => launchJob(ad, identity, picked, true)}
          showToast={showToast}
        />
      </div>

      {/* ── 發佈 ── */}
      {tab === "publish" && (
        <>
          {missing.length > 0 && (
            <section className={`${styles.card} ${styles.warnCard}`}>
              <b>開始之前：</b>
              <ol className={styles.ol}>
                {missing.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ol>
            </section>
          )}
          <div className={styles.grid2}>
            <section className={styles.card}>
              <h2 className={styles.h2}>1. 選一版廣告</h2>
              <select className={styles.input} value={pubAdId} onChange={(e) => setPubAdId(e.target.value)}>
                {ads.length ? (
                  ads.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.title}
                      {a.images.length ? `（${a.images.length} 張圖）` : ""}
                    </option>
                  ))
                ) : (
                  <option value="">（請先建立文案）</option>
                )}
              </select>
              {pubAd ? (
                <div className={styles.preview}>
                  {/* 預覽＝真正會貼出去的全文（含固定尾段），所見即所發 */}
                  <div className={styles.pre}>{finalText}</div>
                  {settings.tailText.trim() && <p className={styles.hintInline}>↑ 尾段是「設定」裡的固定尾段，每則自動接上。</p>}
                  {pubAd.images.length > 0 && (
                    <div className={styles.thumbsSm}>
                      {pubAd.images.map((im, i) => (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img key={i} src={im.dataUrl} alt="" />
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <p className={styles.hint}>尚未選擇文案</p>
              )}
            </section>
            <section className={styles.card}>
              <h2 className={styles.h2}>2. 用哪個身分發</h2>
              {identities.length ? (
                <>
                  <select className={styles.input} value={pubIdentityId} onChange={(e) => setPubIdentityId(e.target.value)}>
                    {identities.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name}（{i.kind === "page" ? "粉專" : "帳號"}）
                      </option>
                    ))}
                  </select>
                  {pubIdentity?.kind === "account" ? (
                    <p className={styles.warnText}>
                      ⚠ 這是<b>另一個 FB 帳號</b>。發之前請先自己把 Chrome 切到登入「{pubIdentity.name}」的那個視窗
                      （工具不會也不能替你登入或切帳號）。外掛會在每個社團先認人，對不上就停下來問你，不會用錯帳號發出去。
                    </p>
                  ) : (
                    <p className={styles.hint}>粉專身分外掛會自己在發文視窗切好；切不過去會停下來問你，不會硬發。</p>
                  )}
                  {pubIdentity?.note && <p className={styles.hint}>備註：{pubIdentity.note}</p>}
                  <p className={styles.hint}>
                    每天最多發 <b>{settings.dailyLimit > 0 ? `${settings.dailyLimit} 個社團` : "不限"}</b>
                    （<b>每個身分分開算</b>，可到設定改）。同一篇短時間發太多社團容易被判定垃圾訊息。
                  </p>
                  <p className={styles.hint}>
                    {settings.autoPost ? (
                      <>
                        ⚡ <b>自動發佈已開</b>：外掛填好會自己按「發佈」、
                        {settings.autoGapMode === "random"
                          ? `每次隨機等 ${Math.min(settings.autoGapMin, settings.autoGapMax)}～${Math.max(settings.autoGapMin, settings.autoGapMax)} 秒`
                          : `等 ${settings.autoGapSec} 秒`}
                        換下一個社團，發完到「發佈紀錄」檢查。
                        身分對不上、文案沒填完整、圖片沒上傳好、Facebook 說不能發——這幾種會停下來等你，不會硬發。那個 Facebook 分頁可以切走或縮小去做別的事（換社團時也不會再把它搶到最前面），但別關掉它、電腦別睡著。
                      </>
                    ) : (
                      <>外掛填好會停下來等你自己按「發佈」。想讓它自己按，到「設定」打開「自動按發佈」。</>
                    )}
                  </p>
                </>
              ) : (
                <p className={styles.hint}>還沒有發文身分，請到「設定」新增（可以放 2～3 個粉專或帳號）。</p>
              )}
            </section>
          </div>

          <section className={styles.card}>
            <div className={styles.between}>
              <h2 className={styles.h2}>
                3. 勾選社團{" "}
                <span className={styles.hintInline}>
                  （已勾 {checkedCount} / {visibleGroups.length}
                  {pubIdentity ? `，${pubIdentity.name} 的社團` : ""}）
                </span>
              </h2>
              <div>
                <button type="button" className={styles.btnSm} onClick={() => setChecked(new Set(visibleGroups.filter((g) => g.enabled && !isPosted(g)).map((g) => g.id)))}>
                  勾選未發佈的（{visibleGroups.filter((g) => g.enabled && !isPosted(g)).length}）
                </button>
                <button type="button" className={styles.btnSm} onClick={() => setChecked(new Set(visibleGroups.filter((g) => g.enabled).map((g) => g.id)))}>
                  全選啟用中
                </button>
                <button type="button" className={styles.btnSm} onClick={() => setChecked(new Set())}>
                  全部取消
                </button>
              </div>
            </div>
            {visibleGroups.length ? (
              <div className={styles.checklist}>
                {visibleGroups.map((g) => (
                  <label key={g.id} className={`${styles.checkItem} ${g.enabled ? "" : styles.disabled}`}>
                    <input
                      type="checkbox"
                      checked={checked.has(g.id)}
                      onChange={(e) =>
                        setChecked((c) => {
                          const n = new Set(c);
                          if (e.target.checked) n.add(g.id);
                          else n.delete(g.id);
                          return n;
                        })
                      }
                    />
                    <span className={styles.ciName}>{g.name}</span>
                    {g.lastResult && badge(g.lastResult.status)}
                  </label>
                ))}
              </div>
            ) : (
              <p className={styles.hint}>
                {groups.length
                  ? `「${pubIdentity?.name ?? ""}」底下還沒有社團。到「社團清單」把社團標給這個身分，或先在 Facebook 切成它、再「從 FB 抓我加入的社團」。`
                  : "還沒有社團，請到「社團清單」新增。"}
              </p>
            )}
            {hiddenUntagged > 0 && pubIdentity && (
              <p className={styles.warnText}>
                另有 <b>{hiddenUntagged}</b> 個社團還沒標身分，所以沒列在這裡（有兩個以上身分時，沒標的不會出現在任何身分底下）。{" "}
                <button type="button" className={styles.btnSm} onClick={() => tagUntaggedTo(pubIdentity)}>
                  全部標給「{pubIdentity.name || "(未命名)"}」
                </button>{" "}
                只有一部分是它的，到「社團清單」逐一勾「哪個身分」。
              </p>
            )}
          </section>

          <div className={styles.actions}>
            <button type="button" className={styles.runBig} onClick={launch} disabled={running || !licensed}>
              ▶ 開始發佈
            </button>
            {running && (
              <button type="button" className={styles.btnDanger} onClick={stop}>
                ■ 停止
              </button>
            )}
          </div>

          {progress && (progress.results.length > 0 || progress.status === "running") && (
            <section className={styles.card}>
              <div className={styles.between}>
                <h2 className={styles.h2}>
                  進度 {badge(progress.status === "running" ? "filling" : progress.status)}
                </h2>
                <span className={styles.hintInline}>
                  {progress.results.filter((r) => r.status === "posted").length} 已發 ·{" "}
                  {progress.results.filter((r) => r.status === "skipped").length} 跳過 ·{" "}
                  {progress.results.filter((r) => r.status === "failed").length} 失敗
                </span>
              </div>
              <div className={styles.progressBar}>
                <div className={styles.progressFill} style={{ width: `${progress.total ? Math.round((progress.results.filter((r) => r).length / progress.total) * 100) : 0}%` }} />
              </div>
              {progress.status !== "running" && (
                <div className={styles.actions} style={{ marginTop: 0 }}>
                  <span className={styles.hint}>要接著發：勾下面的社團，或按某一列的「從這裡開始」，再按上面的「▶ 開始發佈」。</span>
                  <button type="button" className={styles.btnSm} onClick={pickUnfinished}>
                    勾還沒發成功的
                  </button>
                  <button type="button" className={styles.btnSm} onClick={() => setChecked(new Set())}>
                    全部不勾
                  </button>
                </div>
              )}
              <ul className={styles.results}>
                {progress.groupIds.map((id, i) => {
                  const r = progress.results[i];
                  const name = progress.groupNames[id] || id;
                  const st = r ? r.status : progress.status === "running" && progress.index === i ? "filling" : progress.status === "running" ? "waiting" : "skipped";
                  const picked = checked.has(id);
                  return (
                    <li key={id} className={`${st === "filling" ? styles.rowActive : ""} ${picked && !running ? styles.rowPick : ""}`}>
                      <input
                        type="checkbox"
                        title="勾起來＝下一次「開始發佈」要發這個"
                        disabled={running}
                        checked={picked}
                        onChange={(e) =>
                          setChecked((c) => {
                            const n = new Set(c);
                            if (e.target.checked) n.add(id);
                            else n.delete(id);
                            return n;
                          })
                        }
                      />
                      {badge(st)}
                      <b>{name}</b>
                      <span className={styles.msg}>{r ? r.message : ""}</span>
                      {!running && (
                        <button type="button" className={styles.btnSm} title="勾這一個和它後面的全部" onClick={() => pickFrom(i)}>
                          從這裡開始
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
              {progress.status === "running" && <p className={styles.hint}>到 Facebook 分頁操作：核對內容 → 按「發佈」→ 按面板的「下一個社團」。</p>}
            </section>
          )}
        </>
      )}

      {/* ── 廣告文案 ── */}
      {tab === "posts" && (
        <div className={styles.gridSide}>
          <section className={styles.card}>
            <div className={styles.between}>
              <h2 className={styles.h2}>已儲存</h2>
              <button type="button" className={styles.btnSm} onClick={newAd}>
                ＋ 新文案
              </button>
            </div>
            <ul className={styles.items}>
              {ads.length ? (
                ads.map((a) => (
                  <li key={a.id} className={editingAdId === a.id ? styles.itemActive : ""} onClick={() => editAd(a)}>
                    <b>{a.title}</b>
                    <div className={styles.tiny}>
                      {fmt(a.updatedAt)}
                      {a.images.length ? ` · ${a.images.length} 張圖` : ""}
                    </div>
                    <div className={`${styles.tiny} ${styles.clamp}`}>{a.text.slice(0, 50)}</div>
                  </li>
                ))
              ) : (
                <li className={styles.hint}>還沒有文案</li>
              )}
            </ul>
          </section>
          <section className={styles.card}>
            <h2 className={styles.h2}>{editingAd ? "編輯文案" : "新文案"}</h2>
            <label className={styles.lbl}>從太平洋或愛屋帶入（貼分享連結、物件連結、S 編號，或合約書上的委託編號）</label>
            <div className={styles.impRow}>
              <input
                className={styles.input}
                value={impInput}
                onChange={(e) => setImpInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    importFromHouseol();
                  }
                }}
                placeholder="prim.pacific.com.tw/s/… 分享連結、S 編號、委託編號（AA／AK／AD 開頭），或愛屋連結／案號"
                spellCheck={false}
              />
              <button type="button" className={styles.btnSm} onClick={importFromHouseol} disabled={impBusy || !licensed}>
                {impBusy ? "讀取中…" : "帶入"}
              </button>
            </div>
            <p className={styles.hint}>
              會帶入<b>案名、開價、路名、格局、登記坪數、主＋附屬、樓別/樓高、屋齡、車位與車位型式、環境特色</b>，帶進來就是可以改的草稿。
              地址只到路名（型錄本來就沒有門牌號）。
            </p>
            {impMissing.length > 0 && <p className={styles.warnText}>沒讀到：{impMissing.join("、")} —— 這幾項要自己補或刪掉那一行。</p>}
            {impPhotos.length > 0 && (
              <div className={styles.actions}>
                <button type="button" className={styles.btnSm} onClick={importPhotos} disabled={picBusy || draftImages.length >= 10 || !licensed}>
                  {picBusy ? `抓照片中… ${picDone}/${picTotal}` : `📷 帶入型錄照片（${impPhotos.length} 張）`}
                </button>
                <span className={styles.hintInline}>
                  {draftImages.length >= 10 ? "已經 10 張了" : `最多再帶 ${10 - draftImages.length} 張，會接在現有圖片後面`}
                </span>
              </div>
            )}
            {impPhotos.length === 0 && impPhotoNote && (
              <div className={styles.actions}>
                <span className={styles.hintInline}>📷 照片清單這次沒抓到：{impPhotoNote}。再按一次「帶入」就會補上照片</span>
              </div>
            )}
            <label className={styles.lbl}>標題（只給自己看，方便辨認）</label>
            <input className={styles.input} value={draftTitle} onChange={(e) => setDraftTitle(e.target.value)} placeholder="例：9月 梧棲藍線捷運宅" />
            <label className={styles.lbl}>貼文內容（只寫這一戶的部分）</label>
            <textarea className={styles.ta} rows={12} value={draftText} onChange={(e) => setDraftText(e.target.value)} placeholder="貼文文字，可換行、可用 emoji 與 #標籤" spellCheck={false} />
            <div className={styles.hintInline}>
              {[...draftText].length} 字
              {settings.tailText.trim() && <>　·　發佈時會自動接上<b>固定尾段</b>（電話／LINE／個人店鋪那一段），這裡不用再貼一次。</>}
            </div>
            <label className={styles.lbl}>圖片（最多 10 張，依順序上傳；可拖曳調整順序）</label>
            <input type="file" accept="image/*" multiple onChange={(e) => { onPickImages(e.target.files); e.currentTarget.value = ""; }} />
            {draftImages.length > 0 && (
              <div className={styles.thumbs}>
                {draftImages.map((im, i) => (
                  <div
                    key={i}
                    className={`${styles.thumb} ${dragImgIndex === i ? styles.thumbDragging : ""}`}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = "move";
                      setDragImgIndex(i);
                    }}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragImgIndex !== null) moveImage(dragImgIndex, i);
                      setDragImgIndex(null);
                    }}
                    onDragEnd={() => setDragImgIndex(null)}
                    title="拖曳可調整順序"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={im.dataUrl} alt="" draggable={false} />
                    <button type="button" onClick={() => setDraftImages((prev) => prev.filter((_, j) => j !== i))} title="移除">
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className={styles.actions}>
              <button type="button" className={styles.run} onClick={saveAd}>
                💾 儲存文案
              </button>
              {editingAd && (
                <button type="button" className={styles.btnDanger} onClick={() => deleteAd(editingAd)}>
                  刪除這篇
                </button>
              )}
            </div>
          </section>
        </div>
      )}

      {/* ── 社團清單 ── */}
      {tab === "groups" && (
        <>
          <section className={styles.card}>
            <h2 className={styles.h2}>從 FB 抓我加入的社團</h2>
            <p className={styles.hint}>
              按下去會開一個分頁到 Facebook 的「你的社團」，外掛自動往下捲，把你<b>已經加入</b>的社團名稱與網址收集回來，你在這裡逐一勾選要用哪些。
              只讀名稱與網址，<b>不會發文、不會加入或退出任何社團</b>；抓回來的清單只留在你自己的瀏覽器。
            </p>
            {identities.length > 1 ? (
              <>
                <div className={styles.impRow}>
                  <span className={styles.hint}>抓回來的社團標給：</span>
                  <select className={styles.input} value={scanIdentity?.id || ""} onChange={(e) => setScanIdentityPick(e.target.value)}>
                    {identities.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name || "(未命名)"}（{i.kind === "page" ? "粉專" : "帳號"}）
                      </option>
                    ))}
                  </select>
                </div>
                <div className={styles.impRow}>
                  <span className={styles.hint}>抓到的社團已經標給別的身分時：</span>
                  <select
                    className={styles.input}
                    value={scanSharedMode}
                    onChange={(e) => setScanSharedMode(e.target.value === "move" ? "move" : e.target.value === "both" ? "both" : "leave")}
                  >
                    <option value="both">也標給「{scanIdentity?.name || "(未命名)"}」（同一個社團兩個身分都加入了；預設）</option>
                    <option value="leave">不動它們（只標新抓到的和沒標身分的）</option>
                    <option value="move">改標給「{scanIdentity?.name || "(未命名)"}」、拿掉原本的（原本標錯身分時用）</option>
                  </select>
                </div>
                <p className={styles.hint}>
                  FB 的「你的社團」列的是<b>現在用的那個身分</b>加入的社團：帳號跟粉專的清單不一樣。要抓<b>粉專</b>的社團，先在 Facebook 右上角把個人檔案切換成那個粉專再按抓取；
                  要抓<b>帳號</b>的，切回個人帳號再抓。標好以後，發佈頁切到哪個身分就只會列它的社團；沒標身分的不會列在任何身分底下。
                  同一個社團兩個身分都加入了的，重抓時兩個都會標，切到哪個身分都看得到它；忘了切身分就抓、標錯了，改選「改標給」或「不動它們」再抓一次。
                </p>
              </>
            ) : scanIdentity ? (
              <p className={styles.hint}>抓回來的社團會標給「{scanIdentity.name || "(未命名)"}」。</p>
            ) : null}
            {!extVersion && <p className={styles.warnText}>沒偵測到外掛。先到 chrome://extensions 安裝／更新「FB 社團廣告助手」，回來按 F5 再試。</p>}
            <div className={styles.actions}>
              <button type="button" className={styles.run} onClick={startScan} disabled={scanning || !extVersion || !licensed}>
                {scanning ? "抓取中…" : "從 FB 抓我加入的社團"}
              </button>
              {scan && !scanning && (
                <button type="button" className={styles.btnSm} onClick={clearScan}>
                  清掉這次結果
                </button>
              )}
            </div>
            {scanning && (
              <p className={styles.hint}>
                抓取中…已找到 <b>{scan?.found ?? 0}</b> 個。請讓那個 Facebook 分頁留在前景，捲完會自己停。
              </p>
            )}
            {scan?.status === "done" && scan.error && <p className={styles.warnText}>抓不到：{scan.error}</p>}
            {scan?.status === "done" && !scan.error && !scanGroups.length && (
              <p className={styles.warnText}>一個社團都沒抓到。到那個分頁確認開的是「你的社團」清單，自己往下捲一點，再按面板的「再抓一次」。</p>
            )}
            {scan?.status === "done" && !!scanGroups.length && (
              <>
                <p className={styles.hint}>
                  抓到 <b>{scanGroups.length}</b> 個，其中 <b>{scanNew.length}</b> 個還沒在你的清單裡
                  {scanUpdatable.length > 0 && (
                    <>
                      、<b>{scanUpdatable.length}</b> 個已經在清單裡但可以順手更新（補正名稱／標給這個身分）
                    </>
                  )}
                  {scanSharedLeft > 0 && (
                    <>
                      、<b>{scanSharedLeft}</b> 個已經標給別的身分（照上面選的「不動它們」，這次不會動）
                    </>
                  )}
                  {scan.stopped ? "（你按了停止，可能還沒捲完）" : ""}。
                  勾好按下面加入／更新；已經在清單裡也沒東西要改的會標「已有」，不會重複加。
                </p>
                <input className={styles.input} value={scanFilter} onChange={(e) => setScanFilter(e.target.value)} placeholder="篩選名稱…（例如：房屋）" />
                <div className={styles.actions}>
                  <button type="button" className={styles.btnSm} onClick={() => setScanPick(new Set(scanShown.filter((s) => scanActionable(s).kind !== "locked").map((s) => s.id)))}>
                    勾選還沒加入／可更新的
                  </button>
                  <button type="button" className={styles.btnSm} onClick={() => setScanPick(new Set())}>
                    全部不勾
                  </button>
                </div>
                <div className={`${styles.checklist} ${styles.scanList}`}>
                  {scanShown.map((s) => {
                    const action = scanActionable(s);
                    const locked = action.kind === "locked";
                    return (
                      <label key={s.id} className={`${styles.checkItem} ${locked ? styles.scanHave : ""}`} title={s.url}>
                        <input
                          type="checkbox"
                          disabled={locked}
                          checked={!locked && scanPick.has(s.id)}
                          onChange={(e) =>
                            setScanPick((p) => {
                              const n = new Set(p);
                              if (e.target.checked) n.add(s.id);
                              else n.delete(s.id);
                              return n;
                            })
                          }
                        />
                        <span className={styles.ciName}>{s.name}</span>
                        {locked && <span className={styles.scanTag}>{action.sharedLeft ? "已標給別的身分" : "已有"}</span>}
                        {action.kind === "update" && <span className={styles.scanTag}>{scanActionLabel(action)}</span>}
                      </label>
                    );
                  })}
                </div>
                {!scanShown.length && <p className={styles.hint}>沒有符合「{scanFilter}」的社團。</p>}
                <div className={styles.actions}>
                  <button type="button" className={styles.run} onClick={importScanned} disabled={!scanPick.size}>
                    加入／更新勾選的 {scanPick.size} 個社團
                  </button>
                </div>
              </>
            )}
          </section>
          <div className={styles.grid2}>
            <section className={styles.card}>
              <h2 className={styles.h2}>新增社團</h2>
              <label className={styles.lbl}>社團名稱</label>
              <input className={styles.input} value={gName} onChange={(e) => setGName(e.target.value)} placeholder="例：台中海線房屋交流" />
              <label className={styles.lbl}>社團網址</label>
              <input className={styles.input} value={gUrl} onChange={(e) => setGUrl(e.target.value)} placeholder="https://www.facebook.com/groups/xxxx" />
              <label className={styles.lbl}>備註</label>
              <input className={styles.input} value={gNote} onChange={(e) => setGNote(e.target.value)} placeholder="例：需管理員審核" />
              <div className={styles.actions}>
                <button type="button" className={styles.run} onClick={addGroup}>
                  ＋ 新增
                </button>
              </div>
            </section>
            <section className={styles.card}>
              <h2 className={styles.h2}>批次貼上</h2>
              <p className={styles.hint}>一行一個。可以只貼網址，或「名稱 | 網址」。</p>
              <textarea className={styles.ta} rows={7} value={gBulk} onChange={(e) => setGBulk(e.target.value)} placeholder={"台中房屋買賣 | https://www.facebook.com/groups/123456\nhttps://www.facebook.com/groups/haixian.house"} spellCheck={false} />
              <div className={styles.actions}>
                <button type="button" className={styles.run} onClick={bulkAddGroups}>
                  批次新增
                </button>
              </div>
            </section>
          </div>
          <section className={styles.card}>
            <h2 className={styles.h2}>
              所有社團 <span className={styles.hintInline}>{groups.length ? `（${groups.length} 個）` : ""}</span>
            </h2>
            <p className={styles.hint}>
              「啟用」關掉的社團不會出現在發佈頁的預設勾選。名稱與備註可直接改。
              {identities.length > 1 && <> 「哪個身分」勾起來，這個社團就只在那些身分的發佈頁出現；<b>都不勾＝不會出現在任何身分底下</b>（發佈頁會提醒有幾個沒標）。</>}
            </p>
            {identities.length > 1 && (
              <div className={styles.impRow}>
                <span className={styles.hint}>批次標身分：</span>
                <select className={styles.input} value={bulkTagIdentity?.id || ""} onChange={(e) => setBulkTagPick(e.target.value)}>
                  {identities.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name || "(未命名)"}（{i.kind === "page" ? "粉專" : "帳號"}）
                    </option>
                  ))}
                </select>
                <button type="button" className={styles.btnSm} onClick={bulkTagUntagged} disabled={!untaggedGroups.length}>
                  沒標身分的 {untaggedGroups.length} 個標給它
                </button>
                <button type="button" className={styles.btnSm} onClick={bulkUntag} disabled={!taggedWithBulk.length}>
                  從 {taggedWithBulk.length} 個社團拿掉它
                </button>
              </div>
            )}
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>啟用</th>
                    <th>名稱</th>
                    <th>網址</th>
                    {identities.length > 1 && <th>哪個身分</th>}
                    <th>備註</th>
                    <th>上次結果</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {groups.length ? (
                    groups.map((g) => (
                      <tr key={g.id} className={g.enabled ? "" : styles.disabled}>
                        <td>
                          <input type="checkbox" checked={g.enabled} onChange={(e) => updateGroup(g.id, { enabled: e.target.checked })} />
                        </td>
                        <td>
                          <input className={styles.cell} value={g.name} onChange={(e) => updateGroup(g.id, { name: e.target.value })} />
                        </td>
                        <td>
                          <a className={styles.url} href={g.url} target="_blank" rel="noopener noreferrer">
                            {g.url.replace("https://www.facebook.com/groups/", "").replace(/\/$/, "")}
                          </a>
                        </td>
                        {identities.length > 1 && (
                          <td>
                            <div className={styles.idTags}>
                              {identities.map((it) => {
                                const on = (g.identityIds || []).includes(it.id);
                                return (
                                  <label key={it.id} className={`${styles.idTag} ${on ? styles.idTagOn : ""}`} title={it.kind === "page" ? "粉專" : "帳號"}>
                                    <input
                                      type="checkbox"
                                      checked={on}
                                      onChange={(e) => {
                                        const cur = g.identityIds || [];
                                        updateGroup(g.id, { identityIds: e.target.checked ? [...cur, it.id] : cur.filter((x) => x !== it.id) });
                                      }}
                                    />
                                    {it.name || "(未命名)"}
                                  </label>
                                );
                              })}
                            </div>
                          </td>
                        )}
                        <td>
                          <input className={styles.cell} value={g.note} onChange={(e) => updateGroup(g.id, { note: e.target.value })} placeholder="備註" />
                        </td>
                        <td>{g.lastResult ? <span title={g.lastResult.message}>{badge(g.lastResult.status)}</span> : <span className={styles.hint}>–</span>}</td>
                        <td>
                          <button type="button" className={styles.btnSmDanger} onClick={() => removeGroup(g.id)}>
                            ✕
                          </button>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={identities.length > 1 ? 7 : 6} className={styles.empty}>
                        還沒有社團。
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* ── 發佈紀錄 ── */}
      {tab === "history" && (
        <>
          {history.length ? (
            history.map((j) => {
              const c = (s: string) => j.results.filter((r) => r.status === s).length;
              const isDel = j.kind === "delete";
              const nDel = j.results.reduce((s, r) => s + (r.deleted || 0), 0);
              return (
                <details key={j.id} className={`${styles.card} ${styles.job}`}>
                  <summary>
                    {isDel ? <span className={`${styles.badge} ${styles.b_muted}`}>🗑️ 刪除</span> : badge(j.status === "done" ? "posted" : j.status)}
                    {j.adTitle || j.adSnippet ? (
                      <>
                        <b>{j.adTitle}</b>
                        {j.adSnippet && <span className={styles.adSnippet}>「{j.adSnippet}」</span>}
                      </>
                    ) : (
                      <span className={styles.hintInline}>（沒記到文案是哪篇，較舊的紀錄）</span>
                    )}
                    <span className={styles.hintInline}>
                      {fmt(j.at)} · {j.total} 個社團{j.identityName ? (isDel ? ` · 以 ${j.identityName} 刪` : ` · 以 ${j.identityName} 發`) : ""}
                    </span>
                    <span className={styles.counts}>
                      {isDel
                        ? `已刪 ${nDel} 則 · 沒找到 ${c("notfound")} · 刪不了 ${c("nodelete")} · 不確定 ${c("uncertain")} · 跳過 ${c("skipped")}`
                        : `已發 ${c("posted")} · 待審核 ${c("pending")} · 失敗 ${c("failed")} · 跳過 ${c("skipped")}`}
                    </span>
                  </summary>
                  {!isDel && j.adSnippet && (c("posted") > 0 || c("pending") > 0) && (
                    <div className={styles.actions} style={{ marginTop: 8 }}>
                      <button type="button" className={styles.btnSm} onClick={() => deleteFromJob(j)} disabled={delRunning}>
                        🗑️ 物件賣掉了，刪掉這批發出去的貼文
                      </button>
                      <span className={styles.hintInline}>會到「刪除貼文」頁，社團已預勾這批發成功的那些，看一眼再按開始。</span>
                    </div>
                  )}
                  <ul className={styles.results}>
                    {j.results.map((r, i) => (
                      <li key={i}>
                        {badge(r.status)}
                        <b>{r.groupName}</b>
                        <span className={styles.msg}>{r.message}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              );
            })
          ) : (
            <section className={styles.card}>
              <p className={styles.hint}>還沒有發佈紀錄。</p>
            </section>
          )}
        </>
      )}

      {/* ── 刪除貼文 ── */}
      {tab === "delete" && (
        <>
          <section className={`${styles.card} ${styles.warnCard}`}>
            <b>物件賣掉了，把發過的廣告一次收回來。</b>
            <ul className={styles.ul}>
              <li>
                外掛會逐一打開你勾的社團，找<b>「這個身分」發的、開頭跟這篇文案一樣</b>的貼文，按「⋯ → 刪除貼文 → 刪除」。兩個條件都對才刪，別人的貼文、同身分的其他廣告不會碰；同一篇不小心發了兩次的會一起刪。
              </li>
              <li>第一次會先在社團裡找一則這個身分的貼文、學到它在 Facebook 的成員代號，之後每個社團直接開「這個成員的貼文」頁，比較快。</li>
              <li>
                刪除會開在<b>另一個視窗</b>（外掛 1.6.9 起）。那個視窗要留在畫面上：<b>不能縮小、不能被別的視窗整個蓋住</b>，看不到時 Facebook 不會往下載入貼文，外掛會暫停並把它叫回來。你原本這個視窗照常切分頁做事沒關係。別關掉它、電腦別睡著。還在審核中的貼文不在牆上，刪不到，紀錄會寫「沒找到」。
              </li>
              <li>刪掉的貼文連同留言和心情一起消失、<b>無法復原</b>。開始前先看一眼下面的比對字串和社團。</li>
            </ul>
          </section>
          <div className={styles.grid2}>
            <section className={styles.card}>
              <h2 className={styles.h2}>1. 要刪哪一篇</h2>
              <select className={styles.input} value={delSourceKey} onChange={(e) => setDelSourceKey(e.target.value)} disabled={delRunning}>
                <option value="">（請選擇）</option>
                {delHistoryJobs.length > 0 && (
                  <optgroup label="從發佈紀錄挑（最準：當時發到哪些社團都記著）">
                    {delHistoryJobs.map((j) => (
                      <option key={j.id} value={"h:" + j.id}>
                        {fmt(j.at).slice(0, 16)} · {j.adTitle || "（無標題）"}「{(j.adSnippet || "").slice(0, 18)}」· {j.results.filter((r) => r.status === "posted" || r.status === "pending").length} 個社團
                        {j.identityName ? ` · ${j.identityName}` : ""}
                      </option>
                    ))}
                  </optgroup>
                )}
                {ads.length > 0 && (
                  <optgroup label="從廣告文案挑（社團自己勾）">
                    {ads.map((a) => (
                      <option key={a.id} value={"a:" + a.id}>
                        {a.title}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="沒有紀錄也沒有文案（例如重裝過）">
                  <option value="k">🔍 自己打關鍵字找我發過的文</option>
                </optgroup>
              </select>
              {delIsKeyword && (
                <>
                  <input
                    className={styles.input}
                    value={delKeyword}
                    disabled={delRunning}
                    onChange={(e) => setDelKeyword(e.target.value)}
                    placeholder="例：聯悅聚 大兩房（要能指到那一戶：案名＋格局）"
                    style={{ marginTop: 8 }}
                  />
                  <p className={styles.hint}>
                    外掛只看<b>這個身分發的</b>貼文，文字含這幾個字的才刪；別人發的不會碰。關鍵字太籠統（例如只打「三房」）會把你同一身分發的別戶一起刪掉，
                    打案名＋格局那種能指到那一戶的字。下面社團預設全勾（不知道當時發到哪），沒找到的社團只會記「沒找到」。
                  </p>
                </>
              )}
              {delSourceJob || delSourceAd || delIsKeyword ? (
                <>
                  <p className={styles.hint}>
                    {delIsKeyword ? "比對字串（去掉表情符號、最多 20 字，貼文文字含它就算）：" : "比對字串（文案第一行、去掉表情符號後的前 20 字）："}
                    <b className={styles.adSnippet}>「{delSnippetShown || (delIsKeyword ? "（請在上面打關鍵字）" : "（太短，認不出來）")}」</b>
                  </p>
                  {delSourceJob && (
                    <p className={styles.hint}>
                      這批 {fmt(delSourceJob.at)} 發的，{delSourceJob.identityName ? `以「${delSourceJob.identityName}」` : "（沒記到身分）"}發到 {delSourceJob.total} 個社團。
                      {!delSourceJob.identityName && "請在右邊自己選身分。"}
                    </p>
                  )}
                  {delSourceAd && <p className={styles.hint}>用文案挑的話，外掛不知道當時發到哪些社團，下面請自己勾（預勾的是上次結果為已發佈的）。</p>}
                </>
              ) : (
                <p className={styles.hint}>
                  {delHistoryJobs.length ? "從發佈紀錄挑那一批最省事。" : "還沒有可用的發佈紀錄（較舊的紀錄沒記到文案開頭，認不出是哪一則），可以改從廣告文案挑，或自己打關鍵字。"}
                </p>
              )}
            </section>
            <section className={styles.card}>
              <h2 className={styles.h2}>2. 用哪個身分刪</h2>
              {identities.length ? (
                <>
                  <select className={styles.input} value={delIdentityId} onChange={(e) => setDelIdentityId(e.target.value)} disabled={delRunning}>
                    {identities.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name}（{i.kind === "page" ? "粉專" : "帳號"}）
                      </option>
                    ))}
                  </select>
                  <p className={styles.hint}>
                    貼文是誰發的就用誰：外掛只刪作者名跟這裡<b>一模一樣</b>的貼文。
                    {delIdentity?.fbUid ? ` 已記住它的成員代號 ${delIdentity.fbUid}，每個社團會直接開它的貼文頁。` : " 第一次會先在社團裡找一則它的貼文學成員代號。"}
                  </p>
                  {delIdentity?.kind === "account" && (
                    <p className={styles.warnText}>⚠ 這是另一個 FB 帳號，刪之前請先把 Chrome 切到登入「{delIdentity.name}」的那個視窗。</p>
                  )}
                  <label className={styles.checkItem}>
                    <input type="checkbox" checked={settings.delConfirmEach} disabled={delRunning} onChange={(e) => setSettings((s) => ({ ...s, delConfirmEach: e.target.checked }))} />
                    <span>每找到一則先停下來問我（不勾＝面板倒數 3 秒自動刪，來得及按停）</span>
                  </label>
                  <div className={styles.impRow}>
                    <span className={styles.hint}>每個社團之間等</span>
                    <input
                      className={styles.input}
                      type="number"
                      min={0}
                      disabled={delRunning}
                      value={settings.delGapSec}
                      onChange={(e) => setSettings((s) => ({ ...s, delGapSec: Math.max(0, Number(e.target.value) || 0) }))}
                    />
                    <span className={styles.hint}>秒</span>
                  </div>
                </>
              ) : (
                <p className={styles.hint}>還沒有發文身分，請到「設定」新增。</p>
              )}
            </section>
          </div>

          <section className={styles.card}>
            <div className={styles.between}>
              <h2 className={styles.h2}>
                3. 到哪些社團刪 <span className={styles.hintInline}>（已勾 {delPicked.length} / {delGroups.filter((g) => !g.missing).length}）</span>
              </h2>
              <div>
                <button
                  type="button"
                  className={styles.btnSm}
                  disabled={delRunning || !delSourceKey || !delIdentityId}
                  title="不管紀錄上有沒有發過，這個身分的每個社團都進去找一遍。沒有這篇的社團只會記「沒找到」，不會刪到別篇。"
                  onClick={() => {
                    if (delWide) setDelChecked(new Set(delAllIds(delGroups)));
                    else setDelWide(true);
                  }}
                >
                  🔎 這個身分的全部社團都找一遍（{groupsForIdentity(delIdentityId).filter((g) => g.url).length}）
                </button>
                <button
                  type="button"
                  className={styles.btnSm}
                  disabled={delRunning}
                  onClick={() => {
                    setDelWide(false);
                    setDelChecked(new Set(delDefaultIds(delGroups)));
                  }}
                >
                  只勾發過這篇的（{delDefaultIds(delGroups).length}）
                </button>
                <button type="button" className={styles.btnSm} disabled={delRunning} onClick={() => setDelChecked(new Set(delAllIds(delGroups)))}>
                  全選
                </button>
                <button type="button" className={styles.btnSm} disabled={delRunning} onClick={() => setDelChecked(new Set())}>
                  全部取消
                </button>
              </div>
            </div>
            {!delIsKeyword && !!delSourceKey && (
              <p className={styles.hint}>
                {delSourceJob && delOtherBatches > 0
                  ? `同一篇廣告另外還有 ${delOtherBatches} 批發過，那幾批發到的社團也一起列進來、預設勾好了（標「其他批次」的）。`
                  : delSourceJob
                    ? "發佈紀錄裡只有這一批發過這篇。"
                    : "預設勾的是「發佈紀錄裡這篇發成功過」的社團。"}
                紀錄清過、換過電腦或手動發過的，按「🔎 這個身分的全部社團都找一遍」最保險。
              </p>
            )}
            {delGroups.length ? (
              <div className={styles.checklist}>
                {delGroups.map((g) => (
                  <label key={g.id} className={`${styles.checkItem} ${g.missing ? styles.disabled : ""}`} title={g.missing ? "這個社團已經不在社團清單裡（沒有網址），刪不了" : ""}>
                    <input
                      type="checkbox"
                      disabled={delRunning || g.missing}
                      checked={delChecked.has(g.id) && !g.missing}
                      onChange={(e) =>
                        setDelChecked((c) => {
                          const n = new Set(c);
                          if (e.target.checked) n.add(g.id);
                          else n.delete(g.id);
                          return n;
                        })
                      }
                    />
                    <span className={styles.ciName}>{g.name}</span>
                    {g.status && badge(g.status)}
                    {g.other && <span className={styles.hintInline}>其他批次</span>}
                    {g.missing && <span className={styles.hintInline}>已不在清單</span>}
                  </label>
                ))}
              </div>
            ) : (
              <p className={styles.hint}>{delSourceKey ? "這個身分底下沒有社團。" : "先在上面選要刪哪一篇。"}</p>
            )}
          </section>

          <div className={styles.actions}>
            <button type="button" className={styles.runBig} onClick={launchDelete} disabled={delRunning || running || !licensed}>
              🗑️ 開始刪除
            </button>
            {delRunning && (
              <button type="button" className={styles.btnDanger} onClick={stopDelete}>
                ■ 停止
              </button>
            )}
            {running && <span className={styles.hintInline}>發佈還在跑，等它結束再刪。</span>}
          </div>

          {delProgress && (delProgress.results.length > 0 || delProgress.status === "running") && (
            <section className={styles.card}>
              <div className={styles.between}>
                <h2 className={styles.h2}>刪除進度 {badge(delProgress.status === "running" ? "scanning" : delProgress.status === "done" ? "deleted" : delProgress.status)}</h2>
                <span className={styles.hintInline}>
                  已刪 {delProgress.results.reduce((s, r) => s + (r?.deleted || 0), 0)} 則 · 沒找到 {delProgress.results.filter((r) => r && r.status === "notfound").length} ·
                  刪不了 {delProgress.results.filter((r) => r && r.status === "nodelete").length} · 不確定 {delProgress.results.filter((r) => r && r.status === "uncertain").length}
                </span>
              </div>
              <div className={styles.progressBar}>
                <div
                  className={styles.progressFill}
                  style={{ width: `${delProgress.total ? Math.round((delProgress.results.filter((r) => r && r.status !== "scanning" && r.status !== "found").length / delProgress.total) * 100) : 0}%` }}
                />
              </div>
              {(delProgress.adTitle || delProgress.adSnippet) && (
                <p className={styles.hint}>
                  <b>{delProgress.adTitle}</b>
                  {delProgress.adSnippet && <span className={styles.adSnippet}>「{delProgress.adSnippet}」</span>}
                  {delProgress.identityName ? ` · 以 ${delProgress.identityName} 刪` : ""}
                </p>
              )}
              <ul className={styles.results}>
                {delProgress.groupIds.map((id, i) => {
                  const r = delProgress.results[i];
                  const name = delProgress.groupNames[id] || id;
                  const st = r ? r.status : delProgress.status === "running" && delProgress.index === i ? "scanning" : delProgress.status === "running" ? "waiting" : "skipped";
                  return (
                    <li key={id} className={st === "scanning" || st === "found" ? styles.rowActive : ""}>
                      {badge(st)}
                      <b>{name}</b>
                      <span className={styles.msg}>{r ? r.message : ""}</span>
                    </li>
                  );
                })}
              </ul>
              {delProgress.status === "running" && <p className={styles.hint}>它會自己換社團。刪除那個視窗要留在畫面上（別縮小、別整個蓋住），看不到時會暫停等你。「不確定」和「背景未確認」的那幾個，結束後自己去看一眼。</p>}
            </section>
          )}
        </>
      )}

      {/* ── 設定 ── */}
      {tab === "settings" && (
        <>
          <section className={styles.card}>
            <h2 className={styles.h2}>發文身分（可以放好幾個粉專／帳號）</h2>
            <p className={styles.hint}>
              名稱要和 <b>Facebook 上顯示的一模一樣</b>，外掛靠它認人。發佈前在「發佈」頁選要用哪一個，每個身分的每日上限分開算。
            </p>
            <p className={styles.warnText}>
              ⚠ 兩三個<b>不同帳號</b>的用法：工具<b>不會也不能</b>替你登入或切換帳號（那要碰密碼）。請幫每個帳號開一個
              Chrome 使用者（右上角頭像 →「新增」），各自登入好；要用哪個帳號發，就先切到那個 Chrome 視窗再按開始。
              外掛會在每個社團先確認發文者是不是你選的那個，對不上就停下來問你，<b>不會用錯帳號發出去</b>。
            </p>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>名稱（FB 上顯示的）</th>
                    <th>類型</th>
                    <th>備註</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {identities.length ? (
                    identities.map((it) => (
                      <tr key={it.id}>
                        <td>
                          <input
                            className={styles.cell}
                            value={it.name}
                            onChange={(e) => setIdentities((prev) => prev.map((x) => (x.id === it.id ? { ...x, name: e.target.value } : x)))}
                          />
                        </td>
                        <td>
                          <select
                            className={styles.cell}
                            value={it.kind}
                            onChange={(e) => setIdentities((prev) => prev.map((x) => (x.id === it.id ? { ...x, kind: e.target.value as "page" | "account" } : x)))}
                          >
                            <option value="page">粉專</option>
                            <option value="account">帳號</option>
                          </select>
                        </td>
                        <td>
                          <input
                            className={styles.cell}
                            value={it.note}
                            placeholder="例：主帳號、公司粉專"
                            onChange={(e) => setIdentities((prev) => prev.map((x) => (x.id === it.id ? { ...x, note: e.target.value } : x)))}
                          />
                        </td>
                        <td>
                          <button
                            type="button"
                            className={styles.btnSmDanger}
                            onClick={() => {
                              if (!confirm(`刪除身分「${it.name}」？（社團上標的這個身分也會一起清掉）`)) return;
                              setIdentities((prev) => prev.filter((x) => x.id !== it.id));
                              setGroups((prev) => prev.map((g) => ({ ...g, identityIds: (g.identityIds || []).filter((x) => x !== it.id) })));
                              if (pubIdentityId === it.id) setPubIdentityId("");
                            }}
                          >
                            ✕
                          </button>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={4} className={styles.empty}>
                        還沒有身分。按下面新增，至少要有一個。
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.run}
                onClick={() => {
                  const it: Identity = { id: uid(), name: "", kind: "page", note: "" };
                  setIdentities((prev) => [...prev, it]);
                  if (!pubIdentityId) setPubIdentityId(it.id);
                }}
              >
                ＋ 新增身分
              </button>
            </div>
          </section>

          <section className={styles.card}>
            <h2 className={styles.h2}>固定尾段（每則廣告自動接在文案後面）</h2>
            <p className={styles.hint}>
              電話、LINE、個人店鋪那一整段放這裡，<b>不用每次重打</b>。寫文案時只寫那一戶的內容，發佈時自動接上（中間空一行）。
              改這裡，之後每一則都跟著變。排版原封不動照貼，空行也會保留。
            </p>
            {(() => {
              const bad = truncatedLinks(settings.tailText);
              return bad.length ? (
                <p className={styles.warnText}>
                  ⚠ 有 {bad.length} 條連結是<b>截斷的</b>（… 結尾），發出去客戶點不開，請貼完整網址：
                  {bad.map((l) => (
                    <span key={l} style={{ display: "block", wordBreak: "break-all" }}>
                      · {l}
                    </span>
                  ))}
                </p>
              ) : null;
            })()}
            <textarea
              className={styles.ta}
              rows={16}
              value={settings.tailText}
              onChange={(e) => setSettings((s) => ({ ...s, tailText: e.target.value }))}
              placeholder="留空就不接任何東西"
              spellCheck={false}
            />
            <div className={styles.actions}>
              <span className={styles.hintInline}>{[...settings.tailText].length} 字</span>
              <button
                type="button"
                className={styles.btnSm}
                onClick={() => {
                  if (confirm("把固定尾段還原成一開始的版本？你現在改過的內容會被蓋掉。")) setSettings((s) => ({ ...s, tailText: defaultTail }));
                }}
              >
                還原成預設
              </button>
            </div>
          </section>

          <section className={styles.card}>
            <h2 className={styles.h2}>發文設定</h2>
            <div className={styles.grid2}>
              <div>
                <label className={styles.lbl}>Facebook 介面語言</label>
                <select className={styles.input} value={settings.locale} onChange={(e) => setSettings((s) => ({ ...s, locale: e.target.value as "zh-TW" | "en" }))}>
                  <option value="zh-TW">繁體中文</option>
                  <option value="en">English</option>
                </select>
              </div>
              <div>
                <label className={styles.lbl}>每日最多發幾個社團（0 = 不限）</label>
                <input className={styles.input} type="number" min={0} value={settings.dailyLimit} onChange={(e) => setSettings((s) => ({ ...s, dailyLimit: Math.max(0, Number(e.target.value) || 0) }))} />
              </div>
              <div>
                <label className={styles.lbl}>自動按「發佈」</label>
                <label className={styles.checkItem}>
                  <input type="checkbox" checked={settings.autoPost} onChange={(e) => setSettings((s) => ({ ...s, autoPost: e.target.checked }))} />
                  <span>外掛填好後自己按「發佈」、自動換下一個社團；發完到「發佈紀錄」逐一檢查</span>
                </label>
                <p className={styles.hint}>身分對不上、文案沒填完整、圖片沒上傳好、Facebook 拒絕——這幾種會停下來等你。每日上限照樣擋。</p>
              </div>
              <div>
                <label className={styles.lbl}>自動模式：每個社團之間怎麼等</label>
                <select
                  className={styles.input}
                  disabled={!settings.autoPost}
                  value={settings.autoGapMode}
                  onChange={(e) => setSettings((s) => ({ ...s, autoGapMode: e.target.value === "random" ? "random" : "fixed" }))}
                >
                  <option value="fixed">固定秒數</option>
                  <option value="random">自訂範圍、每次隨機（比較不像機器）</option>
                </select>
                {settings.autoGapMode === "random" ? (
                  <div className={styles.impRow}>
                    <span className={styles.hint}>最少</span>
                    <input
                      className={styles.input}
                      type="number"
                      min={0}
                      disabled={!settings.autoPost}
                      value={settings.autoGapMin}
                      onChange={(e) => setSettings((s) => ({ ...s, autoGapMin: Math.max(0, Number(e.target.value) || 0) }))}
                    />
                    <span className={styles.hint}>到最多</span>
                    <input
                      className={styles.input}
                      type="number"
                      min={0}
                      disabled={!settings.autoPost}
                      value={settings.autoGapMax}
                      onChange={(e) => setSettings((s) => ({ ...s, autoGapMax: Math.max(0, Number(e.target.value) || 0) }))}
                    />
                    <span className={styles.hint}>秒</span>
                  </div>
                ) : (
                  <input
                    className={styles.input}
                    type="number"
                    min={0}
                    disabled={!settings.autoPost}
                    value={settings.autoGapSec}
                    onChange={(e) => setSettings((s) => ({ ...s, autoGapSec: Math.max(0, Number(e.target.value) || 0) }))}
                  />
                )}
                <p className={styles.hint}>
                  連發太快容易被 Facebook 當垃圾訊息，建議 20 秒以上。隨機的話，每個社團之間的秒數都不一樣，面板會顯示這次抽到幾秒。
                  {settings.autoGapMode === "random" && settings.autoGapMin > settings.autoGapMax ? "（最少比最多大，發佈時會自動對調）" : ""}
                </p>
              </div>
            </div>
            <p className={styles.okText}>設定會自動儲存。</p>
          </section>

          {mode === "admin" && (
            <section className={styles.card}>
              <h2 className={styles.h2}>安裝外掛（第一次）</h2>
              <ol className={styles.steps}>
                <li>Chrome 打開 <code>chrome://extensions</code>，右上角開「開發人員模式」。</li>
                <li>按「載入未封裝項目」，選資料夾 <code>booking-system\tools\fb-group-poster</code>。</li>
                <li>回到這頁按 F5 重新整理，上面會顯示「外掛已安裝」。</li>
                <li>先到 Facebook 登入，並切換成你的粉專身分（右上角頭像 → 查看所有個人檔案 → 選粉專）。</li>
              </ol>
              <p className={styles.hint}>{extVersion ? `目前偵測到外掛 v${extVersion}。` : "目前還沒偵測到外掛。"}</p>
            </section>
          )}

          <section className={`${styles.card} ${styles.warnCard}`}>
            <h2 className={styles.h2}>⚠ 使用前請了解</h2>
            <ul className={styles.ul}>
              <li>Facebook 在 2024 年停用了社團發文 API，這是用「模擬你操作瀏覽器」的方式運作，<b>不符合 Meta 服務條款</b>，帳號或粉專有被限制的可能，請自行評估。</li>
              <li>同一篇短時間發到很多社團是被判垃圾訊息的主因。建議每天 10 個社團以內、只發允許廣告的社團、遵守各社團版規。</li>
              <li>Facebook 常改版，若外掛面板說「找不到發文框」，多半是介面變了，要更新外掛的 <code>fb-selectors.js</code>。</li>
            </ul>
          </section>
        </>
      )}

      {toast && <div className={`${styles.toast} ${styles["t_" + toast.type] || ""}`}>{toast.msg}</div>}
    </div>
  );
}
