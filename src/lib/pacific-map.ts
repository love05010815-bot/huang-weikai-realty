/**
 * 🏢 太平洋官網「單筆物件」資料 → 三個工具要的形狀 —— **純函式**，不碰網路、不碰資料庫
 *
 * 2026-10-14 他說「FB 社團／591 都換掉」（愛屋改版，三個工具原本都只認愛屋型錄）。
 * 愛屋型錄是抓 HTML 讀字；太平洋這邊有結構化的 JSON：
 *
 *   GET https://www.pacific.com.tw/api/ObjectAPI/GetObjectDetail/<S 編號>   （抓的部分在 lib/pacific-object.ts）
 *   GET https://www.pacific.com.tw/api/ObjectAPI/GetObjectPicture/<S 編號>
 *
 * 回的欄位比愛屋公開型錄還多：主建物／附屬／公設／含車位坪／地坪、公設比、管理費＋繳法、謄本用途、現況、
 * 朝向、學校公園市場、結構、外牆、特色文字、座標、照片全部（愛屋圖床 hq.houseol.com.tw 的網址）。
 * **少的只有「完工日」**（分享連結的 API 有 complete_date，有分享連結就補得到）。
 *
 * 🔴 `sanitizeDetail()` 是唯一的入口：官網回應裡有經紀人姓名、手機、認證人姓名，
 *    **在這裡就丟掉，後面任何一層都拿不到** —— repo 公開、FB 文案會貼出去（見 learning_public_repo_no_pii）。
 * 🔴 讀不到的欄位一律留空／null，**不准用猜的填**：FB 那邊列進 missing、591 那邊紅底要他補。
 *
 * 三個出口：
 *   - `detailToCatalog()`  → 愛屋型錄那種 CatalogListing，FB 廣告草稿（buildAdDraft）與地圖物件賣點（buildPoints）直接沿用
 *   - `detailToPost591()`  → 591 刊登助手的 Listing（跟貼型錄文字解析出來的是同一個型別，後面對應規則全部共用）
 *   - `detailFromShare()`  → 官網 API 掛掉時，只用分享 API 的欄位湊一份 PacificDetail（空格多，但不會整個帶不進來）
 *
 * 🔑 出租物件（R／C 編號、少數 P 編號；合約書委託編號 AD 開頭的那些，2026-11-04 他說「AK 及 AD 開頭也是我們合約書的編號開頭」）：
 *    官網**同一支 API、同一個欄位** sellTotalPrice 在買賣是總價（萬）、在出租是**月租（元）**，deposit 是押金（元）；
 *    售／租看 hasSellAndRent（1 買賣、2 出租，跟分享 API 的 sell_rent 同一套）。進來就分開放：`price`／`firstPrice` 只給買賣（萬），
 *    `rent`／`deposit` 只給出租（元）—— 之前 isRent 用「沒售價」判，AD5358900 那間商辦被印成「💰 開價 20000 萬」。
 */
import type { CatalogListing } from "@/lib/houseol-catalog";
import { splitNumberedPoints, type Listing } from "@/lib/post591-parser";
import { titleFeatures } from "@/lib/match/houseol-parse";
import { pacificFloor } from "@/lib/match/pacific-parse";
import { communityFromTitle, PACIFIC_SALE_ID, primAgeYears, stripCity, type PrimShareItem } from "@/lib/prim-share";

