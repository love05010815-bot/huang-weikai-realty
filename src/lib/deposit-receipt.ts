/**
 * 房屋租賃定金收據（後台 /admin/deposit-receipt）的純規則：欄位、民國日期、金額大寫、缺漏檢查、同意聲明書的文字。
 *
 * 來源是他桌面的「太平洋房屋梧棲店房屋租賃定金收據.docx」（一張 A4 上下兩聯：仲介方存查聯／承租人收執聯）。
 * 這裡沒有 DOM、沒有 Prisma，客戶端與 check 腳本都能 import。改完跑 `npm run check:deposit-receipt`。
 *
 * 2026-12-30 他換了一版 Word（原話「訂金收據內容修改，改這份」）：甲乙方的「身分證統一編號」欄拿掉、
 * 注意事項左邊多一格「租約條件說明」。所以這裡不再收身分證字號（聲明書的個資告知也跟著拿掉那一項）。
 *
 * ⚠️ 承租人的姓名／電話／簽名／租約條件**不存 localStorage、不進資料庫**，只活在那個分頁裡；
 *    只有仲介方（他自己）那兩格會記在這台瀏覽器，省得每次重打。
 */

export type PayMethod = "" | "cash" | "transfer" | "check";

export type ReceiptDraft = {
  /** 收據編號（DR-民國年月日-時分），同意聲明書上會引用同一個編號，兩張圖對得起來 */
  no: string;
  /** 以下日期一律存西元 YYYY-MM-DD，畫到紙上才轉民國 */
  issueDate: string;
  agentName: string;
  agentPhone: string;
  tenantName: string;
  tenantPhone: string;
  address: string;
  holdFrom: string;
  holdTo: string;
  amount: string;
  leaseFrom: string;
  leaseTo: string;
  pay: PayMethod;
  /** 轉帳＝帳號末五碼；支票＝票號；現金不用 */
  payRef: string;
  paidDate: string;
  /** 租約條件說明（自由填寫、可以不填；Word 新版注意事項左邊那一格） */
  terms: string;
};

export const STORE_NAME = "太平洋房屋 梧棲新市鎮旗艦店";

export const pad2 = (n: number) => String(n).padStart(2, "0");
export const isoDate = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

export function newReceiptNo(d: Date): string {
  return `DR-${d.getFullYear() - 1911}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}`;
}

export function emptyDraft(now: Date): ReceiptDraft {
  const today = isoDate(now);
  return {
    no: newReceiptNo(now),
    issueDate: today,
    agentName: "",
    agentPhone: "",
    tenantName: "",
    tenantPhone: "",
    address: "",
    holdFrom: today,
    holdTo: "",
    amount: "",
    leaseFrom: "",
    leaseTo: "",
    pay: "",
    payRef: "",
    paidDate: today,
    terms: "",
  };
}

