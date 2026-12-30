/**
 * 授權書 —— 把授權書（A4 一頁）與同意聲明書畫成圖片；存圖片、存 PDF 用的都是這一張。
 *
 * 版面照他的「授權書.pdf」：抬頭、案名／物件編號、前言、土地標示、建物標示（兩筆）、授權事項、
 * 授權人／代理人資料、中華民國年月日、著作權聲明。跟原稿不一樣的只有：
 *   - 授權事項每一項前面多一個勾選框（沒勾＝不授權）
 *   - 頁尾多一行編號與「電子文件製作」的說明
 *   - 門牌、座落有填就印填的字，沒填才印原稿的空白格式
 *
 * 畫圖的小工具（單位 mm、每 mm 8 像素）跟定金收據共用，從 receiptImage.ts 拿。白底黑字寫死是刻意的（存檔用的紙）。
 */
import {
  GREY,
  MARGIN,
  PT,
  W,
  box,
  checkbox,
  drawContain,
  fitLeft,
  font,
  hline,
  loadImg,
  newCanvas,
  spread,
  vline,
  wrap,
  type Ctx,
} from "@/app/admin/deposit-receipt/receiptImage";
import {
  POA_CONSENT_CHECK,
  POA_CONSENT_ITEMS,
  POA_CONSENT_TITLE,
  POA_COPYRIGHT,
  POA_INTRO,
  POA_ITEMS,
  POA_STORE,
  POA_STORE_TEL,
  POA_TITLE,
  buildNoText,
  landText,
  poaConsentIntro,
  poaRoc,
  poaStamp,
  type PoaBuilding,
  type PoaDraft,
  type PoaParty,
} from "@/lib/poa";

export type PoaSigns = {
  /** 簽名都是透明底 PNG 的 data URL；null＝還沒簽 */
  principalConsent: string | null;
  principal: string | null;
  agentConsent: string | null;
  agent: string | null;
  principalConsentAt: Date | null;
  principalAt: Date | null;
  agentConsentAt: Date | null;
  agentAt: Date | null;
};
export const NO_POA_SIGNS: PoaSigns = {
  principalConsent: null,
  principal: null,
  agentConsent: null,
  agent: null,
  principalConsentAt: null,
  principalAt: null,
  agentConsentAt: null,
  agentAt: null,
};

export const A4_W = 210;
export const A4_H = 297;
const INNER_H = A4_H - MARGIN * 2; // 273

/** 一組字（可以是一個字或一串數字）平均撒滿一段寬度：中 華 民 國 115 年 12 月 30 日 */
function spreadTokens(ctx: Ctx, tokens: string[], x: number, w: number, cy: number) {
  const widths = tokens.map((t) => ctx.measureText(t).width);
  const gap = (w - widths.reduce((a, b) => a + b, 0)) / (tokens.length - 1);
  ctx.textAlign = "left";
  let cx = x;
  tokens.forEach((t, i) => {
    ctx.fillText(t, cx, cy);
    cx += widths[i] + gap;
  });
}

/** 直排的欄名（授 權 事 項）。 */
function vertical(ctx: Ctx, text: string, cx: number, y: number, h: number) {
  const chars = Array.from(text);
  ctx.textAlign = "center";
  chars.forEach((c, i) => ctx.fillText(c, cx, y + (h / chars.length) * (i + 0.5)));
}

const COL_A = 16; // 土地標示／建物標示／授權事項
const COL_B = 18; // 土地座落／面積／建物門牌／建號
const X0 = COL_A + COL_B; // 34
const PARTY_L = 34;
const HALF = (W - PARTY_L) / 2; // 76
const ITEM_LINE = 5.6;
const SMALL = 8.2;

