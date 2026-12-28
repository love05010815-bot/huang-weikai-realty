/**
 * FB 社團廣告助手 —— 背景程式（任務佇列）。
 *
 * 做的事：
 *   ① 點工具列圖示 → 開後台的『FB社團廣告助手』分頁（沒有後台就到官網；2026-10-13 他把後台名稱改成跟外掛同名）。
 *   ② 收後台 bridge.js 來的 fbq:launch（一版廣告＋勾好的社團清單）→ 存起來、開第一個社團分頁。
 *   ③ 社團頁的 content.js 來要資料（fbq:current）就給它；填完使用者按「下一個社團」（fbq:next）
 *      → 記結果、換下一個社團的網址（同一個分頁），到底了就結束。
 *   ④ 進度寫進 chrome.storage.local 的 fbq:progress，bridge.js 監聽變化、回報給後台畫面。
 *
 * 🔴 這支只開分頁、填表由 content.js 做。「設定 → 自動按發佈」預設開：content.js 填好會替他按「發佈」、
 *    在分頁裡倒數幾秒再送 fbq:next（job.autoPost／autoGapSec／autoGapMode／autoGapMin／autoGapMax 隨任務帶著）；關掉就由使用者自己按。
 * 🔴 不抓 Facebook 任何資料、不送任何東西到別的地方。
 *
 * MV3 的 service worker 會被閒置回收，所以不在背景裡做「等 N 秒」這種長時間等待 ——
 * 社團之間的節奏由使用者自己按「下一個社團」（半自動）或 content.js 在分頁裡倒數（自動模式）控制。每日上限則用日期計數擋。
 * 🔵 但 content.js 的每一次「睡幾毫秒」都是送 fbq:sleep 來這裡計時（最多 25 秒一段）：分頁看不到時 Chrome 會把
 *    頁面的 setTimeout 放慢，service worker 不會，所以他可以把 FB 分頁切走、縮小、蓋住照發（2026-10-12 他要的）。
 */
const JOB_KEY = "fbq:job"; // chrome.storage.session：關瀏覽器就沒了（含廣告內容）
const PROGRESS_KEY = "fbq:progress"; // chrome.storage.local：後台畫面讀這個
const DAILY_KEY = "fbq:daily"; // chrome.storage.local：{ date, count } 每日已成功幾個社團
const SCAN_KEY = "fbq:scan"; // chrome.storage.local：抓社團清單的狀態與結果（後台讀這個）
const SCANJOB_KEY = "fbq:scanjob"; // chrome.storage.session：哪個分頁正在抓
const JOINED_URL = "https://www.facebook.com/groups/joins/"; // Facebook 的「你的社團」清單
// 刪除貼文（2026-11-05 他說「物件賣出就必須刪除發過的文章，一個一個進社團刪太花時間」）：跟發佈同一套「後台出任務、分頁裡做」
const DELJOB_KEY = "fbq:deljob"; // chrome.storage.session：這批要刪哪篇、哪個身分、哪些社團
const DELPROG_KEY = "fbq:delprogress"; // chrome.storage.local：後台的「刪除貼文」頁讀這個
const UIDS_KEY = "fbq:uids"; // chrome.storage.local：{ 身分名稱: FB 成員代號 }，第一次從貼文上學到之後就記住

const ADMIN_URLS = [
  "https://weikaihouse.com/admin/fb",
  "https://www.weikaihouse.com/admin/fb",
  "http://localhost:3000/admin/fb",
];

/*
 * 同事版（2026-09-22 他說「打包成可以分享給同事的教學包」）：
 *   操作畫面整包編進外掛自己的 app.html（跟 591 刊登助手同一套做法），同事貼授權碼就能用、不用進他的後台。
 *   flavor.js 標這一份是他自己的（colleague=false，圖示開後台）還是同事版（colleague=true，圖示開 app.html）；
 *   license.js 管授權碼（向 weikaihouse.com 驗、快取、離線寬限）。
 * 🔴 從 app.html 來的「開始發佈」「抓社團」一律先過授權；後台 bridge.js 來的不驗（那是他自己，後台有 Google 登入牆）。
 */