/** 官網 GetObjectDetail 回的欄位（只留我們用的；個資欄位進不來） */
export type PacificDetail = {
  saleId: string;
  title: string;
  community: string;
  cityName: string;
  areaName: string;
  /** 官網給的地址，只到路名：「臺中市梧棲區自強一街」 */
  addressRoad: string;
  /** 總價（萬）；出租物件一律 null（月租在 `rent`） */
  price: number | null;
  /** 第一次刊登的總價（萬）；比現價高就是降過價。出租物件一律 null */
  firstPrice: number | null;
  /** 月租（元）；買賣物件一律 null */
  rent: number | null;
  /** 押金（元）；官網沒給就 null，不要替他預設「幾個月」 */
  deposit: number | null;
  rooms: number | null;
  halls: number | null;
  baths: number | null;
  /** 建坪（＝登記坪數） */
  totalArea: number | null;
  mainBuildArea: number | null;
  outbuildingArea: number | null;
  pubFacilityArea: number | null;
  /** 含車位坪 */
  ownerStallArea: number | null;
  pubStallArea: number | null;
  landArea: number | null;
  /** 公設比（%） */
  pubFacilityRange: number | null;
  /** 有沒有車位；官網沒給就 null */
  hasStall: boolean | null;
  stallTypeName: string;
  /** 所在樓層原文（「5」「-1」「0」） */
  floor: string;
  totalFloor: number | null;
  maxFloor: string;
  /** 型態：華廈／電梯大廈／透天厝… */
  kind: string;
  /** 現況：空屋／自住／出租中… */
  useStatus: string;
  /** 謄本用途：住家用／住商用… */
  purpose: string;
  useZoning: string;
  /** 官網算好的屋齡字：「7年7個月」 */
  objectAge: string;
  ageYear: number | null;
  /** 管理費（元）＋繳法（月繳／雙月繳…） */
  adminFee: number | null;
  adminFeeCycle: string;
  /** 朝向：東／西南… */
  direction: string;
  school: string;
  park: string;
  market: string;
  structure: string;
  externalWall: string;
  /** 特色文字原文（①②③ 串在一起的那段） */
  feature: string;
  lat: number | null;
  lng: number | null;
  /**
   * 出租型態（官網 rentTypeName：整層(棟)住家／獨立套房／店面商辦…）。
   * ⚠️ 買賣物件這格也常有值（2026-11-04 實測：S3487284 寫「店面商辦」、農地 S2545694 寫「出租車位」），**不能拿來判售／租**。
   */
  rentType: string;
  /** 官網 hasSellAndRent 2 ＝出租、1 ＝買賣；沒這欄才看編號字首（R／C 一定出租） */
  isRent: boolean;
};

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};
const pos = (v: unknown): number | null => {
  const n = num(v);
  return n !== null && n > 0 ? n : null;
};
const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v).trim());
const round1 = (n: number): number => Math.round(n * 10) / 10;
const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * 官網算好的屋齡字 →（年，小數）。「7年7個月」→ 7.58、「3年」→ 3、「未滿一年」→ 0.5；認不得 → null。
 * GetObjectDetail **沒有** ageYear 這個數字欄（列表 API 才有，2026-10-14 實測），所以屋齡要從這串字算。
 */
export function ageYearsFromText(text: string): number | null {
  const t = String(text ?? "").replace(/\s/g, "");
  if (!t) return null;
  if (/未滿[一1]年/.test(t)) return 0.5;
  const m = t.match(/^(\d+)年(?:(\d+)個?月)?$/);
  if (!m) return null;
  return round2(Number(m[1]) + (m[2] ? Number(m[2]) / 12 : 0));
}

/**
 * 售／租：官網 hasSellAndRent 1 ＝買賣、2 ＝出租（2026-11-04 實測 7 筆：R／C／P 開頭的出租全是 2，S／P 開頭的買賣全是 1）。
 * 欄位不在（官網改版）才退回看編號字首：R、C 一定是出租；P 售租都有、S 只有買賣 → 當買賣。
 * ⚠️ 不能看 rentTypeName（買賣物件也常有字）、不能看「沒售價」（出租物件的 sellTotalPrice 是月租，有值）。
 */
function isRentObject(r: Record<string, unknown>, saleId: string): boolean {
  const flag = num(r.hasSellAndRent);
  if (flag === 2) return true;
  if (flag === 1) return false;
  return /^[RC]/.test(saleId);
}

/**
 * 官網 GetObjectDetail 的原始 JSON → PacificDetail。長相不對（沒有 saleID）回 null。
 * 🔴 只挑欄位、不整包複製：saleEmployeeName／saleEmployeePhone／storeAuthentication 那些個資就在這裡被擋下來。
 */
