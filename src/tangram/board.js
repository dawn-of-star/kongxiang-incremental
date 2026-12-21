/**
 * ★★★ 2026：**七巧板棋盘 —— 画板 + 自由拖拽**（用户：「拖动指的意思就是自由拖动」）
 *
 * 面板结构（0.7.1 已有，**不新建容器** ✓）：
 *   `.tangram-svg`（viewBox = -3 -3 106 106，板坐标 = 0..100，y 轴**向下**）
 *   里面已有：`tg-frame`（目标正方形）、三条 `tg-axis`、三条 `tg-cov`（覆盖率用 dashoffset 点亮）
 *   ⇒ 本模块**只往里追加**两层 `<g>`：目标轮廓（暗）+ 玩家板块（亮）✓
 *
 * 坐标换算（唯一入口，别在别处手写）：
 *   板坐标 (x, y) ∈ [0,4]（正方形边长 4） ⇒ SVG = (x·25, 100 − y·25) ✓
 *   （y 要翻转：板原点在**左下**，SVG 原点在**左上**）
 *
 * 拖拽语义（用户裁定）：
 *   · **自由拖动**：位置是**小数**，只有松手时吸附 0.2 格（`tangram.js` 的 `snapPoint`）✓
 *   · **手动拖拽不检查边框**：可以停在目标/画布外，覆盖率贡献 0；拖丢用重置找回 ✓
 *   · 自动摆位/重置停车位仍用 `CANVAS_MIN..CANVAS_MAX`（−2..10）保证可见 ✓
 *   · 拖的时候按 R / F 旋转 / 翻转 ✓
 *
 * ⚠️ 独立模块 ⇒ `ui.js` 只加两行（`bindTangramBoard` / `paintTangramBoard`）✓
 */
import {
  TANGRAM_SIZE, TANGRAM_PIECES, placePieceVerts, placementOf, snapPoint, convexOverlap, cellsFromFingerprint,
  placedSignature,
} from "./core.js";
import { setTangramPlacement, tangramCoverage, tangramChallengeTarget, transformPieceInPlace, tangramChallengeDiff } from "./game.js";

const SVG_NS = "http://www.w3.org/2000/svg";
/** 板坐标 → SVG 坐标（**唯一换算点**）✓ */
// ★ 2026-10-23（用户：「原点不应该在左中么」）——
//   正方形仍画在画布**左上**，但棋盘原点在正方形**左下** ⇒ SVG y 必须翻转：
//   原点 (0,0) → SVG (0,100) = 8×8 画布的**左中** ✓
const toSvg = (x, y) => [x * 25, (TANGRAM_SIZE - y) * 25];
/** SVG 坐标 → 板坐标 ✓ */
const toBoard = (sx, sy) => [sx / 25, TANGRAM_SIZE - sy / 25];

const PAD = 240;                       // viewBox 外扩，让 −3..7 的画布也看得见 ✓
let layerTarget = null;
let layerPieces = null;
let layerMissingEl = null;            // ★ 2026-12：缺口层引用（不再每帧 svg.querySelector）
let targetKeyCache = null;
let drag = null;                       // { id, grabDx, grabDy, moved }
let selectedId = null;

/**
 * ★★★ 2026-10-25（用户：「控制面板得和现有的操作逻辑统一」）——
 *   **选中状态的唯一来源**：棋盘（点击/拖拽）与控制栏/托盘（点格子）都读写这一对接口 ✓
 *   原来有两份：本文件的 `selectedId` 和 `ui-tangram-panel.js` 的 `tgSel` ✗
 *   ⇒ 从棋盘选中的块，控制栏按钮读不到 ⇒ "按了没反应" ✗
 */