importScripts("flavor.js", "license.js");
const COLLEAGUE = !!(self.FBQ_FLAVOR && self.FBQ_FLAVOR.colleague);
const APP_URL = chrome.runtime.getURL("app.html");
const license = self.FBQLicense.create({
  storage: { get: (k) => chrome.storage.local.get(k), set: (o) => chrome.storage.local.set(o) },
  fetch: (u, o) => fetch(u, o),
  version: chrome.runtime.getManifest().version,
});
/** 訊息是不是從外掛自己的頁面（app.html，同事版）來的；後台 bridge.js 來的 sender.url 是 weikaihouse.com */
const fromAppPage = (sender) => !!(sender && sender.url && sender.url.startsWith(chrome.runtime.getURL("")));

chrome.action.onClicked.addListener(async () => {
  // 已經開著（後台／外掛頁）就跳過去，否則開一個
  const urls = COLLEAGUE ? [APP_URL] : ["https://weikaihouse.com/admin/fb*", "https://www.weikaihouse.com/admin/fb*", "http://localhost:3000/admin/fb*"];
  const tabs = await chrome.tabs.query({ url: urls });
  if (tabs[0]) {
    await chrome.tabs.update(tabs[0].id, { active: true });
    if (tabs[0].windowId != null) await chrome.windows.update(tabs[0].windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url: COLLEAGUE ? APP_URL : ADMIN_URLS[0] });
  }
});

const todayStr = () => new Date().toISOString().slice(0, 10);

/**
 * 每日上限「每個發文身分分開算」——他可能有兩三個粉專／帳號輪流發，
 * 一個身分發滿 10 個社團，不該害另一個身分今天不能發。
 * 存成 { date, counts: { 身分名稱: 次數 } }；舊格式（只有 count）自動搬過來。
 */
async function getDaily(who) {
  const o = await chrome.storage.local.get(DAILY_KEY);
  const d = o[DAILY_KEY];
  const key = String(who || "");
  if (!d || d.date !== todayStr()) return { date: todayStr(), counts: {}, count: 0, key };
  const counts = d.counts || (typeof d.count === "number" ? { "": d.count } : {});
  return { date: d.date, counts, count: counts[key] || 0, key };
}
async function bumpDaily(who) {
  const d = await getDaily(who);
  d.counts[d.key] = (d.counts[d.key] || 0) + 1;
  await chrome.storage.local.set({ [DAILY_KEY]: { date: d.date, counts: d.counts } });
  return d.counts[d.key];
}

async function setProgress(patch) {
  const o = await chrome.storage.local.get(PROGRESS_KEY);
  const cur = o[PROGRESS_KEY] || {};
  const next = { ...cur, ...patch, at: Date.now() };
  await chrome.storage.local.set({ [PROGRESS_KEY]: next });
  return next;
}

async function getJob() {
  const o = await chrome.storage.session.get(JOB_KEY);
  return o[JOB_KEY] || null;
}
async function saveJob(job) {
  await chrome.storage.session.set({ [JOB_KEY]: job });
}

/**
 * 這一批是不是真的還在跑。2026-12-28 他截圖：後台寫「現在有一批正在跑」，實際上沒有在跑，排程一直等它。
 * 進度存在 chrome.storage.local（關 Chrome 也留著），任務存在 session（關 Chrome 就沒了）：
 * Chrome 關掉重開、或跑到一半把那個 Facebook 分頁關了，進度會永遠停在 running。
 * 後台來問進度時順便查：任務不見了、或它的分頁已經不在 → 不算在跑，進度改成 stopped（已發的照樣寫進發佈紀錄）。
 */
async function jobAlive(job) {
  if (!job) return false;
  if (job.tabId == null) return true; // 剛開始、分頁還沒開出來
  try {
    await chrome.tabs.get(job.tabId);
    return true;
  } catch {
    return false;
  }
}

