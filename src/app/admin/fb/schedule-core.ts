/**
 * /admin/fb「⏰ 排程」的純邏輯（不碰 React、不碰 IndexedDB，scripts/check-fb-schedule.mjs 直接測）。
 *
 * 2026-12-24 他說「目前我是自己選擇每天要發哪一篇文案，我想做一個自動發文的按鈕，設定我做好的每一個文案都能
 * 每五天或每七天就自動發文」「還要一個按鈕設計自動排文，我要設定哪一天幾點發哪一篇」。兩種排程：
 *   - rule（定期）：這篇文案每 N 天、幾點發一次。nextDate＝下一次要發的日期，發完（或略過）就往後推 N 天。
 *   - once（指定）：哪一天幾點發哪一篇，發一次。
 *
 * 他選的規則（同一天問的）：
 *   - 發到哪些社團：一律發該身分底下全部啟用的社團（不另外記一組）。
 *   - 錯過時間（電腦／Chrome 沒開）：**當天**開了就補發；過了當天不補，定期的等下一輪、指定的標「錯過」。
 *   - 同一天好幾篇、超過每日上限：發到上限，剩的略過（定期的等它下一輪）。
 *
 * 🔴 排程只存在他自己瀏覽器的 IndexedDB（key "schedule"），跟文案一樣不上雲。
 * 🔴 真正發文的還是外掛：排程只是時間到了替他按「開始發佈」，所以這一頁要開著、Chrome 要登入 Facebook。
 */
export type SchedRule = {
  id: string;
  adId: string;
  identityId: string;
  /** 每幾天發一次（1～60） */
  everyDays: number;
  /** "HH:MM" 本機時間 */
  time: string;
  /** "YYYY-MM-DD" 下一次要發的日期 */
  nextDate: string;
  enabled: boolean;
};
export type SchedOnce = {
  id: string;
  adId: string;
  identityId: string;
  date: string;
  time: string;
  status: "wait" | "done" | "skipped" | "missed";
  note?: string;
};
export type SchedLog = { at: number; adTitle: string; kind: "rule" | "once"; status: "launched" | "skipped" | "missed"; note: string };
export type SchedState = { on: boolean; rules: SchedRule[]; onces: SchedOnce[]; log: SchedLog[] };
export type SchedDue = { kind: "rule" | "once"; id: string; adId: string; identityId: string; time: string };

export const SCHED_LOG_MAX = 60;
export const emptySched = (): SchedState => ({ on: false, rules: [], onces: [], log: [] });

/** 存檔讀回來的東西不一定齊（舊版、手動改過）：缺的補預設，格式不對的丟掉 */
export function normalizeSched(raw: unknown): SchedState {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<SchedState>;
  const okDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
  const okTime = (s: unknown): s is string => typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
  return {
    on: !!r.on,
    rules: (Array.isArray(r.rules) ? r.rules : [])
      .filter((x) => x && x.id && x.adId && okDate(x.nextDate) && okTime(x.time))
      .map((x) => ({ ...x, everyDays: clampDays(x.everyDays), enabled: x.enabled !== false })),
    onces: (Array.isArray(r.onces) ? r.onces : []).filter((x) => x && x.id && x.adId && okDate(x.date) && okTime(x.time)),
    log: (Array.isArray(r.log) ? r.log : []).slice(0, SCHED_LOG_MAX),
  };
}

export const clampDays = (n: unknown): number => Math.min(60, Math.max(1, Math.round(Number(n) || 7)));
const pad = (n: number) => String(n).padStart(2, "0");
/** 本機日期（不是 UTC：他說的「哪一天幾點」是台灣時間，toISOString 會在早上 8 點前算成前一天） */
export const ymd = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const hm = (d: Date): string => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return ymd(new Date(y, m - 1, d + n));
}

const pushLog = (s: SchedState, entry: SchedLog): SchedLog[] => [entry, ...s.log].slice(0, SCHED_LOG_MAX);

/**
 * 換日整理：過了當天還沒發的不補。
 * 定期的把 nextDate 往後推到今天以後（照原本的節奏，不是從今天重算）；指定的標成「錯過」。
 * 總開關關著的時候也照樣整理，但不寫「錯過」紀錄（他自己關的，不算錯過）。沒有變動就回傳同一個物件。
 */