export function getSelectedPiece() {
  return selectedId;
}
/** 设置选中（`null` = 取消 ✓）；返回设置后的值 ✓ */
export function setSelectedPiece(id, state) {
  selectedId = id ?? null;
  try { if (state) paintTangramBoard(state); } catch { /* 重画失败不影响选中 ✓ */ }
  return selectedId;
}                 // ★ 2026-10-22：点击选中的板块（再点取消 ✓）
let stRef = null;                      // 由 paintTangramBoard 每帧更新（绑定发生在构建期，那时没有 state ✓）

let svgRootMemo = null;
function svgRoot() {
  if (typeof document === "undefined") return null;
  if (svgRootMemo && svgRootMemo.isConnected !== false) return svgRootMemo;
  svgRootMemo = document.querySelector("#panel-tangram .tangram-svg");
  return svgRootMemo;
}
function ensureLayers(svg) {
  if (!svg) return false;
  if (layerTarget?.isConnected && layerPieces?.isConnected) return true;
  if (typeof document === "undefined" || typeof document.createElementNS !== "function") return false;
  layerTarget = document.createElementNS(SVG_NS, "g");
  layerTarget.setAttribute("class", "tg-target-layer");
  layerPieces = document.createElementNS(SVG_NS, "g");
  layerPieces.setAttribute("class", "tg-piece-layer");
  // ★ 2026-10-22：缺口层（**画在板块下方** ✓ 否则会盖住玩家的块 ✗）
  const layerMissing = document.createElementNS(SVG_NS, "g");
  layerMissingEl = layerMissing;
  layerMissing.setAttribute("id", "tg-missing-layer");
  layerMissing.setAttribute("class", "tg-missing-layer");
  svg.appendChild(layerTarget);
  svg.appendChild(layerMissing);   // ← 缺口（最底 ✓）
  svg.appendChild(layerPieces);    // ← 玩家块（最上 ✓）
  // ⚠️ 2026 修：**不要改 viewBox** —— 原来外扩到 −9.6..9.6 会把棋盘缩成右上角一小块 ✗
  //   设计稿 §8 定的是 950px 的 svg，viewBox 保持 index.html 的 `-3 -3 106 106` ✓
  svg.style.touchAction = "none";      // 触屏拖拽必须 ✓
  return true;
}

/** 画：目标轮廓（暗，按 key 缓存）+ 玩家板块（亮）✓ 每帧调，成本 O(块数) ✓ */
/**
 * 2026（用户：「这块白色三角网格状的为什么会在这？」）——
 *   **只画并集外轮廓**：把所有小三角的边计数，出现两次的是内部共边 => 丢掉；
 *   只出现一次的才是边界 => 首尾相接成闭合折线 ✓
 *   => 一条干净外框，不再是三角网格（那是实现细节，不该出现在界面上 ✗）
 */
export function unionOutlinePath(cells, toSvgFn) {
  const keyOf = (q) => q[0].toFixed(3) + ',' + q[1].toFixed(3);
  const count = new Map();
  const pts = new Map();
  const addEdge = (a, b) => {
    const ka = keyOf(a), kb = keyOf(b);
    const ek = ka < kb ? ka + '|' + kb : kb + '|' + ka;
    count.set(ek, (count.get(ek) ?? 0) + 1);
    pts.set(ka, a); pts.set(kb, b);
  };
  for (const c of cells) {
    const v = triVerts(c[0], c[1], c[2]);
    addEdge(v[0], v[1]); addEdge(v[1], v[2]); addEdge(v[2], v[0]);
  }
  const adj = new Map();
  for (const [ek, n] of count) {
    if (n !== 1) continue;
    const parts = ek.split('|');
    if (!adj.has(parts[0])) adj.set(parts[0], []);
    if (!adj.has(parts[1])) adj.set(parts[1], []);
    adj.get(parts[0]).push(parts[1]);
    adj.get(parts[1]).push(parts[0]);
  }
  const used = new Set();
  const ekey = (a, b) => (a < b ? a + '|' + b : b + '|' + a);
  let d = '';
  for (const start of adj.keys()) {
    for (const next0 of adj.get(start)) {
      if (used.has(ekey(start, next0))) continue;
      const loop = [start];
      let cur = start, nxt = next0, guard = 0;
      while (guard++ < 10000) {
        used.add(ekey(cur, nxt));
        loop.push(nxt);
        if (nxt === start) break;
        const cand = (adj.get(nxt) ?? []).filter((k) => !used.has(ekey(nxt, k)));
        if (!cand.length) break;
        cur = nxt; nxt = cand[0];
      }
      if (loop.length < 3) continue;
      const sp = loop.map((k) => toSvgFn(pts.get(k)[0], pts.get(k)[1]));
      d += 'M' + sp.map((q) => q[0] + ' ' + q[1]).join('L') + 'Z';
    }
  }
  return d;
}