async function openGroup(job) {
  const g = job.groups[job.index];
  if (job.tabId != null) {
    // 不帶 active:true：換社團時不把分頁搶到最前面，他可以在別的分頁做事
    // （content.js 的計時走 fbq:sleep，分頁在背景照跑——他 2026-10-12 要的「不用一直開著視窗」）
    // 2026-11-13 他截圖面板停在「換下一個社團中…」：tabs.update 偶爾會失敗（分頁正被拖曳時 Chrome 回「Tabs cannot be edited right now」）
    // 以前失敗一次就當分頁被關了、去開新分頁；現在隔 0.7 秒重試三次，三次都不行才當它關了
    let lastErr = null;
    for (let i = 1; i <= 3; i++) {
      try {
        await chrome.tabs.update(job.tabId, { url: g.url, autoDiscardable: false });
        return;
      } catch (e) {
        lastErr = e;
        const gone = /No tab with id/i.test(String(e && e.message ? e.message : e));
        if (gone) break; // 分頁真的被關了，改開新的
        if (i < 3) await new Promise((r) => setTimeout(r, 700));
      }
    }
    if (lastErr && !/No tab with id/i.test(String(lastErr.message || lastErr))) {
      // 三次都改不了但分頁還在：不要另開一個新分頁（會變兩個分頁同時跑），把原因丟回去讓 content.js 再試
      throw new Error("分頁換不過去：" + String(lastErr.message || lastErr).slice(0, 80));
    }
  }
  // 第一個社團照舊開在前面讓他看到開始跑。autoDiscardable:false＝Chrome 省記憶體時不准把這個分頁卸載
  // （卸載再載入會重做這個社團；fbq:current 另有 doneStatus 擋重複發，雙保險）
  const tab = await chrome.tabs.create({ url: g.url, active: true });
  try {
    await chrome.tabs.update(tab.id, { autoDiscardable: false });
  } catch {}
  job.tabId = tab.id;
  await saveJob(job);
}