export function rollOver(s: SchedState, today: string, titleOf: (adId: string) => string, now: number): SchedState {
  let changed = false;
  let log = s.log;
  const rules = s.rules.map((r) => {
    if (r.nextDate >= today) return r;
    let next = r.nextDate;
    while (next < today) next = addDays(next, r.everyDays);
    changed = true;
    if (s.on && r.enabled) log = [{ at: now, adTitle: titleOf(r.adId), kind: "rule" as const, status: "missed" as const, note: `${r.nextDate} ${r.time} 那一次沒發（電腦或這一頁沒開），下一次 ${next}` }, ...log];
    return { ...r, nextDate: next };
  });
  const onces = s.onces.map((o) => {
    if (o.status !== "wait" || o.date >= today) return o;
    changed = true;
    if (s.on) log = [{ at: now, adTitle: titleOf(o.adId), kind: "once" as const, status: "missed" as const, note: `${o.date} ${o.time} 沒發（電腦或這一頁沒開）` }, ...log];
    return { ...o, status: "missed" as const, note: "當天電腦或這一頁沒開" };
  });
  return changed ? { ...s, rules, onces, log: log.slice(0, SCHED_LOG_MAX) } : s;
}

/** 現在該發的（今天、時間到了、還沒發），照排定時間先後。當天晚開機也算（補發）。 */
export function dueNow(s: SchedState, today: string, nowHM: string): SchedDue[] {
  const out: SchedDue[] = [];
  for (const r of s.rules) if (r.enabled && r.nextDate === today && r.time <= nowHM) out.push({ kind: "rule", id: r.id, adId: r.adId, identityId: r.identityId, time: r.time });
  for (const o of s.onces) if (o.status === "wait" && o.date === today && o.time <= nowHM) out.push({ kind: "once", id: o.id, adId: o.adId, identityId: o.identityId, time: o.time });
  return out.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : a.kind === b.kind ? 0 : a.kind === "once" ? -1 : 1));
}

/** 一筆到期的處理完了（交給外掛了／略過）：定期的往後推 N 天，指定的改狀態；寫一筆紀錄 */
export function settle(s: SchedState, due: SchedDue, today: string, outcome: "launched" | "skipped", note: string, adTitle: string, now: number): SchedState {
  return {
    ...s,
    rules: due.kind === "rule" ? s.rules.map((r) => (r.id === due.id ? { ...r, nextDate: addDays(today, r.everyDays) } : r)) : s.rules,
    onces: due.kind === "once" ? s.onces.map((o) => (o.id === due.id ? { ...o, status: outcome === "launched" ? ("done" as const) : ("skipped" as const), note } : o)) : s.onces,
    log: pushLog(s, { at: now, adTitle, kind: due.kind, status: outcome, note }),
  };
}

/** 下一筆會發的（給畫面顯示「下一個：…」）；沒有就 null */
export function nextUp(s: SchedState, today: string): { date: string; time: string; adId: string; kind: "rule" | "once" } | null {
  const all = [
    ...s.rules.filter((r) => r.enabled && r.nextDate >= today).map((r) => ({ date: r.nextDate, time: r.time, adId: r.adId, kind: "rule" as const })),
    ...s.onces.filter((o) => o.status === "wait" && o.date >= today).map((o) => ({ date: o.date, time: o.time, adId: o.adId, kind: "once" as const })),
  ].sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : 1));
  return all[0] || null;
}

/** 某一天排了哪幾篇（給畫面算「那天要發幾個社團，會不會超過每日上限」）。定期的照節奏往後推算。 */
export function plannedOn(s: SchedState, date: string): { adId: string; identityId: string; time: string }[] {
  const out: { adId: string; identityId: string; time: string }[] = [];
  for (const r of s.rules) {
    if (!r.enabled || date < r.nextDate) continue;
    let d = r.nextDate;
    while (d < date) d = addDays(d, r.everyDays);
    if (d === date) out.push({ adId: r.adId, identityId: r.identityId, time: r.time });
  }
  for (const o of s.onces) if (o.status === "wait" && o.date === date) out.push({ adId: o.adId, identityId: o.identityId, time: o.time });
  return out.sort((a, b) => (a.time < b.time ? -1 : 1));
}