export function sanitizeDetail(raw: unknown): PacificDetail | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const saleId = str(r.saleID).toUpperCase();
  if (!PACIFIC_SALE_ID.test(saleId)) return null;
  const isRent = isRentObject(r, saleId);
  // 同一個欄位：買賣是總價（萬）、出租是月租（元）—— 分開放，20000 元才不會變成「開價 20000 萬」
  const amount = pos(r.sellTotalPrice);
  const hasStallRaw = num(r.hasStall);
  return {
    saleId,
    title: str(r.objectName),
    community: str(r.community),
    cityName: str(r.cityName),
    areaName: str(r.areaName),
    addressRoad: str(r.address),
    price: isRent ? null : amount,
    firstPrice: isRent ? null : pos(r.firstSellTotalPrice),
    rent: isRent ? amount : null,
    deposit: isRent ? pos(r.deposit) : null,
    rooms: pos(r.layoutRoom),
    halls: num(r.layoutHall) !== null && Number(r.layoutHall) >= 0 ? Number(r.layoutHall) : null,
    baths: num(r.layoutToilet) !== null && Number(r.layoutToilet) >= 0 ? Number(r.layoutToilet) : null,
    totalArea: pos(r.totalArea),
    mainBuildArea: pos(r.mainBuildArea),
    outbuildingArea: pos(r.outbuildingArea),
    pubFacilityArea: pos(r.pubFacilityArea),
    ownerStallArea: pos(r.ownerStallArea),
    pubStallArea: pos(r.pubStallArea),
    landArea: pos(r.landArea),
    pubFacilityRange: pos(r.pubFacilityRange),
    // 官網：1 有車位、2 無車位；其他值當「沒講」。
    // 🔴 車位登記在公設裡的（產權車位 0 坪、公設車位有坪數）官網這格會寫 2「無車位」——2026-12-22 他貼 5p8Gg6RY
    //    （九川社區…三房平車，公設車位 8.55 坪、車位編號 B1-7）文案卻印「無車位」。車位坪數有值就是有車位，不看那個旗標。
    hasStall: hasStallRaw === 1 || pos(r.ownerStallArea) !== null || pos(r.pubStallArea) !== null ? true : hasStallRaw === 2 ? false : null,
    stallTypeName: str(r.stallTypeName),
    floor: str(r.onWhichFloor),
    totalFloor: pos(r.buildingAboveFloor),
    maxFloor: str(r.maxFloor),
    kind: str(r.attributName),
    useStatus: str(r.useStatusName),
    purpose: str(r.objPurposeName),
    useZoning: str(r.useZoning),
    objectAge: str(r.objectAge),
    // 單筆 API 沒有 ageYear 數字欄；有的話照用，沒有就從「7年7個月」算
    ageYear: pos(r.ageYear) ?? ageYearsFromText(str(r.objectAge)),
    adminFee: pos(r.adminFee),
    adminFeeCycle: str(r.payAdminFeeTypeName),
    direction: str(r.directionName),
    school: str(r.school1),
    park: str(r.park),
    market: str(r.market),
    structure: str(r.structure),
    externalWall: str(r.externalWall),
    feature: str(r.objFeature1),
    lat: num(r.y_POINT),
    lng: num(r.x_POINT),
    rentType: str(r.rentTypeName),
    isRent,
  };
}

/** 官網 API 掛掉時的退路：只用分享 API 的欄位湊一份（樓層、車位、管理費那些都是空的） */
export function detailFromShare(it: PrimShareItem): PacificDetail {
  return {
    saleId: it.objNo,
    title: it.title,
    community: communityFromTitle(it.title),
    cityName: "",
    areaName: "",
    addressRoad: it.addressShort,
    // 買賣：price 是總價（元）換成萬。出租：月租在 rent_price（元，2026-11-20 實測 P0002494 是 "18000.00"）
    price: it.isRent ? null : it.price,
    firstPrice: null,
    rent: it.isRent ? it.rentPrice : null,
    deposit: null,
    rooms: it.rooms,
    halls: it.halls,
    baths: it.baths,
    totalArea: it.ping,
    mainBuildArea: null,
    outbuildingArea: null,
    pubFacilityArea: null,
    ownerStallArea: null,
    pubStallArea: null,
    landArea: null,
    pubFacilityRange: null,
    hasStall: null,
    stallTypeName: "",
    floor: "",
    totalFloor: null,
    maxFloor: "",
    kind: "",
    useStatus: "",
    purpose: "",
    useZoning: "",
    objectAge: "",
    ageYear: null,
    adminFee: null,
    adminFeeCycle: "",
    direction: "",
    school: "",
    park: "",
    market: "",
    structure: "",
    externalWall: "",
    feature: "",
    lat: null,
    lng: null,
    rentType: "",
    isRent: it.isRent,
  };
}

