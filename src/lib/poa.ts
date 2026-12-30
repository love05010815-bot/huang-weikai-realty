/**
 * 不動產買賣授權書（後台 /admin/poa、同事版 /poa）的純規則：欄位、缺漏檢查、授權事項與同意聲明書的文字。
 *
 * 來源是他桌面的「授權書.pdf」（店裡的制式表單，一張 A4）。授權事項 1～7 與前言照原稿一字不改。
 * 這裡沒有 DOM、沒有 Prisma，客戶端與 check 腳本都能 import（所以不 import 別的 lib，日期小工具自己帶一份）。
 * 改完跑 `npm run check:poa`。
 *
 * ⚠️ 授權人、代理人都是客戶：姓名／身分證字號／地址／電話／簽名**不存 localStorage、不進資料庫**，只活在那個分頁裡。
 * ⚠️ 授權事項**預設全部沒勾**：原稿是八項全印、等於全部授權（含連帶保證、簽發本票），
 *    線上版要授權人一項一項點頭，沒勾的那幾項紙上印空框。
 */

export type PoaParty = {
  name: string;
  /** 西元 YYYY-MM-DD，畫到紙上才轉民國 */
  birth: string;
  id: string;
  corpName: string;
  corpNo: string;
  regAddr: string;
  mailAddr: string;
  telO: string;
  telH: string;
};

export type PoaBuilding = {
  /** 門牌整段打（臺中市梧棲區○○路○號○樓之○） */
  address: string;
  section: string;
  subsection: string;
  buildNo: string;
  share: string;
};

export type PoaDraft = {
  /** 編號（PA-民國年月日-時分），同意聲明書引用同一個編號 */
  no: string;
  signDate: string;
  caseName: string;
  objectNo: string;
  landCity: string;
  landDistrict: string;
  landSection: string;
  landSubsection: string;
  landLots: string;
  buildings: [PoaBuilding, PoaBuilding];
  /** 對應 POA_ITEMS 的 1～7 項 */
  items: boolean[];
  /** 第 8 項「其他」：有字才算有授權 */
  other: string;
  principal: PoaParty;
  agent: PoaParty;
};

export const POA_STORE = "太平洋房屋-梧棲新市鎮旗艦加盟店";
export const POA_STORE_TEL = "(04)2657-2100";
export const POA_TITLE = "授權書";
export const POA_INTRO =
  "本人因事務繁忙，不克親自前往辦理下述不動產之買賣，產權移轉等事宜，特委任代理人全權處理下列各項事宜，代理人得代為一切法律行為，恐口説無憑，特立此授權書為據。";

/** 照原稿，一字不改 */
export const POA_ITEMS = [
  "出售不動產時，就買賣事實簽訂不動產書面契約、收款、點交房地事宜。",
  "代理本人簽署並用印經紀業完成居間之報酬金額表單以及買賣相關之文件。",
  "為辦理履約保證，就簽訂契約及辦理其他相關手續等事宜，並同意以代理人名義開立履約保證專戶。",
  "買受不動產時，就買賣事實簽訂不動產書面契約、給付價金及點交房地事宜。",
  "簽署為連帶保證人事宜。",
  "簽發擔保本票事宜。",
  "辦理法院公證、印鑑證明申請、戶籍謄本申請。",
];
export const POA_COPYRIGHT = `※本資料著作權為${POA_STORE}所有，非經許可，不得擅自影印、拍照、傳播或攜出。`;

const pad2 = (n: number) => String(n).padStart(2, "0");
export const poaIsoDate = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

export function newPoaNo(d: Date): string {
  return `PA-${d.getFullYear() - 1911}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}`;
}

export const emptyParty = (): PoaParty => ({ name: "", birth: "", id: "", corpName: "", corpNo: "", regAddr: "", mailAddr: "", telO: "", telH: "" });
export const emptyBuilding = (): PoaBuilding => ({ address: "", section: "", subsection: "", buildNo: "", share: "" });

