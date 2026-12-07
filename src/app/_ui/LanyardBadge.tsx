"use client";
/**
 * 🪪 掛繩識別證（首頁彈跳名片的本體，2026-12-07 系統擁有者指定）
 *
 * 一張掛在繩子上的識別證：從畫面上方被甩進來、像鐘擺一樣擺盪後停在中央。
 * 2026-12-07 同日他看過直式版後：「設計改以我的名片排版為主，改為橫式的」——正面現在是橫式證件套，裡面放的就是他的名片圖。
 * 訪客可以抓住證件拖曳、往旁邊甩；水平甩得越快，證件越會沿垂直軸轉動，轉過一半看到背面（大字 PASS）。
 * 沒人碰的時候偶爾被輕推一下。
 *
 * 做法（Canvas 2D ＋ Verlet，沒有用任何套件）：
 *   ・繩子是一串粒子，相鄰兩顆之間**只抗拉伸**（比原長短不管，所以繩子會鬆、會被拉直），頂端那顆釘住。
 *   ・證件用上下兩顆粒子（上面那顆就是繩子的最後一顆），兩顆之間是硬的；它們的連線決定證件的擺動角度。
 *   ・翻面角度是一條彈簧：被證件的水平速度推著轉、自己會彈回正面；畫的時候 scaleX = cos(角度)，cos 小於 0 就畫背面。
 *   ・固定時間步（1/120 秒）累加，畫面掉格時物理不會跟著變慢或爆掉。
 *
 * 顏色一律讀 `.page` 傳下來的 CSS 變數（--primary、--footer、--accent…），不另外指定色碼；後面的色碼只是讀不到時的保底。
 * 這個元件只管畫與互動；什麼時候開、幾秒收、收起後的小按鈕都在 CardPopup.tsx。
 *
 * ⚠️ 偏好減少動態效果（prefers-reduced-motion）的訪客：不甩進來、不被輕推，證件直接掛在定位；仍然可以自己拖。
 */
import { useEffect, useRef } from "react";

type Particle = { x: number; y: number; px: number; py: number; w: number };

/** 繩子分幾段 */
const SEG = 14;
/** 重力（px/s²） */
const GRAVITY = 2600;
/** 物理的固定時間步 */
const STEP = 1 / 120;
/** 每一步保留多少速度（空氣阻力）。0.996 大約每秒剩六成，五秒左右停下來 */
const DAMP = 0.9966;
/** 證件繞著夾子轉的摩擦（每一步把相對速度吃掉多少） */
const HINGE_FRICTION = 0.035;
/** 翻面彈簧：回正的力、阻尼、水平速度（以「每秒幾個證件寬」計）推它的力 */
const FLIP_SPRING = 30;
const FLIP_DAMP = 5.5;
const FLIP_DRIVE = 8;
/** 名片圖的高寬比（1078×653） */
const CARD_RATIO = 653 / 1078;
/** 套子上緣、四周的邊，各佔證件寬的幾成 */
const HEAD_K = 0.1;
const PAD_K = 0.028;
/** 整個證件套的高寬比 */
const HOLDER_RATIO = HEAD_K + (1 - PAD_K * 2) * CARD_RATIO + PAD_K;
/** 收起時頂端往上抽的速度（px/s） */
const RETRACT_SPEED = 2800;

type Props = {
  /** 正面放的名片圖（橫式） */
  cardSrc: string;
  /** 名片圖載不到時，白卡上寫的名字與電話 */
  name: string;
  code: string;
  /** 套子上緣右邊、背面最底下那行小字 */
  backLabel: string;
  /** 給讀螢幕軟體的說明 */
  label: string;
  /** true ＝ 正在收起：繩子頂端往上抽，把證件拉出畫面 */
  retract: boolean;
  /** 訪客抓住證件的那一刻 */
  onGrab: () => void;
  /** 訪客點在證件以外的地方（沒有拖動） */
  onMiss: () => void;
  className?: string;
};