/** YYYY-MM-DD → { y: 民國年, m, d }；不是合法日期回 null（2/30 這種也擋）。 */
export function rocParts(iso: string): { y: number; m: number; d: number } | null {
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

/** 「115 年 12 月 28 日」；沒填回空字串（紙上就留白讓人看得出沒填）。 */
export function rocText(iso: string): string {
  const p = rocParts(iso);
  return p ? `${p.y} 年 ${p.m} 月 ${p.d} 日` : "";
}

/** 簽署時間印在紙上用：「115/12/28 17:42」。 */
export function rocStamp(d: Date): string {
  return `${d.getFullYear() - 1911}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 金額只收正整數（可以打逗號、全形數字）；其餘回 null。 */
export function parseAmount(raw: string): number | null {
  const s = raw
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[,，\s]/g, "")
    .replace(/元整?$/, "");
  if (!/^\d{1,12}$/.test(s)) return null;
  const n = Number(s);
  return n > 0 ? n : null;
}

export const fmtInt = (n: number) => n.toLocaleString("en-US");

const DIGITS = ["零", "壹", "貳", "參", "肆", "伍", "陸", "柒", "捌", "玖"];
const UNITS = ["", "拾", "佰", "仟"];
const GROUPS = ["", "萬", "億"];

/** 10000 → 壹萬；10500 → 壹萬零伍佰；用在「新臺幣○○元整」，數字被改一眼看得出來。 */
export function amountChinese(n: number): string {
  if (!Number.isInteger(n) || n <= 0 || n >= 1e12) return "";
  const groups: number[] = [];
  let rest = n;
  while (rest > 0) {
    groups.push(rest % 10000);
    rest = Math.floor(rest / 10000);
  }
  let out = "";
  let pendingZero = false;
  for (let gi = groups.length - 1; gi >= 0; gi--) {
    const g = groups[gi];
    if (g === 0) {
      pendingZero = out !== "";
      continue;
    }
    let part = "";
    let zeroInside = false;
    for (let ui = 3; ui >= 0; ui--) {
      const digit = Math.floor(g / 10 ** ui) % 10;
      if (digit === 0) {
        zeroInside = part !== "";
        continue;
      }
      if (zeroInside) part += "零";
      zeroInside = false;
      part += DIGITS[digit] + UNITS[ui];
    }
    // 這一組不滿千、前面又有更高位 → 補零（壹萬零伍佰）
    if (out !== "" && (pendingZero || g < 1000)) out += "零";
    pendingZero = false;
    out += part + GROUPS[gi];
  }
  return out;
}

/** 租約條件說明最多幾個字、幾行（那一格只有紙寬的四成，再多字會小到看不清楚）。 */
export const TERMS_MAX = 200;
export const TERMS_MAX_LINES = 8;

/** 租約條件說明整理成要印的段落：去頭尾空白、空行拿掉、超過行數的併到最後一行。沒填回空陣列（紙上留白）。 */
export function termsParas(raw: string): string[] {
  const lines = Array.from(raw.replace(/\r\n?/g, "\n")).slice(0, TERMS_MAX).join("")
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);
  if (lines.length <= TERMS_MAX_LINES) return lines;
  return [...lines.slice(0, TERMS_MAX_LINES - 1), lines.slice(TERMS_MAX_LINES - 1).join("　")];
}

export function payText(d: Pick<ReceiptDraft, "pay" | "payRef">): string {
  if (d.pay === "cash") return "現金";
  if (d.pay === "transfer") return `轉帳／匯款（帳號末五碼：${d.payRef.trim()}）`;
  if (d.pay === "check") return `支票（票號：${d.payRef.trim()}）`;
  return "";
}

/**
 * 還缺什麼才可以拿給客戶簽。回傳「給人看的句子」；空陣列＝可以簽。
 * 租賃時間、租約條件說明不強制（收定金當下常常還沒談定），沒填紙上就留白。
 */
export function missing(d: ReceiptDraft): string[] {
  const out: string[] = [];
  if (!rocParts(d.issueDate)) out.push("立據日期");
  if (!d.agentName.trim()) out.push("仲介方姓名");
  if (!d.tenantName.trim()) out.push("承租人姓名");
  if (!d.address.trim()) out.push("出租房屋坐落地址");
  const hf = rocParts(d.holdFrom);
  const ht = rocParts(d.holdTo);
  if (!hf || !ht) out.push("定金保留期限（起、迄）");
  else if (d.holdTo < d.holdFrom) out.push("定金保留期限的迄日比起日早");
  if (parseAmount(d.amount) == null) out.push("定金金額");
  const lf = d.leaseFrom.trim();
  const lt = d.leaseTo.trim();
  if ((lf || lt) && (!rocParts(lf) || !rocParts(lt))) out.push("租賃時間要嘛起迄都填、要嘛都不填");
  else if (lf && lt && lt < lf) out.push("租賃時間的迄日比起日早");
  if (!d.pay) out.push("付款方式");
  else if (d.pay === "transfer" && !/^\d{5}$/.test(d.payRef.trim())) out.push("轉帳帳號末五碼（5 個數字）");
  else if (d.pay === "check" && !d.payRef.trim()) out.push("支票票號");
  if (!rocParts(d.paidDate)) out.push("收款日期");
  return out;
}

export const NOTICE_LINES = [
  "1. 本收據應一式兩份，由仲介方、承租人各執一份為憑，並經雙方簽名或蓋章始生效力。",
  "2. 若承租人於定金保留期限內，表明不欲租屋時，定金聽任出租人沒收，並無異議。",
  "3. 若出租人於定金保留期限內不欲出租時，則出租人應加倍返還承租人已收全部之定金。",
];

/**
 * 電子文件及電子簽名使用同意聲明書。
 *
 * 依據（2026-12-28 查的）：
 * - 電子簽章法（113/5/15 修正）第 4 條：電子文件、電子簽章功能上等同實體文件與簽章。
 * - 第 5 條：有相對人時，要嘛相對人已同意，要嘛先給合理期間與方式讓他反對；相對人可隨時表示停止採用，
 *   但不影響之前已完成的法律行為。→ 現場當面簽，最乾淨的做法就是「簽收據前先取得明示同意」。
 * - 第 8 條：電子文件可併同保存簽署歷程、日期、時間。→ 圖上印編號與簽署時間。
 * - 螢幕手寫簽名是一般「電子簽章」，不是憑證機構發憑證的「數位簽章」，**沒有第 6 條「推定本人親簽」的效果**，
 *   所以第三點請承租人自己確認親簽，第五點當場交付一份。
 * - 個資法第 8 條：蒐集姓名、電話、簽名影像要告知目的、項目、期間、權利、不提供的影響。→ 第六點。
 *   （2026-12-30 起收據不收身分證統一編號，告知的項目跟著拿掉；哪天又要收，這裡要加回去。）
 *
 * 🔴 這份是我依法條整理的草稿，不是律師審過的定稿；他說要先給公司／代書看過才正式用。改字只改這裡。
 */
export const CONSENT_TITLE = "電子文件及電子簽名使用同意聲明書";

export function consentIntro(receiptNo: string): string {
  return `立聲明書人（即承租人，以下稱「本人」）就與${STORE_NAME.replace(" ", "")}（以下稱「仲介方」）間「房屋租賃定金收據」（編號 ${receiptNo}）之簽署，於簽署前聲明並同意下列事項：`;
}

export const CONSENT_ITEMS: { head: string; body: string }[] = [
  {
    head: "一、同意採用電子形式",
    body: "本人同意上開定金收據以電子文件製作，並由本人在仲介方提供之手機或平板螢幕上親自手寫簽名，作為本人之簽名。（電子簽章法第 5 條）",
  },
  {
    head: "二、效力",
    body: "本人瞭解該電子文件及電子簽名，與紙本文件及親筆簽名具有相同之效力，不因其為電子形式而否認其效力。（電子簽章法第 4 條）",
  },
  {
    head: "三、親自簽署",
    body: "本人確認簽名均由本人親自為之；簽署前已當場閱覽收據全部內容（含租約條件說明及注意事項），金額、期限及其他記載均經本人確認無誤。",
  },
  {
    head: "四、得選擇紙本",
    body: "本人知悉得不同意採用電子形式，而要求改以紙本簽署；同意後亦得隨時向仲介方表示停止採用電子形式，但不影響停止前已完成簽署之文件效力。",
  },
  {
    head: "五、交付與留存",
    body: "簽署完成之收據及本聲明書以圖檔留存，仲介方應於簽署完成後當場交付本人一份（LINE、電子郵件或列印紙本擇一）；本人日後得請求仲介方再行提供。",
  },
  {
    head: "六、個人資料告知",
    body: "仲介方為辦理房屋租賃仲介、定金收付及相關契約事務，蒐集本人之姓名、聯絡電話及簽名影像，於上開事務辦理期間及法令所定保存期限內，在辦理上開事務之必要範圍內利用。本人得依個人資料保護法第 3 條請求查詢、閱覽、製給複製本、補充或更正、停止蒐集處理利用或刪除；本人若不提供，仲介方將無法以電子方式辦理本收據，但仍得改以紙本辦理。",
  },
];

export const CONSENT_CHECK = "本人已閱讀並瞭解上列各項，同意以電子文件及電子簽名方式簽署定金收據。";

/** 存檔用的檔名（去掉 Windows 不能用的字元）。 */
export function fileBase(d: Pick<ReceiptDraft, "no" | "tenantName">): string {
  const name = d.tenantName.trim().replace(/[\\/:*?"<>|\s]/g, "");
  return name ? `定金收據_${name}_${d.no}` : `定金收據_${d.no}`;
}
