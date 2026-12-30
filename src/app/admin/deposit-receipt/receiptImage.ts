/**
 * 定金收據 —— 把收據（兩聯各一張）與同意聲明書畫成圖片。
 *
 * 畫面上的「預覽」就是這裡畫出來的同一張圖，不另外用 HTML 排一份：
 * 兩套排版遲早會長得不一樣（租件圖片排版就得兩邊一起改），而這張是要簽名存檔的，看到的必須等於存下來的。
 *
 * 單位是 mm，每 mm 8 像素（約 200dpi）。紙寬 210、四邊留 12 → 內容寬 186。白底黑字寫死是刻意的（存檔用的紙）。
 */
import {
  CONSENT_CHECK,
  CONSENT_ITEMS,
  CONSENT_TITLE,
  NOTICE_LINES,
  STORE_NAME,
  amountChinese,
  consentIntro,
  fmtInt,
  parseAmount,
  rocParts,
  rocStamp,
  termsParas,
  type ReceiptDraft,
} from "@/lib/deposit-receipt";

export type Signs = {
  /** 簽名都是透明底 PNG 的 data URL；null＝還沒簽 */
  consent: string | null;
  tenant: string | null;
  agent: string | null;
  consentAt: Date | null;
  tenantAt: Date | null;
  agentAt: Date | null;
};
export const NO_SIGNS: Signs = { consent: null, tenant: null, agent: null, consentAt: null, tenantAt: null, agentAt: null };

export const S = 8;
export const PAGE_W = 210;
export const MARGIN = 12;
export const W = PAGE_W - MARGIN * 2; // 186
export const THIN = 0.25;
export const FONT = '"Microsoft JhengHei", "微軟正黑體", "PingFang TC", "Noto Sans TC", sans-serif';
export const PT = 25.4 / 72;
export const GREY = "#666";
export const LOGO_SRC = "/pacific-mark.png";

export type Ctx = CanvasRenderingContext2D;

export function newCanvas(heightMm: number): { canvas: HTMLCanvasElement; ctx: Ctx } {
  const canvas = document.createElement("canvas");
  canvas.width = PAGE_W * S;
  canvas.height = Math.round(heightMm * S);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(S, 0, 0, S, MARGIN * S, MARGIN * S); // 之後的座標＝內容區左上角起算的 mm
  ctx.fillStyle = "#000";
  ctx.textBaseline = "middle";
  return { canvas, ctx };
}

export const font = (ctx: Ctx, pt: number, bold = false) => {
  ctx.font = `${bold ? "700 " : ""}${pt * PT}px ${FONT}`;
};
export const hline = (ctx: Ctx, x: number, y: number, w: number, t = THIN) => ctx.fillRect(x, y - t / 2, w, t);
export const vline = (ctx: Ctx, x: number, y: number, h: number, t = THIN) => ctx.fillRect(x - t / 2, y, t, h);

export function box(ctx: Ctx, x: number, y: number, w: number, h: number, t = 0.4) {
  ctx.fillRect(x, y, w, t);
  ctx.fillRect(x, y + h - t, w, t);
  ctx.fillRect(x, y, t, h);
  ctx.fillRect(x + w - t, y, t, h);
}

/** 把字平均撒滿一段寬度（Word 的「分散對齊」，欄名就是這樣排的）。 */
export function spread(ctx: Ctx, text: string, x: number, w: number, cy: number) {
  const chars = Array.from(text);
  if (chars.length === 1) {
    ctx.textAlign = "center";
    ctx.fillText(text, x + w / 2, cy);
    return;
  }
  const widths = chars.map((c) => ctx.measureText(c).width);
  const total = widths.reduce((a, b) => a + b, 0);
  const gap = (w - total) / (chars.length - 1);
  ctx.textAlign = "left";
  let cx = x;
  chars.forEach((c, i) => {
    ctx.fillText(c, cx, cy);
    cx += widths[i] + gap;
  });
}