async function poaCanvas(d: PoaDraft, signs: PoaSigns): Promise<HTMLCanvasElement> {
  const { canvas, ctx } = newCanvas(A4_H);

  // 抬頭
  font(ctx, 11);
  ctx.textAlign = "left";
  ctx.fillText(`${POA_STORE}${POA_STORE_TEL}`, 0, 3);
  hline(ctx, 0, 6.6, W, 0.8);
  hline(ctx, 0, 7.8, W, 0.25);

  // 標題＋案名／物件編號
  font(ctx, 22, true);
  ctx.textAlign = "center";
  ctx.fillText(POA_TITLE, 84, 17);
  {
    const bx = 112;
    const bw = W - bx;
    const lw = 20;
    box(ctx, bx, 11, bw, 12, 0.3);
    hline(ctx, bx, 17, bw);
    vline(ctx, bx + lw, 11, 12);
    font(ctx, 9.5);
    spread(ctx, "案名", bx + 3, lw - 6, 14);
    spread(ctx, "物件編號", bx + 1.5, lw - 3, 20);
    fitLeft(ctx, d.caseName.trim(), bx + lw + 2, 14, bw - lw - 4, 10);
    fitLeft(ctx, d.objectNo.trim(), bx + lw + 2, 20, bw - lw - 4, 10);
  }

  // 前言（首行空兩格）
  font(ctx, 10.5);
  ctx.textAlign = "left";
  wrap(ctx, `　　${POA_INTRO}`, W).forEach((l, i) => ctx.fillText(l, 0, 28 + i * 5.2));

  const top = 39;
  let y = top;
  const subLabel = (lines: string[], cy: number) => {
    font(ctx, 10);
    lines.forEach((t, i) => spread(ctx, t, COL_A + 2.5, COL_B - 5, cy + (i - (lines.length - 1) / 2) * 4.4));
  };
  const groupLabel = (lines: string[], y0: number, h: number) => {
    font(ctx, 10.5);
    lines.forEach((t, i) => spread(ctx, t, 2.5, COL_A - 5, y0 + (h / (lines.length + 1)) * (i + 1)));
  };
  const small = (text: string, x: number, cy: number, maxW: number) => fitLeft(ctx, text, x, cy, maxW, SMALL);

  /* ---------- 土地標示 ---------- */
  {
    const y0 = y;
    const land = landText(d);
    subLabel(["土地", "座落"], y + 6.5);
    if (land) fitLeft(ctx, land, X0 + 2.5, y + 3.3, W - X0 - 5, 10.5);
    else {
      font(ctx, 10);
      ctx.textAlign = "right";
      [
        ["市(縣)", 0.27],
        ["區(鎮市)", 0.55],
        ["段", 0.8],
        ["小段", 1],
      ].forEach(([t, r]) => ctx.fillText(t as string, X0 + (W - X0) * (r as number) - 1, y + 3.3));
    }
    hline(ctx, X0, y + 6.5, W - X0);
    fitLeft(ctx, `地號　${d.landLots.trim()}`, X0 + 2.5, y + 9.8, W - X0 - 5, 10.5);
    y += 13;
    hline(ctx, COL_A, y, W - COL_A);
    subLabel(["面積"], y + 3.5);
    small("依地政事務所土地登記簿登載為準", X0 + 2, y + 3.5, 56);
    vline(ctx, X0 + 60, y, 7);
    font(ctx, 9.5);
    spread(ctx, "權利範圍", X0 + 61.5, 15, y + 3.5);
    vline(ctx, X0 + 78, y, 7);
    small("依地政事務所土地登記簿所載土地應有持分", X0 + 80, y + 3.5, W - X0 - 82);
    y += 7;
    groupLabel(["土地", "標示"], y0, y - y0);
    hline(ctx, 0, y, W, 0.5);
  }

  /* ---------- 建物標示（兩筆） ---------- */
  {
    const y0 = y;
    const one = (b: PoaBuilding, last: boolean) => {
      subLabel(["建物", "門牌"], y + 4.5);
      if (b.address.trim()) fitLeft(ctx, b.address.trim(), X0 + 2.5, y + 4.5, W - X0 - 5, 10.5);
      else {
        font(ctx, 9.5);
        ctx.textAlign = "right";
        [
          ["市(縣)", 0.17],
          ["區(鎮市)", 0.34],
          ["路(街)", 0.5],
          ["段", 0.58],
          ["巷", 0.67],
          ["弄", 0.76],
          ["號", 0.86],
          ["樓之", 0.96],
        ].forEach(([t, r]) => ctx.fillText(t as string, X0 + (W - X0) * (r as number), y + 4.5));
      }
      y += 9;
      hline(ctx, COL_A, y, W - COL_A);
      subLabel(["建號"], y + 3.5);
      const bn = buildNoText(b);
      if (bn) fitLeft(ctx, bn, X0 + 2.5, y + 3.5, 90, 10.5);
      else {
        font(ctx, 9.5);
        ctx.textAlign = "right";
        [
          ["段", 32],
          ["小段", 62],
          ["建號", 92],
        ].forEach(([t, x]) => ctx.fillText(t as string, X0 + (x as number), y + 3.5));
      }
      vline(ctx, X0 + 96, y, 7);
      font(ctx, 9.5);
      spread(ctx, "權利範圍", X0 + 97.5, 15, y + 3.5);
      vline(ctx, X0 + 114, y, 7);
      fitLeft(ctx, b.share.trim(), X0 + 116, y + 3.5, W - X0 - 118, 10.5);
      y += 7;
      hline(ctx, COL_A, y, W - COL_A);
      subLabel(["面積"], y + 3.5);
      small("依地政事務所土地登記簿登載為準", X0 + 2, y + 3.5, 70);
      vline(ctx, X0 + 76, y, 7);
      small("共同使用部份建號依主建物登記簿所載為準", X0 + 78, y + 3.5, W - X0 - 80);
      y += 7;
      if (!last) hline(ctx, COL_A, y, W - COL_A);
    };
    one(d.buildings[0], false);
    one(d.buildings[1], true);
    groupLabel(["建物", "標示"], y0, y - y0);
    hline(ctx, 0, y, W, 0.5);
  }
  vline(ctx, X0, top, y - top);

  /* ---------- 授權事項 ---------- */
  {
    const y0 = y;
    const tx = COL_A + 7.5;
    const tw = W - tx - 3;
    let ly = y + 2.4;
    font(ctx, 10.5);
    POA_ITEMS.forEach((t, i) => {
      font(ctx, 10.5);
      const lines = wrap(ctx, `${i + 1}.${t}`, tw);
      checkbox(ctx, COL_A + 2.6, ly + ITEM_LINE / 2, Boolean(d.items[i]), 3.2);
      ctx.textAlign = "left";
      lines.forEach((l, k) => ctx.fillText(k === 0 ? l : `　${l}`, tx, ly + ITEM_LINE * (k + 0.5)));
      ly += lines.length * ITEM_LINE;
    });
    const other = d.other.trim();
    checkbox(ctx, COL_A + 2.6, ly + ITEM_LINE / 2, Boolean(other), 3.2);
    font(ctx, 10.5);
    ctx.textAlign = "left";
    const head = `${POA_ITEMS.length + 1}.其他`;
    ctx.fillText(head, tx, ly + ITEM_LINE / 2);
    const hw = ctx.measureText(head).width + 1.5;
    fitLeft(ctx, other, tx + hw + 1, ly + ITEM_LINE / 2, tw - hw - 2, 10.5);
    hline(ctx, tx + hw, ly + ITEM_LINE - 0.6, tw - hw);
    ly += ITEM_LINE;
    y = ly + 2;
    font(ctx, 10.5);
    vertical(ctx, "授權事項", COL_A / 2, y0 + 5, y - y0 - 10);
    hline(ctx, 0, y, W, 0.5);
  }
  vline(ctx, COL_A, top, y - top);

  /* ---------- 授權人／代理人 ---------- */
  const partyTop = y;
  const P = d.principal;
  const A = d.agent;
  const rowLabel = (lines: string[], h: number, compact = false) => {
    font(ctx, 10);
    lines.forEach((t, i) => {
      const cy = y + h / 2 + (i - (lines.length - 1) / 2) * 4.4;
      if (compact) {
        ctx.textAlign = "center";
        ctx.fillText(t, PARTY_L / 2, cy);
      } else spread(ctx, t, 3, PARTY_L - 6, cy);
    });
  };
  const rowEnd = (h: number) => {
    y += h;
    hline(ctx, 0, y, W);
  };
  const pair = (lines: string[], h: number, get: (p: PoaParty) => string) => {
    rowLabel(lines, h);
    fitLeft(ctx, get(P), PARTY_L + 2.5, y + h / 2, HALF - 5, 10.5);
    fitLeft(ctx, get(A), PARTY_L + HALF + 2.5, y + h / 2, HALF - 5, 10.5);
    rowEnd(h);
  };

  // 身份
  font(ctx, 10.5);
  spread(ctx, "身份", 6, PARTY_L - 12, y + 3.5);
  spread(ctx, "授權人", PARTY_L + HALF / 2 - 12, 24, y + 3.5);
  spread(ctx, "代理人", PARTY_L + HALF * 1.5 - 12, 24, y + 3.5);
  rowEnd(7);

  // 姓名＋簽名
  {
    const h = 22;
    rowLabel(["自然人姓名", "(法人代表)"], h);
    const cell = async (p: PoaParty, x: number, sig: string | null, at: Date | null) => {
      fitLeft(ctx, p.name.trim(), x + 2.5, y + 4, HALF - 5, 10.5);
      if (sig) {
        const img = await loadImg(sig);
        if (img) drawContain(ctx, img, x + 3, y + 6.5, HALF - 26, h - 11.5);
      }
      font(ctx, 9.5);
      ctx.textAlign = "right";
      ctx.fillText("(簽名)", x + HALF - 24, y + h - 3.2);
      ctx.fillText("(蓋章)", x + HALF - 2, y + h - 3.2);
      if (sig && at) {
        font(ctx, 6.5);
        ctx.fillStyle = GREY;
        ctx.textAlign = "left";
        ctx.fillText(`螢幕手寫簽名 ${poaStamp(at)}`, x + 2.5, y + h - 2.6);
        ctx.fillStyle = "#000";
      }
    };
    await cell(P, PARTY_L, signs.principal, signs.principalAt);
    await cell(A, PARTY_L + HALF, signs.agent, signs.agentAt);
    rowEnd(h);
  }
  const birth = (p: PoaParty) => {
    const r = poaRoc(p.birth);
    return r ? `民國　${r.y}　年　${r.m}　月　${r.d}　日` : "民國　　　　年　　　　月　　　　日";
  };
  pair(["出生年月日"], 7.5, birth);
  pair(["身份證字號"], 7.5, (p) => p.id.trim().toUpperCase());
  pair(["法人全名"], 7.5, (p) => p.corpName.trim());
  pair(["營利事業證號"], 7.5, (p) => p.corpNo.trim());
  pair(["戶籍地址", "營利事業證地址"], 10, (p) => p.regAddr.trim());
  pair(["通訊地址"], 9, (p) => p.mailAddr.trim());
  pair(["連絡電話"], 7.5, (p) => `(O) ${p.telO.trim()}　　(H) ${p.telH.trim()}`);
  vline(ctx, PARTY_L, partyTop, y - partyTop);
  vline(ctx, PARTY_L + HALF, partyTop, y - partyTop);

  // 中華民國 年 月 日
  {
    const r = poaRoc(d.signDate);
    font(ctx, 10.5);
    spreadTokens(ctx, ["中", "華", "民", "國", r ? String(r.y) : "　", "年", r ? String(r.m) : "　", "月", r ? String(r.d) : "　", "日"], 4, W - 8, y + 4);
    y += 8;
  }
  box(ctx, 0, top, W, y - top, 0.5);

  // 頁尾
  font(ctx, 7.2);
  ctx.fillStyle = GREY;
  ctx.textAlign = "left";
  ctx.fillText(`編號 ${d.no}　｜　本授權書以電子文件製作，授權人、代理人於螢幕親自手寫簽名，並另簽有「${POA_CONSENT_TITLE}」。`, 0, y + 4.5);
  ctx.fillText("授權事項以打勾者為限，未打勾者不在授權範圍；需蓋章或檢附印鑑證明者，請列印後另行辦理。", 0, y + 8.4);
  ctx.fillStyle = "#000";
  font(ctx, 7.5);
  ctx.textAlign = "right";
  ctx.fillText(POA_COPYRIGHT, W, INNER_H - 2);
  return canvas;
}

