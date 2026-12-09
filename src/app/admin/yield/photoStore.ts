/**
 * 套房投報率試算的照片 —— 圖檔放在這台瀏覽器的 IndexedDB。
 *
 * 為什麼不放 localStorage：那裡整個網站只有約 5MB，六張照片就滿了，連表格文字都會存不進去。
 * 為什麼不上傳到伺服器：這個工具整個是純前端（同 /admin/rental-sheet），Blob 空間跟精選好案照片共用。
 *
 * ⚠️ 跟表格文字一樣只在這台裝置的這個瀏覽器；清掉瀏覽器資料照片就沒了。
 * ⚠️ key 是照片 id（`YieldSheet.photos[].id`）。表格那邊只記 id 與說明文字。
 */

const DB_NAME = "suite-yield-photos";
const STORE = "photos";
/** 長邊縮到這麼大：A4 半頁寬 93mm，300dpi 約 1100px，1600 夠印也不會太肥 */
const MAX_SIDE = 1600;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("idb open failed"));
    req.onblocked = () => reject(new Error("idb blocked"));
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T> | null): Promise<T | undefined> {
  const db = await openDb();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error ?? new Error("idb tx failed"));
      tx.onabort = () => reject(tx.error ?? new Error("idb tx aborted"));
    });
  } finally {
    db.close();
  }
}

export async function putPhoto(id: string, blob: Blob): Promise<void> {
  await run("readwrite", (s) => s.put(blob, id));
}

export async function getPhoto(id: string): Promise<Blob | null> {
  const v = await run<unknown>("readonly", (s) => s.get(id));
  return v instanceof Blob ? v : null;
}

export async function deletePhotos(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await run("readwrite", (s) => {
    for (const id of ids) s.delete(id);
    return null;
  });
}

/** 把使用者選的檔案縮成 JPEG。讀不了（例如 iPhone 的 HEIC）就丟錯，由呼叫端講清楚。 */
export async function shrinkImage(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  // PNG 的透明底轉 JPEG 會變黑，先鋪白
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.86));
  if (!blob) throw new Error("no blob");
  return blob;
}
