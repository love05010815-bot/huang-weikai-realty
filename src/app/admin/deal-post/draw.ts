/**
 * 成交海報的下筆（1080×1080 canvas）。只在瀏覽器跑；排版用的計算與要印的字都在 `@/lib/deal-post`。
 *
 * 三種版型都只印：標語（賀成交…）、社區名／行政區、成交年月，外加可選的署名。
 * 🔴 這裡的色碼是「海報成品」的顏色，不是後台介面，所以不走 var(--adm-*)。
 * 🔴 他退過「單調古板」的設計（實績數字那次）：每一版都要有圖案或質感，別改回白底黑字。
 */
import { POSTER_SIZE, coverSource, fitFont, type PosterStyle, type PosterText, type Rect } from "@/lib/deal-post";

export type PosterPhoto = { source: CanvasImageSource; width: number; height: number };

export type DrawOptions = {
  style: PosterStyle;
  text: PosterText;
  photo: PosterPhoto | null;
  /** 1＝剛好鋪滿，最大 3。 */
  zoom: number;
  /** 取景位置 0–1。 */
  fx: number;
  fy: number;
};

/** 每個版型的照片框長寬比（寬÷高），取景說明要用。 */
export const PHOTO_BOX: Record<PosterStyle, Rect> = {
  festive: { x: 110, y: 300, w: 860, h: 520 },
  luxe: { x: 0, y: 0, w: POSTER_SIZE, h: POSTER_SIZE },
  pop: { x: -330, y: -350, w: 660, h: 580 }, // 以拍立得中心為原點
};

const SANS = '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", "Heiti TC", sans-serif';
const SERIF = '"Noto Serif TC", "Songti TC", "PMingLiU", "MingLiU", serif';
const S = POSTER_SIZE;

type Ctx = CanvasRenderingContext2D;

/** 固定種子的亂數：彩帶每次畫的位置都一樣，預覽與下載才會是同一張。 */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roundRect(ctx: Ctx, r: Rect, radius: number) {
  const rad = Math.min(radius, r.w / 2, r.h / 2);
  ctx.beginPath();
  ctx.moveTo(r.x + rad, r.y);
  ctx.arcTo(r.x + r.w, r.y, r.x + r.w, r.y + r.h, rad);
  ctx.arcTo(r.x + r.w, r.y + r.h, r.x, r.y + r.h, rad);
  ctx.arcTo(r.x, r.y + r.h, r.x, r.y, rad);
  ctx.arcTo(r.x, r.y, r.x + r.w, r.y, rad);
  ctx.closePath();
}

function font(weight: number, size: number, family: string) {
  return `${weight} ${size}px ${family}`;
}

/** 字太長就縮：回傳實際用的字級，ctx.font 也已經設好。 */
function fitText(ctx: Ctx, text: string, maxWidth: number, max: number, min: number, weight: number, family: string): number {
  const size = fitFont(
    (sz) => {
      ctx.font = font(weight, sz, family);
      return ctx.measureText(text).width;
    },
    maxWidth,
    max,
    min,
  );
  ctx.font = font(weight, size, family);
  return size;
}

function spacing(ctx: Ctx, px: number) {
  // Chrome／Safari 新版才有；沒有就維持原字距，版面不會壞。
  (ctx as unknown as { letterSpacing?: string }).letterSpacing = `${px}px`;
}

function goldGradient(ctx: Ctx, y0: number, y1: number) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, "#fff6c2");
  g.addColorStop(0.45, "#f6cf5a");
  g.addColorStop(1, "#c98f24");
  return g;
}

function drawPhoto(ctx: Ctx, o: DrawOptions, box: Rect, radius: number) {
  ctx.save();
  roundRect(ctx, box, radius);
  ctx.clip();
  if (o.photo) {
    const src = coverSource(o.photo.width, o.photo.height, box.w, box.h, o.zoom, o.fx, o.fy);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(o.photo.source, src.x, src.y, src.w, src.h, box.x, box.y, box.w, box.h);
  } else {
    const g = ctx.createLinearGradient(box.x, box.y, box.x + box.w, box.y + box.h);
    g.addColorStop(0, "#d9d4cc");
    g.addColorStop(1, "#b9b2a8");
    ctx.fillStyle = g;
    ctx.fillRect(box.x, box.y, box.w, box.h);
    ctx.fillStyle = "rgba(60, 50, 40, 0.75)";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    spacing(ctx, 4);
    ctx.font = font(700, 44, SANS);
    ctx.fillText("合照放這裡", box.x + box.w / 2, box.y + box.h / 2);
    spacing(ctx, 0);
  }
  ctx.restore();
}