export function paintTangramBoard(state) {
  if (state) stRef = state;
  const svg = svgRoot();
  if (!svg || !ensureLayers(svg)) return;

  // ★★★ 2026（用户：「这个白色的为什么会在这？为什么会有这个实现？」）——
  //   **棋盘上不画目标图案**：棋盘是给「三条轴覆盖率」用的（你摆块、盖线、拿加成），
  //   而拼装挑战的"题目"只作为**小预览**出现在挑战卡片里 ✓
  //   （原来把题目铺在主棋盘上 = 把两个机制混在一起，还糊住了覆盖率视野 ✗）
  // ★★★ 2026-12 优化：**别每帧重建 SVG 节点** —— 原来每 50ms 一次 `textContent = ""` +
  //   重新 createElementNS ≤7 个 polygon（外加缺口层），在真浏览器里 = 20 次/秒的
  //   DOM 拆建 + 样式重算（Node 假 DOM 的 render-profile 看不到这笔账 ✗）
  //   ⇒ 摆位签名（+ 选中态）没变就**一个节点都不动**；变了才重建 ✓
  const placedSig = placedSignature(state?.tangramPlaced);
  const pieceKey = placedSig + "|" + (selectedId ?? "");
  if (layerPieces.dataset.tgKey !== pieceKey) {
    layerPieces.dataset.tgKey = pieceKey;
    layerPieces.textContent = "";
    const placedEntries = TANGRAM_PIECES.filter((p) => state?.tangramPlaced?.[p.id]);
    for (const p of TANGRAM_PIECES) {
      const cfg = state?.tangramPlaced?.[p.id];
      if (!cfg) continue;
      const verts = placePieceVerts(p, cfg);
      const poly = document.createElementNS(SVG_NS, "polygon");
      poly.setAttribute("points", verts.map(([x, y]) => toSvg(x, y).join(",")).join(" "));
      // ★★★ 2026-10-22（用户：「**建议可覆盖（但覆盖区域红色阴影处理）**」）——
      //   与其它已放板块**相交** ⇒ 标红（整块红，比算真实交集便宜且够醒目 ✓）
      //   ⚠️ 覆盖率本身按**并集**算（`axisCoverageAll` 会合并区间 ✓）⇒ 叠放**不会**白送覆盖率 ✓
      let overlap = false;
      for (const other of placedEntries) {
        if (other.id === p.id) continue;
        if (convexOverlap(verts, placePieceVerts(other, state.tangramPlaced[other.id]))) { overlap = true; break; }
      }
      poly.setAttribute("class", "tg-piece-poly" + (overlap ? " tg-overlap" : "")
        + (selectedId === p.id ? " tg-selected" : ""));
      poly.dataset.piece = p.id;
      layerPieces.appendChild(poly);
    }
  }

  // ★★ 2026-10-22（用户：「试试吧」）—— **把缺口画出来**（淡红小三角）✓
  //   `tangramChallengeDiff().holes` 已经对齐到玩家形状的左下角 ✓
  //   ⚠️ 只在有题目时画 ✓；异常一律吞掉（画图不该让棋盘挂掉 ✗）
  //   ★ 2026-12：缺口层同样按签名跳过重建（`holes` 只取决于题面 key + 摆位签名 ✓）
  try {
    const layerMissing = layerMissingEl;
    if (layerMissing) {
      const targetKeyNow = tangramChallengeTarget(state)?.key ?? "";
      const holeKey = placedSig + "|" + targetKeyNow;
      if (layerMissing.dataset.tgKey !== holeKey) {
        layerMissing.dataset.tgKey = holeKey;
        layerMissing.textContent = "";
        const diff = tangramChallengeDiff(state);
        if (diff && Array.isArray(diff.holes) && diff.holes.length && diff.holes.length <= 128) {
          for (const [cx, cy, k] of diff.holes) {
            const poly = document.createElementNS(SVG_NS, "polygon");
            const verts = triVerts(cx, cy, k);
            poly.setAttribute("points", verts.map(([x, y]) => toSvg(x, y).join(",")).join(" "));
            poly.setAttribute("class", "tg-missing-cell");
            layerMissing.appendChild(poly);
          }
        }
      }
    }
  } catch { /* 缺口提示失败不影响棋盘 */ }

  // ③ 三条轴的高亮（dashoffset = 全长 × (1 − cov)）✓ —— 值没变就不写属性 ✓
  const cov = tangramCoverage(state);
  const dashes = [[cov.vert, 100], [cov.horz, 100], [cov.diag, 141.42]];
  const dashEls = _boardDashEls();
  for (let i = 0; i < dashes.length; i++) {
    const el = dashEls[i];
    if (!el) continue;
    const [c, len] = dashes[i];
    const v = String(len * (1 - Math.min(1, Math.max(0, c))));
    if (el.dataset.tgDash !== v) { el.dataset.tgDash = v; el.setAttribute("stroke-dashoffset", v); }
  }
}