/** 一行放不下就縮字（最小 7pt），再不行截掉加「…」。靠左。 */
export function fitLeft(ctx: Ctx, text: string, x: number, cy: number, maxW: number, pt: number, bold = false) {
  let size = pt;
  font(ctx, size, bold);
  while (ctx.measureText(text).width > maxW && size > 7) {
    size -= 0.25;
    font(ctx, size, bold);
  }
  let t = text;
  if (ctx.measureText(t).width > maxW) {
    const chars = Array.from(t);
    while (chars.length > 1 && ctx.measureText(chars.join("") + "…").width > maxW) chars.pop();
    t = chars.join("") + "…";
  }
  ctx.textAlign = "left";
  ctx.fillText(t, x, cy);
}

const NO_LINE_START = "，。、；：）」』！？";

/** 中文逐字折行；標點不放行首（寧可那一行稍微凸出去一個字）。 */
export function wrap(ctx: Ctx, text: string, maxW: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const ch of Array.from(text)) {
    if (line && ctx.measureText(line + ch).width > maxW && !NO_LINE_START.includes(ch)) {
      out.push(line);
      line = ch;
    } else line += ch;
  }
  if (line) out.push(line);
  return out;
}

const imgCache = new Map<string, Promise<HTMLImageElement | null>>();
export function loadImg(url: string): Promise<HTMLImageElement | null> {
  let p = imgCache.get(url);
  if (!p) {
    p = (async () => {
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        return img;
      } catch {
        return null;
      }
    })();
    // 簽名的 data URL 每次都不同，只快取商標，不然簽幾次就堆幾張
    if (url === LOGO_SRC) imgCache.set(url, p);
  }
  return p;
}

