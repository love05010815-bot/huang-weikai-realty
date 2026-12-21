/**
 * 照片美化（後台 /admin/photo-fix）的規則。純函式、不碰 DOM，客戶端與 check 腳本共用。
 *
 * 兩件事：
 *  ① **調亮**：從照片的亮度分佈算出「黑點／白點／gamma／白平衡」，做成一張 256 格對照表（LUT），
 *     瀏覽器 canvas 逐像素套。照片不上傳。
 *  ② **去雜物**：做不到（那要 AI 重畫，他選了免費路線）→ 產一段固定指令讓他貼進自己的 ChatGPT。
 *
 * 改完跑 `npm run check:photo-fix`。
 */

/** 亮度分佈：256 格直方圖 ×（亮度、R、G、B），由畫面縮小後的像素統計而來。 */
export type Histo = { luma: number[]; r: number[]; g: number[]; b: number[]; total: number };

export type FixParams = {
  /** 輸入黑點／白點（0–255）。 */
  black: number;
  white: number;
  /** <1 變亮。 */
  gamma: number;
  /** 三個色版各自的倍率（白平衡），1＝不動。 */
  gain: [number, number, number];
};

/** 調完之後，畫面中間亮度落在哪裡（0–1）。室內照片 0.62 左右看起來明亮但牆面不死白。 */
export const TARGET_MEDIAN = 0.62;
/** gamma 的下限：再低暗部雜訊會浮出來、畫面發灰。 */
export const MIN_GAMMA = 0.5;
/** 本來就夠亮的照片不要再壓暗。 */
export const MAX_GAMMA = 1;
/** 白平衡每個色版最多動 8%：木地板、暖色燈本來就偏黃，修過頭牆會變藍。 */
export const MAX_WB_SHIFT = 0.08;
/** 輸出長邊上限（px）。591 與官網都用不到更大的，手機原圖 4032 會被縮到這個數字。 */
export const MAX_EDGE = 2400;

export function emptyHisto(): Histo {
  const z = () => new Array<number>(256).fill(0);
  return { luma: z(), r: z(), g: z(), b: z(), total: 0 };
}

/** 把一塊 RGBA 像素加進直方圖。step＝每幾個像素取一個。 */
export function addPixels(h: Histo, data: ArrayLike<number>, step = 1): Histo {
  for (let i = 0; i + 3 < data.length; i += 4 * step) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    h.r[r] += 1; h.g[g] += 1; h.b[b] += 1;
    h.luma[Math.round(0.299 * r + 0.587 * g + 0.114 * b)] += 1;
    h.total += 1;
  }
  return h;
}

/** 直方圖的第 p 百分位（0–1）落在哪一格。 */
export function percentile(bins: number[], total: number, p: number): number {
  if (total <= 0) return 0;
  const need = total * p;
  let acc = 0;
  for (let i = 0; i < 256; i += 1) {
    acc += bins[i];
    if (acc >= need) return i;
  }
  return 255;
}

function mean(bins: number[], total: number): number {
  if (total <= 0) return 0;
  let s = 0;
  for (let i = 0; i < 256; i += 1) s += bins[i] * i;
  return s / total;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * 從亮度分佈算出這張照片該怎麼調。
 * strength：0＝完全不動，1＝標準，1.5＝更亮（滑桿用）。
 */
export function autoParams(h: Histo, strength = 1): FixParams {
  const s = clamp(strength, 0, 1.5);
  if (h.total <= 0 || s === 0) return { black: 0, white: 255, gamma: 1, gain: [1, 1, 1] };

  // 黑點／白點：切掉最暗 0.5%、最亮 0.5%。窗外過曝那一塊通常就佔滿最亮的 0.5%，
  // 所以白點幾乎都是 255 —— 對，窗戶本來就救不回來，不要為了它把室內壓暗。
  const lo = percentile(h.luma, h.total, 0.005);
  const hi = percentile(h.luma, h.total, 0.995);
  // 黑點最多拉到 40：黑色窗框不是全黑的照片不要硬把灰階吃掉。
  const black0 = Math.min(lo, 40);
  const white0 = Math.max(hi, 180);

  // gamma：讓中位數落到 TARGET_MEDIAN。
  const med = percentile(h.luma, h.total, 0.5);
  const x = clamp((med - black0) / Math.max(1, white0 - black0), 0.02, 0.98);
  const gamma0 = clamp(Math.log(TARGET_MEDIAN) / Math.log(x), MIN_GAMMA, MAX_GAMMA);

  // 白平衡（灰世界、只走一小步）：三個色版的平均往它們的總平均靠。
  const mr = mean(h.r, h.total), mg = mean(h.g, h.total), mb = mean(h.b, h.total);
  const m = (mr + mg + mb) / 3;
  const wb = (c: number) => (c <= 0 ? 1 : clamp(1 + (m / c - 1) * 0.5, 1 - MAX_WB_SHIFT, 1 + MAX_WB_SHIFT));

  const mix = (to: number, from: number) => from + (to - from) * Math.min(s, 1);
  // 超過 1 的部分只加在 gamma 上（更亮），黑白點與白平衡不再外推。
  const extra = s > 1 ? 1 - (s - 1) * 0.3 : 1;
  return {
    black: Math.round(mix(black0, 0)),
    white: Math.round(mix(white0, 255)),
    gamma: clamp(mix(gamma0, 1) * extra, MIN_GAMMA * 0.85, MAX_GAMMA),
    gain: [mix(wb(mr), 1), mix(wb(mg), 1), mix(wb(mb), 1)],
  };
}

/** 三個色版各一張 256 格對照表。 */
export function buildLuts(p: FixParams): [Uint8ClampedArray, Uint8ClampedArray, Uint8ClampedArray] {
  const span = Math.max(1, p.white - p.black);
  const make = (gain: number) => {
    const lut = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i += 1) {
      const x = clamp((i - p.black) / span, 0, 1);
      lut[i] = Math.round(clamp(Math.pow(x, p.gamma) * gain, 0, 1) * 255);
    }
    return lut;
  };
  return [make(p.gain[0]), make(p.gain[1]), make(p.gain[2])];
}