function star(ctx: Ctx, cx: number, cy: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const rad = i % 2 === 0 ? r : r * 0.32;
    const a = (Math.PI / 4) * i - Math.PI / 2;
    ctx.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
  }
  ctx.closePath();
  ctx.fill();
}

function dateLine(t: PosterText) {
  const when = t.date ? `${t.date} 成交` : "";
  return [t.placeSub, when].filter(Boolean).join("　｜　");
}

/* ───────── ① 喜氣紅金 ───────── */

function drawFestive(ctx: Ctx, o: DrawOptions) {
  const t = o.text;
  const bg = ctx.createRadialGradient(S / 2, 380, 80, S / 2, 520, 860);
  bg.addColorStop(0, "#e0263c");
  bg.addColorStop(0.55, "#b3122a");
  bg.addColorStop(1, "#6d0717");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, S, S);

  // 放射光芒
  ctx.save();
  ctx.translate(S / 2, 150);
  ctx.fillStyle = "rgba(255, 214, 120, 0.07)";
  for (let i = 0; i < 24; i += 1) {
    ctx.rotate((Math.PI * 2) / 24);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-60, 1500);
    ctx.lineTo(60, 1500);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // 彩帶紙片
  const rand = rng(20261221);
  const colors = ["#ffd866", "#fff3c4", "#f6b93b", "#ff8fa3", "#ffffff"];
  for (let i = 0; i < 90; i += 1) {
    const x = rand() * S;
    const y = rand() * S;
    // 照片與字的區域少放一點，四周多一點
    if (x > 150 && x < 930 && y > 320 && y < 800) continue;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rand() * Math.PI);
    ctx.globalAlpha = 0.55 + rand() * 0.4;
    ctx.fillStyle = colors[Math.floor(rand() * colors.length)];
    const w = 10 + rand() * 18;
    if (rand() > 0.5) ctx.fillRect(-w / 2, -4, w, 8);
    else {
      ctx.beginPath();
      ctx.arc(0, 0, w / 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;

  // 標語
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  spacing(ctx, 18);
  const hSize = fitText(ctx, t.headline, 860, 190, 110, 900, SANS);
  const hy = 228;
  ctx.save();
  ctx.shadowColor = "rgba(60, 0, 10, 0.65)";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 10;
  ctx.lineJoin = "round";
  ctx.lineWidth = 16;
  ctx.strokeStyle = "#5a0613";
  ctx.strokeText(t.headline, S / 2 + 9, hy);
  ctx.restore();
  ctx.fillStyle = goldGradient(ctx, hy - hSize, hy + 10);
  ctx.fillText(t.headline, S / 2 + 9, hy);
  spacing(ctx, 0);

  ctx.fillStyle = "#ffe48a";
  star(ctx, 96, 120, 34);
  star(ctx, 150, 214, 16);
  star(ctx, S - 96, 120, 34);
  star(ctx, S - 150, 214, 16);

  // 照片：白邊＋金線
  const box = PHOTO_BOX.festive;
  ctx.save();
  ctx.shadowColor = "rgba(40, 0, 8, 0.55)";
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 18;
  ctx.fillStyle = "#fffaf0";
  roundRect(ctx, { x: box.x - 14, y: box.y - 14, w: box.w + 28, h: box.h + 28 }, 34);
  ctx.fill();
  ctx.restore();
  drawPhoto(ctx, o, box, 22);
  ctx.strokeStyle = "#f0c14b";
  ctx.lineWidth = 4;
  roundRect(ctx, { x: box.x - 22, y: box.y - 22, w: box.w + 44, h: box.h + 44 }, 40);
  ctx.stroke();

  // 緞帶：壓在照片下緣
  const ry = box.y + box.h - 46;
  const rh = 112;
  const rw = 800;
  const rx = (S - rw) / 2;
  ctx.fillStyle = "#a8741a";
  for (const dir of [-1, 1]) {
    const ex = dir < 0 ? rx : rx + rw;
    ctx.beginPath();
    ctx.moveTo(ex, ry + 22);
    ctx.lineTo(ex + dir * 70, ry + 22);
    ctx.lineTo(ex + dir * 40, ry + 22 + rh / 2);
    ctx.lineTo(ex + dir * 70, ry + 22 + rh);
    ctx.lineTo(ex, ry + 22 + rh);
    ctx.closePath();
    ctx.fill();
  }
  ctx.save();
  ctx.shadowColor = "rgba(40, 0, 8, 0.45)";
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = goldGradient(ctx, ry, ry + rh);
  roundRect(ctx, { x: rx, y: ry, w: rw, h: rh }, 10);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = "rgba(122, 10, 28, 0.35)";
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 8]);
  roundRect(ctx, { x: rx + 12, y: ry + 10, w: rw - 24, h: rh - 20 }, 6);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = "#6d0717";
  ctx.textBaseline = "middle";
  spacing(ctx, 6);
  fitText(ctx, t.place, rw - 90, 68, 34, 900, SANS);
  ctx.fillText(t.place, S / 2 + 3, ry + rh / 2 + 3);

  // 區域｜年月
  const line = dateLine(t);
  ctx.fillStyle = "#fff3d6";
  spacing(ctx, 4);
  fitText(ctx, line, 900, 46, 30, 700, SANS);
  ctx.fillText(line, S / 2 + 2, t.signature ? 950 : 968);
  spacing(ctx, 0);

  if (t.signature) {
    ctx.fillStyle = "rgba(255, 228, 138, 0.92)";
    spacing(ctx, 3);
    ctx.font = font(500, 30, SANS);
    ctx.fillText(t.signature, S / 2, 1018);
    spacing(ctx, 0);
  }
}

