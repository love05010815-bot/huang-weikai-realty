/**
 * 租件圖片排版 —— 把紙本預覽「畫成圖片」（手機用；電腦走列印／存 PDF）。
 *
 * 2026-12-28 他指定：「若用手機板開啟網址使用，改另存成圖片，但若用電腦用要可以轉 PDF」。
 * 手機存 PDF 要過列印預覽那一關（iPhone 還要兩指撥開），LINE 內建瀏覽器更是按了沒反應；圖片長按就能存。
 *
 * 做法：不截 DOM（Safari 的 foreignObject 截圖帶不到 blob 照片），照同一套尺寸自己在 canvas 上畫。
 * ⚠️ 這裡的 mm 數字跟 rentalSheet.module.css 的紙本預覽是**同一套**（標題 9、說明 7、照片 76／57、
 *    表格列 7.5、備註 24、簽名 30、日期 14）。改 CSS 的尺寸，這裡要跟著改，不然圖片跟 PDF 長得不一樣。
 * 一頁一張圖，A4 比例（210×297mm、四邊留 12mm），每 mm 8 像素（約 200dpi）→ 1680×2376。
 */
import type { RentalDraft, SheetCell } from "@/lib/rental-sheet";

const S = 8; // 像素／mm
const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 12;
const W = 186; // 紙寬
const MAX_H = PAGE_H - MARGIN * 2; // 273
const THIN = 0.25;
const FONT = '"Microsoft JhengHei", "微軟正黑體", "PingFang TC", "Noto Sans TC", sans-serif';
const PT = 25.4 / 72; // 1pt 幾 mm
const BODY = 11 * PT;

type Ctx = CanvasRenderingContext2D;

function newPage(): { canvas: HTMLCanvasElement; ctx: Ctx } {
  const canvas = document.createElement("canvas");
  canvas.width = PAGE_W * S;
  canvas.height = PAGE_H * S;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(S, 0, 0, S, MARGIN * S, MARGIN * S); // 之後的座標都是「紙左上角起算的 mm」
  ctx.fillStyle = "#000";
  ctx.textBaseline = "middle";
  return { canvas, ctx };
}

const font = (ctx: Ctx, mm: number, bold = false) => {
  ctx.font = `${bold ? "700 " : ""}${mm}px ${FONT}`;
};
const hline = (ctx: Ctx, x: number, y: number, w: number, t = THIN) => ctx.fillRect(x, y - t / 2, w, t);
const vline = (ctx: Ctx, x: number, y: number, h: number, t = THIN) => ctx.fillRect(x - t / 2, y, t, h);

function frame(ctx: Ctx, h: number) {
  const t = 0.5;
  ctx.fillRect(0, 0, W, t);
  ctx.fillRect(0, h - t, W, t);
  ctx.fillRect(0, 0, t, h);
  ctx.fillRect(W - t, 0, t, h);
}

function title(ctx: Ctx, text: string) {
  font(ctx, 13 * PT);
  ctx.textAlign = "center";
  ctx.fillText(text, W / 2, 4.5);
  hline(ctx, 0, 9, W);
}

/** 一行放不下就縮字，縮到 7pt 還放不下就截掉加「…」。 */
function fitLine(ctx: Ctx, text: string, cx: number, cy: number, maxW: number) {
  let size = BODY;
  font(ctx, size);
  while (ctx.measureText(text).width > maxW && size > 7 * PT) {
    size -= 0.2;
    font(ctx, size);
  }
  let t = text;
  if (ctx.measureText(t).width > maxW) {
    const chars = Array.from(t);
    while (chars.length > 1 && ctx.measureText(chars.join("") + "…").width > maxW) chars.pop();
    t = chars.join("") + "…";
  }
  ctx.textAlign = "center";
  ctx.fillText(t, cx, cy);
}

/** 依寬度折行（中文逐字折；保留使用者自己的換行）。 */
function wrap(ctx: Ctx, text: string, maxW: number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    let line = "";
    for (const ch of Array.from(para)) {
      if (line && ctx.measureText(line + ch).width > maxW) {
        out.push(line);
        line = ch;
      } else line += ch;
    }
    out.push(line);
  }
  return out;
}

async function loadImg(url: string): Promise<HTMLImageElement | null> {
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } catch {
    return null;
  }
}

function drawPhoto(ctx: Ctx, img: HTMLImageElement, x: number, y: number, w: number, h: number, fit: "cover" | "contain") {
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  if (!iw || !ih) return;
  if (fit === "cover") {
    const r = Math.max(w / iw, h / ih);
    const sw = w / r;
    const sh = h / r;
    ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, w, h);
  } else {
    const r = Math.min(w / iw, h / ih);
    const dw = iw * r;
    const dh = ih * r;
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  }
}

async function photoPage(
  draft: RentalDraft,
  photos: (string | null)[],
  pg: { start: number; count: number },
): Promise<HTMLCanvasElement> {
  const { canvas, ctx } = newPage();
  const phH = pg.count > 6 ? 57 : 76;
  const rows = Math.ceil(pg.count / 2);
  const rowH = 7 + phH;
  const total = 9 + rows * rowH;
  const cw = W / 2;
  title(ctx, "房屋內部傢俱項目");
  for (let k = 0; k < pg.count; k++) {
    const i = pg.start + k;
    const x = (k % 2) * cw;
    const y = 9 + Math.floor(k / 2) * rowH;
    const cap = (draft.captions[i] ?? "").trim();
    if (cap) fitLine(ctx, cap, x + cw / 2, y + 3.5, cw - 4);
    hline(ctx, x, y + 7, cw);
    const url = photos[i];
    if (url) {
      const img = await loadImg(url);
      if (img) drawPhoto(ctx, img, x + 1.5, y + 7 + 1.5, cw - 3, phH - 3, draft.fit);
    }
  }
  for (let r = 1; r < rows; r++) hline(ctx, 0, 9 + r * rowH, W);
  vline(ctx, cw, 9, total - 9);
  frame(ctx, total);
  return canvas;
}