/* ───────── 刪除貼文的任務 ───────── */
async function getDelJob() {
  const o = await chrome.storage.session.get(DELJOB_KEY);
  return o[DELJOB_KEY] || null;
}
async function saveDelJob(job) {
  await chrome.storage.session.set({ [DELJOB_KEY]: job });
}
async function setDelProgress(patch) {
  const o = await chrome.storage.local.get(DELPROG_KEY);
  const cur = o[DELPROG_KEY] || {};
  const next = { ...cur, ...patch, at: Date.now() };
  await chrome.storage.local.set({ [DELPROG_KEY]: next });
  return next;
}
/** 社團網址 → 代號（數字或英文代稱都可能） */
function groupSlug(url) {
  const m = String(url || "").match(/\/groups\/([^/?#]+)/);
  return m ? m[1] : "";
}
/**
 * 這個社團要開哪一頁：知道成員代號就直接開「這個成員在此社團的貼文」（每一則都能刪）；
 * 還不知道就先開社團搜尋（搜身分名稱），content.js 從找到的貼文學代號再換頁。
 */
function delPageUrl(job) {
  const g = job.groups[job.index];
  const slug = groupSlug(g.url);
  if (job.identityUid) return "https://www.facebook.com/groups/" + slug + "/user/" + job.identityUid + "/";
  return "https://www.facebook.com/groups/" + slug + "/search/?q=" + encodeURIComponent(job.identity.name);
}
async function openDelGroup(job) {
  const url = delPageUrl(job);
  if (job.tabId != null) {
    try {
      // 換社團不搶到最前面（跟發佈一樣）：他 2026-11-05 說要縮小視窗／切走也能刪——確認改看網路探針（content.js deleteOnePost），不靠畫面
      await chrome.tabs.update(job.tabId, { url, autoDiscardable: false });
      return;
    } catch {
      /* 分頁被關了，改開新的 */
    }
  }
  // 1.6.9：刪除開在「自己的一個視窗」。🔴 分頁看不到（切到別的分頁、視窗縮小或被整個蓋住）時 Facebook 不會往下載入貼文，
  // 外掛只看得到最上面那一則就當「沒找到」（他 2026-12-07 那批 105 個社團有 72 個只看了 1～3 則；同一頁放前景可載 49 則以上）。
  // 獨立視窗＝他在原本的 Chrome 視窗切分頁做事不會把它變成看不到；被蓋住時 content.js 會暫停並叫 fbq:del-front 把它叫回來。
  let tab = null;
  try {
    const win = await chrome.windows.create({ url, focused: true, type: "normal", width: 900, height: 900 });
    tab = win && win.tabs && win.tabs[0];
  } catch {}
  if (!tab) tab = await chrome.tabs.create({ url, active: true });
  try {
    await chrome.tabs.update(tab.id, { autoDiscardable: false });
  } catch {}
  job.tabId = tab.id;
  await saveDelJob(job);
}
/** 把刪除那個分頁叫回畫面上（切到它、視窗還原、拉到最前面） */
async function frontDelTab(job) {
  if (!job || job.tabId == null) return false;
  try {
    const tab = await chrome.tabs.update(job.tabId, { active: true });
    if (tab && tab.windowId != null) {
      const win = await chrome.windows.get(tab.windowId);
      await chrome.windows.update(tab.windowId, win.state === "minimized" ? { state: "normal", focused: true } : { focused: true });
    }
    return true;
  } catch {
    return false;
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== "object") return false;
  const reply = (fn) => {
    fn()
      .then((r) => sendResponse(r))
      .catch((e) => sendResponse({ ok: false, error: String(e && e.message ? e.message : e) }));
    return true;
  };

  // 社團頁 content.js 的「等幾秒」全部走這裡：分頁看不到時（切走、縮小、被蓋住、鎖螢幕）Chrome 會把頁面的
  // setTimeout 放慢到一分鐘一次，service worker 不會。每次最多 25 秒（content.js 分成 20 秒一段送，
  // MV3 的 service worker 閒置 30 秒才會被回收，分段送讓它一直有事做）。
  if (msg.type === "fbq:sleep") {
    const ms = Math.min(Math.max(0, Number(msg.ms) || 0), 25000);
    setTimeout(() => sendResponse({ ok: true }), ms);
    return true;
  }

  // 後台 → 開工
  if (msg.type === "fbq:launch") {
    return reply(async () => {
      const p = msg.payload;
      if (!p || p.v !== 1 || !Array.isArray(p.groups) || !p.groups.length) throw new Error("資料格式不對");
      if (await getDelJob()) return { ok: false, error: "刪除貼文還在跑，等它結束或先按「停止」再發" };
      if (fromAppPage(sender)) {
        // 同事版：沒有有效授權碼就不開分頁；event=launch 這一次一定問伺服器並記一次「發佈」（後台看使用人次）
        const lic = await license.check({ event: "launch" });
        if (!lic.ok) return { ok: false, error: self.FBQLicense.message(lic), license: lic };
      }
      // 發文身分：新版後台送 identity，舊版只送 pageName
      const identity = {
        name: String((p.identity && p.identity.name) || p.pageName || ""),
        kind: p.identity && p.identity.kind === "account" ? "account" : "page",
      };
      const daily = await getDaily(identity.name);
      const job = {
        v: 1,
        identity,
        pageName: identity.name,
        locale: p.locale === "en" ? "en" : "zh-TW",
        dailyLimit: Math.max(0, Number(p.dailyLimit) || 0),
        // 自動模式：content.js 填好後自己按「發佈」、等 autoGapSec 秒再換下一個（後台設定；他的後台與同事版 1.4.4 起都預設開）
        autoPost: !!p.autoPost,
        autoGapSec: Math.max(0, Number(p.autoGapSec) || 0),
        // "random"＝每個社團之間在 autoGapMin～autoGapMax 秒之間隨機抽（content.js 抽），不固定
        autoGapMode: p.autoGapMode === "random" ? "random" : "fixed",
        autoGapMin: Math.max(0, Number(p.autoGapMin) || 0),
        autoGapMax: Math.max(0, Number(p.autoGapMax) || 0),
        requirePageIdentity: p.requirePageIdentity !== false,
        ad: { text: String(p.ad && p.ad.text ? p.ad.text : ""), images: Array.isArray(p.ad && p.ad.images) ? p.ad.images.slice(0, 10) : [] },
        groups: p.groups.map((g) => ({ id: String(g.id || ""), name: String(g.name || ""), url: String(g.url || "") })),
        index: 0,
        tabId: null,
        startedAt: Date.now(),
      };
      await saveJob(job);
      await setProgress({
        status: "running",
        total: job.groups.length,
        index: 0,
        results: [],
        today: daily.count,
        dailyLimit: job.dailyLimit,
        identityName: identity.name,
        // 🔴 這批是哪篇文案：只存起來給後台的「發佈紀錄」顯示，content.js 填表不需要。存這裡（chrome.storage.local）
        // 是因為後台那頁可能跑到一半被 Chrome 收掉分頁或他重新整理，頁面自己記的東西會不見，這裡不會
        // （他 2026-10-14 問「為什麼這個沒顯示我發什麼文案」，兩筆長時間跑的紀錄標題與身分都是空的，就是這個原因）。
        adTitle: String((p.ad && p.ad.title) || ""),
        adSnippet: String((p.ad && p.ad.snippet) || ""),
        groupNames: Object.fromEntries(job.groups.map((g) => [g.id, g.name])),
        groupIds: job.groups.map((g) => g.id),
      });
      await openGroup(job);
      return { ok: true };
    });
  }

  // 社團頁 content.js → 要目前該填的資料
  if (msg.type === "fbq:current") {
    return reply(async () => {
      const job = await getJob();
      if (!job) return { ok: true, job: null };
      if (sender.tab && job.tabId != null && sender.tab.id !== job.tabId) return { ok: true, job: null }; // 別的 FB 分頁不理它
      const daily = await getDaily(job.identity ? job.identity.name : job.pageName);
      // 這個社團已經回報「發出去了」但還沒換下一個（自動模式倒數中分頁被重新載入）→ 告訴 content.js 別再發一次
      const results = (await chrome.storage.local.get(PROGRESS_KEY))[PROGRESS_KEY]?.results || [];
      const prev = results[job.index];
      const doneStatus = prev && (prev.status === "posted" || prev.status === "pending") ? prev.status : "";
      return {
        ok: true,
        job: {
          doneStatus,
          identity: job.identity || { name: job.pageName, kind: "page" },
          pageName: job.pageName,
          locale: job.locale,
          requirePageIdentity: job.requirePageIdentity,
          ad: job.ad,
          index: job.index,
          startedAt: job.startedAt || 0,
          total: job.groups.length,
          group: job.groups[job.index] || null,
          today: daily.count,
          dailyLimit: job.dailyLimit,
          autoPost: !!job.autoPost,
          autoGapSec: Number(job.autoGapSec) || 0,
          autoGapMode: job.autoGapMode === "random" ? "random" : "fixed",
          autoGapMin: Number(job.autoGapMin) || 0,
          autoGapMax: Number(job.autoGapMax) || 0,
        },
      };
    });
  }

  // content.js 回報「這個社團的即時狀態」（填表中／已填好／要你手動切身分…）
  if (msg.type === "fbq:report") {
    return reply(async () => {
      const job = await getJob();
      if (!job) return { ok: true };
      const results = (await chrome.storage.local.get(PROGRESS_KEY))[PROGRESS_KEY]?.results || [];
      const g = job.groups[job.index];
      results[job.index] = { groupId: g.id, groupName: g.name, status: msg.status || "filling", message: msg.message || "", at: new Date().toISOString() };
      await setProgress({ results, index: job.index });
      return { ok: true };
    });
  }

  // 使用者在社團頁按「下一個社團」或「跳過」→ 記結果、換下一個
  if (msg.type === "fbq:next" || msg.type === "fbq:skip") {
    return reply(async () => {
      const job = await getJob();
      if (!job) return { ok: true, done: true };
      const g = job.groups[job.index];
      const prog = (await chrome.storage.local.get(PROGRESS_KEY))[PROGRESS_KEY] || {};
      const results = prog.results || [];
      const status = msg.type === "fbq:skip" ? "skipped" : String(msg.status || "posted");
      results[job.index] = { groupId: g.id, groupName: g.name, status, message: String(msg.message || (status === "skipped" ? "已跳過" : "已由你按下發佈")), at: new Date().toISOString() };
      let today = prog.today || 0;
      if (status === "posted" || status === "pending") today = await bumpDaily(job.identity ? job.identity.name : job.pageName);

      // 到每日上限就停
      if (job.dailyLimit > 0 && today >= job.dailyLimit && job.index + 1 < job.groups.length) {
        for (let i = job.index + 1; i < job.groups.length; i++) {
          const rg = job.groups[i];
          results[i] = { groupId: rg.id, groupName: rg.name, status: "skipped", message: "已達每日上限", at: new Date().toISOString() };
        }
        await setProgress({ results, status: "done", today, finishedAt: Date.now() });
        await chrome.storage.session.remove(JOB_KEY);
        return { ok: true, done: true, reason: "daily-limit" };
      }

      job.index += 1;
      if (job.index >= job.groups.length) {
        await setProgress({ results, status: "done", index: job.groups.length, today, finishedAt: Date.now() });
        await chrome.storage.session.remove(JOB_KEY);
        return { ok: true, done: true };
      }
      await saveJob(job);
      await setProgress({ results, index: job.index, today });
      await openGroup(job);
      return { ok: true, done: false, next: job.groups[job.index].name };
    });
  }

  // 社團頁 content.js：背景說換好了、分頁卻沒換過去（或他重新整理了舊的那頁）→ 再把這個分頁帶到目前該做的社團（可以重複叫，不會多記結果）
  if (msg.type === "fbq:reopen") {
    return reply(async () => {
      const job = await getJob();
      if (!job) return { ok: true, done: true };
      if (sender.tab && job.tabId != null && sender.tab.id !== job.tabId) return { ok: true, done: false, ignored: true }; // 別的分頁不理它
      await openGroup(job);
      return { ok: true, done: false, next: job.groups[job.index].name };
    });
  }

  // 後台按「停止」
  if (msg.type === "fbq:stop") {
    return reply(async () => {
      const job = await getJob();
      const prog = (await chrome.storage.local.get(PROGRESS_KEY))[PROGRESS_KEY] || {};
      await setProgress({ status: "stopped", finishedAt: Date.now() });
      await chrome.storage.session.remove(JOB_KEY);
      return { ok: true, hadJob: !!job };
    });
  }

  /* ───────── 抓「我加入的社團」清單 ───────── */
  // 🔴 只讀他自己已經加入的社團名稱與網址，存在他的瀏覽器給後台挑；不發文、不送去別的地方。

  // 後台 → 開「你的社團」分頁開始抓
  if (msg.type === "fbq:scan-start") {
    return reply(async () => {
      if (fromAppPage(sender)) {
        const lic = await license.check();
        if (!lic.ok) return { ok: false, error: self.FBQLicense.message(lic), license: lic };
      }
      const locale = msg.locale === "en" ? "en" : "zh-TW";
      await chrome.storage.local.set({ [SCAN_KEY]: { status: "scanning", found: 0, groups: [], at: Date.now() } });
      const tab = await chrome.tabs.create({ url: JOINED_URL, active: true });
      try {
        await chrome.tabs.update(tab.id, { autoDiscardable: false });
      } catch {}
      await chrome.storage.session.set({ [SCANJOB_KEY]: { tabId: tab.id, locale, startedAt: Date.now() } });
      return { ok: true };
    });
  }

  // 社團頁 content.js → 「我這個分頁是不是來抓清單的？」（別的 FB 分頁一律回 false，不打擾他逛 FB）
  if (msg.type === "fbq:scan-current") {
    return reply(async () => {
      const j = (await chrome.storage.session.get(SCANJOB_KEY))[SCANJOB_KEY];
      if (!j || !sender.tab || sender.tab.id !== j.tabId) return { ok: true, scanning: false };
      return { ok: true, scanning: true, locale: j.locale || "zh-TW" };
    });
  }

  if (msg.type === "fbq:scan-progress") {
    return reply(async () => {
      const cur = (await chrome.storage.local.get(SCAN_KEY))[SCAN_KEY] || {};
      await chrome.storage.local.set({ [SCAN_KEY]: { ...cur, status: "scanning", found: Number(msg.found) || 0, at: Date.now() } });
      return { ok: true };
    });
  }

  if (msg.type === "fbq:scan-done") {
    return reply(async () => {
      const groups = (Array.isArray(msg.groups) ? msg.groups : [])
        .slice(0, 1000)
        .map((g) => ({ id: String(g.id || ""), name: String(g.name || ""), url: String(g.url || "") }))
        .filter((g) => g.id && g.url);
      await chrome.storage.local.set({
        [SCAN_KEY]: { status: "done", found: groups.length, groups, error: msg.error ? String(msg.error) : "", stopped: !!msg.stopped, at: Date.now() },
      });
      await chrome.storage.session.remove(SCANJOB_KEY);
      return { ok: true };
    });
  }

  // 後台重新整理後要上次抓到的清單
  if (msg.type === "fbq:scan-get") {
    return reply(async () => ({ ok: true, scan: (await chrome.storage.local.get(SCAN_KEY))[SCAN_KEY] || null }));
  }

  // 後台挑完了 → 清掉暫存的清單
  if (msg.type === "fbq:scan-clear") {
    return reply(async () => {
      await chrome.storage.local.remove(SCAN_KEY);
      await chrome.storage.session.remove(SCANJOB_KEY);
      return { ok: true };
    });
  }

  /* ───────── 同事版授權碼（app.html 用）───────── */
  if (msg.type === "fbq:license-check") {
    return reply(async () => {
      const lic = await license.check({ force: !!msg.force });
      return { ok: true, license: lic, message: self.FBQLicense.message(lic) };
    });
  }
  if (msg.type === "fbq:license-set") {
    return reply(async () => {
      const lic = await license.setKey(msg.key);
      return { ok: true, license: lic, message: self.FBQLicense.message(lic) };
    });
  }

  /* ───────── 刪除貼文 ───────── */
  // 🔴 只刪「這個身分自己發的、開頭跟這篇文案一樣」的貼文（content.js 兩個條件都比對過才按）；別人的貼文連選單都不會打開。
  //    流程：每個社團先開「這個成員在此社團的貼文」頁（/groups/<社團>/user/<成員代號>/，每一則右上角「⋯」都有「刪除貼文」）；
  //    成員代號還不知道的第一次，先開社團搜尋頁找一則這個身分發的貼文、從作者連結學到代號再換過去（fbq:del-uid）。

  if (msg.type === "fbq:del-launch") {
    return reply(async () => {
      const p = msg.payload;
      if (!p || p.v !== 1 || !Array.isArray(p.groups) || !p.groups.length) throw new Error("資料格式不對");
      if (await getJob()) return { ok: false, error: "發佈還在跑，等它結束或先按「停止」再刪" };
      if (await getDelJob()) return { ok: false, error: "上一批刪除還在跑，先按「停止」" };
      if (fromAppPage(sender)) {
        const lic = await license.check({ event: "launch" });
        if (!lic.ok) return { ok: false, error: self.FBQLicense.message(lic), license: lic };
      }
      const identity = { name: String((p.identity && p.identity.name) || ""), kind: p.identity && p.identity.kind === "account" ? "account" : "page" };
      if (!identity.name) throw new Error("沒有發文身分");
      const snippet = String((p.match && p.match.snippet) || "").trim();
      if (!snippet) throw new Error("沒有文案開頭可以比對");
      const uids = (await chrome.storage.local.get(UIDS_KEY))[UIDS_KEY] || {};
      const job = {
        v: 1,
        identity,
        identityUid: String(p.identityUid || uids[identity.name] || "").replace(/\D/g, ""),
        locale: p.locale === "en" ? "en" : "zh-TW",
        match: { snippet, query: String((p.match && p.match.query) || snippet), kind: p.match && p.match.kind === "keyword" ? "keyword" : "snippet" },
        confirmEach: !!p.confirmEach,
        gapSec: Math.max(0, Number(p.gapSec) || 0),
        groups: p.groups.map((g) => ({ id: String(g.id || ""), name: String(g.name || ""), url: String(g.url || "") })),
        index: 0,
        tabId: null,
        startedAt: Date.now(),
      };
      await saveDelJob(job);
      await setDelProgress({
        kind: "delete",
        status: "running",
        total: job.groups.length,
        index: 0,
        results: [],
        identityName: identity.name,
        identityUid: job.identityUid,
        adTitle: String(p.adTitle || ""),
        adSnippet: String(p.adSnippet || snippet),
        groupNames: Object.fromEntries(job.groups.map((g) => [g.id, g.name])),
        groupIds: job.groups.map((g) => g.id),
      });
      await openDelGroup(job);
      return { ok: true };
    });
  }

  // 社團頁 content.js → 「我這個分頁是不是來刪貼文的？」
  if (msg.type === "fbq:del-current") {
    return reply(async () => {
      const job = await getDelJob();
      if (!job) return { ok: true, job: null };
      if (sender.tab && job.tabId != null && sender.tab.id !== job.tabId) return { ok: true, job: null };
      return {
        ok: true,
        job: {
          identity: job.identity,
          identityUid: job.identityUid,
          locale: job.locale,
          match: job.match,
          confirmEach: !!job.confirmEach,
          gapSec: Number(job.gapSec) || 0,
          index: job.index,
          startedAt: job.startedAt || 0,
          total: job.groups.length,
          group: job.groups[job.index] || null,
        },
      };
    });
  }

  // content.js 在搜尋頁學到這個身分的成員代號 → 記住（這批與以後都用）
  if (msg.type === "fbq:del-uid") {
    return reply(async () => {
      const uid = String(msg.uid || "").replace(/\D/g, "");
      if (!uid) return { ok: false, error: "沒有代號" };
      const job = await getDelJob();
      if (job) {
        job.identityUid = uid;
        await saveDelJob(job);
        const uids = (await chrome.storage.local.get(UIDS_KEY))[UIDS_KEY] || {};
        uids[job.identity.name] = uid;
        await chrome.storage.local.set({ [UIDS_KEY]: uids });
        await setDelProgress({ identityUid: uid });
      }
      return { ok: true };
    });
  }

  // content.js：「我這個分頁看不到了，Facebook 不會往下載入」→ 把它叫回畫面上
  if (msg.type === "fbq:del-front") {
    return reply(async () => ({ ok: await frontDelTab(await getDelJob()) }));
  }

  if (msg.type === "fbq:del-report") {
    return reply(async () => {
      const job = await getDelJob();
      if (!job) return { ok: true };
      const results = (await chrome.storage.local.get(DELPROG_KEY))[DELPROG_KEY]?.results || [];
      const g = job.groups[job.index];
      results[job.index] = { groupId: g.id, groupName: g.name, status: msg.status || "scanning", message: msg.message || "", deleted: Number(msg.deleted) || 0, at: new Date().toISOString() };
      await setDelProgress({ results, index: job.index });
      return { ok: true };
    });
  }

  // 這個社團做完（刪了 N 則／沒找到／跳過）→ 記結果、換下一個
  if (msg.type === "fbq:del-next") {
    return reply(async () => {
      const job = await getDelJob();
      if (!job) return { ok: true, done: true };
      const g = job.groups[job.index];
      const prog = (await chrome.storage.local.get(DELPROG_KEY))[DELPROG_KEY] || {};
      const results = prog.results || [];
      const deleted = Number(msg.deleted) || 0;
      const status = String(msg.status || (deleted > 0 ? "deleted" : "notfound"));
      results[job.index] = { groupId: g.id, groupName: g.name, status, message: String(msg.message || ""), deleted, at: new Date().toISOString() };
      job.index += 1;
      if (job.index >= job.groups.length) {
        await setDelProgress({ results, status: "done", index: job.groups.length, finishedAt: Date.now() });
        await chrome.storage.session.remove(DELJOB_KEY);
        return { ok: true, done: true };
      }
      await saveDelJob(job);
      await setDelProgress({ results, index: job.index });
      await openDelGroup(job);
      return { ok: true, done: false, next: job.groups[job.index].name };
    });
  }

  if (msg.type === "fbq:del-stop") {
    return reply(async () => {
      const job = await getDelJob();
      await setDelProgress({ status: "stopped", finishedAt: Date.now() });
      await chrome.storage.session.remove(DELJOB_KEY);
      return { ok: true, hadJob: !!job };
    });
  }

  if (msg.type === "fbq:del-progress-get") {
    return reply(async () => {
      let prog = (await chrome.storage.local.get(DELPROG_KEY))[DELPROG_KEY] || null;
      const job = await getDelJob();
      const alive = await jobAlive(job);
      if (!alive && prog && prog.status === "running") {
        await chrome.storage.session.remove(DELJOB_KEY);
        prog = await setDelProgress({ status: "stopped", finishedAt: Date.now() });
      }
      return { ok: true, progress: prog, running: alive };
    });
  }

  // 後台重新整理後要目前進度
  if (msg.type === "fbq:progress-get") {
    return reply(async () => {
      let prog = (await chrome.storage.local.get(PROGRESS_KEY))[PROGRESS_KEY] || null;
      const job = await getJob();
      const alive = await jobAlive(job);
      if (!alive && prog && prog.status === "running") {
        await chrome.storage.session.remove(JOB_KEY);
        prog = await setProgress({ status: "stopped", finishedAt: Date.now() });
      }
      return { ok: true, progress: prog, running: alive };
    });
  }

  return false;
});