/* ───────── ② 質感墨綠金 ───────── */

function drawLuxe(ctx: Ctx, o: DrawOptions) {
  const t = o.text;
  drawPhoto(ctx, o, PHOTO_BOX.luxe, 0);

  const top = ctx.createLinearGradient(0, 0, 0, 300);
  top.addColorStop(0, "rgba(6, 26, 22, 0.7)");
  top.addColorStop(1, "rgba(6, 26, 22, 0)");
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, S, 300);

  const bottom = ctx.createLinearGradient(0, 500, 0, S);
  bottom.addColorStop(0, "rgba(6, 30, 25, 0)");
  bottom.addColorStop(0.45, "rgba(6, 30, 25, 0.82)");
  bottom.addColorStop(1, "rgba(4, 20, 17, 0.97)");
  ctx.fillStyle = bottom;
  ctx.fillRect(0, 500, S, S - 500);

  // 金色細框＋四角
  const gold = "#e6c27a";
  ctx.strokeStyle = "rgba(230, 194, 122, 0.85)";
  ctx.lineWidth = 2;
  ctx.strokeRect(38, 38, S - 76, S - 76);
  ctx.lineWidth = 6;
  ctx.strokeStyle = gold;
  const c = 64;
  for (const [x, y, dx, dy] of [[38, 38, 1, 1], [S - 38, 38, -1, 1], [38, S - 38, 1, -1], [S - 38, S - 38, -1, -1]] as const) {
    ctx.beginPath();
    ctx.moveTo(x + dx * c, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + dy * c);
    ctx.stroke();
  }

  // 左上角英文小標
  ctx.fillStyle = gold;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  spacing(ctx, 14);
  ctx.font = font(600, 30, SERIF);
  ctx.fillText("SOLD", 86, 100);
  const soldW = ctx.measureText("SOLD").width;
  spacing(ctx, 0);
  ctx.fillRect(86 + soldW + 10, 99, 120, 2);
  if (t.dateShort) {
    ctx.textAlign = "right";
    spacing(ctx, 4);
    ctx.font = font(600, 30, SERIF);
    ctx.fillText(t.dateShort, S - 86, 100);
    spacing(ctx, 0);
  }

  // 標語
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  spacing(ctx, 16);
  const hSize = fitText(ctx, t.headline, 880, 150, 90, 900, SERIF);
  const hy = t.signature ? 812 : 836;
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
  ctx.shadowBlur = 22;
  ctx.fillStyle = goldGradient(ctx, hy - hSize, hy);
  ctx.fillText(t.headline, 86, hy);
  ctx.restore();
  spacing(ctx, 0);

  // 金線＋菱形
  const ly = hy + 34;
  ctx.fillStyle = gold;
  ctx.fillRect(90, ly, 300, 2);
  ctx.save();
  ctx.translate(406, ly + 1);
  ctx.rotate(Math.PI / 4);
  ctx.fillRect(-7, -7, 14, 14);
  ctx.restore();

  ctx.fillStyle = "#ffffff";
  spacing(ctx, 6);
  fitText(ctx, t.place, 900, 66, 36, 700, SERIF);
  ctx.fillText(t.place, 88, ly + 88);

  const line = dateLine(t);
  ctx.fillStyle = "rgba(240, 220, 170, 0.95)";
  spacing(ctx, 3);
  fitText(ctx, line, 900, 36, 26, 500, SANS);
  ctx.fillText(line, 90, ly + 144);
  spacing(ctx, 0);

  if (t.signature) {
    ctx.fillStyle = "rgba(255, 255, 255, 0.78)";
    spacing(ctx, 3);
    ctx.font = font(500, 26, SANS);
    ctx.fillText(t.signature, 90, ly + 190);
    spacing(ctx, 0);
  }
}

/* ───────── ③ 活潑拍立得 ───────── */

