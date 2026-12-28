"use client";

/**
 * /admin/fb「⏰ 排程」分頁：定期自動發（每 N 天）＋指定時間發（哪一天幾點發哪一篇）。規則見 schedule-core.ts 開頭。
 *
 * 這支做兩件事：
 *   ① 畫面：加／改／刪排程、總開關、排程紀錄。
 *   ② 計時：每 20 秒看一次有沒有到期的，有就替他按「開始發佈」（呼叫 FbGroupManager 傳進來的 launchJob，跟手動發同一條路）。
 *      一次只交一批給外掛；上一批還在跑就等它跑完再交下一篇。
 *
 * 🔴 排程以 IndexedDB 裡那一份為準（每次計時都重讀）：他可能開兩個後台分頁，各自記在記憶體裡會重複發。
 *    再用 navigator.locks 讓同一時間只有一個分頁在處理。
 * 🔴 這一頁關掉就不會發（發文的是外掛，時間到要有人交任務給它）。畫面上要講清楚。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { idbGet, idbSet } from "./idb";
import styles from "./fb.module.css";
import { type SchedState, addDays, clampDays, dueNow, emptySched, hm, nextUp, normalizeSched, plannedOn, rollOver, settle, ymd } from "./schedule-core";

type AdLite = { id: string; title: string; text: string; images: { dataUrl: string }[] };
type IdentityLite = { id: string; name: string; kind: "page" | "account" };
type GroupLite = { id: string; name: string; url: string; enabled: boolean };
type ProgressLite = { status: string; today: number; dailyLimit: number; finishedAt?: number; identityName?: string } | null;

export type FbScheduleProps = {
  loaded: boolean;
  ads: AdLite[];
  identities: IdentityLite[];
  groupsForIdentity: (identityId: string) => GroupLite[];
  dailyLimit: number;
  extVersion: string;
  /** 發佈或刪除有一批正在跑 */
  busy: boolean;
  progress: ProgressLite;
  launchJob: (ad: AdLite, identity: IdentityLite, groups: GroupLite[]) => Promise<{ ok: boolean; error?: string }>;
  showToast: (msg: string, type?: string) => void;
};

