/**
 * 同事「自己的那條連結」記在這台裝置的哪裡（localStorage）。/team 讀、/intake 開的時候順手寫。
 * 純瀏覽器的小工具，沒有資料庫，客戶端元件可以 import。
 *
 * 讀寫都包 try/catch：無痕視窗、LINE 內建瀏覽器關掉儲存時會丟例外，丟了就當沒記過。
 */
export type Personal = { key: string; name: string };

const STORE = "team-personal-v1";

export function readPersonal(): Personal | null {
  try {
    const raw = window.localStorage.getItem(STORE);
    if (!raw) return null;
    const o = JSON.parse(raw) as Partial<Personal>;
    if (typeof o.key !== "string" || !/^[A-Za-z0-9_-]{20,80}$/.test(o.key)) return null;
    return { key: o.key, name: typeof o.name === "string" ? o.name : "" };
  } catch {
    return null;
  }
}

export function rememberPersonal(p: Personal): void {
  try {
    window.localStorage.setItem(STORE, JSON.stringify(p));
  } catch {
    // 存不了就算了：這次照樣能用，只是下次要再貼
  }
}

export function forgetPersonal(): void {
  try {
    window.localStorage.removeItem(STORE);
  } catch {
    // 同上
  }
}