/** 三条高亮线的元素引用（查一次；节点被换掉/断开就重查）✓ */
let _dashElMemo = null;
function _boardDashEls() {
  if (_dashElMemo && _dashElMemo.every((e) => e && e.isConnected !== false)) return _dashElMemo;
  _dashElMemo = ["tg-cov-vert", "tg-cov-horz", "tg-cov-diag"].map((id) => document.getElementById(id));
  return _dashElMemo;
}

/** 小三角顶点（与 `tangram.js` 的表示一致）✓ */
function triVerts(x, y, t) {
  switch (t) {
    case 0: return [[x, y], [x + 1, y], [x + 0.5, y + 0.5]];
    case 1: return [[x + 1, y], [x + 1, y + 1], [x + 0.5, y + 0.5]];
    case 2: return [[x + 1, y + 1], [x, y + 1], [x + 0.5, y + 0.5]];
    default: return [[x, y + 1], [x, y], [x + 0.5, y + 0.5]];
  }
}

/** 绑定拖拽（只绑一次）✓ */
export function bindTangramBoard(state, commit) {
  const svg = svgRoot();
  if (!svg || svg.dataset.dragBound === "1") return false;
  if (!ensureLayers(svg)) return false;
  svg.dataset.dragBound = "1";

  const ptToBoard = (ev) => {
    const r = svg.getBoundingClientRect();
    const vb = svg.viewBox.baseVal;
    const sx = vb.x + ((ev.clientX - r.left) / r.width) * vb.width;
    const sy = vb.y + ((ev.clientY - r.top) / r.height) * vb.height;
    return toBoard(sx, sy);
  };

  svg.addEventListener("pointerdown", (ev) => {
    const state = stRef;
    const poly = ev.target?.closest?.("polygon[data-piece]");
    if (!poly) {
      // ★ 2026-10-22（用户：「点击一次选中，再点一次取消」，空白处同理）✓
      if (selectedId) { selectedId = null; paintTangramBoard(state); }
      return;
    }
    const id = poly.dataset.piece;
    const cfg = placementOf(state?.tangramPlaced, id);
    const [bx, by] = ptToBoard(ev);
    drag = {
      id, grabDx: bx - Number(cfg.dx ?? 0), grabDy: by - Number(cfg.dy ?? 0),
      moved: false, sx: ev.clientX, sy: ev.clientY,
    };
    poly.classList.add("dragging");
    svg.setPointerCapture?.(ev.pointerId);
    ev.preventDefault();
  });

  svg.addEventListener("pointermove", (ev) => {
    if (!drag) return;
    const state = stRef;
    if (Math.abs(ev.clientX - drag.sx) > 3 || Math.abs(ev.clientY - drag.sy) > 3) drag.moved = true;
    const [bx, by] = ptToBoard(ev);
    // 自由拖动：**不吸附**；手动摆位**不检查画布边框**（允许重叠，重叠块标红）✓
    setTangramPlacement(state, drag.id, { dx: bx - drag.grabDx, dy: by - drag.grabDy });
    paintTangramBoard(state);
  });

  const finish = (ev) => {
    if (!drag) return;
    const state = stRef;
    const moved = drag.moved;
    const id = drag.id;
    // ★ 2026-10-22：**没移动 = 点击** ⇒ 切换选中（再点同一块取消 ✓）
    if (!moved) {
      selectedId = selectedId === id ? null : id;
      drag = null;
      svg.releasePointerCapture?.(ev?.pointerId);
      paintTangramBoard(state);
      commit?.();
      return;
    }
    const cfg = placementOf(state?.tangramPlaced, id);
    // 松手：吸附到 0.2 格（`snapPoint` 的半径在 tangram.js 里定）✓
    const [sx, sy] = snapPoint(Number(cfg.dx ?? 0), Number(cfg.dy ?? 0));
    setTangramPlacement(state, id, { dx: sx, dy: sy });
    selectedId = id;                       // 拖动结束后保持选中 ✓（这样 R/F 立刻可用 ✓）
    drag = null;
    svg.releasePointerCapture?.(ev?.pointerId);
    commit?.();
  };
  svg.addEventListener("pointerup", finish);
  svg.addEventListener("pointercancel", finish);

  // 拖拽中**或已选中**按 R / F ⇒ 旋转 / 翻转 ✓
  // ★ 2026-10-22 修（用户：「快捷键旋转/翻转似乎不生效」）——
  //   原来 `if (!drag) return;` ✗ ⇒ **只有按住拖拽时**才响应 ✗
  //   现在：有 `selectedId` 也响应（点一下选中再按 R/F 即可 ✓）
  if (typeof window !== "undefined") {
    window.addEventListener("keydown", (ev) => {
      // 只响应"确实在七巧板面板里、且不是输入/组合键"的 R/F：
      // 否则选中过一块后，Ctrl+R/Ctrl+F 会被 preventDefault（刷新/查找失效），
      // 且切到别的标签页或输入框里按 R/F 还会偷偷改动看不见的板块。
      if (ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey || ev.isComposing) return;
      const t = ev.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/i.test(String(t.tagName || "")))) return;
      if (typeof document !== "undefined") {
        const panel = document.getElementById("panel-tangram");
        if (panel && panel.hidden) return;
      }
      const targetId = drag?.id ?? selectedId;
      if (!targetId) return;
      const state = stRef;
      if (ev.key === "r" || ev.key === "R") {
        const cfg = placementOf(state?.tangramPlaced, targetId);
        transformPieceInPlace(state, targetId, { dRot: 1 });   // ★ 绕**自身中心**旋转 ✓
        paintTangramBoard(state);
        ev.preventDefault();
      } else if (ev.key === "f" || ev.key === "F") {
        const cfg = placementOf(state?.tangramPlaced, targetId);
        transformPieceInPlace(state, targetId, { dFlip: true });   // ★ 绕**自身中心**翻转 ✓
        paintTangramBoard(state);
        ev.preventDefault();
      }
    });
  }
  return true;
}