const KEY = "schedule";
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const WEEK = ["日", "一", "二", "三", "四", "五", "六"];
const dateLabel = (d: string) => {
  const [y, m, day] = d.split("-").map(Number);
  return `${m}/${day}（${WEEK[new Date(y, m - 1, day).getDay()]}）`;
};
const fmtAt = (ms: number) => new Date(ms).toLocaleString("zh-TW", { hour12: false, month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

export default function FbSchedule(props: FbScheduleProps) {
  const { loaded, ads, identities, groupsForIdentity, dailyLimit, extVersion, busy } = props;
  const [sched, setSched] = useState<SchedState>(emptySched);
  const [ready, setReady] = useState(false);
  const today = ymd(new Date());

  // 計時那邊要拿「現在」的 props，不是掛計時器當下的那一份
  const latest = useRef(props);
  latest.current = props;
  const holdUntil = useRef(0); // 剛交出一批／上一批剛結束，先等一下再交下一批
  const wasBusy = useRef(false);
  const noExtWarned = useRef("");

  /** 改排程：讀 IndexedDB 最新那份 → 套用 → 寫回 → 更新畫面（跟計時器共用，才不會互相蓋掉） */
  const mutate = useCallback(async (fn: (s: SchedState) => SchedState) => {
    const cur = normalizeSched(await idbGet<unknown>(KEY, null));
    const next = fn(cur);
    if (next !== cur) await idbSet(KEY, next);
    setSched(next);
    return next;
  }, []);

  useEffect(() => {
    (async () => {
      setSched(normalizeSched(await idbGet<unknown>(KEY, null)));
      setReady(true);
    })();
  }, []);

  // 上一批剛跑完 → 隔 60 秒再交下一篇（不要兩篇黏在一起發）
  useEffect(() => {
    if (wasBusy.current && !busy) holdUntil.current = Math.max(holdUntil.current, Date.now() + 60000);
    wasBusy.current = busy;
  }, [busy]);

  const tick = useCallback(async () => {
    const p = latest.current;
    if (!p.loaded) return;
    const titleOf = (adId: string) => p.ads.find((a) => a.id === adId)?.title || "（文案已刪除）";
    const body = async () => {
      const now = new Date();
      const day = ymd(now);
      const cur = normalizeSched(await idbGet<unknown>(KEY, null));
      let s = rollOver(cur, day, titleOf, now.getTime());
      const due = s.on ? dueNow(s, day, hm(now))[0] : undefined;
      if (due && !p.busy && Date.now() >= holdUntil.current) {
        const ad = p.ads.find((a) => a.id === due.adId);
        const identity = p.identities.find((i) => i.id === due.identityId) || (p.identities.length === 1 ? p.identities[0] : undefined);
        const groups = identity ? p.groupsForIdentity(identity.id).filter((g) => g.enabled) : [];
        const title = titleOf(due.adId);
        // 今天這個身分已經發到每日上限（看外掛最後一批回報的數字，而且那一批是今天的）→ 這一篇略過
        const pr = p.progress;
        const capped = !!identity && p.dailyLimit > 0 && !!pr && !!pr.finishedAt && ymd(new Date(pr.finishedAt)) === day && pr.identityName === identity.name && pr.today >= p.dailyLimit;
        const skip = (note: string) => (s = settle(s, due, day, "skipped", note, title, now.getTime()));
        if (!ad) skip("這篇文案已經被刪掉了");
        else if (!ad.text.trim() && !ad.images.length) skip("這篇文案沒有內容");
        else if (!identity) skip("發文身分已經被刪掉了");
        else if (!groups.length) skip(`「${identity.name}」底下沒有啟用的社團`);
        else if (capped) skip(`今天已達每日上限（${p.dailyLimit} 個），這一篇略過`);
        else if (!p.extVersion) {
          // 外掛沒在：不算略過，留著等外掛回來（同一筆只提醒一次）
          if (noExtWarned.current !== due.id + day) {
            noExtWarned.current = due.id + day;
            p.showToast(`排程「${title}」時間到了，但沒偵測到外掛，等外掛回來再發`, "warn");
          }
        } else {
          holdUntil.current = Date.now() + 20000;
          const ack = await p.launchJob(ad, identity, groups);
          if (ack.ok) {
            s = settle(s, due, day, "launched", `${due.time} 的排程，發到 ${groups.length} 個社團（${identity.name}）`, title, Date.now());
            p.showToast(`排程：開始發「${title}」`, "ok");
          } else if (ack.error) skip(`外掛不收：${ack.error}`);
          // 外掛完全沒回話＝暫時的（背景程式剛被回收之類），留著 20 秒後再試
        }
      }
      if (s !== cur) await idbSet(KEY, s);
      setSched(s);
    };
    // 同一時間只讓一個分頁處理；搶不到的那個分頁只更新畫面
    const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
    if (locks?.request) {
      await locks.request("fbq-sched", { ifAvailable: true }, async (lock) => {
        if (lock) await body();
        else setSched(normalizeSched(await idbGet<unknown>(KEY, null)));
      });
    } else await body();
  }, []);

  useEffect(() => {
    if (!ready || !loaded) return;
    let stopped = false;
    let running = false;
    const run = async () => {
      if (stopped || running) return;
      running = true;
      try {
        await tick();
      } catch {
        /* 下一輪再試 */
      } finally {
        running = false;
      }
    };
    run();
    const t = setInterval(run, 20000);
    return () => {
      stopped = true;
      clearInterval(t);
    };
  }, [ready, loaded, tick]);

  // ── 表單 ──
  const [rAd, setRAd] = useState("");
  const [rId, setRId] = useState("");
  const [rDays, setRDays] = useState("7");
  const [rTime, setRTime] = useState("09:00");
  const [rStart, setRStart] = useState(today);
  const [oAd, setOAd] = useState("");
  const [oId, setOId] = useState("");
  const [oDate, setODate] = useState(today);
  const [oTime, setOTime] = useState("09:00");
  const adOf = (id: string) => ads.find((a) => a.id === id);
  const idOf = (id: string) => identities.find((i) => i.id === id) || (identities.length === 1 ? identities[0] : undefined);
  const pickAd = (v: string) => v || ads[0]?.id || "";
  const pickId = (v: string) => v || identities[0]?.id || "";
  const groupCount = (identityId: string) => {
    const i = idOf(identityId);
    return i ? groupsForIdentity(i.id).filter((g) => g.enabled).length : 0;
  };

  const addRule = async () => {
    const adId = pickAd(rAd);
    const identityId = pickId(rId);
    if (!adId) return props.showToast("請先到「廣告文案」建立文案", "warn");
    if (!identityId) return props.showToast("請先到「設定」新增發文身分", "warn");
    if (!/^\d{2}:\d{2}$/.test(rTime) || !/^\d{4}-\d{2}-\d{2}$/.test(rStart)) return props.showToast("日期或時間沒填好", "warn");
    if (rStart < today) return props.showToast("第一次發的日期不能是過去", "warn");
    const everyDays = clampDays(rDays);
    const s = await mutate((cur) => {
      // 同一篇文案＋同一個身分只留一條定期排程：再加一次就是改設定
      const rest = cur.rules.filter((r) => !(r.adId === adId && r.identityId === identityId));
      return { ...cur, rules: [...rest, { id: uid(), adId, identityId, everyDays, time: rTime, nextDate: rStart, enabled: true }] };
    });
    props.showToast(`已設定：「${adOf(adId)?.title || ""}」每 ${everyDays} 天 ${rTime} 發一次，第一次 ${dateLabel(rStart)}${s.on ? "" : "。記得把上面的總開關打開"}`, "ok");
  };
  const addOnce = async () => {
    const adId = pickAd(oAd);
    const identityId = pickId(oId);
    if (!adId) return props.showToast("請先到「廣告文案」建立文案", "warn");
    if (!identityId) return props.showToast("請先到「設定」新增發文身分", "warn");
    if (!/^\d{2}:\d{2}$/.test(oTime) || !/^\d{4}-\d{2}-\d{2}$/.test(oDate)) return props.showToast("日期或時間沒填好", "warn");
    if (oDate < today || (oDate === today && oTime <= hm(new Date()))) return props.showToast("這個時間已經過了，請選之後的時間", "warn");
    const s = await mutate((cur) => ({ ...cur, onces: [...cur.onces, { id: uid(), adId, identityId, date: oDate, time: oTime, status: "wait" }] }));
    props.showToast(`已排定：${dateLabel(oDate)} ${oTime} 發「${adOf(adId)?.title || ""}」${s.on ? "" : "。記得把上面的總開關打開"}`, "ok");
  };

  const up = nextUp(sched, today);
  const rules = [...sched.rules].sort((a, b) => (a.nextDate + a.time < b.nextDate + b.time ? -1 : 1));
  const onces = [...sched.onces].sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : 1));
  const waiting = onces.filter((o) => o.status === "wait");
  const past = onces.filter((o) => o.status !== "wait").reverse().slice(0, 15);
  // 接下來 7 天，哪幾天排的社團數超過每日上限（超過的那幾篇會被略過，先講）
  const overDays: string[] = [];
  if (dailyLimit > 0) {
    for (let i = 0; i < 7; i++) {
      const d = addDays(today, i);
      const total = plannedOn(sched, d).reduce((n, x) => n + groupCount(x.identityId), 0);
      if (total > dailyLimit) overDays.push(`${dateLabel(d)} 排了 ${plannedOn(sched, d).length} 篇共 ${total} 個社團`);
    }
  }
  const ONCE_STATUS: Record<string, string> = { wait: "等待中", done: "已發", skipped: "略過", missed: "錯過" };
  const LOG_STATUS: Record<string, string> = { launched: "已開始發", skipped: "略過", missed: "錯過" };

  const adSelect = (value: string, onChange: (v: string) => void) => (
    <select className={styles.input} value={pickAd(value)} onChange={(e) => onChange(e.target.value)}>
      {ads.length ? ads.map((a) => <option key={a.id} value={a.id}>{a.title}</option>) : <option value="">（請先建立文案）</option>}
    </select>
  );
  const idSelect = (value: string, onChange: (v: string) => void) => (
    <select className={styles.input} value={pickId(value)} onChange={(e) => onChange(e.target.value)}>
      {identities.length ? (
        identities.map((i) => <option key={i.id} value={i.id}>{i.name}（{groupsForIdentity(i.id).filter((g) => g.enabled).length} 個社團）</option>)
      ) : (
        <option value="">（請先到設定新增身分）</option>
      )}
    </select>
  );

  return (
    <>
      <section className={`${styles.card} ${sched.on ? "" : styles.warnCard}`}>
        <div className={styles.between}>
          <h2 className={styles.h2}>⏰ 排程自動發文</h2>
          {/* 2026-12-28 原本是「□ 已關閉」的勾選框：他看成「已關閉沒打勾＝沒關」，排程一整天沒跑。改成狀態＋一顆寫明動作的按鈕。 */}
          <span>
            <b className={sched.on ? styles.okText : styles.warnText}>{sched.on ? "🟢 排程開著，時間到會自己發" : "⛔ 排程現在是關的，下面排的都不會發"}</b>{" "}
            <button type="button" className={sched.on ? styles.btnSm : styles.run} onClick={() => mutate((cur) => ({ ...cur, on: !cur.on }))}>
              {sched.on ? "關掉排程" : "▶ 開啟排程"}
            </button>
          </span>
        </div>
        <p className={styles.hint}>
          時間到了會自己開始發，發到該身分底下<b>全部啟用的社團</b>，照「設定」裡的間隔與每日上限。
          <br />
          🔴 <b>這一頁要開著</b>（可以切到別的分頁、縮小視窗），Chrome 要登入 Facebook。電腦關機、Chrome 關掉、這一頁關掉就不會發；當天稍晚再打開這一頁會補發，過了當天就不補。
        </p>
        <p className={styles.hint}>
          {!extVersion ? <span className={styles.warnText}>沒偵測到外掛，時間到了也發不出去。</span> : null}
          {busy ? "現在有一批正在跑，排程的下一篇會等它跑完再開始。" : null}{" "}
          {up ? (
            <>
              下一篇：<b>{dateLabel(up.date)} {up.time}</b>「{adOf(up.adId)?.title || "（文案已刪除）"}」
            </>
          ) : (
            "目前沒有排定的。"
          )}
        </p>
        {overDays.length > 0 && (
          <p className={styles.hint}>
            <span className={styles.warnText}>
              ⚠ 超過每日上限（{dailyLimit} 個）：{overDays.join("；")}。發到上限就停，排比較晚的那幾篇會被略過。建議錯開日期，或把不相關的社團停用。
            </span>
          </p>
        )}
      </section>

      <section className={styles.card}>
        <h2 className={styles.h2}>🔁 定期自動發（每幾天發一次）</h2>
        <div className={styles.impRow}>
          <label className={styles.lbl}>文案{adSelect(rAd, setRAd)}</label>
          <label className={styles.lbl}>發文身分{idSelect(rId, setRId)}</label>
          <label className={styles.lbl}>
            每幾天
            <select className={styles.input} value={["5", "7"].includes(rDays) ? rDays : "x"} onChange={(e) => setRDays(e.target.value === "x" ? "3" : e.target.value)}>
              <option value="5">每 5 天</option>
              <option value="7">每 7 天</option>
              <option value="x">自訂</option>
            </select>
          </label>
          {!["5", "7"].includes(rDays) && (
            <label className={styles.lbl}>
              天數
              <input className={styles.input} type="number" min={1} max={60} value={rDays} onChange={(e) => setRDays(e.target.value)} />
            </label>
          )}
          <label className={styles.lbl}>幾點<input className={styles.input} type="time" value={rTime} onChange={(e) => setRTime(e.target.value)} /></label>
          <label className={styles.lbl}>第一次<input className={styles.input} type="date" min={today} value={rStart} onChange={(e) => setRStart(e.target.value)} /></label>
          <button type="button" className={styles.run} onClick={addRule}>＋ 加入定期排程</button>
        </div>
        <p className={styles.hint}>同一篇文案＋同一個身分只會有一條；再加一次就是改設定。</p>
        {rules.length === 0 ? (
          <p className={styles.empty}>還沒有定期排程。</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr><th>啟用</th><th>文案</th><th>身分</th><th>頻率</th><th>下一次</th><th>社團</th><th /></tr>
              </thead>
              <tbody>
                {rules.map((r) => (
                  <tr key={r.id}>
                    <td><input type="checkbox" checked={r.enabled} onChange={(e) => mutate((cur) => ({ ...cur, rules: cur.rules.map((x) => (x.id === r.id ? { ...x, enabled: e.target.checked } : x)) }))} /></td>
                    <td>{adOf(r.adId)?.title || <span className={styles.warnText}>（文案已刪除）</span>}</td>
                    <td>{idOf(r.identityId)?.name || <span className={styles.warnText}>（身分已刪除）</span>}</td>
                    <td>每 {r.everyDays} 天 {r.time}</td>
                    <td>
                      <input
                        className={styles.input}
                        type="date"
                        min={today}
                        value={r.nextDate}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (/^\d{4}-\d{2}-\d{2}$/.test(v) && v >= today) mutate((cur) => ({ ...cur, rules: cur.rules.map((x) => (x.id === r.id ? { ...x, nextDate: v } : x)) }));
                        }}
                      />
                    </td>
                    <td>{groupCount(r.identityId)} 個</td>
                    <td><button type="button" className={styles.btnSmDanger} onClick={() => mutate((cur) => ({ ...cur, rules: cur.rules.filter((x) => x.id !== r.id) }))}>移除</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className={styles.card}>
        <h2 className={styles.h2}>📅 指定時間發（哪一天幾點發哪一篇）</h2>
        <div className={styles.impRow}>
          <label className={styles.lbl}>文案{adSelect(oAd, setOAd)}</label>
          <label className={styles.lbl}>發文身分{idSelect(oId, setOId)}</label>
          <label className={styles.lbl}>日期<input className={styles.input} type="date" min={today} value={oDate} onChange={(e) => setODate(e.target.value)} /></label>
          <label className={styles.lbl}>幾點<input className={styles.input} type="time" value={oTime} onChange={(e) => setOTime(e.target.value)} /></label>
          <button type="button" className={styles.run} onClick={addOnce}>＋ 排進去</button>
        </div>
        {waiting.length === 0 ? (
          <p className={styles.empty}>還沒有排定的。</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr><th>什麼時候</th><th>文案</th><th>身分</th><th>社團</th><th /></tr>
              </thead>
              <tbody>
                {waiting.map((o) => (
                  <tr key={o.id}>
                    <td><b>{dateLabel(o.date)} {o.time}</b></td>
                    <td>{adOf(o.adId)?.title || <span className={styles.warnText}>（文案已刪除）</span>}</td>
                    <td>{idOf(o.identityId)?.name || <span className={styles.warnText}>（身分已刪除）</span>}</td>
                    <td>{groupCount(o.identityId)} 個</td>
                    <td><button type="button" className={styles.btnSmDanger} onClick={() => mutate((cur) => ({ ...cur, onces: cur.onces.filter((x) => x.id !== o.id) }))}>取消</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {past.length > 0 && (
          <>
            <p className={styles.hint}>
              已經過去的（最近 {past.length} 筆）{" "}
              <button type="button" className={styles.btnSm} onClick={() => mutate((cur) => ({ ...cur, onces: cur.onces.filter((x) => x.status === "wait") }))}>清掉這些</button>
            </p>
            <ul className={styles.ul}>
              {past.map((o) => (
                <li key={o.id}>
                  {dateLabel(o.date)} {o.time}「{adOf(o.adId)?.title || "（文案已刪除）"}」— {ONCE_STATUS[o.status]}
                  {o.note ? `：${o.note}` : ""}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className={styles.card}>
        <h2 className={styles.h2}>排程紀錄</h2>
        <p className={styles.hint}>這裡只記「排程有沒有照時間開始發」；每個社團發成功沒有，看「📜 發佈紀錄」。</p>
        {sched.log.length === 0 ? (
          <p className={styles.empty}>還沒有紀錄。</p>
        ) : (
          <ul className={styles.ul}>
            {sched.log.slice(0, 30).map((l, i) => (
              <li key={l.at + ":" + i}>
                {fmtAt(l.at)}｜{l.kind === "rule" ? "定期" : "指定"}｜<b className={l.status === "launched" ? styles.okText : styles.warnText}>{LOG_STATUS[l.status]}</b>「{l.adTitle}」{l.note ? ` — ${l.note}` : ""}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