/** 原地套用對照表。 */
export function applyLuts(data: Uint8ClampedArray, luts: [Uint8ClampedArray, Uint8ClampedArray, Uint8ClampedArray]): void {
  const [lr, lg, lb] = luts;
  for (let i = 0; i + 3 < data.length; i += 4) {
    data[i] = lr[data[i]];
    data[i + 1] = lg[data[i + 1]];
    data[i + 2] = lb[data[i + 2]];
  }
}

/** 長邊超過上限就等比縮小。 */
export function fitSize(w: number, h: number, maxEdge = MAX_EDGE): { w: number; h: number } {
  const long = Math.max(w, h);
  if (long <= maxEdge || long <= 0) return { w, h };
  const k = maxEdge / long;
  return { w: Math.round(w * k), h: Math.round(h * k) };
}

/** 存檔檔名：原檔名加「_美化」，一律 .jpg。 */
export function outputName(name: string): string {
  const base = name.replace(/\.[^./\\]+$/, "").trim() || "照片";
  return `${base}_美化.jpg`;
}

/* ───────────── 去雜物：給 ChatGPT 的指令 ───────────── */

export type PromptOptions = {
  /** 照片偏暗，一併調亮。 */
  brighten: boolean;
  /** true＝可移動的家具（沙發、床、桌椅）也清掉變空屋；false＝家具留著只清雜物。 */
  removeFurniture: boolean;
};

export const DEFAULT_PROMPT_OPTIONS: PromptOptions = { brighten: true, removeFurniture: true };

/**
 * 指令的重點是「不准改房子本身」：房仲廣告的照片可以清掉屋主的東西，
 * 但格局、窗外、地板、牆面狀況被改掉就是廣告不實。所以禁止事項寫得比要做的事還多。
 */
export function buildPrompt(o: PromptOptions): string {
  const remove = o.removeFurniture
    ? "把所有「可以搬走的東西」移除：紙箱、鞋子、衣物、包裝袋、個人物品、垃圾桶、晾曬衣物，以及可移動的家具（沙發、椅凳、床、桌椅、櫃子上的擺設）。"
    : "把雜物移除：紙箱、鞋子、衣物、包裝袋、個人物品、垃圾桶、晾曬衣物、桌面與地上散落的東西。沙發、床、桌椅等家具保留在原位，只清掉上面與周圍的雜物。";
  const lines = [
    "請編輯我上傳的這張房屋照片，用於房屋銷售廣告。",
    "",
    "【要做的事】",
    `1. ${remove}`,
    "2. 東西移走後露出來的地板、牆面、踢腳板，照周圍的材質、紋路與光影自然補上。",
  ];
  if (o.brighten) {
    lines.push("3. 把整體調亮：像白天光線充足時拍的，牆面乾淨明亮、白平衡自然不偏色；窗外不要一片死白。");
  }
  lines.push(
    "",
    "【絕對不能改的】",
    "- 固定在房子上的東西全部保留：門、窗、窗框、陽台欄杆、冷氣與冷氣孔、燈具、偵煙器、開關插座、系統櫃、流理台、衛浴設備、梁柱。",
    "- 格局、牆的位置、天花板、地板材質與顏色、窗外的景色，全部維持原樣。",
    "- 不要新增任何原本沒有的東西（家具、植物、裝飾、窗簾、燈都不要加）。",
    "- 不要修掉牆面或天花板的瑕疵（裂痕、水漬、壁癌照原樣留著）。",
    "- 拍攝角度、視野範圍、照片長寬比例都跟原圖一樣，不要裁切、不要加文字或浮水印。",
    "",
    "請直接輸出修改後的照片。",
  );
  return lines.join("\n");
}