/**
 * 分享頁單筆明細（prim-share.ts 的 fetchPrimShareItem）→ PacificDetail：先用清單那一筆打底，再把明細有的欄位補上。
 * 🔴 只挑下面列的欄位 —— raw 裡的 agent（姓名手機 LINE）不碰。
 * 代碼型欄位（build_struct／parking_type／manage_fee_way／current_usage 都是數字代碼）對照表沒驗過，不猜；
 * 車位型式照舊從標題認（平車／機械），管理費週期留空（下游預設月繳）。
 */
export function detailFromShareItem(it: PrimShareItem, raw: Record<string, unknown> | null): PacificDetail {
  const base = detailFromShare(it);
  if (!raw || str(raw.obj_no).toUpperCase() !== it.objNo) return base;
  const floorN = num(raw.floor);
  const floorTo = num(raw.floor_to);
  const prvStall = pos(raw.prv_parking_space);
  const stalls = num(raw.parking_spaces);
  const months = num(raw.deposit_months);
  const depositYuan = pos(raw.deposit) ?? (base.rent !== null && months !== null && months > 0 ? Math.round(base.rent * months) : null);
  return {
    ...base,
    community: str(raw.community) || base.community,
    cityName: str(raw.city),
    areaName: str(raw.area),
    addressRoad: str(raw.road_name) ? `${str(raw.city)}${str(raw.area)}${str(raw.road_name)}` : base.addressRoad,
    deposit: base.isRent ? depositYuan : null,
    totalArea: pos(raw.build_ping) ?? base.totalArea,
    mainBuildArea: pos(raw.major_space),
    outbuildingArea: num(raw.sub_space) !== null && Number(raw.sub_space) >= 0 ? Number(raw.sub_space) : null,
    pubFacilityArea: pos(raw.public_space),
    ownerStallArea: prvStall,
    pubStallArea: pos(raw.pub_parking_space),
    landArea: pos(raw.land_ping),
    hasStall: prvStall !== null || pos(raw.pub_parking_space) !== null || (stalls !== null && stalls > 0) ? true : stalls === 0 ? false : null,
    floor: floorN !== null ? String(Math.trunc(floorN)) : "",
    totalFloor: pos(raw.up_floors),
    maxFloor: floorTo !== null && floorTo > 0 ? String(Math.trunc(floorTo)) : "",
    adminFee: pos(raw.manage_fee),
    school: [str(raw.primary_school), str(raw.junior_school)].filter(Boolean).join("、"),
    park: str(raw.park),
    market: str(raw.market),
    feature: str(raw.feature),
    lat: num(raw.map_lat),
    lng: num(raw.map_lng),
  };
}

/** 分享頁單筆明細的照片（格局圖排最後）。只收 https 網址 */
export function photosFromShareItem(raw: Record<string, unknown> | null): string[] {
  const list = raw && Array.isArray(raw.photos) ? (raw.photos as unknown[]) : [];
  const rows = list
    .map((p) => (p && typeof p === "object" ? (p as Record<string, unknown>) : null))
    .filter((p): p is Record<string, unknown> => !!p && str(p.url).startsWith("https://"));
  const plan = rows.filter((p) => str(p.category) === "floor_plan");
  const rest = rows.filter((p) => str(p.category) !== "floor_plan");
  return [...new Set([...rest, ...plan].map((p) => str(p.url)))];
}

/**
 * 官網的特色欄是一整串「①…➁…➂…」，拆成一行一條（FB 的 ✨ 行、591 的描述、單戶頁的特色區都吃這個）。
 * 認得圈數字、黑圈數字、換行、全半形分號、以及他自己打在官網特色欄裡的 ✨★☆（2026-10-20 實測有一戶
 * 整段用 ✨ 分隔、一個圈數字都沒有，不拆就是一整坨）；每條去頭尾的標點。短於 2 個字的丟掉（多半是拆壞的碎片）。
 */
export function splitFeatureText(text: string): string[] {
  return String(text ?? "")
    .split(/[\r\n]+|[①-⑳➀-➉❶-❿⓵-⓾⑴-⒇]|[;；]|[✨★☆]/)
    .flatMap(splitNumberedPoints)
    .map((s) => s.replace(/^[\s✨★☆▪•●◆◇\-–—、,，。.]+/, "").replace(/[\s。]+$/, "").trim())
    .filter((s) => s.length >= 2);
}

/** 標題裡的「平車」「機械」→ 車位型式字（官網 stallTypeName 多半是空的） */
export function parkingTypeFromTitle(title: string): string {
  const f = titleFeatures(title);
  const flat = f.includes("平面車位");
  const mech = f.includes("機械車位");
  if (flat && mech) return "平面+機械";
  if (flat) return "平面";
  if (mech) return "機械";
  return "";
}