/* ============================ 同意聲明書（兩個人簽） ============================ */

const C_BODY = 10;
const C_LINE = C_BODY * PT * 1.55;
const SIGN_H = 30;

/** 同一段排版跑兩次：第一次只量高度（draw=false），第二次才真的畫。 */
function consentLayout(ctx: Ctx, d: PoaDraft, draw: boolean): { height: number; signTop: number } {
  let y = 12;
  if (draw) {
    font(ctx, 15, true);
    ctx.textAlign = "center";
    ctx.fillText(POA_CONSENT_TITLE, W / 2, y + 3);
  }
  y += 10;
  const para = (text: string, indent: number, bold = false) => {
    font(ctx, C_BODY, bold);
    const lines = wrap(ctx, text, W - indent);
    if (draw) {
      ctx.textAlign = "left";
      lines.forEach((l, i) => ctx.fillText(l, indent, y + C_LINE * (i + 0.5)));
    }
    y += lines.length * C_LINE;
  };
  para(poaConsentIntro(d.no), 0);
  y += 2;
  for (const item of POA_CONSENT_ITEMS) {
    para(item.head, 0, true);
    para(item.body, 7);
    y += 1.4;
  }
  y += 1.5;
  font(ctx, C_BODY, true);
  const checkLines = wrap(ctx, POA_CONSENT_CHECK, W - 6);
  if (draw) {
    checkbox(ctx, 0, y + C_LINE / 2, true, 3.6);
    ctx.textAlign = "left";
    checkLines.forEach((l, i) => ctx.fillText(l, 6, y + C_LINE * (i + 0.5)));
  }
  y += checkLines.length * C_LINE + 3.5;
  const signTop = y;
  y += SIGN_H * 2 + 3; // 兩個簽名框
  y += 8; // 頁尾
  return { height: y, signTop };
}