export function emptyPoa(now: Date): PoaDraft {
  return {
    no: newPoaNo(now),
    signDate: poaIsoDate(now),
    caseName: "",
    objectNo: "",
    landCity: "",
    landDistrict: "",
    landSection: "",
    landSubsection: "",
    landLots: "",
    buildings: [emptyBuilding(), emptyBuilding()],
    items: POA_ITEMS.map(() => false),
    other: "",
    principal: emptyParty(),
    agent: emptyParty(),
  };
}

/** YYYY-MM-DD → 民國年月日；不是合法日期回 null。 */
export function poaRoc(iso: string): { y: number; m: number; d: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  if (y - 1911 < 1) return null;
  return { y: y - 1911, m: mo, d };
}

export function poaRocText(iso: string): string {
  const p = poaRoc(iso);
  return p ? `${p.y} 年 ${p.m} 月 ${p.d} 日` : "";
}

/** 簽署時間印在紙上用：「115/12/30 17:42」。 */
export function poaStamp(d: Date): string {
  return `${d.getFullYear() - 1911}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 本國身分證字號檢查碼。外籍、法人不適用，所以畫面只提醒、不擋。 */
export function poaIsTaiwanId(raw: string): boolean {
  const s = raw.trim().toUpperCase();
  if (!/^[A-Z][12]\d{8}$/.test(s)) return false;
  const code = "ABCDEFGHJKLMNPQRSTUVXYWZIO".indexOf(s[0]) + 10;
  const nums = [Math.floor(code / 10), code % 10, ...s.slice(1).split("").map(Number)];
  const w = [1, 9, 8, 7, 6, 5, 4, 3, 2, 1, 1];
  return nums.reduce((sum, v, i) => sum + v * w[i], 0) % 10 === 0;
}

export const hasLand = (d: PoaDraft) => Boolean(d.landLots.trim());
export const hasBuilding = (b: PoaBuilding) => Boolean(b.address.trim() || b.buildNo.trim());

/** 土地座落那一行；整組沒填回空字串（紙上印原稿的空白格式）。 */
export function landText(d: PoaDraft): string {
  return [d.landCity, d.landDistrict, d.landSection, d.landSubsection].map((s) => s.trim()).filter(Boolean).join("　");
}

/** 建號那一格：「○○段　○○小段　建號 123」。 */
export function buildNoText(b: PoaBuilding): string {
  const parts = [b.section.trim(), b.subsection.trim()].filter(Boolean);
  if (b.buildNo.trim()) parts.push(`建號 ${b.buildNo.trim()}`);
  return parts.join("　");
}

/** 有授權的項目編號（1～8），給畫面與檢查用。 */
export function chosenItems(d: PoaDraft): number[] {
  const out: number[] = [];
  d.items.forEach((on, i) => {
    if (on) out.push(i + 1);
  });
  if (d.other.trim()) out.push(POA_ITEMS.length + 1);
  return out;
}

/**
 * 還缺什麼才可以拿給客戶簽。回傳「給人看的句子」；空陣列＝可以簽。
 * 出生年月日、地址、電話、法人欄不強制（紙本也常常留白），沒填紙上就留白。
 */
export function poaMissing(d: PoaDraft): string[] {
  const out: string[] = [];
  if (!poaRoc(d.signDate)) out.push("立書日期");
  if (!hasLand(d) && !d.buildings.some(hasBuilding)) out.push("不動產標示（土地地號或建物門牌／建號至少填一項）");
  if (chosenItems(d).length === 0) out.push("授權事項（至少勾一項）");
  if (!d.principal.name.trim()) out.push("授權人姓名");
  if (!d.principal.id.trim()) out.push("授權人身分證字號");
  if (!d.agent.name.trim()) out.push("代理人姓名");
  if (!d.agent.id.trim()) out.push("代理人身分證字號");
  for (const [who, p] of [
    ["授權人", d.principal],
    ["代理人", d.agent],
  ] as const) {
    if (p.birth.trim() && !poaRoc(p.birth)) out.push(`${who}出生年月日不是正確的日期`);
  }
  return out;
}

/**
 * 電子文件及電子簽名使用同意聲明書（授權書版）。
 *
 * 依據同定金收據那一份（電子簽章法 113/5/15 修正第 4、5、6、8 條、個資法第 8 條，見 lib/deposit-receipt.ts 的註解），多兩件事：
 * - 授權人、代理人**兩個人都簽**（兩位都是「相對人」）。
 * - 第五點：螢幕手寫簽名沒有「推定本人親簽」的效果，授權書又常要拿給地政機關、銀行、履約保證機構看，
 *   對方可以要求紙本親簽、蓋印鑑章、附印鑑證明 —— 先講清楚，免得客戶以為有這張就夠了。
 *
 * 🔴 這份是我依法條整理的草稿，不是律師審過的定稿。改字只改這裡。
 */
export const POA_CONSENT_TITLE = "電子文件及電子簽名使用同意聲明書";

export function poaConsentIntro(no: string): string {
  return `立聲明書人（即授權書之授權人及代理人，以下各稱「本人」）就經由${POA_STORE}（以下稱「仲介方」）辦理之不動產買賣「授權書」（編號 ${no}）之簽署，於簽署前聲明並同意下列事項：`;
}

export const POA_CONSENT_ITEMS: { head: string; body: string }[] = [
  {
    head: "一、同意採用電子形式",
    body: "本人同意上開授權書以電子文件製作，並由本人在仲介方提供之手機或平板螢幕上親自手寫簽名，作為本人之簽名。（電子簽章法第 5 條）",
  },
  {
    head: "二、效力",
    body: "本人瞭解該電子文件及電子簽名，與紙本文件及親筆簽名具有相同之效力，不因其為電子形式而否認其效力。（電子簽章法第 4 條）",
  },
  {
    head: "三、親自簽署",
    body: "本人確認簽名均由本人親自為之；簽署前已當場閱覽授權書全部內容，不動產標示、勾選之授權事項及雙方資料均經本人確認無誤。授權人並確認未勾選之事項不在授權範圍內。",
  },
  {
    head: "四、得選擇紙本",
    body: "本人知悉得不同意採用電子形式，而要求改以紙本簽署；同意後亦得隨時向仲介方表示停止採用電子形式，但不影響停止前已完成簽署之文件效力。",
  },
  {
    head: "五、第三人得要求紙本或用印",
    body: "本人瞭解地政機關、法院、金融機構、履約保證機構或其他第三人，得依其規定要求紙本親自簽名、蓋用印鑑章或檢附印鑑證明；遇此情形，本人同意另行配合辦理，不得以已簽署本電子文件為由拒絕。",
  },
  {
    head: "六、交付與留存",
    body: "簽署完成之授權書及本聲明書以圖檔或 PDF 檔留存，仲介方應於簽署完成後當場交付授權人、代理人各一份（LINE、電子郵件或列印紙本擇一）；本人日後得請求仲介方再行提供。",
  },
  {
    head: "七、個人資料告知",
    body: "仲介方為辦理不動產買賣仲介、授權及相關契約事務，蒐集本人之姓名、出生年月日、身分證統一編號、地址、聯絡電話及簽名影像，於上開事務辦理期間及法令所定保存期限內，在辦理上開事務之必要範圍內利用。本人得依個人資料保護法第 3 條請求查詢、閱覽、製給複製本、補充或更正、停止蒐集處理利用或刪除；本人若不提供，仲介方將無法以電子方式辦理本授權書，但仍得改以紙本辦理。",
  },
];

export const POA_CONSENT_CHECK = "本人已閱讀並瞭解上列各項，同意以電子文件及電子簽名方式簽署授權書。";

/** 存檔用的檔名（去掉 Windows 不能用的字元）。 */
export function poaFileBase(d: Pick<PoaDraft, "no" | "principal">): string {
  const name = d.principal.name.trim().replace(/[\\/:*?"<>|\s]/g, "");
  return name ? `授權書_${name}_${d.no}` : `授權書_${d.no}`;
}
