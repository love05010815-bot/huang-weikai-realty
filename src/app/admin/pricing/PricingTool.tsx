"use client";

/**
 * 開價速算的畫面（手機優先：他是站在屋主面前、或從手機桌面點進來用的）。
 *
 * 流程：打地址／社區名（或用現在位置）→ 座標 → /api/admin/pricing 回周邊 800 公尺近 5 年的成交
 *       → 以下全部在瀏覽器算（lib/pricing.ts）：同類型 300 公尺、同社區、其他類型、區域趨勢、開價與實拿。
 *
 * ⚠️ 開價數字放最上面（他要的是「快速產出」），依據（成交明細）在下面，一筆一筆可以勾掉重算。
 * ⚠️ 查到之後自己捲到結果（這個站被回報很多次「按了沒反應」其實是結果開在畫面外）。
 * ⚠️ 顏色一律 var(--adm-*)（pricing.module.css），不寫死色碼。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ADDR_INDEX_URL, findRoads, type AddrIndex, type RoadHit } from "@/lib/address-index";
import { findCommunities, garbageGeoUrl, locate, splitTail, type Community, type GeoFile } from "@/lib/garbage-truck";
import type { EstimateType } from "@/lib/lvr-estimate";
import { floorLabel, isoToRoc } from "@/lib/lvr-parse";
import {
  MIN_COMPS,
  PERIODS,
  PRICING_TYPES,
  RADII,
  askPrice,
  autoScope,
  communityDeals,
  dealPrice,
  doorKey,
  fmtUnit,
  fmtWan,
  guessSubject,
  monthsBefore,
  otherTypeGroups,
  sameTypeDeals,
  scopeText,
  sellerNet,
  typeLabel,
  typicalParkingWan,
  unitStats,
  usable,
  type NearDeal,
  type Scope,
  type Similar,
  type UnitStats,
} from "@/lib/pricing";
import type { PricingPayload } from "@/lib/pricing-data";
import styles from "./pricing.module.css";

const DISTRICTS = ["梧棲區", "清水區", "沙鹿區", "龍井區"];
const PREFS_KEY = "pricing-prefs-v1";

type Origin = { lat: number; lng: number; label: string; note: string; district: string | null; door: string | null };

type Data = PricingPayload;

type Status = { kind: "idle" } | { kind: "busy"; text: string } | { kind: "error"; text: string };
type Basis = "p25" | "median" | "p75" | "custom";

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return (await res.json()) as T;
}

/** 「１２.５」「1,250」→ 數字；空白或不是數字回 null */
function num(text: string): number | null {
  const t = text.normalize("NFKC").replace(/[,\s]/g, "");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** 清單一次先畫幾筆（新成屋社區一查上千筆，手機一次畫完會卡） */
const LIST_STEP = 40;

export default function PricingTool({ communities, endpoint = "/api/admin/pricing" }: { communities: Community[]; endpoint?: string }) {
  // ── 搜尋
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [addrIndex, setAddrIndex] = useState<AddrIndex | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [origin, setOrigin] = useState<Origin | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const geoCache = useRef(new Map<string, GeoFile>());
  const indexAsked = useRef(false);
  const resultRef = useRef<HTMLDivElement>(null);

  // ── 這間房子
  const [type, setType] = useState<EstimateType>("apt");
  const [pingText, setPingText] = useState("");
  const [ageText, setAgeText] = useState("");
  const [parkingOn, setParkingOn] = useState(false);
  const [parkingText, setParkingText] = useState("");

  // ── 比對範圍
  const [manualScope, setManualScope] = useState<Scope | null>(null);
  const [ageNear, setAgeNear] = useState(true);
  const [pingNear, setPingNear] = useState(false);
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});

  // ── 開價與稅費
  const [useCommunity, setUseCommunity] = useState(false);
  const [basis, setBasis] = useState<Basis>("median");
  const [customUnit, setCustomUnit] = useState("");
  const [roomPct, setRoomPct] = useState(8);
  const [feePct, setFeePct] = useState("4");
  const [miscText, setMiscText] = useState("2");
  const [landTaxText, setLandTaxText] = useState("");
  const [loanText, setLoanText] = useState("");
  const [buyDate, setBuyDate] = useState("");
  const [buyPriceText, setBuyPriceText] = useState("");
  const [selfUse, setSelfUse] = useState(false);
  const [copied, setCopied] = useState(false);

  // 議價空間、服務費、雜費是他的習慣值，記在這台手機
  useEffect(() => {
    try {
      const p = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}") as { roomPct?: number; feePct?: string; misc?: string };
      if (typeof p.roomPct === "number") setRoomPct(p.roomPct);
      if (typeof p.feePct === "string") setFeePct(p.feePct);
      if (typeof p.misc === "string") setMiscText(p.misc);
    } catch {}
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ roomPct, feePct, misc: miscText }));
    } catch {}
  }, [roomPct, feePct, miscText]);

  const ensureIndex = useCallback(() => {
    if (indexAsked.current) return;
    indexAsked.current = true;
    getJson<AddrIndex>(ADDR_INDEX_URL)
      .then(setAddrIndex)
      .catch(() => {
        indexAsked.current = false;
      });
  }, []);

  const communityHits = useMemo(() => findCommunities(communities, query, 6), [communities, query]);
  // 成交資料只有海線四區，別的區的路不列（選得到卻一定查不到，比沒列更糟）
  const roadHits = useMemo(
    () => (addrIndex && query.trim().length >= 2 ? findRoads(addrIndex, query, 30).filter((h) => DISTRICTS.includes(h.district)).slice(0, 8) : []),
    [addrIndex, query],
  );

  /** 位置 → 抓周邊成交 → 替他猜型態與屋齡 → 捲到結果 */
  const search = useCallback(async (o: Origin) => {
    setOpen(false);
    setStatus({ kind: "busy", text: "正在抓周邊的實價登錄…" });
    try {
      const qs = new URLSearchParams({ lat: String(o.lat), lng: String(o.lng) });
      if (o.district) qs.set("district", o.district);
      const res = await fetch(`${endpoint}?${qs.toString()}`);
      const body = (await res.json().catch(() => null)) as (Data & { error?: string }) | null;
      if (!res.ok || !body || body.error) {
        setStatus({ kind: "error", text: res.status === 403 ? "登入過期了，請重新整理頁面再登入一次。" : body?.error || "成交資料暫時讀不到，請稍後再試一次。" });
        return;
      }
      const guess = guessSubject(body.deals, communityDeals(body.deals, o.door), body.today);
      setOrigin(o);
      setData(body);
      setType(guess.type);
      setAgeText(guess.age == null ? "" : String(Math.round(guess.age)));
      setPingText("");
      setParkingOn(false);
      setParkingText("");
      setManualScope(null);
      setOverrides({});
      setUseCommunity(false);
      setBasis("median");
      setCustomUnit("");
      setStatus({ kind: "idle" });
      window.setTimeout(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
    } catch {
      setStatus({ kind: "error", text: "連線失敗，請確認網路後再試一次。" });
    }
  }, [endpoint]);

  const pickRoad = useCallback(
    async (hit: RoadHit) => {
      const full = `${hit.district}${hit.road}${hit.tail}`;
      setQuery(full);
      setOpen(false);
      setStatus({ kind: "busy", text: "正在定位這個地址…" });
      try {
        let geo = geoCache.current.get(hit.district);
        if (!geo) {
          geo = await getJson<GeoFile>(garbageGeoUrl(hit.district));
          geoCache.current.set(hit.district, geo);
        }
        const { lane, no } = splitTail(geo.roads[hit.road], hit.tail);
        const at = locate(geo, hit.road, lane, no) ?? (lane || no != null ? locate(geo, hit.road, "", null) : null);
        if (!at) {
          setStatus({ kind: "error", text: `門牌資料裡找不到「${hit.district}${hit.road}」的位置，請換附近的路名或用社區名查。` });
          return;
        }
        let note = "";
        let door: string | null = null;
        if (no == null) note = "沒有門牌號，先用這條路的中間位置當中心；補上門牌號（例：100號）才準，也才認得出同社區。";
        else if (at.how === "road") note = "門牌資料裡找不到這個巷弄，先用這條路的中間位置當中心。";
        else if (at.how === "lane") note = "門牌資料裡找不到這條巷弄，先用巷口的位置當中心。";
        else if (at.how === "near" && at.gap > 0) note = `門牌資料裡沒有這個號碼，先用同一條路上最接近的門牌當中心（差 ${at.gap} 號）。`;
        if (no != null && (at.how === "exact" || at.how === "near")) door = doorKey(hit.district, hit.road, lane, no);
        await search({ lat: at.lat, lng: at.lng, label: full, note, district: hit.district, door });
      } catch {
        setStatus({ kind: "error", text: "門牌資料暫時讀不到，請稍後再試一次。" });
      }
    },
    [search],
  );

  const pickCommunity = useCallback(
    (c: Community) => {
      setQuery(c.name);
      void search({ lat: c.lat, lng: c.lng, label: `${c.name}（${c.area}）`, note: "", district: null, door: null });
    },
    [search],
  );

  const submit = useCallback(() => {
    const text = query.trim();
    if (!text) return setStatus({ kind: "error", text: "請先輸入地址或社區名。" });
    const whole = roadHits.find((h) => h.prefix);
    if (whole) return void pickRoad(whole);
    const same = communityHits.find((c) => c.name === text);
    if (same) return pickCommunity(same);
    if (communityHits.length === 1 && roadHits.length === 0) return pickCommunity(communityHits[0]);
    if (communityHits.length + roadHits.length > 1) {
      setOpen(true);
      return setStatus({ kind: "error", text: "有好幾個符合的社區或路名，請從清單點一個。" });
    }
    if (roadHits.length === 1) return void pickRoad(roadHits[0]);
    setStatus({
      kind: "error",
      text: addrIndex ? "找不到這個地址或社區。地址從路名打起（例：梧棲區文化路二段100號）；只有梧棲、清水、沙鹿、龍井有成交資料。" : "路名清單還在載入，請再按一次。",
    });
  }, [query, roadHits, communityHits, pickRoad, pickCommunity, addrIndex]);

  const useMyLocation = useCallback(() => {
    if (!("geolocation" in navigator)) return setStatus({ kind: "error", text: "這個瀏覽器不支援定位，請改用地址或社區名。" });
    setStatus({ kind: "busy", text: "正在取得現在的位置…" });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setQuery("");
        void search({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          label: "現在的位置",
          note: pos.coords.accuracy > 100 ? `定位誤差約 ${Math.round(pos.coords.accuracy)} 公尺，室內會不準，用地址查比較穩。` : "",
          district: null,
          door: null,
        });
      },
      () => setStatus({ kind: "error", text: "拿不到定位（可能沒有允許定位權限），請改用地址或社區名。" }),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
    );
  }, [search]);

  // ── 以下都是從 data 算出來的
  const ping = num(pingText);
  const age = num(ageText);
  const parkingWan = parkingOn ? (num(parkingText) ?? 0) : 0;
  const today = data?.today ?? "";
  const deals = useMemo(() => data?.deals ?? [], [data]);

  const sim: Similar = useMemo(
    () => ({ age: ageNear && age != null ? age : null, ageBand: 10, ping: pingNear && ping ? ping : null, pingPct: 0.4 }),
    [ageNear, age, pingNear, ping],
  );
  const auto = useMemo(() => (data ? autoScope(deals, type, today, sim) : null), [data, deals, type, today, sim]);
  const scope: Scope = manualScope ?? auto?.scope ?? { radius: 300, months: 12 };
  const nearList = useMemo(() => (data ? sameTypeDeals(deals, type, scope, today, sim) : []), [data, deals, type, scope, today, sim]);
  const nearUsed = useMemo(() => usable(nearList, overrides), [nearList, overrides]);
  const nearStats = useMemo(() => unitStats(nearUsed), [nearUsed]);

  const community = useMemo(() => (data && origin ? communityDeals(deals, origin.door) : null), [data, origin, deals]);
  const commRecent = useMemo(() => (community && today ? community.deals.filter((d) => d.dealDate >= monthsBefore(today, 36)) : []), [community, today]);
  const commUsed = useMemo(() => usable(commRecent, overrides), [commRecent, overrides]);
  const commStats = useMemo(() => unitStats(commUsed), [commUsed]);
  const commMatchesType = community?.type === type;

  const others = useMemo(() => (data ? otherTypeGroups(deals, type, scope, today) : []), [data, deals, type, scope, today]);
  const parkingHint = useMemo(() => typicalParkingWan(nearList), [nearList]);

  const active: UnitStats | null = useCommunity && commMatchesType && commStats ? commStats : nearStats;
  const activeLabel = useCommunity && commMatchesType && commStats ? "同社區近 3 年" : `${scopeText(scope)}同類型`;
  const unit = basis === "custom" ? num(customUnit) : active ? active[basis] : null;

  const netOf = useCallback(
    (price: number) =>
      sellerNet({
        price,
        feePct: num(feePct) ?? 0,
        miscWan: num(miscText) ?? 0,
        landTaxWan: num(landTaxText) ?? 0,
        loanWan: num(loanText) ?? 0,
        buyDate,
        buyPriceWan: num(buyPriceText) ?? 0,
        selfUse,
        today,
      }),
    [feePct, miscText, landTaxText, loanText, buyDate, buyPriceText, selfUse, today],
  );

  const scenarios = useMemo(() => {
    if (!active || !ping) return [];
    return ([
      ["保守", active.p25],
      ["行情", active.median],
      ["積極", active.p75],
    ] as const).map(([name, u]) => {
      const deal = dealPrice(u, ping, parkingWan);
      return { name, unit: u, deal, ask: askPrice(deal, roomPct), net: netOf(deal) };
    });
  }, [active, ping, parkingWan, roomPct, netOf]);

  const picked = useMemo(() => {
    if (unit == null || !ping) return null;
    const deal = dealPrice(unit, ping, parkingWan);
    return { deal, ask: askPrice(deal, roomPct), net: netOf(deal) };
  }, [unit, ping, parkingWan, roomPct, netOf]);

  const toggle = useCallback((d: NearDeal) => {
    setOverrides((prev) => {
      const now = prev[d.id] === undefined ? d.skip == null : prev[d.id];
      return { ...prev, [d.id]: !now };
    });
  }, []);
  const isUsed = (d: NearDeal) => (d.unitWan == null ? false : overrides[d.id] === undefined ? d.skip == null : overrides[d.id]);

  const copyText = useMemo(() => {
    if (!origin || !active) return "";
    const lines = [
      `【${origin.label}】成交行情參考（${isoToRoc(today)}）`,
      `${activeLabel}（${typeLabel(type)}）實價登錄 ${active.n} 筆`,
      `成交單價 ${fmtUnit(active.low)}～${fmtUnit(active.high)} 萬／坪，中位 ${fmtUnit(active.median)}，多數落在 ${fmtUnit(active.p25)}～${fmtUnit(active.p75)}`,
    ];
    if (ping && scenarios.length === 3) {
      lines.push(`以 ${ping} 坪（不含車位）${parkingWan > 0 ? `＋車位 ${fmtWan(parkingWan)} 萬` : ""}推算：成交約 ${fmtWan(scenarios[0].deal)}～${fmtWan(scenarios[2].deal)} 萬`);
      if (picked) lines.push(`建議開價 ${fmtWan(picked.ask)} 萬（預期成交 ${fmtWan(picked.deal)} 萬）`);
    }
    lines.push("資料來源：內政部不動產交易實價查詢服務網");
    return lines.join("\n");
  }, [origin, active, activeLabel, type, today, ping, parkingWan, scenarios, picked]);

  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(copyText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setStatus({ kind: "error", text: "複製失敗，請長按文字自己選取。" });
    }
  }, [copyText]);

  const showSuggest = open && query.trim().length >= 2 && (communityHits.length > 0 || roadHits.length > 0);
  const trend = data?.market?.[type] ?? null;
  const maxQ = trend ? Math.max(1, ...trend.quarters.map((q) => q.n)) : 1;

  return (
    <div className={styles.wrap}>
      {/* ───────── 搜尋 ───────── */}
      <form
        className={styles.card}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label className={styles.fieldLabel} htmlFor="pricing-q">
          地址或社區名
        </label>
        <div className={styles.searchRow}>
          <div className={styles.suggestWrap}>
            <input
              id="pricing-q"
              className={styles.input}
              type="text"
              autoComplete="off"
              enterKeyHint="search"
              placeholder="例：梧棲區八德路一段68號，或社區名"
              value={query}
              onFocus={() => {
                ensureIndex();
                setOpen(true);
              }}
              onChange={(e) => {
                ensureIndex();
                setQuery(e.target.value);
                setOpen(true);
                if (status.kind === "error") setStatus({ kind: "idle" });
              }}
              onBlur={() => window.setTimeout(() => setOpen(false), 180)}
            />
            {showSuggest ? (
              <ul className={styles.suggest}>
                {communityHits.map((c) => (
                  <li key={`c-${c.name}-${c.lat}`}>
                    <button type="button" className={styles.suggestBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => pickCommunity(c)}>
                      <span className={`${styles.tag} ${styles.tagOn}`}>社區</span>
                      {c.name}
                      <span className={styles.mute}>{c.area}</span>
                    </button>
                  </li>
                ))}
                {roadHits.map((h) => (
                  <li key={`r-${h.district}-${h.road}`}>
                    <button type="button" className={styles.suggestBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => void pickRoad(h)}>
                      <span className={styles.tag}>{h.district}</span>
                      {h.road}
                      {h.tail ? <span className={styles.mute}>{h.tail}</span> : null}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <button type="submit" className={styles.goBtn} disabled={status.kind === "busy"}>
            查行情
          </button>
        </div>
        <div className={styles.searchFoot}>
          <button type="button" className={styles.linkBtn} onClick={useMyLocation} disabled={status.kind === "busy"}>
            📍 用現在的位置
          </button>
          <span className={styles.mute}>梧棲・清水・沙鹿・龍井；社區名收錄 {communities.length} 個</span>
        </div>
        {status.kind === "busy" ? <div className={styles.busy}>{status.text}</div> : null}
        {status.kind === "error" ? (
          <div className={styles.warn} role="alert">
            {status.text}
          </div>
        ) : null}
      </form>

      {data && origin ? (
        <div ref={resultRef} className={styles.results}>
          <div className={styles.where}>
            <strong>{origin.label}</strong>
            <span className={styles.mute}>
              {data.district ? `${data.district}・` : ""}800 公尺內近 5 年成交 {deals.length} 筆
            </span>
          </div>
          {origin.note ? <div className={styles.warn}>{origin.note}</div> : null}
          {data.geoError ? <div className={styles.warn}>新進來的成交這次沒定位成功（{data.geoError}），最近一期可能少幾筆。</div> : null}
          {data.geoLeft > 0 ? <div className={styles.warn}>還有 {data.geoLeft} 筆成交沒換成座標，再查一次會繼續補。</div> : null}

          {/* ───────── 這間房子 ───────── */}
          <section className={styles.card}>
            <h2 className={styles.h2}>這間房子</h2>
            <div className={styles.chips}>
              {PRICING_TYPES.map((t) => {
                const n = deals.filter((d) => d.type === t.key && d.dist <= 300).length;
                return (
                  <button
                    key={t.key}
                    type="button"
                    className={`${styles.chip} ${type === t.key ? styles.chipOn : ""}`}
                    onClick={() => {
                      setType(t.key);
                      setManualScope(null);
                      setUseCommunity(false);
                    }}
                  >
                    {t.label}
                    <small>{n}</small>
                  </button>
                );
              })}
            </div>
            <p className={styles.hint}>數字是 300 公尺內近 5 年各型態的成交筆數。</p>
            <div className={styles.grid2}>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>坪數（不含車位）</span>
                <input className={styles.input} inputMode="decimal" placeholder="例：32.5" value={pingText} onChange={(e) => setPingText(e.target.value)} />
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>屋齡（年）</span>
                <input className={styles.input} inputMode="decimal" placeholder="不知道可空白" value={ageText} onChange={(e) => setAgeText(e.target.value)} />
              </label>
            </div>
            <div className={styles.parkRow}>
              <label className={styles.check}>
                <input type="checkbox" checked={parkingOn} onChange={(e) => {
                  setParkingOn(e.target.checked);
                  if (e.target.checked && !parkingText && parkingHint) setParkingText(String(parkingHint));
                }} />
                有車位
              </label>
              {parkingOn ? (
                <>
                  <input className={`${styles.input} ${styles.inputSm}`} inputMode="decimal" placeholder="車位價" value={parkingText} onChange={(e) => setParkingText(e.target.value)} />
                  <span className={styles.mute}>萬{parkingHint ? `（周邊同類型車位中位 ${fmtWan(parkingHint)} 萬）` : ""}</span>
                </>
              ) : null}
            </div>
          </section>

          {/* ───────── 開價 ───────── */}
          <section className={`${styles.card} ${styles.priceCard}`}>
            <h2 className={styles.h2}>
              開價建議<span className={styles.count}>依據：{activeLabel}</span>
            </h2>
            {!active ? (
              <div className={styles.warn}>
                {scopeText(scope)}沒有可以算的{typeLabel(type)}成交。往下把距離或期間放寬，或換一個型態看看。
              </div>
            ) : (
              <>
                {picked ? (
                  <div className={styles.big}>
                    <div>
                      <div className={styles.bigLabel}>建議開價</div>
                      <div className={styles.bigNum}>
                        {fmtWan(picked.ask)}
                        <small>萬</small>
                      </div>
                    </div>
                    <div className={styles.bigSide}>
                      <div>
                        預期成交 <b>{fmtWan(picked.deal)}</b> 萬
                      </div>
                      <div>
                        屋主實拿約 <b>{fmtWan(picked.net.netWan)}</b> 萬
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className={styles.big}>
                    <div>
                      <div className={styles.bigLabel}>成交單價中位</div>
                      <div className={styles.bigNum}>
                        {fmtUnit(active.median)}
                        <small>萬／坪</small>
                      </div>
                    </div>
                    <div className={styles.bigSide}>
                      <div>填上面的坪數，</div>
                      <div>就出總價與開價。</div>
                    </div>
                  </div>
                )}

                <div className={styles.statRow}>
                  <span>最低 {fmtUnit(active.low)}</span>
                  <span>多數 {fmtUnit(active.p25)}～{fmtUnit(active.p75)}</span>
                  <span>最高 {fmtUnit(active.high)}</span>
                  <span className={styles.mute}>萬／坪・{active.n} 筆</span>
                </div>
                {active.n < MIN_COMPS ? <div className={styles.warn}>只有 {active.n} 筆，數字只能當參考，請對照下面每一筆的條件。</div> : null}

                {commStats && commMatchesType ? (
                  <label className={styles.check}>
                    <input type="checkbox" checked={useCommunity} onChange={(e) => setUseCommunity(e.target.checked)} />
                    改用同社區近 3 年的成交算（{commStats.n} 筆、中位 {fmtUnit(commStats.median)} 萬／坪）
                  </label>
                ) : null}

                <div className={styles.rowLabel}>預期成交單價</div>
                <div className={styles.chips}>
                  {(
                    [
                      ["p25", `保守 ${fmtUnit(active.p25)}`],
                      ["median", `行情 ${fmtUnit(active.median)}`],
                      ["p75", `積極 ${fmtUnit(active.p75)}`],
                    ] as const
                  ).map(([k, label]) => (
                    <button key={k} type="button" className={`${styles.chip} ${basis === k ? styles.chipOn : ""}`} onClick={() => setBasis(k)}>
                      {label}
                    </button>
                  ))}
                  <input
                    className={`${styles.input} ${styles.inputSm} ${basis === "custom" ? styles.inputOn : ""}`}
                    inputMode="decimal"
                    placeholder="自訂"
                    value={customUnit}
                    onFocus={() => setBasis("custom")}
                    onChange={(e) => {
                      setCustomUnit(e.target.value);
                      setBasis("custom");
                    }}
                  />
                </div>

                <div className={styles.rowLabel}>預留議價空間</div>
                <div className={styles.chips}>
                  {[3, 5, 8, 10, 12, 15].map((p) => (
                    <button key={p} type="button" className={`${styles.chip} ${roomPct === p ? styles.chipOn : ""}`} onClick={() => setRoomPct(p)}>
                      {p}%
                    </button>
                  ))}
                </div>
                <p className={styles.hint}>開價＝預期成交價 ÷（1 − 議價空間），四捨五入到 10 萬。議價空間是你自己的判斷，會記在這台手機。</p>

                {scenarios.length === 3 ? (
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th></th>
                        <th>單價</th>
                        <th>成交</th>
                        <th>開價</th>
                        <th>實拿</th>
                      </tr>
                    </thead>
                    <tbody>
                      {scenarios.map((sc) => (
                        <tr key={sc.name}>
                          <th>{sc.name}</th>
                          <td>{fmtUnit(sc.unit)}</td>
                          <td>{fmtWan(sc.deal)}</td>
                          <td>
                            <b>{fmtWan(sc.ask)}</b>
                          </td>
                          <td>{fmtWan(sc.net.netWan)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {scenarios.length === 3 ? <p className={styles.hint}>單位萬。保守／行情／積極＝成交單價的第 25 百分位／中位數／第 75 百分位。</p> : null}

                <button type="button" className={styles.copyBtn} onClick={() => void copy()}>
                  {copied ? "✓ 已複製" : "複製這段行情（可貼 LINE）"}
                </button>
              </>
            )}
          </section>

          {/* ───────── 稅費與實拿 ───────── */}
          <section className={styles.card}>
            <h2 className={styles.h2}>
              稅費與實拿<span className={styles.count}>以預期成交價算</span>
            </h2>
            <div className={styles.grid2}>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>服務費 %</span>
                <input className={styles.input} inputMode="decimal" value={feePct} onChange={(e) => setFeePct(e.target.value)} />
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>代書等雜費（萬）</span>
                <input className={styles.input} inputMode="decimal" value={miscText} onChange={(e) => setMiscText(e.target.value)} />
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>土地增值稅（萬）</span>
                <input className={styles.input} inputMode="decimal" placeholder="查了再填" value={landTaxText} onChange={(e) => setLandTaxText(e.target.value)} />
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>貸款餘額（萬）</span>
                <input className={styles.input} inputMode="decimal" placeholder="沒有可空白" value={loanText} onChange={(e) => setLoanText(e.target.value)} />
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>買入日期</span>
                <input className={styles.input} type="date" value={buyDate} max={today} onChange={(e) => setBuyDate(e.target.value)} />
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>買入總價（萬）</span>
                <input className={styles.input} inputMode="decimal" placeholder="算房地合一用" value={buyPriceText} onChange={(e) => setBuyPriceText(e.target.value)} />
              </label>
            </div>
            <label className={styles.check}>
              <input type="checkbox" checked={selfUse} onChange={(e) => setSelfUse(e.target.checked)} />
              符合自住優惠（設籍滿 6 年等四項條件）
            </label>
            {picked ? (
              <dl className={styles.net}>
                <div>
                  <dt>預期成交價</dt>
                  <dd>{fmtWan(picked.deal)}</dd>
                </div>
                <div>
                  <dt>− 服務費</dt>
                  <dd>{fmtUnit(picked.net.feeWan)}</dd>
                </div>
                <div>
                  <dt>− 代書等雜費</dt>
                  <dd>{fmtUnit(num(miscText) ?? 0)}</dd>
                </div>
                <div>
                  <dt>− 土地增值稅</dt>
                  <dd>{landTaxText ? fmtUnit(num(landTaxText) ?? 0) : "未填"}</dd>
                </div>
                <div>
                  <dt>− 房地合一稅</dt>
                  <dd>{picked.net.incomeTaxWan == null ? "未算" : fmtUnit(picked.net.incomeTaxWan)}</dd>
                </div>
                <div className={styles.netTotal}>
                  <dt>屋主實拿</dt>
                  <dd>{fmtWan(picked.net.netWan)} 萬</dd>
                </div>
                {num(loanText) ? (
                  <div className={styles.netTotal}>
                    <dt>還完貸款剩</dt>
                    <dd>{fmtWan(picked.net.cashWan)} 萬</dd>
                  </div>
                ) : null}
              </dl>
            ) : (
              <p className={styles.hint}>填了坪數、上面有預期成交價，這裡就會算實拿。</p>
            )}
            {picked ? <p className={styles.hint}>{picked.net.taxNote}</p> : null}
            <p className={styles.hint}>
              粗估。土增稅請查稅單或請代書估；舊制、重購退稅、贈與繼承用
              <a href="/seller-net" target="_blank" rel="noopener noreferrer">
                賣方實拿速算
              </a>
              細算。
            </p>
          </section>

          {/* ───────── 同類型 ───────── */}
          <section className={styles.card}>
            <h2 className={styles.h2}>
              周邊同類型成交<span className={styles.count}>{typeLabel(type)}・{nearList.length} 筆，拿來算 {nearUsed.length} 筆</span>
            </h2>
            <div className={styles.scopeRow}>
              {RADII.map((r) => (
                <button key={r} type="button" className={`${styles.chip} ${scope.radius === r ? styles.chipOn : ""}`} onClick={() => setManualScope({ ...scope, radius: r })}>
                  {r} 公尺
                </button>
              ))}
              <span className={styles.sep} />
              {PERIODS.map((m) => (
                <button key={m} type="button" className={`${styles.chip} ${scope.months === m ? styles.chipOn : ""}`} onClick={() => setManualScope({ ...scope, months: m })}>
                  近 {m / 12} 年
                </button>
              ))}
            </div>
            <div className={styles.scopeRow}>
              <label className={styles.check}>
                <input type="checkbox" checked={ageNear} disabled={age == null} onChange={(e) => setAgeNear(e.target.checked)} />
                只看屋齡相近（±10 年）{age == null ? "—— 先填屋齡" : ""}
              </label>
              <label className={styles.check}>
                <input type="checkbox" checked={pingNear} disabled={!ping} onChange={(e) => setPingNear(e.target.checked)} />
                只看坪數相近（±40%）{!ping ? "—— 先填坪數" : ""}
              </label>
            </div>
            {!manualScope && auto && auto.index > 0 ? (
              <div className={styles.warn}>
                300 公尺近 1 年不到 {MIN_COMPS} 筆，已放寬到「{scopeText(scope)}」{auto.enough ? "" : `（放到最寬也不到 ${MIN_COMPS} 筆，這是筆數最多的範圍）`}。
              </div>
            ) : null}
            {manualScope ? (
              <button type="button" className={styles.linkBtn} onClick={() => setManualScope(null)}>
                ↺ 回到自動挑的範圍
              </button>
            ) : null}
            {nearList.length === 0 ? <p className={styles.hint}>這個範圍沒有{typeLabel(type)}的成交。</p> : <DealList deals={nearList} isUsed={isUsed} onToggle={toggle} />}
            <p className={styles.hint}>
              取消勾選＝這筆不拿來算（數字會馬上重算）。預設不算的：親友／法拍／持分等註記，以及<b>車位未拆價</b>（單價被車位面積攤低）。距離是直線距離。
            </p>
          </section>

          {/* ───────── 同社區 ───────── */}
          {community && community.deals.length > 0 ? (
            <section className={styles.card}>
              <h2 className={styles.h2}>
                {community.how === "door" ? "同門牌的成交" : "同社區的成交（推定）"}
                <span className={styles.count}>近 5 年 {community.deals.length} 筆</span>
              </h2>
              {community.how === "built" ? (
                <p className={styles.hint}>
                  實價登錄沒有社區名。這裡把 200 公尺內「{community.builtYm ? `${isoToRoc(`${community.builtYm}-01`).slice(0, -3)} 完工` : ""}、總樓層 {floorLabel(community.totalFloors)}、{typeLabel(community.type)}」的成交當成同一個社區。
                </p>
              ) : null}
              {commStats ? (
                <div className={styles.statRow}>
                  <span>近 3 年中位 {fmtUnit(commStats.median)}</span>
                  <span>{fmtUnit(commStats.low)}～{fmtUnit(commStats.high)}</span>
                  <span className={styles.mute}>萬／坪・可算的 {commStats.n} 筆</span>
                </div>
              ) : null}
              <DealList deals={community.deals} isUsed={isUsed} onToggle={toggle} first={10} />
            </section>
          ) : null}

          {/* ───────── 其他類型 ───────── */}
          <section className={styles.card}>
            <h2 className={styles.h2}>
              周邊其他類型<span className={styles.count}>{scopeText(scope)}</span>
            </h2>
            {others.length === 0 ? (
              <p className={styles.hint}>這個範圍沒有其他類型的成交。</p>
            ) : (
              others.map((g) => (
                <details key={g.type} className={styles.other}>
                  <summary>
                    <b>{g.label}</b>
                    <span>{g.deals.length} 筆</span>
                    {g.stats ? (
                      <span>
                        中位 {fmtUnit(g.stats.median)}（{fmtUnit(g.stats.low)}～{fmtUnit(g.stats.high)}）萬／坪
                      </span>
                    ) : (
                      <span className={styles.mute}>沒有可算的單價</span>
                    )}
                  </summary>
                  <DealList deals={g.deals} />
                </details>
              ))
            )}
            <p className={styles.hint}>點一下型態展開明細。預售屋只列得出對得到建案地圖的案子，位置用建案座標。</p>
          </section>

          {/* ───────── 區域市場 ───────── */}
          {trend && data.district ? (
            <section className={styles.card}>
              <h2 className={styles.h2}>
                {data.district}{typeLabel(type)}整體市場<span className={styles.count}>成屋・每季</span>
              </h2>
              <div className={styles.statRow}>
                <span>
                  近 1 年 {trend.recent.n} 筆{trend.recent.median != null ? `、中位 ${fmtUnit(trend.recent.median)}` : ""}
                </span>
                <span>
                  前 1 年 {trend.prior.n} 筆{trend.prior.median != null ? `、中位 ${fmtUnit(trend.prior.median)}` : ""}
                </span>
                {trend.changePct != null ? (
                  <span className={trend.changePct >= 0 ? styles.up : styles.down}>
                    單價 {trend.changePct >= 0 ? "▲" : "▼"} {Math.abs(trend.changePct).toFixed(1)}%
                  </span>
                ) : (
                  <span className={styles.mute}>樣本太少，不比漲跌</span>
                )}
              </div>
              <div className={styles.quarters}>
                {trend.quarters.map((q) => (
                  <div key={q.label} className={styles.quarter}>
                    <div className={styles.qMedian}>{q.median != null ? fmtUnit(q.median) : "—"}</div>
                    <div className={styles.qBarBox}>
                      <div className={styles.qBar} style={{ height: `${Math.round((q.n / maxQ) * 100)}%` }} />
                    </div>
                    <div className={styles.qN}>{q.n} 筆</div>
                    <div className={styles.qLabel}>{q.label}</div>
                  </div>
                ))}
              </div>
              <p className={styles.hint}>
                上排是那一季的中位單價（萬／坪），長條是成交筆數。<b>最近一兩季筆數偏少是正常的</b>：成交到登記、公布約要一到兩個月。
                {data.period ? ` 目前資料：${data.period}。` : ""}
              </p>
            </section>
          ) : null}

          <p className={styles.source}>資料來源：內政部不動產交易實價查詢服務網（政府資料開放授權）；門牌位置：臺中市政府民政局 GIS 門牌號碼。成交位置由門牌推算，僅供內部參考。</p>
        </div>
      ) : null}
    </div>
  );
}

/** 成交清單。給了 onToggle 的每一列前面有勾選框（勾＝拿來算） */
function DealList({ deals, isUsed, onToggle, first = LIST_STEP }: { deals: NearDeal[]; isUsed?: (d: NearDeal) => boolean; onToggle?: (d: NearDeal) => void; first?: number }) {
  const [limit, setLimit] = useState(first);
  return (
    <>
    <ul className={styles.deals}>
      {deals.slice(0, limit).map((d) => {
        const used = isUsed ? isUsed(d) : true;
        const layout = d.rooms || d.halls || d.baths ? `${d.rooms}房${d.halls}廳${d.baths}衛` : "";
        const floor = [floorLabel(d.floor), floorLabel(d.totalFloors)].filter(Boolean).join("／");
        return (
          <li key={d.id} className={`${styles.deal} ${isUsed && !used ? styles.dealOff : ""}`}>
            {onToggle ? (
              <input
                type="checkbox"
                className={styles.dealCheck}
                checked={used}
                disabled={d.unitWan == null}
                onChange={() => onToggle(d)}
                aria-label={`${d.address} 拿來算`}
              />
            ) : null}
            <div className={styles.dealMain}>
              <div className={styles.dealAddr}>{d.address}</div>
              <div className={styles.dealMeta}>
                {isoToRoc(d.dealDate)}・{d.ping} 坪{d.type === "house" && d.landPing ? `（地 ${d.landPing}）` : ""}
                {d.ageAtDeal != null ? `・${d.ageAtDeal} 年` : ""}
                {floor ? `・${floor}` : ""}
                {layout ? `・${layout}` : ""}・{d.dist} 公尺
              </div>
              {d.flags.length > 0 || d.skip ? (
                <div className={styles.dealFlags}>
                  {d.flags.map((f) => (
                    <span key={f} className={`${styles.flag} ${f === d.skip ? styles.flagSkip : ""}`}>
                      {f}
                    </span>
                  ))}
                  {d.skip && !d.flags.includes(d.skip) ? <span className={`${styles.flag} ${styles.flagSkip}`}>{d.skip}</span> : null}
                </div>
              ) : null}
            </div>
            <div className={styles.dealPrice}>
              <div className={styles.dealUnit}>{d.unitWan != null ? fmtUnit(d.unitWan) : "—"}</div>
              <div className={styles.dealTotal}>
                {fmtWan(d.totalWan)} 萬{d.parkingWan > 0 ? `・車 ${fmtWan(d.parkingWan)}` : ""}
              </div>
            </div>
          </li>
        );
      })}
    </ul>
    {deals.length > limit ? (
      <button type="button" className={styles.moreBtn} onClick={() => setLimit(limit + LIST_STEP * 3)}>
        還有 {deals.length - limit} 筆（新到舊），再看 {Math.min(LIST_STEP * 3, deals.length - limit)} 筆 ▾
      </button>
    ) : null}
    </>
  );
}