export function drawContain(ctx: Ctx, img: HTMLImageElement, x: number, y: number, w: number, h: number, align: "left" | "center" = "center") {
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  if (!iw || !ih) return;
  const r = Math.min(w / iw, h / ih);
  const dw = iw * r;
  const dh = ih * r;
  ctx.drawImage(img, align === "left" ? x : x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

export function checkbox(ctx: Ctx, x: number, cy: number, on: boolean, size = 3.2) {
  box(ctx, x, cy - size / 2, size, size, 0.3);
  if (!on) return;
  ctx.save();
  ctx.lineWidth = 0.55;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(x + size * 0.18, cy + size * 0.02);
  ctx.lineTo(x + size * 0.42, cy + size * 0.26);
  ctx.lineTo(x + size * 0.84, cy - size * 0.28);
  ctx.stroke();
  ctx.restore();
}

async function header(ctx: Ctx, right: string) {
  const logo = await loadImg(LOGO_SRC);
  if (logo) drawContain(ctx, logo, 0, 0, 9, 9, "left");
  font(ctx, 10, true);
  ctx.textAlign = "left";
  ctx.fillText(STORE_NAME, 11, 4.8);
  font(ctx, 9);
  ctx.textAlign = "right";
  ctx.fillText(right, W, 4.8);
}

function periodText(from: string, to: string): string {
  const a = rocParts(from);
  const b = rocParts(to);
  const part = (p: { y: number; m: number; d: number } | null) => (p ? ` ${p.y} 年 ${p.m} 月 ${p.d} 日` : "　　　年　　　月　　　日");
  return `自民國${part(a)}起　至　民國${part(b)}止`;
}

/* ============================ 收據（一聯一張） ============================ */

const LABEL_W = 34;
const ROW = 10.5;
const SIG_ROW = 19;
const NOTICE_H = 21;
const NOTICE_PT = 7.6;
const TERMS_PT = 9;
const TERMS_LINE = 4.3;
const TERMS_TOP = 7; // 「租約條件說明：」那一行底下開始印內容
export const RECEIPT_COPIES = ["仲介方存查聯", "承租人收執聯"] as const;

/**
 * 「租約條件說明｜注意事項」那一列怎麼分：注意事項三條不折行，量出最寬的那條當右格，剩下的給左格（約四成，同 Word）。
 * 左格的字多就把這一列撐高，所以整張圖的高度要先量這個才知道。
 */
function termsLayout(ctx: Ctx, d: ReceiptDraft): { termsW: number; lines: string[]; h: number } {
  font(ctx, NOTICE_PT);
  const noticeW = Math.max(...NOTICE_LINES.map((t) => ctx.measureText(t).width)) + 4.4;
  const termsW = Math.min(82, Math.max(64, W - noticeW));
  font(ctx, TERMS_PT);
  const lines = termsParas(d.terms).flatMap((p) => wrap(ctx, p, termsW - 4.4));
  return { termsW, lines, h: Math.max(NOTICE_H, TERMS_TOP + lines.length * TERMS_LINE + 1.5) };
}

async function receiptCanvas(d: ReceiptDraft, signs: Signs, copy: string): Promise<HTMLCanvasElement> {
  const probe = newCanvas(10);
  const terms = termsLayout(probe.ctx, d);
  probe.canvas.width = 0;
  const { canvas, ctx } = newCanvas(12 + 7 + ROW * 8 + terms.h + SIG_ROW * 2 + 9 + MARGIN * 2);
  await header(ctx, copy);
  font(ctx, 17, true);
  spread(ctx, "定金收據", W / 2 - 19, 38, 5);

  // 立據日期
  font(ctx, 10.5);
  ctx.textAlign = "right";
  const issue = rocParts(d.issueDate);
  ctx.fillText(`立據日期：中華民國 ${issue ? `${issue.y} 年 ${issue.m} 月 ${issue.d} 日` : "　　年　　月　　日"}`, W, 15.2);

  const top = 19;
  let y = top;
  const label = (text: string, x: number, w: number, cy: number) => {
    font(ctx, 10.5, true);
    spread(ctx, text, x + 2.2, w - 4.4, cy);
  };
  const value = (text: string, x: number, w: number, cy: number, pt = 11.5) => fitLeft(ctx, text, x + 2.5, cy, w - 5, pt);
  const rowEnd = (h: number) => {
    y += h;
    hline(ctx, 0, y, W);
  };

  const line = (lab: string, text: string) => {
    const cy = y + ROW / 2;
    label(lab, 0, LABEL_W, cy);
    value(text, LABEL_W, W - LABEL_W, cy);
    rowEnd(ROW);
  };
  // 甲方／乙方（2026-12-30 新版 Word 拿掉了右邊的身分證統一編號欄）
  line("仲介方（甲方）", d.agentName.trim());
  line("承租人（乙方）", d.tenantName.trim());
  line("出租房屋坐落地址", d.address.trim());
  line("定金保留期限", periodText(d.holdFrom, d.holdTo));

  // 定金金額：阿拉伯數字＋國字大寫（數字被改一眼看得出來）
  {
    const cy = y + ROW / 2;
    label("定金金額", 0, LABEL_W, cy);
    const n = parseAmount(d.amount);
    const text = n == null ? "NT$　　　　　　　　　　元整" : `NT$ ${fmtInt(n)} 元整　（新臺幣${amountChinese(n)}元整）`;
    value(text, LABEL_W, W - LABEL_W, cy);
    rowEnd(ROW);
  }
  line("租賃時間", periodText(d.leaseFrom, d.leaseTo));

  // 付款方式：三個勾選框
  {
    const cy = y + ROW / 2;
    label("付款方式", 0, LABEL_W, cy);
    font(ctx, 11);
    ctx.textAlign = "left";
    const ref = d.payRef.trim();
    const opts: [boolean, string][] = [
      [d.pay === "cash", "現金"],
      [d.pay === "transfer", `轉帳／匯款（帳號末五碼：${d.pay === "transfer" && ref ? ref : "＿＿＿＿＿"}）`],
      [d.pay === "check", `支票（票號：${d.pay === "check" && ref ? ref : "＿＿＿＿＿＿"}）`],
    ];
    const widths = opts.map(([, t]) => 4.4 + ctx.measureText(t).width);
    const room = W - LABEL_W - 5;
    const gap = Math.max(3, (room - widths.reduce((a, b) => a + b, 0)) / 2);
    let x = LABEL_W + 2.5;
    opts.forEach(([on, t], i) => {
      checkbox(ctx, x, cy, on);
      ctx.fillText(t, x + 4.4, cy);
      x += widths[i] + Math.min(gap, 14);
    });
    rowEnd(ROW);
  }
  {
    const p = rocParts(d.paidDate);
    line("收款日期", p ? `中華民國 ${p.y} 年 ${p.m} 月 ${p.d} 日` : "");
  }
  vline(ctx, LABEL_W, top, y - top);

  // 租約條件說明（左）｜注意事項（右）
  {
    const nx = terms.termsW + 2.2;
    font(ctx, 9, true);
    ctx.textAlign = "left";
    ctx.fillText("租約條件說明：", 2.2, y + 4);
    ctx.fillText("注意事項：", nx, y + 4);
    font(ctx, TERMS_PT);
    terms.lines.forEach((t, i) => ctx.fillText(t, 2.2, y + TERMS_TOP + TERMS_LINE * (i + 0.5)));
    NOTICE_LINES.forEach((t, i) => fitLeft(ctx, t, nx, y + 8.6 + i * 4.4, W - nx - 1.6, NOTICE_PT));
    vline(ctx, terms.termsW, y, terms.h);
    rowEnd(terms.h);
  }

  // 簽章
  const sigW = 78;
  const telW = 28;
  const sigTop = y;
  const sign = async (lab: string, sig: string | null, phone: string, at: Date | null) => {
    const cy = y + SIG_ROW / 2;
    label(lab, 0, LABEL_W, cy);
    if (sig) {
      const img = await loadImg(sig);
      if (img) drawContain(ctx, img, LABEL_W + 2, y + 1.2, sigW - 4, SIG_ROW - 5.4);
      if (at) {
        font(ctx, 6.5);
        ctx.fillStyle = GREY;
        ctx.textAlign = "right";
        ctx.fillText(`螢幕手寫簽名 ${rocStamp(at)}`, LABEL_W + sigW - 1.5, y + SIG_ROW - 2.3);
        ctx.fillStyle = "#000";
      }
    }
    label("聯絡電話", LABEL_W + sigW, telW, cy);
    value(phone.trim(), LABEL_W + sigW + telW, W - LABEL_W - sigW - telW, cy);
    rowEnd(SIG_ROW);
  };
  await sign("仲介方（簽章）", signs.agent, d.agentPhone, signs.agentAt);
  await sign("承租人（簽章）", signs.tenant, d.tenantPhone, signs.tenantAt);
  vline(ctx, LABEL_W, sigTop, y - sigTop);
  vline(ctx, LABEL_W + sigW, sigTop, y - sigTop);
  vline(ctx, LABEL_W + sigW + telW, sigTop, y - sigTop);
  box(ctx, 0, top, W, y - top, 0.5);

  // 頁尾：這張是電子簽的、編號、另有同意聲明書
  font(ctx, 7.2);
  ctx.fillStyle = GREY;
  ctx.textAlign = "left";
  ctx.fillText(`收據編號 ${d.no}　｜　本收據以電子文件製作，雙方於螢幕親自手寫簽名；承租人另簽有「${CONSENT_TITLE}」。`, 0, y + 4.5);
  ctx.fillStyle = "#000";
  return canvas;
}

/* ============================ 同意聲明書 ============================ */

const C_BODY = 10.5;
const C_LINE = C_BODY * PT * 1.62;

/** 同一段排版跑兩次：第一次只量高度（draw=false），第二次才真的畫。 */
function consentLayout(ctx: Ctx, d: ReceiptDraft, draw: boolean): { height: number; signTop: number } {
  let y = 14;
  if (draw) {
    font(ctx, 15, true);
    ctx.textAlign = "center";
    ctx.fillText(CONSENT_TITLE, W / 2, y + 3);
  }
  y += 11;
  const para = (text: string, indent: number, bold = false) => {
    font(ctx, C_BODY, bold);
    const lines = wrap(ctx, text, W - indent);
    if (draw) {
      ctx.textAlign = "left";
      lines.forEach((l, i) => ctx.fillText(l, indent, y + C_LINE * (i + 0.5)));
    }
    y += lines.length * C_LINE;
  };
  para(consentIntro(d.no), 0);
  y += 2.5;
  for (const item of CONSENT_ITEMS) {
    para(item.head, 0, true);
    para(item.body, 7.4);
    y += 1.8;
  }
  y += 2;
  // 勾選句
  font(ctx, C_BODY, true);
  const checkLines = wrap(ctx, CONSENT_CHECK, W - 6);
  if (draw) {
    checkbox(ctx, 0, y + C_LINE / 2, true, 3.6);
    ctx.textAlign = "left";
    checkLines.forEach((l, i) => ctx.fillText(l, 6, y + C_LINE * (i + 0.5)));
  }
  y += checkLines.length * C_LINE + 4;
  const signTop = y;
  y += 30; // 簽名框
  y += 8; // 頁尾
  return { height: y, signTop };
}

async function consentCanvas(d: ReceiptDraft, signs: Signs): Promise<HTMLCanvasElement> {
  const probe = newCanvas(10);
  const { height } = consentLayout(probe.ctx, d, false);
  probe.canvas.width = 0;
  const { canvas, ctx } = newCanvas(height + MARGIN * 2);
  await header(ctx, `收據編號 ${d.no}`);
  const { signTop } = consentLayout(ctx, d, true);

  // 簽名框：左邊簽名、右邊姓名／聯絡電話／簽署時間
  const H = 30;
  const sigW = 96;
  box(ctx, 0, signTop, W, H, 0.5);
  vline(ctx, sigW, signTop, H);
  font(ctx, 9.5, true);
  ctx.textAlign = "left";
  ctx.fillText("立聲明書人（承租人）親自簽名", 2.5, signTop + 4.2);
  if (signs.consent) {
    const img = await loadImg(signs.consent);
    if (img) drawContain(ctx, img, 3, signTop + 7.5, sigW - 6, H - 9.5);
  }
  const rows: [string, string][] = [
    ["姓　　名", d.tenantName.trim()],
    ["聯絡電話", d.tenantPhone.trim()],
    ["簽署時間", signs.consentAt ? `中華民國 ${rocStamp(signs.consentAt)}` : ""],
  ];
  rows.forEach(([k, v], i) => {
    const cy = signTop + (H / 3) * (i + 0.5);
    font(ctx, 9.5, true);
    spread(ctx, k.replace(/　/g, ""), sigW + 2.5, 25, cy);
    fitLeft(ctx, v, sigW + 31, cy, W - sigW - 33, 10.5);
    if (i > 0) hline(ctx, sigW, signTop + (H / 3) * i, W - sigW);
  });
  vline(ctx, sigW + 29.5, signTop, H);

  font(ctx, 7.2);
  ctx.fillStyle = GREY;
  ctx.textAlign = "left";
  ctx.fillText("本聲明書於簽署定金收據前，由承租人在仲介方提供之裝置螢幕上親自手寫簽名；與定金收據圖檔一併留存、交付。", 0, signTop + H + 4.5);
  ctx.fillStyle = "#000";
  return canvas;
}

/* ============================ 對外 ============================ */

export type DocKind = "consent" | "agentCopy" | "tenantCopy";
export const DOC_LABEL: Record<DocKind, string> = {
  consent: "同意聲明書",
  agentCopy: "定金收據・仲介方存查聯",
  tenantCopy: "定金收據・承租人收執聯",
};

export async function renderDoc(kind: DocKind, d: ReceiptDraft, signs: Signs): Promise<HTMLCanvasElement> {
  // 字型還沒載完就畫，量出來的寬度會是備用字型的
  try {
    await document.fonts?.ready;
  } catch {
    /* 沒有就算了 */
  }
  if (kind === "consent") return consentCanvas(d, signs);
  return receiptCanvas(d, signs, kind === "agentCopy" ? RECEIPT_COPIES[0] : RECEIPT_COPIES[1]);
}

/** 存檔用 PNG：線條與字是純黑白，PNG 比 JPEG 小又不糊。 */
export const canvasBlob = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("no blob"))), "image/png"));
