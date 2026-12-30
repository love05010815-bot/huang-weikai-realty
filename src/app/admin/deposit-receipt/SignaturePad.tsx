"use client";

/**
 * 手寫簽名板（蓋滿整個畫面）。手指、觸控筆、滑鼠都走 pointer 事件。
 *
 * - 交出去的是**裁掉空白的透明底 PNG**（data URL），收據與聲明書各自把它縮進簽名格。
 * - 筆畫太少（點一下、劃一小撇）不給按完成：那種東西印在收據上等於沒簽。
 * - 簽名板固定白底黑字，不跟後台主題：客戶在深色畫面上簽、存出來卻是白紙黑字，會對不起來。
 * - **簽名時整個頁面要釘死**（2026-12-30 他用手機簽授權書回報「網頁會一直滑動」）：
 *   手機上 body overflow:hidden 擋不住捲動，手指碰到畫布以外的地方（標題、按鈕列、邊框外）一樣會把後面的長表單拖著跑。
 *   所以三層一起做：body 改 position:fixed 釘在原位、整塊簽名板 touch-action:none、再用非 passive 的 touchmove 擋掉。
 */
import { useEffect, useRef, useState } from "react";
import styles from "./depositReceipt.module.css";

type Pt = { x: number; y: number };
const MIN_INK = 60; // 筆畫總長（CSS px）低於這個不算簽名

export default function SignaturePad({
  title,
  hint,
  onDone,
  onCancel,
}: {
  title: string;
  hint: string;
  onDone: (dataUrl: string) => void;
  onCancel: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const last = useRef<Pt | null>(null);
  const mid = useRef<Pt | null>(null);
  const bbox = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const ink = useRef(0);
  const [hasInk, setHasInk] = useState(false);
  const [enough, setEnough] = useState(false);

  // 畫布像素＝顯示大小 × 裝置倍率（不這樣簽名會糊）。只在打開時量一次；轉向就請他清除重簽。
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const r = c.getBoundingClientRect();
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    c.width = Math.max(1, Math.round(r.width * dpr));
    c.height = Math.max(1, Math.round(r.height * dpr));
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#000";
    ctx.fillStyle = "#000";
    ctx.lineWidth = 2.6;
  }, []);

  // 簽名時把頁面釘死：關掉時放回原來的捲動位置
  useEffect(() => {
    const body = document.body;
    const html = document.documentElement;
    const y = window.scrollY;
    const old = { overflow: body.style.overflow, position: body.style.position, top: body.style.top, left: body.style.left, right: body.style.right, width: body.style.width, htmlOverflow: html.style.overflow, htmlOverscroll: html.style.overscrollBehavior };
    html.style.overflow = "hidden";
    html.style.overscrollBehavior = "none";
    body.style.overflow = "hidden";
    body.style.position = "fixed";
    body.style.top = `-${y}px`;
    body.style.left = "0";
    body.style.right = "0";
    body.style.width = "100%";
    // React 的 onTouchMove 是 passive，preventDefault 沒作用，要自己掛
    const root = rootRef.current;
    const stop = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault();
    };
    root?.addEventListener("touchmove", stop, { passive: false });
    return () => {
      root?.removeEventListener("touchmove", stop);
      html.style.overflow = old.htmlOverflow;
      html.style.overscrollBehavior = old.htmlOverscroll;
      body.style.overflow = old.overflow;
      body.style.position = old.position;
      body.style.top = old.top;
      body.style.left = old.left;
      body.style.right = old.right;
      body.style.width = old.width;
      window.scrollTo(0, y);
    };
  }, []);

  const pos = (e: React.PointerEvent<HTMLCanvasElement>): Pt => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const grow = (p: Pt) => {
    const b = bbox.current;
    if (!b) bbox.current = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
    else {
      b.x0 = Math.min(b.x0, p.x);
      b.y0 = Math.min(b.y0, p.y);
      b.x1 = Math.max(b.x1, p.x);
      b.y1 = Math.max(b.y1, p.y);
    }
  };

  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* 抓不到就算了，少了它只是手指滑出框外那一筆會斷 */
    }
    const ctx = e.currentTarget.getContext("2d");
    if (!ctx) return;
    const p = pos(e);
    last.current = p;
    mid.current = p;
    grow(p);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 1.3, 0, Math.PI * 2);
    ctx.fill();
    setHasInk(true);
  }
  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!last.current || !mid.current) return;
    e.preventDefault();
    const ctx = e.currentTarget.getContext("2d");
    if (!ctx) return;
    const p = pos(e);
    // 用中點接二次曲線，轉彎才不會一節一節
    const m = { x: (last.current.x + p.x) / 2, y: (last.current.y + p.y) / 2 };
    ctx.beginPath();
    ctx.moveTo(mid.current.x, mid.current.y);
    ctx.quadraticCurveTo(last.current.x, last.current.y, m.x, m.y);
    ctx.stroke();
    ink.current += Math.hypot(p.x - last.current.x, p.y - last.current.y);
    last.current = p;
    mid.current = m;
    grow(p);
    if (!enough && ink.current >= MIN_INK) setEnough(true);
  }
  function up() {
    last.current = null;
    mid.current = null;
  }

  function clear() {
    const c = canvasRef.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.restore();
    bbox.current = null;
    ink.current = 0;
    setHasInk(false);
    setEnough(false);
  }

  function done() {
    const c = canvasRef.current;
    const b = bbox.current;
    if (!c || !b || !enough) return;
    const k = c.width / c.getBoundingClientRect().width;
    const padPx = 8 * k;
    const sx = Math.max(0, Math.floor(b.x0 * k - padPx));
    const sy = Math.max(0, Math.floor(b.y0 * k - padPx));
    const sw = Math.min(c.width - sx, Math.ceil((b.x1 - b.x0) * k + padPx * 2));
    const sh = Math.min(c.height - sy, Math.ceil((b.y1 - b.y0) * k + padPx * 2));
    const out = document.createElement("canvas");
    out.width = Math.max(1, sw);
    out.height = Math.max(1, sh);
    out.getContext("2d")?.drawImage(c, sx, sy, sw, sh, 0, 0, sw, sh);
    onDone(out.toDataURL("image/png"));
  }

  return (
    <div ref={rootRef} className={styles.pad} role="dialog" aria-modal="true" aria-label={title}>
      <div className={styles.padHead}>
        <b>{title}</b>
        <span>{hint}</span>
      </div>
      <div className={styles.padArea}>
        <canvas
          ref={canvasRef}
          className={styles.padCanvas}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
        />
        <div className={styles.padLine} aria-hidden="true" />
        {!hasInk && (
          <div className={styles.padGhost} aria-hidden="true">
            請在這裡簽名
          </div>
        )}
      </div>
      <div className={styles.padBar}>
        <button type="button" className={styles.padBtn} onClick={onCancel}>
          取消
        </button>
        <button type="button" className={styles.padBtn} onClick={clear} disabled={!hasInk}>
          清除重簽
        </button>
        <button type="button" className={`${styles.padBtn} ${styles.padOk}`} onClick={done} disabled={!enough}>
          簽好了
        </button>
      </div>
    </div>
  );
}