function listPage(draft: RentalDraft, table: { cols: number; rows: SheetCell[][] }): HTMLCanvasElement {
  const { canvas, ctx } = newPage();
  const lineH = BODY * 1.3;
  const colW = table.cols > 0 ? W / table.cols : W;
  const nameW = colW * 0.66;
  const qtyW = colW - nameW;

  // 先量：每一列要多高（字太長會折行）、備註幾行
  font(ctx, BODY);
  const measured = table.rows.map((row) => {
    const cells = row.map((cell) => {
      if (cell.kind === "head") {
        font(ctx, BODY, true);
        const l = wrap(ctx, cell.name, colW - 2);
        font(ctx, BODY);
        return { name: l, qty: [] as string[] };
      }
      if (cell.kind === "item") return { name: wrap(ctx, cell.name, nameW - 2), qty: wrap(ctx, cell.qty, qtyW - 2) };
      return { name: [] as string[], qty: [] as string[] };
    });
    const lines = Math.max(1, ...cells.map((c) => Math.max(c.name.length, c.qty.length)));
    return { cells, h: Math.max(7.5, lines * lineH + 1.5) };
  });
  const noteLineH = BODY * 1.5;
  const noteLines = draft.note.trim() ? wrap(ctx, draft.note.replace(/\s+$/, ""), W - 6) : [];
  const noteH = Math.max(24, 2 + lineH + 1 + Math.max(3, noteLines.length) * noteLineH + 2);
  const tableH = measured.reduce((n, r) => n + r.h, 0);
  const total = 9 + tableH + noteH + 30 + 14;

  // 品項多到超過一張 A4 → 整張等比縮小塞進去（列印是會跳頁，圖片只有一張）
  if (total > MAX_H) {
    const k = MAX_H / total;
    ctx.transform(k, 0, 0, k, (W * (1 - k)) / 2, 0);
  }

  title(ctx, "項目列表");
  const multi = (lines: string[], cx: number, top: number, h: number) => {
    ctx.textAlign = "center";
    const y0 = top + h / 2 - ((lines.length - 1) * lineH) / 2;
    lines.forEach((l, i) => ctx.fillText(l, cx, y0 + i * lineH));
  };
  let y = 9;
  measured.forEach((row, r) => {
    row.cells.forEach((c, ci) => {
      const cell = table.rows[r][ci];
      const x = ci * colW;
      const last = ci === table.cols - 1;
      if (cell.kind === "head") {
        font(ctx, BODY, true);
        multi(c.name, x + colW / 2, y, row.h);
        font(ctx, BODY);
      } else if (cell.kind === "item") {
        multi(c.name, x + nameW / 2, y, row.h);
        multi(c.qty, x + nameW + qtyW / 2, y, row.h);
        vline(ctx, x + nameW, y, row.h);
      }
      if (!last) vline(ctx, x + colW, y, row.h);
    });
    y += row.h;
    hline(ctx, 0, y, W);
  });

  // 備註
  ctx.textAlign = "left";
  font(ctx, BODY);
  ctx.fillText("備　　註：", 3, y + 2 + lineH / 2);
  noteLines.forEach((l, i) => ctx.fillText(l, 3, y + 2 + lineH + 1 + noteLineH * (i + 0.5)));
  y += noteH;
  hline(ctx, 0, y, W);

  // 甲方／乙方
  ctx.fillText("甲　　方：", 3, y + 2 + lineH / 2);
  ctx.fillText("乙　　方：", W / 2 + 3, y + 2 + lineH / 2);
  vline(ctx, W / 2, y, 30);
  y += 30;
  hline(ctx, 0, y, W);

  // 簽約日期
  ctx.fillText("簽約日期：", 3, y + 7);
  vline(ctx, W * 0.3, y, 14);
  y += 14;
  frame(ctx, y);
  return canvas;
}

const toBlob = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("no blob"))), "image/jpeg", 0.92));

/** 回傳一頁一張的 JPEG（照片頁在前、項目列表最後）。 */
export async function renderSheetImages(input: {
  draft: RentalDraft;
  photos: (string | null)[];
  pages: { start: number; count: number }[];
  table: { cols: number; rows: SheetCell[][] };
}): Promise<Blob[]> {
  // 字型還沒載完就畫，量出來的寬度會是備用字型的
  try {
    await document.fonts?.ready;
  } catch {
    /* 沒有就算了 */
  }
  const out: Blob[] = [];
  for (const pg of input.pages) {
    const c = await photoPage(input.draft, input.photos, pg);
    out.push(await toBlob(c));
    c.width = 0; // iPhone 的 canvas 記憶體有上限，畫完就放掉
  }
  const c = listPage(input.draft, input.table);
  out.push(await toBlob(c));
  c.width = 0;
  return out;
}
