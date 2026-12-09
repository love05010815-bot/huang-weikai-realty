/**
 * 從影片檔在瀏覽器裡截畫面（影片本身不上傳——一支空景幾十 MB，平台單次請求上限 4.5MB）。
 *
 * 做法：<video> 讀本機檔 → 跳到指定秒數 → 畫進 canvas → 存成 JPEG。
 *
 * ⚠️ 會失敗的情況都要講人話、不要卡住不動：
 *   - 電腦版 Chrome／Firefox 讀不了 iPhone 的 HEVC（.MOV）→ 用手機傳，或改傳照片
 *   - 跳秒數沒反應（個別瀏覽器對某些檔案會這樣）→ 每一步都有逾時
 * ⚠️ iPhone Safari 要先 play() 一下再暫停，不然畫進 canvas 是黑的。
 */
import { frameTimes } from "@/lib/shoot-plan";

/** 截圖長邊。給人眼／AI 看空間夠了，一張大約 80～150KB。 */
const LONG_EDGE = 960;
const JPEG_QUALITY = 0.82;

export type Grabbed = { dur: number; frames: { t: number; file: File }[] };

export const HEVC_HINT =
  "這支影片在這個瀏覽器讀不出畫面（iPhone 拍的影片在電腦版 Chrome 常這樣）。請用拍片那支手機開這一頁來傳，或改傳這個空間的照片。";

function waitEvent(target: HTMLVideoElement, name: string, ms: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = () => {
      cleanup();
      resolve();
    };
    const fail = () => {
      cleanup();
      reject(new Error(HEVC_HINT));
    };
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error(`讀取逾時（等 ${name} 等了 ${Math.round(ms / 1000)} 秒）。${HEVC_HINT}`));
    }, ms);
    const cleanup = () => {
      window.clearTimeout(timer);
      target.removeEventListener(name, done);
      target.removeEventListener("error", fail);
    };
    target.addEventListener(name, done, { once: true });
    target.addEventListener("error", fail, { once: true });
  });
}

function baseName(name: string): string {
  return (name.replace(/\.[^.]+$/, "") || "clip").replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 40);
}

/** 畫面是不是整張幾乎全黑（解碼失敗但沒報錯時會這樣）。抽 64×64 看平均亮度。 */
function looksBlank(source: HTMLCanvasElement): boolean {
  const probe = document.createElement("canvas");
  probe.width = 64;
  probe.height = 64;
  const ctx = probe.getContext("2d");
  if (!ctx) return false;
  ctx.drawImage(source, 0, 0, 64, 64);
  const data = ctx.getImageData(0, 0, 64, 64).data;
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) sum += data[i] + data[i + 1] + data[i + 2];
  return sum / (data.length / 4) / 3 < 4;
}

export async function grabFrames(file: File, onProgress?: (done: number, total: number) => void): Promise<Grabbed> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  try {
    const meta = waitEvent(video, "loadedmetadata", 20000);
    video.src = url;
    video.load();
    await meta;

    // iPhone Safari：沒播過的影片畫進 canvas 是黑的
    try {
      await video.play();
      video.pause();
    } catch {
      // 不給自動播放就算了，下面 seek 照樣試
    }

    const dur = video.duration;
    if (!Number.isFinite(dur) || dur <= 0) throw new Error("讀不到這支影片的長度，請改傳照片。");
    if (!video.videoWidth || !video.videoHeight) throw new Error(HEVC_HINT);

    const scale = Math.min(1, LONG_EDGE / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("這個瀏覽器沒辦法截圖（canvas 開不起來）。");

    const times = frameTimes(dur);
    const frames: { t: number; file: File }[] = [];
    let blank = 0;
    for (let i = 0; i < times.length; i++) {
      onProgress?.(i, times.length);
      const t = Math.min(times[i], Math.max(0, dur - 0.05));
      const seeked = waitEvent(video, "seeked", 10000);
      video.currentTime = t;
      await seeked;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      if (looksBlank(canvas)) {
        blank += 1;
        continue;
      }
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
      if (!blob) continue;
      frames.push({
        t: times[i],
        file: new File([blob], `${baseName(file.name)}_${String(Math.round(times[i] * 10)).padStart(4, "0")}.jpg`, { type: "image/jpeg" }),
      });
    }
    onProgress?.(times.length, times.length);
    if (frames.length === 0) {
      throw new Error(blank > 0 ? `截出來的畫面全是黑的。${HEVC_HINT}` : "一張都沒截到，請改傳照片。");
    }
    return { dur: Math.round(dur * 10) / 10, frames };
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

export function isVideoFile(file: File): boolean {
  return file.type.startsWith("video/") || /\.(mov|mp4|m4v|webm|3gp)$/i.test(file.name);
}