/** 官網的數字樓層＋總樓層 → 「5/5」（跟型錄「樓別/樓高」同一種字） */
function floorText(d: PacificDetail): string {
  return pacificFloor(d.floor, d.totalFloor, d.maxFloor || null);
}

export type PacificExtra = {
  /** 分享 API 那一筆（有分享連結才有）：拿完工日、以及官網讀不到時的備援值 */
  share?: PrimShareItem | null;
  /** 照片網址（官網 GetObjectPicture 的順序） */
  photos: string[];
  /** 資料庫 houseol_address 的完整門牌；沒有就 null（地址只到路名） */
  fullAddress?: string | null;
  /** 存進「物件資訊」按鈕的連結（分享連結，或官網物件頁） */
  linkHref: string;
  /** 愛屋編號（照片檔名對回來的）；沒有就空字串 */
  houseolId: string;
};

/** 地址：資料庫的完整門牌 > 官網路名 > 分享 API 路名；一律去掉「臺中市」 */
function pickAddress(d: PacificDetail, x: PacificExtra): string {
  return x.fullAddress?.trim() || stripCity(d.addressRoad) || stripCity(x.share?.addressShort ?? "");
}

function pickAge(d: PacificDetail, x: PacificExtra): number | null {
  if (d.ageYear !== null) return round1(d.ageYear);
  return primAgeYears(x.share?.completeDate ?? null);
}

/**
 * → 愛屋型錄那種 CatalogListing。FB 廣告草稿（buildAdDraft）與地圖物件賣點（buildPoints）直接沿用，
 *   兩邊的格式、「讀不到就列 missing」的規矩一個字都不用改。
 */
export function detailToCatalog(d: PacificDetail, x: PacificExtra): CatalogListing {
  const title = d.title || x.share?.title || "";
  const age = pickAge(d, x);
  const mainPlusAux = d.mainBuildArea !== null && d.outbuildingArea !== null ? round2(d.mainBuildArea + d.outbuildingArea) : null;
  const hasParking = d.hasStall === true || (d.ownerStallArea ?? 0) > 0;
  return {
    caseId: x.houseolId || d.saleId,
    title,
    address: pickAddress(d, x),
    community: d.community || communityFromTitle(title),
    // 出租：price 留空、月租／押金（元）另外放，buildAdDraft／buildPoints 看 deal 決定印「開價 X 萬」還是「月租 X 元」
    price: d.isRent ? null : (d.price ?? x.share?.price ?? null),
    deal: d.isRent ? "rent" : "sale",
    rent: d.rent,
    deposit: d.deposit,
    ping: d.totalArea ?? x.share?.ping ?? null,
    rooms: d.rooms ?? x.share?.rooms ?? null,
    halls: d.halls ?? x.share?.halls ?? null,
    baths: d.baths ?? x.share?.baths ?? null,
    floor: floorText(d),
    age,
    // 官網自己算的「7年7個月」優先；沒有就用數字
    ageText: d.objectAge || (age !== null ? (age < 1 ? "未滿 1 年" : `${age} 年`) : ""),
    mainPlusAux,
    kind: d.kind,
    state: d.useStatus,
    hasParking,
    parkingType: hasParking ? d.stallTypeName || parkingTypeFromTitle(title) : "",
    // 官網有講「有／無」才算問過；null 就是沒講
    parkingKnown: d.hasStall !== null,
    nearbySchool: d.school,
    nearbyMarket: d.market,
    nearbyPark: d.park,
    features: splitFeatureText(d.feature),
    lat: d.lat,
    lng: d.lng,
    photos: x.photos,
    catalogUrl: x.linkHref,
  };
}

/**
 * 押金（元）→ 591 押金欄吃的字：剛好是月租的整數倍就寫「2個月」（post591-map 的 derive 認得 1／2 個月，其餘歸「其他」），
 * 不然寫金額讓他自己選；官網沒給 → 空字串（derive 退回預設 2 個月，並在表上提醒）
 */
function depositText(d: PacificDetail): string {
  if (d.deposit === null) return "";
  if (d.rent !== null && d.rent > 0 && d.deposit % d.rent === 0) {
    const months = d.deposit / d.rent;
    if (months >= 1 && months <= 12) return `${months}個月`;
  }
  return `${d.deposit.toLocaleString("en-US")} 元`;
}