export default function LanyardBadge({ cardSrc, name, code, backLabel, label, retract, onGrab, onMiss, className }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // 這些值會變，但不該讓整個物理場景重來，所以放 ref 給迴圈讀
  const retractRef = useRef(retract);
  const onGrabRef = useRef(onGrab);
  const onMissRef = useRef(onMiss);
  retractRef.current = retract;
  onGrabRef.current = onGrab;
  onMissRef.current = onMiss;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const css = getComputedStyle(canvas);
    const pick = (v: string, fallback: string) => css.getPropertyValue(v).trim() || fallback;
    const C = {
      primary: pick("--primary", "#2fa894"),
      primaryDark: pick("--primary-dark", "#227f71"),
      ink: pick("--ink", "#22323f"),
      muted: pick("--muted", "#5b6b73"),
      accent: pick("--accent", "#f4a876"),
      accentSoft: pick("--accent-soft", "#fde7d6"),
      contact: pick("--contact", "#245f5a"),
      footer: pick("--footer", "#1b4b47"),
    };
    const FONT = css.fontFamily || "sans-serif";

    const card = new Image();
    let cardReady = false;
    card.onload = () => {
      cardReady = true;
    };
    card.src = cardSrc;

    // ---- 場景尺寸（setup() 會重算） ----
    let W = 0;
    let H = 0;
    let bw = 0; // 證件寬
    let bh = 0; // 證件高
    let ku = 0; // 夾子、繩子、圓角用的基準長度（不跟著證件變寬而變粗）
    let headH = 0; // 套子上緣那一條的高度
    let pad = 0; // 套子四周的邊
    let clipH = 0; // 繩子末端到證件上緣（金屬夾那一段）
    let segLen = 0;
    let rigid = 0; // 證件上下兩顆粒子的距離
    let anchorX = 0;
    let anchorY = 0;
    let rope: Particle[] = [];
    let bottom: Particle = { x: 0, y: 0, px: 0, py: 0, w: 0.3 };
    let flip = 0;
    let flipV = 0;

    const setup = (thrown: boolean) => {
      const rect = canvas.getBoundingClientRect();
      W = Math.max(1, rect.width);
      H = Math.max(1, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // 底下那塊說明與按鈕要留位置（手機上按鈕排成兩列，比較高）
      const footReserve = W < 640 ? 190 : 150;
      // 橫式：寬度先吃螢幕的 88%，上限 460
      bw = Math.min(460, Math.max(240, W * 0.88));
      bh = bw * HOLDER_RATIO;
      const room = H - footReserve - 70;
      if (bh > room) {
        bh = Math.max(150, room);
        bw = bh / HOLDER_RATIO;
      }
      headH = bw * HEAD_K;
      pad = bw * PAD_K;
      ku = Math.min(250, bh / 1.3);
      clipH = ku * 0.17;
      const cardTop = Math.max(clipH + 40, (H - footReserve) / 2 - bh / 2 + 16);
      anchorX = W / 2;
      // 繩子的固定點在畫面上方半個螢幕高的地方：繩子長，擺得慢，看起來才像掛著的東西而不是彈簧玩具
      anchorY = -H * 0.5;
      const ropeLen = cardTop - clipH - anchorY;
      segLen = ropeLen / SEG;
      rigid = clipH + bh * 0.72;

      const W_ROPE = (i: number) => (i === 0 ? 0 : i === SEG ? 0.3 : 1);
      rope = [];
      if (!thrown) {
        // 直接掛在定位（視窗改大小、或訪客偏好減少動態效果）
        for (let i = 0; i <= SEG; i++) {
          const y = anchorY + segLen * i;
          rope.push({ x: anchorX, y, px: anchorX, py: y, w: W_ROPE(i) });
        }
        const by = anchorY + ropeLen + rigid;
        bottom = { x: anchorX, y: by, px: anchorX, py: by, w: 0.3 };
      } else {
        // 甩進來：證件從畫面上方偏左的地方被丟下來（繩子是鬆的），帶一點往右的速度；
        // 掉到繩子拉直的那一刻被扯住，剩下的橫向速度變成鐘擺。偏多遠決定擺多大——窄螢幕偏少一點，才不會整張擺出畫面。
        const side = Math.min(ropeLen * 0.3, W * 0.2);
        const startX = anchorX - side;
        const startY = anchorY;
        const vx = Math.min(760, W * 1.0) * STEP;
        for (let i = 0; i <= SEG; i++) {
          const t = i / SEG;
          const x = anchorX + (startX - anchorX) * t;
          const y = anchorY + (startY - anchorY) * t;
          rope.push({ x, y, px: x - vx * t, py: y, w: W_ROPE(i) });
        }
        // 證件一開始歪一邊，掉下來的時候會自己擺正
        const tilt = -0.5;
        const bx = startX + Math.sin(tilt) * rigid;
        const by = startY + Math.cos(tilt) * rigid;
        bottom = { x: bx, y: by, px: bx - vx, py: by, w: 0.3 };
      }
      flip = 0;
      flipV = 0;
    };

    // ---- 互動 ----
    let dragging = false;
    let pointerId = -1;
    let pointerX = 0;
    let pointerY = 0;
    let grabDX = 0; // 抓的那一點相對證件中心的位移
    let grabDY = 0;
    let missStart: { x: number; y: number } | null = null;
    let lastTouch = performance.now();
    let nextNudge = lastTouch + 6000;

    const badgeAngle = () => {
      const top = rope[SEG];
      return Math.atan2(bottom.y - top.y, bottom.x - top.x) - Math.PI / 2;
    };

    const hit = (x: number, y: number) => {
      const top = rope[SEG];
      const a = badgeAngle();
      const dx = x - top.x;
      const dy = y - top.y;
      const lx = dx * Math.cos(-a) - dy * Math.sin(-a);
      const ly = dx * Math.sin(-a) + dy * Math.cos(-a);
      const half = (bw / 2) * Math.max(Math.abs(Math.cos(flip)), 0.4) + 10;
      return Math.abs(lx) <= half && ly >= -6 && ly <= clipH + bh + 8;
    };

    const local = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    const onDown = (e: PointerEvent) => {
      if (retractRef.current) return;
      const p = local(e);
      if (hit(p.x, p.y)) {
        dragging = true;
        pointerId = e.pointerId;
        pointerX = p.x;
        pointerY = p.y;
        const top = rope[SEG];
        grabDX = p.x - (top.x + bottom.x) / 2;
        grabDY = p.y - (top.y + bottom.y) / 2;
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch {
          /* 有些瀏覽器對合成事件會丟錯，不影響拖曳 */
        }
        canvas.style.cursor = "grabbing";
        lastTouch = performance.now();
        onGrabRef.current();
        e.preventDefault();
      } else {
        missStart = p;
      }
    };
    const onMove = (e: PointerEvent) => {
      const p = local(e);
      if (dragging && e.pointerId === pointerId) {
        pointerX = p.x;
        pointerY = p.y;
        lastTouch = performance.now();
      } else if (!dragging) {
        canvas.style.cursor = hit(p.x, p.y) ? "grab" : "default";
      }
    };
    const onUp = (e: PointerEvent) => {
      if (dragging && e.pointerId === pointerId) {
        dragging = false;
        pointerId = -1;
        canvas.style.cursor = "grab";
        lastTouch = performance.now();
        nextNudge = lastTouch + 7000;
      } else if (missStart) {
        const p = local(e);
        const moved = Math.hypot(p.x - missStart.x, p.y - missStart.y);
        if (moved < 8) onMissRef.current();
      }
      missStart = null;
    };
    const onCancel = () => {
      dragging = false;
      pointerId = -1;
      missStart = null;
    };

    // ---- 物理 ----
    const constrain = (a: Particle, b: Particle, rest: number, pullOnly: boolean) => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 0.0001;
      if (pullOnly && d <= rest) return;
      const wsum = a.w + b.w;
      if (wsum === 0) return;
      const k = (d - rest) / d / wsum;
      a.x += dx * k * a.w;
      a.y += dy * k * a.w;
      b.x -= dx * k * b.w;
      b.y -= dy * k * b.w;
    };

    const step = () => {
      const top = rope[SEG];
      if (retractRef.current) anchorY -= RETRACT_SPEED * STEP;
      rope[0].x = anchorX;
      rope[0].y = anchorY;
      rope[0].px = anchorX;
      rope[0].py = anchorY;

      const move = (p: Particle) => {
        if (p.w === 0) return;
        const vx = (p.x - p.px) * DAMP;
        const vy = (p.y - p.py) * DAMP;
        p.px = p.x;
        p.py = p.y;
        p.x += vx;
        p.y += vy + GRAVITY * STEP * STEP;
      };
      // 夾子那個關節的摩擦：證件下緣的速度慢慢向上緣靠攏。
      // 沒有這個，繩子＋證件是一組雙擺，證件會繞著夾子亂甩到水平以上、十秒都停不下來。
      bottom.px += (bottom.x - bottom.px - (top.x - top.px)) * HINGE_FRICTION;
      bottom.py += (bottom.y - bottom.py - (top.y - top.py)) * HINGE_FRICTION;
      for (let i = 1; i <= SEG; i++) move(rope[i]);
      move(bottom);

      if (dragging) {
        // 把證件往手指那邊拉；拉不拉得到由下面的繩子約束決定（繩子會被拉直，再遠就拉不動）
        const mx = (top.x + bottom.x) / 2;
        const my = (top.y + bottom.y) / 2;
        const ddx = (pointerX - grabDX - mx) * 0.3;
        const ddy = (pointerY - grabDY - my) * 0.3;
        top.x += ddx;
        top.y += ddy;
        bottom.x += ddx;
        bottom.y += ddy;
      }

      for (let it = 0; it < 12; it++) {
        for (let i = 0; i < SEG; i++) constrain(rope[i], rope[i + 1], segLen, true);
        // 每顆粒子離頂端最遠就是「它前面那幾段的總長」，超過直接拉回來。
        // 只靠上面一段一段鬆弛的話，尾端掛著比較重的證件時收斂很慢，繩子會像橡皮筋一樣把證件彈上彈下。
        for (let i = 1; i <= SEG; i++) {
          const q = rope[i];
          const dx = q.x - anchorX;
          const dy = q.y - anchorY;
          const max = segLen * i;
          const d = Math.hypot(dx, dy);
          if (d > max) {
            q.x = anchorX + (dx / d) * max;
            q.y = anchorY + (dy / d) * max;
          }
        }
        constrain(top, bottom, rigid, false);
      }

      // 翻面：水平速度推、彈簧拉回正面
      const vx = (top.x - top.px + (bottom.x - bottom.px)) / 2 / STEP;
      flipV += (-FLIP_SPRING * flip - FLIP_DAMP * flipV + FLIP_DRIVE * (vx / ku)) * STEP;
      flip += flipV * STEP;
    };

    // ---- 畫 ----
    const roundRect = (x: number, y: number, w: number, h: number, r: number) => {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    };

    /** 字距拉開的置中文字（canvas 的 letterSpacing 不是每個瀏覽器都有，自己排） */
    const spaced = (text: string, cx: number, y: number, gap: number) => {
      const chars = Array.from(text);
      const widths = chars.map((ch) => ctx.measureText(ch).width);
      const total = widths.reduce((s, w) => s + w, 0) + gap * (chars.length - 1);
      let x = cx - total / 2;
      const align = ctx.textAlign;
      ctx.textAlign = "left";
      chars.forEach((ch, i) => {
        ctx.fillText(ch, x, y);
        x += widths[i] + gap;
      });
      ctx.textAlign = align;
    };

    const drawStrap = () => {
      const path = () => {
        ctx.beginPath();
        ctx.moveTo(rope[0].x, rope[0].y);
        for (let i = 1; i < SEG; i++) {
          const mx = (rope[i].x + rope[i + 1].x) / 2;
          const my = (rope[i].y + rope[i + 1].y) / 2;
          ctx.quadraticCurveTo(rope[i].x, rope[i].y, mx, my);
        }
        ctx.lineTo(rope[SEG].x, rope[SEG].y);
      };
      const sw = Math.max(11, ku * 0.066);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.save();
      ctx.shadowColor = "rgba(0, 0, 0, 0.25)";
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 4;
      ctx.strokeStyle = C.primaryDark;
      ctx.lineWidth = sw;
      path();
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = C.primary;
      ctx.lineWidth = sw - 4;
      path();
      ctx.stroke();
      // 織帶中間一條淡淡的縫線
      ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 5]);
      path();
      ctx.stroke();
      ctx.setLineDash([]);
    };

    const drawClip = () => {
      // 掛孔的金屬環
      const ringR = ku * 0.05;
      ctx.lineWidth = ku * 0.018;
      ctx.strokeStyle = "#b9c4c8";
      ctx.beginPath();
      ctx.arc(0, ringR * 0.6, ringR, 0, Math.PI * 2);
      ctx.stroke();
      // 金屬夾
      const cw = ku * 0.2;
      const cy = ringR * 1.2;
      const ch = clipH - cy + ku * 0.075;
      const g = ctx.createLinearGradient(-cw / 2, 0, cw / 2, 0);
      g.addColorStop(0, "#9aa7ac");
      g.addColorStop(0.35, "#f1f5f6");
      g.addColorStop(0.65, "#c5cfd3");
      g.addColorStop(1, "#8f9ca1");
      ctx.fillStyle = g;
      roundRect(-cw / 2, cy, cw, ch, ku * 0.02);
      ctx.fill();
      ctx.strokeStyle = "rgba(34, 50, 63, 0.25)";
      ctx.lineWidth = 1;
      ctx.stroke();
      // 夾子上的鉚釘
      ctx.fillStyle = "#7f8c91";
      ctx.beginPath();
      ctx.arc(0, cy + ch - ku * 0.04, ku * 0.014, 0, Math.PI * 2);
      ctx.fill();
    };

    /** 套子上的點點底紋（跟首頁實績卡同一種） */
    const dots = (x: number, y: number, w: number, h: number, gap: number, alpha: number) => {
      ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
      for (let py = y + gap * 0.7; py < y + h; py += gap) {
        for (let px = x + gap * 0.7; px < x + w; px += gap) {
          ctx.beginPath();
          ctx.arc(px, py, 1, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    /** 證件套的底（深藍綠漸層），正反面共用 */
    const holderBody = (x: number, y: number, r: number) => {
      const g = ctx.createLinearGradient(x, y, x + bw, y + bh);
      g.addColorStop(0, C.contact);
      g.addColorStop(1, C.footer);
      ctx.fillStyle = g;
      roundRect(x, y, bw, bh, r);
      ctx.fill();
    };

    // 正面：橫式證件套，裡面放的就是他的名片（排版、字、顏色都照名片原樣，不重畫）。
    // 套子只有上緣一條（掛孔＋VISITOR PASS）與四周一圈細邊，用網站的深藍綠。
    const drawFront = (x: number, y: number) => {
      const r = ku * 0.07;
      holderBody(x, y, r);
      ctx.save();
      roundRect(x, y, bw, bh, r);
      ctx.clip();
      dots(x, y, bw, headH, 11, 0.1);
      ctx.restore();

      // 上緣：掛孔在正中間（draw() 畫），左邊 VISITOR PASS、右邊品牌名
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `800 ${headH * 0.34}px ${FONT}`;
      ctx.fillStyle = C.accent;
      spaced("VISITOR PASS", -bw * 0.28, y + headH * 0.52, headH * 0.07);
      ctx.fillStyle = "rgba(255, 255, 255, 0.86)";
      spaced(backLabel, bw * 0.28, y + headH * 0.52, headH * 0.1);

      // 名片
      const cx0 = x + pad;
      const cy0 = y + headH;
      const cw = bw - pad * 2;
      const ch = cw * CARD_RATIO;
      const cr = ku * 0.028;
      ctx.save();
      roundRect(cx0, cy0, cw, ch, cr);
      ctx.clip();
      if (cardReady && card.naturalWidth > 0) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(card, cx0, cy0, cw, ch);
      } else {
        // 名片圖還沒載到（或載不到）：先給一張有名字與電話的白卡，不要空著
        ctx.fillStyle = "#fff";
        ctx.fillRect(cx0, cy0, cw, ch);
        ctx.fillStyle = C.ink;
        ctx.font = `900 ${ch * 0.2}px ${FONT}`;
        spaced(name, 0, cy0 + ch * 0.42, ch * 0.04);
        ctx.fillStyle = C.primaryDark;
        ctx.font = `800 ${ch * 0.12}px ${FONT}`;
        spaced(code, 0, cy0 + ch * 0.66, ch * 0.012);
      }
      // 套子塑膠面左上角一點反光
      const gloss = ctx.createLinearGradient(cx0, cy0, cx0 + cw * 0.6, cy0 + ch);
      gloss.addColorStop(0, "rgba(255, 255, 255, 0.14)");
      gloss.addColorStop(0.3, "rgba(255, 255, 255, 0)");
      gloss.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = gloss;
      ctx.fillRect(cx0, cy0, cw, ch);
      ctx.restore();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
      ctx.lineWidth = 1;
      roundRect(cx0, cy0, cw, ch, cr);
      ctx.stroke();
    };

    const drawBack = (x: number, y: number) => {
      const r = ku * 0.07;
      holderBody(x, y, r);

      ctx.save();
      roundRect(x, y, bw, bh, r);
      ctx.clip();
      dots(x, y, bw, bh, 13, 0.08);
      // 右上角一圈蜜桃色的光
      const glow = ctx.createRadialGradient(x + bw, y, 0, x + bw, y, bw * 0.7);
      glow.addColorStop(0, "rgba(244, 168, 118, 0.38)");
      glow.addColorStop(1, "rgba(244, 168, 118, 0)");
      ctx.fillStyle = glow;
      ctx.fillRect(x, y, bw, bh);
      ctx.restore();

      ctx.strokeStyle = C.accent;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.5;
      roundRect(x + pad, y + headH, bw - pad * 2, bh - headH - pad, r * 0.6);
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#fff";
      ctx.font = `900 ${bh * 0.36}px ${FONT}`;
      spaced("PASS", 0, y + bh * 0.5, bh * 0.04);
      ctx.fillStyle = C.accent;
      ctx.fillRect(-bh * 0.16, y + bh * 0.72, bh * 0.32, Math.max(2, bh * 0.012));
      ctx.font = `800 ${bh * 0.07}px ${FONT}`;
      spaced(backLabel, 0, y + bh * 0.82, bh * 0.025);
    };

    const draw = () => {
      ctx.clearRect(0, 0, W, H);
      drawStrap();

      const top = rope[SEG];
      const c = Math.cos(flip);
      const front = c >= 0;
      ctx.save();
      ctx.translate(top.x, top.y);
      ctx.rotate(badgeAngle());
      ctx.scale(Math.max(Math.abs(c), 0.03), 1);

      const x = -bw / 2;
      const y = clipH;
      // 影子
      ctx.save();
      ctx.shadowColor = "rgba(0, 0, 0, 0.4)";
      ctx.shadowBlur = 34;
      ctx.shadowOffsetY = 18;
      ctx.fillStyle = C.footer;
      roundRect(x, y, bw, bh, ku * 0.07);
      ctx.fill();
      ctx.restore();

      if (front) drawFront(x, y);
      else drawBack(x, y);

      // 掛孔
      ctx.fillStyle = "rgba(12, 34, 34, 0.55)";
      roundRect(-ku * 0.115, y + headH / 2 - ku * 0.025, ku * 0.23, ku * 0.05, ku * 0.025);
      ctx.fill();

      // 轉到側面時暗一點，看起來才像一張有厚度的卡在轉
      const edge = 1 - Math.abs(c);
      if (edge > 0.02) {
        ctx.fillStyle = `rgba(12, 34, 34, ${Math.min(0.45, edge * 0.5)})`;
        roundRect(x, y, bw, bh, ku * 0.07);
        ctx.fill();
      }
      drawClip();
      ctx.restore();
    };

    // ---- 迴圈 ----
    setup(!reduced);
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const frame = (now: number) => {
      const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
      last = now;
      acc += dt;
      while (acc >= STEP) {
        step();
        acc -= STEP;
      }

      // 沒人碰、也幾乎靜止的時候，偶爾輕推一下
      if (!reduced && !dragging && !retractRef.current && now > nextNudge && now - lastTouch > 5000) {
        const top = rope[SEG];
        if (Math.abs(bottom.x - bottom.px) < 0.05 && Math.abs(top.x - anchorX) < 12) {
          const push = (Math.random() < 0.5 ? -1 : 1) * (0.9 + Math.random() * 0.8);
          bottom.px -= push;
          top.px -= push * 0.6;
        }
        nextNudge = now + 6000 + Math.random() * 4000;
      }

      draw();
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    const onResize = () => setup(false);
    window.addEventListener("resize", onResize);
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onCancel);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onCancel);
    };
    // 文字與照片在這個元件的生命週期裡不會變（CardPopup 傳的是常數），場景只建一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <canvas ref={canvasRef} className={className} role="img" aria-label={label} />;
}