async function consentCanvas(d: PoaDraft, signs: PoaSigns): Promise<HTMLCanvasElement> {
  const probe = newCanvas(10);
  const { height } = consentLayout(probe.ctx, d, false);
  probe.canvas.width = 0;
  // 至少一張 A4，PDF 才不會第二頁比第一頁短
  const { canvas, ctx } = newCanvas(Math.max(A4_H, height + MARGIN * 2));
  font(ctx, 10, true);
  ctx.textAlign = "left";
  ctx.fillText(POA_STORE, 0, 3);
  font(ctx, 9);
  ctx.textAlign = "right";
  ctx.fillText(`授權書編號 ${d.no}`, W, 3);
  hline(ctx, 0, 7, W, 0.4);
  const { signTop } = consentLayout(ctx, d, true);

  const sigW = 96;
  const one = async (top: number, who: string, p: PoaParty, sig: string | null, at: Date | null) => {
    box(ctx, 0, top, W, SIGN_H, 0.5);
    vline(ctx, sigW, top, SIGN_H);
    font(ctx, 9.5, true);
    ctx.textAlign = "left";
    ctx.fillText(`立聲明書人（${who}）親自簽名`, 2.5, top + 4.2);
    if (sig) {
      const img = await loadImg(sig);
      if (img) drawContain(ctx, img, 3, top + 7.5, sigW - 6, SIGN_H - 9.5);
    }
    const rows: [string, string][] = [
      ["姓名", p.name.trim()],
      ["身分證統一編號", p.id.trim().toUpperCase()],
      ["簽署時間", at ? `中華民國 ${poaStamp(at)}` : ""],
    ];
    rows.forEach(([k, v], i) => {
      const cy = top + (SIGN_H / 3) * (i + 0.5);
      font(ctx, 9.5, true);
      spread(ctx, k, sigW + 2.5, 25, cy);
      fitLeft(ctx, v, sigW + 31, cy, W - sigW - 33, 10.5);
      if (i > 0) hline(ctx, sigW, top + (SIGN_H / 3) * i, W - sigW);
    });
    vline(ctx, sigW + 29.5, top, SIGN_H);
  };
  await one(signTop, "授權人", d.principal, signs.principalConsent, signs.principalConsentAt);
  await one(signTop + SIGN_H + 3, "代理人", d.agent, signs.agentConsent, signs.agentConsentAt);

  font(ctx, 7.2);
  ctx.fillStyle = GREY;
  ctx.textAlign = "left";
  ctx.fillText("本聲明書於簽署授權書前，由授權人、代理人各自在仲介方提供之裝置螢幕上親自手寫簽名；與授權書一併留存、交付。", 0, signTop + SIGN_H * 2 + 7.5);
  ctx.fillStyle = "#000";
  return canvas;
}

/* ============================ 對外 ============================ */

export type PoaDoc = "poa" | "consent";
export const POA_DOC_LABEL: Record<PoaDoc, string> = { poa: "授權書", consent: "同意聲明書" };

export async function renderPoaDoc(kind: PoaDoc, d: PoaDraft, signs: PoaSigns): Promise<HTMLCanvasElement> {
  // 字型還沒載完就畫，量出來的寬度會是備用字型的
  try {
    await document.fonts?.ready;
  } catch {
    /* 沒有就算了 */
  }
  return kind === "consent" ? consentCanvas(d, signs) : poaCanvas(d, signs);
}

export const toBlob = (canvas: HTMLCanvasElement, type: "image/png" | "image/jpeg") =>
  new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("no blob"))), type, 0.92));