/** 「2019-01-30」→ { y, m, dd }；沒有或認不得 → 全 null */
function ymd(date: string | null | undefined): { y: number | null; m: number | null; dd: number | null } {
  const m = String(date ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? { y: Number(m[1]), m: Number(m[2]), dd: Number(m[3]) } : { y: null, m: null, dd: null };
}

/**
 * → 591 刊登助手的 Listing（跟貼型錄文字解析出來的同一個型別）。
 * `source` 寫 "houseol"：對應規則裡「型錄沒寫管理費＝無」那條沿用（官網有管理費欄，沒值就是沒有）。
 * 讀不到的格會在確認表上紅底，跟型錄少欄位時一樣。
 */
export function detailToPost591(d: PacificDetail, x: PacificExtra): Listing {
  const title = d.title || x.share?.title || "";
  const address = pickAddress(d, x);
  const floorNum = /^\d+$/.test(d.floor) ? Number(d.floor) : null;
  const hasParking = d.hasStall === true || (d.ownerStallArea ?? 0) > 0;
  const parkType = hasParking ? d.stallTypeName || parkingTypeFromTitle(title) : "";
  const date = ymd(x.share?.completeDate);
  const warnings: string[] = [];
  if (!x.fullAddress) warnings.push("地址只到路名（官網與分享頁都不印門牌號）：③ 的門牌自己補。");
  if (hasParking && !parkType) warnings.push("有車位但官網沒寫型式（平面／機械）：車位型式那格自己選。");
  if (date.y === null) warnings.push("沒有完工日（只有貼分享連結才有）：591 的完工年會用屋齡回推，要確認。");
  if (!d.purpose) warnings.push("官網沒寫謄本用途：法定用途先當住家用，請核對謄本。");
  if (!d.kind) warnings.push("官網讀不到型態（華廈／大樓／透天）：第①頁要自己點。");
  if (d.isRent && d.rent === null) warnings.push("官網沒寫月租：租金那格自己填。");
  if (d.isRent && d.deposit === null) warnings.push("官網沒寫押金：押金那格自己選（表上先照 591 預設 2 個月）。");

  return {
    source: "houseol",
    deal: d.isRent ? "rent" : "sale",
    rent: d.rent,
    deposit: depositText(d),
    mainAttPing: d.mainBuildArea !== null && d.outbuildingArea !== null ? round2(d.mainBuildArea + d.outbuildingArea) : null,
    rentCond: { noPets: null, cook: null, feeIncluded: false, parkIncluded: false, noSmoking: false },
    rawTitle: title,
    addr: address,
    no: x.houseolId,
    price: d.isRent ? null : (d.price ?? x.share?.price ?? null),
    regPing: d.totalArea ?? x.share?.ping ?? null,
    parkPing: d.ownerStallArea,
    mainPing: d.mainBuildArea,
    attPing: d.outbuildingArea,
    pubPing: d.pubFacilityArea,
    landPing: d.landArea,
    floorRaw: d.floor,
    floor: floorNum,
    floorSub: "",
    total: d.totalFloor,
    room: d.rooms ?? x.share?.rooms ?? null,
    hall: d.halls ?? x.share?.halls ?? null,
    bath: d.baths ?? x.share?.baths ?? null,
    parkType,
    parkNo: "",
    // derive() 看斜線後半當謄本用途（「住家/住商用」→ 住商用）；官網直接給「住家用」，單獨一段也吃得到
    usage: d.purpose,
    // derive() 看前半認型態、後半認現況（「大樓/空屋」）
    kind: [d.kind, d.useStatus].filter(Boolean).join("/"),
    community: d.community || communityFromTitle(title),
    communityGuessed: !d.community,
    fee: d.adminFee,
    feeCycle: d.adminFeeCycle || "月繳",
    y: date.y,
    m: date.m,
    dd: date.dd,
    ageYears: pickAge(d, x),
    school: d.school,
    park: d.park,
    market: d.market,
    // derive() 用「朝X」對 591 的座向選項
    facing: d.direction ? `朝${d.direction}` : "",
    zone: d.useZoning,
    lifeArea: "",
    age: d.objectAge,
    struct: d.structure,
    width: "",
    depth: "",
    households: null,
    features: splitFeatureText(d.feature),
    photos: x.photos,
    warnings,
  };
}