function drawPop(ctx: Ctx, o: DrawOptions) {
  const t = o.text;
  ctx.fillStyle = "#fff1d6";
  ctx.fillRect(0, 0, S, S);

  // 幾何色塊
  ctx.fillStyle = "#2bb3a3";
  ctx.beginPath();
  ctx.arc(S - 40, 70, 300, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ff6b5b";
  ctx.beginPath();
  ctx.arc(30, S - 10, 280, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffc93c";
  ctx.beginPath();
  ctx.arc(S - 120, S - 210, 120, 0, Math.PI * 2);
  ctx.fill();

  // 點點
  ctx.fillStyle = "rgba(31, 42, 68, 0.22)";
  for (let r = 0; r < 6; r += 1) {
    for (let c2 = 0; c2 < 6; c2 += 1) {
      ctx.beginPath();
      ctx.arc(52 + c2 * 30, 430 + r * 30, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // 波浪線
  ctx.strokeStyle = "#1f2a44";
  ctx.lineWidth = 8;
  ctx.lineCap = "round";
  for (const [sx, sy] of [[650, 52], [650, 86]] as const) {
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    for (let i = 0; i < 5; i += 1) {
      ctx.quadraticCurveTo(sx + 16 + i * 32, sy + (i % 2 === 0 ? -18 : 18), sx + 32 + i * 32, sy);
    }
    ctx.stroke();
  }
  // 小十字
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 9;
  for (const [px, py] of [[965, 250], [905, 330], [150, 975]] as const) {
    ctx.beginPath();
    ctx.moveTo(px - 16, py);
    ctx.lineTo(px + 16, py);
    ctx.moveTo(px, py - 16);
    ctx.lineTo(px, py + 16);
    ctx.stroke();
  }

  // 拍立得
  const cw = 720;
  const ch = 770;
  ctx.save();
  ctx.translate(S / 2 + 30, 545);
  ctx.rotate((-3.5 * Math.PI) / 180);
  ctx.save();
  ctx.shadowColor = "rgba(31, 42, 68, 0.35)";
  ctx.shadowBlur = 44;
  ctx.shadowOffsetY = 22;
  ctx.fillStyle = "#ffffff";
  roundRect(ctx, { x: -cw / 2, y: -ch / 2, w: cw, h: ch }, 14);
  ctx.fill();
  ctx.restore();
  drawPhoto(ctx, o, PHOTO_BOX.pop, 6);

  // 拍立得下緣的字：社區名
  ctx.fillStyle = "#1f2a44";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  spacing(ctx, 5);
  fitText(ctx, t.place, cw - 90, 62, 32, 900, SANS);
  ctx.fillText(t.place, 2, 278);
  const line = dateLine(t);
  ctx.fillStyle = "#e2543f";
  spacing(ctx, 3);
  fitText(ctx, line, cw - 90, 32, 22, 700, SANS);
  ctx.fillText(line, 1, 340);
  spacing(ctx, 0);

  // 紙膠帶
  ctx.save();
  ctx.translate(0, -ch / 2 + 4);
  ctx.rotate((4 * Math.PI) / 180);
  ctx.fillStyle = "rgba(255, 201, 60, 0.88)";
  ctx.fillRect(-110, -26, 220, 52);
  ctx.restore();
  ctx.restore();

  // 爆炸貼紙：標語
  ctx.save();
  ctx.translate(214, 196);
  ctx.rotate((-10 * Math.PI) / 180);
  ctx.save();
  ctx.shadowColor = "rgba(31, 42, 68, 0.3)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = "#e8392b";
  ctx.beginPath();
  const spikes = 18;
  for (let i = 0; i < spikes * 2; i += 1) {
    const rad = i % 2 === 0 ? 188 : 160;
    const a = (Math.PI / spikes) * i;
    ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
  ctx.lineWidth = 4;
  ctx.setLineDash([12, 10]);
  ctx.beginPath();
  ctx.arc(0, 0, 138, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  spacing(ctx, 4);
  fitText(ctx, t.headline, 236, 92, 44, 900, SANS);
  ctx.fillText(t.headline, 2, 4);
  spacing(ctx, 0);
  ctx.restore();

  if (t.signature) {
    ctx.fillStyle = "#1f2a44";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    spacing(ctx, 3);
    ctx.font = font(700, 28, SANS);
    ctx.fillText(t.signature, S - 60, 1026);
    spacing(ctx, 0);
  }
}

/** 把海報畫到 canvas 上（canvas 會被設成 1080×1080）。 */
export function drawPoster(canvas: HTMLCanvasElement, o: DrawOptions) {
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("瀏覽器不給畫布");
  ctx.clearRect(0, 0, S, S);
  ctx.save();
  if (o.style === "luxe") drawLuxe(ctx, o);
  else if (o.style === "pop") drawPop(ctx, o);
  else drawFestive(ctx, o);
  ctx.restore();
}
