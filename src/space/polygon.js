/**
 * space/polygon.js —— 空间膨胀页面的「多边形」几何（**只画形状，不读 state**）
 *
 * 为什么是多边形而不是装饰：
 *   · 六边形雷达 = du1~du6 —— 可重复的 SE 复购**正好 6 条**，一条一个轴；
 *     半径 = log10(等级+1)（外圈刻度 = 六条里最大的「等级+可买」），实心 = 现状，
 *     虚线外圈 = 「把当前 SE 全押这一条能买到的等级」。形状塌下去的角 = 落后的那条。
 *   · 五边形阶梯 = du7~du11 —— ST 单次**正好 5 条**，一条一个顶点；
 *     节点形状/颜色 = 状态（已购 / 可买 / 差 ST / 暂缓 / 未解锁），亮线 = 已购前缀。
 *   · 六边形环 = 目标进度 —— 解锁点 1e1200 → 目标 1e3600 共 2400 个数量级，
 *     均分 6 段（每段 400 个数量级），顺时针填充；中缝的数字是精确值。
 *   ⇒ 三个多边形的边数都**由数据条数决定**，不是拍脑袋的装饰形状。
 *
 * ⚠️ 无外部依赖：原生 SVG + DOM。
 * ⚠️ `document.createElementNS` 不存在时（tools/dom-smoke.mjs 的 DOM 桩）**整块跳过**，
 *    只留纯 HTML 的数字区 —— 页面在桩里照样跑得通，真实浏览器里才有图形。
 * ⚠️ 文本一律用 HTML 覆盖层（不用 SVG <text>）：字体更清楚、可换行、窄屏好缩。
 */

export const SVG_NS = "http://www.w3.org/2000/svg";

/** 坐标保留 2 位小数就够（viewBox 只有 200 单位），属性字符串短 = 写入便宜。 */
const f = (n) => (Math.round(n * 100) / 100).toString();

/** 极坐标 → 直角坐标；角度 0° = 3 点方向，-90° = 12 点方向。 */
export function polar(cx, cy, r, deg) {
  const a = (deg * Math.PI) / 180;
  return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
}

/** 正 n 边形的 points 字符串（12 点方向起、顺时针）。 */
export function polygonPoints(cx, cy, r, n, startDeg = -90) {
  const step = 360 / n;
  const parts = [];
  for (let i = 0; i < n; i++) {
    const p = polar(cx, cy, r, startDeg + i * step);
    parts.push(`${f(p.x)},${f(p.y)}`);
  }
  return parts.join(" ");
}

/** 六个轴各自一个半径（0..1 × R）→ points 字符串。 */
export function radialPoints(cx, cy, R, radii, startDeg = -90) {
  const n = radii.length;
  const step = 360 / n;
  const parts = [];
  for (let i = 0; i < n; i++) {
    const p = polar(cx, cy, R * Math.max(0, Math.min(1, radii[i] ?? 0)), startDeg + i * step);
    parts.push(`${f(p.x)},${f(p.y)}`);
  }
  return parts.join(" ");
}

/**
 * 环的一段（正 n 边形环的第 i 条边）：外边两点 + 内边两点围成的梯形。
 * t0/t1 是沿这条边的比例（留一点缝，段与段之间才分得开）。
 */
export function ringSegmentPath(i, n, { cx, cy, rOut, rIn, t0 = 0.07, t1 = 0.93, startDeg = -90 }) {
  if (!(t1 > t0)) return "";
  const step = 360 / n;
  const a0 = startDeg + i * step;
  const a1 = a0 + step;
  const lerp = (p, q, t) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
  const o0 = lerp(polar(cx, cy, rOut, a0), polar(cx, cy, rOut, a1), t0);
  const o1 = lerp(polar(cx, cy, rOut, a0), polar(cx, cy, rOut, a1), t1);
  const i1 = lerp(polar(cx, cy, rIn, a0), polar(cx, cy, rIn, a1), t1);
  const i0 = lerp(polar(cx, cy, rIn, a0), polar(cx, cy, rIn, a1), t0);
  return `M${f(o0.x)} ${f(o0.y)}L${f(o1.x)} ${f(o1.y)}L${f(i1.x)} ${f(i1.y)}L${f(i0.x)} ${f(i0.y)}Z`;
}

// ── DOM 小工具（与 page.js 的 h() 同构，但这里允许 SVG） ──────────────
function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = String(text);
  return n;
}

function svg(tag, attrs) {
  const n = typeof document.createElementNS === "function"
    ? document.createElementNS(SVG_NS, tag)
    : null;
  if (!n) return null;
  for (const [k, v] of Object.entries(attrs ?? {})) n.setAttribute(k, String(v));
  return n;
}

/** 图形能不能画（真实浏览器 yes；dom-smoke 的 DOM 桩 no）。 */
export function polygonSupported() {
  return typeof document !== "undefined" && typeof document.createElementNS === "function";
}

/** 覆盖层标签：按角度摆到画布外圈（百分比定位，跟着画布缩放）。 */
function placeLabel(node, cx, cy, r, deg) {
  const p = polar(cx, cy, r, deg);
  node.style.left = `${f((p.x / 200) * 100)}%`;
  node.style.top = `${f((p.y / 200) * 100)}%`;
}

// ══════════════════════════════════════════════════════════
// ① 六边形雷达（du1~du6）
// ══════════════════════════════════════════════════════════

const RADAR = { cx: 100, cy: 100, R: 60, labelR: 82 };

/**
 * 建雷达骨架（只跑一次）。返回的句柄交给 updateHexRadar 每帧更新。
 * @param {{id:string,name:string}[]} axes 六条轴（顺序 = 配置顺序）
 */
export function buildHexRadar(parent, axes) {
  const box = el("div", "space-poly space-poly--radar");
  const canvas = el("div", "space-poly-canvas");
  const root = svg("svg", { viewBox: "0 0 200 200", class: "space-poly-svg", "aria-hidden": "true" });
  const h = { box, canvas, root, axes, now: null, ref: null, dots: [], labels: [], lv: [], supported: !!root };

  if (root) {
    const g = svg("g", { class: "sp-grid" });
    for (const k of [1 / 3, 2 / 3, 1]) {
      const ring = svg("polygon", {
        class: k === 1 ? "sp-grid-ring sp-grid-ring--outer" : "sp-grid-ring",
        points: polygonPoints(RADAR.cx, RADAR.cy, RADAR.R * k, 6),
      });
      if (ring) g.appendChild(ring);
    }
    for (let i = 0; i < 6; i++) {
      const p = polar(RADAR.cx, RADAR.cy, RADAR.R, -90 + i * 60);
      const line = svg("line", { class: "sp-grid-axis", x1: RADAR.cx, y1: RADAR.cy, x2: f(p.x), y2: f(p.y) });
      if (line) g.appendChild(line);
    }
    root.appendChild(g);
    h.ref = svg("polygon", { class: "sp-radar-ref", points: "" });
    h.now = svg("polygon", { class: "sp-radar-now", points: "" });
    if (h.ref) root.appendChild(h.ref);
    if (h.now) root.appendChild(h.now);
    for (let i = 0; i < 6; i++) {
      const dot = svg("circle", { class: "sp-radar-dot", r: 2.6, cx: RADAR.cx, cy: RADAR.cy });
      if (dot) { root.appendChild(dot); h.dots.push(dot); }
    }
    canvas.appendChild(root);
  }

  // 标签层（HTML）：轴名 + 等级；即使没有 SVG（桩环境）也照常显示数字
  const layer = el("div", "space-poly-labels");
  axes.forEach((a, i) => {
    const lab = el("div", "sp-label");
    lab.appendChild(el("b", "sp-label-id", a.id));
    const lv = el("span", "sp-label-lv", "Lv 0");
    lab.appendChild(lv);
    placeLabel(lab, RADAR.cx, RADAR.cy, RADAR.labelR, -90 + i * 60);
    layer.appendChild(lab);
    h.labels.push(lab);
    h.lv.push(lv);
  });
  canvas.appendChild(layer);
  box.appendChild(canvas);
  box.appendChild(el("p", "space-poly-cap",
    "实心 = 当前等级 ｜ 虚线外圈 = 把当前 SE 全押这一条能买到的等级 ｜ 半径按 log10(等级+1)"));
  if (parent) parent.appendChild(box);
  return h;
}

/**
 * 每帧更新（值没变就什么都不写）。
 * @param {ReturnType<typeof buildHexRadar>} h
 * @param {{level:number, afford:number, ref:number}[]} axes 与建图同序
 * @param {number} maxRef 六条里最大的 ref（外圈刻度）
 */
export function updateHexRadar(h, axes, maxRef) {
  if (!h) return;
  const scale = Math.max(1, Number(maxRef) || 0);
  const denom = Math.log10(scale + 1);
  const now = [];
  const ref = [];
  for (const a of axes) {
    now.push(denom > 0 ? Math.log10(Math.max(0, a.level) + 1) / denom : 0);
    ref.push(denom > 0 ? Math.log10(Math.max(0, a.ref) + 1) / denom : 0);
  }
  if (h.supported) {
    const nowPts = radialPoints(RADAR.cx, RADAR.cy, RADAR.R, now);
    const refPts = radialPoints(RADAR.cx, RADAR.cy, RADAR.R, ref);
    if (h.now && h.now.getAttribute("points") !== nowPts) h.now.setAttribute("points", nowPts);
    if (h.ref && h.ref.getAttribute("points") !== refPts) h.ref.setAttribute("points", refPts);
    now.forEach((r, i) => {
      const dot = h.dots[i];
      if (!dot) return;
      const p = polar(RADAR.cx, RADAR.cy, RADAR.R * r, -90 + i * 60);
      const cx = f(p.x), cy = f(p.y);
      if (dot.getAttribute("cx") !== cx) dot.setAttribute("cx", cx);
      if (dot.getAttribute("cy") !== cy) dot.setAttribute("cy", cy);
    });
  }
  axes.forEach((a, i) => {
    const text = `Lv ${Math.max(0, Math.floor(a.level))}`;
    const node = h.lv[i];
    if (node && node.textContent !== text) node.textContent = text;
  });
}

// ══════════════════════════════════════════════════════════
// ② 五边形阶梯（du7~du11）
// ══════════════════════════════════════════════════════════

const LADDER = { cx: 100, cy: 100, R: 56, node: 15, labelR: 84 };

/** 正五边形节点（尖朝上）。 */
function nodePoints(cx, cy, r) {
  return polygonPoints(cx, cy, r, 5, -90);
}

/** @param {{id:string,name:string}[]} nodes 五条 ST 单次（顺序 = 配置顺序） */
export function buildPentaLadder(parent, nodes) {
  const box = el("div", "space-poly space-poly--ladder");
  const canvas = el("div", "space-poly-canvas");
  const root = svg("svg", { viewBox: "0 0 200 200", class: "space-poly-svg", "aria-hidden": "true" });
  const h = { box, canvas, root, nodes, track: null, owned: null, polys: [], labels: [], supported: !!root };

  if (root) {
    h.track = svg("polygon", { class: "sp-lad-track", points: polygonPoints(LADDER.cx, LADDER.cy, LADDER.R, 5) });
    h.owned = svg("polyline", { class: "sp-lad-owned", points: "" });
    if (h.track) root.appendChild(h.track);
    if (h.owned) root.appendChild(h.owned);
    nodes.forEach((_, i) => {
      const p = polar(LADDER.cx, LADDER.cy, LADDER.R, -90 + i * 72);
      const poly = svg("polygon", { class: "sp-node", points: nodePoints(p.x, p.y, LADDER.node) });
      if (poly) { root.appendChild(poly); h.polys.push(poly); }
    });
    canvas.appendChild(root);
  }

  const layer = el("div", "space-poly-labels");
  nodes.forEach((n, i) => {
    const lab = el("div", "sp-label sp-label--ladder");
    lab.appendChild(el("b", "sp-label-id", n.id));
    lab.appendChild(el("span", "sp-label-name", n.name));
    const st = el("span", "sp-label-st", "");
    lab.appendChild(st);
    placeLabel(lab, LADDER.cx, LADDER.cy, LADDER.labelR, -90 + i * 72);
    layer.appendChild(lab);
    h.labels.push({ lab, st });
  });
  canvas.appendChild(layer);
  box.appendChild(canvas);
  box.appendChild(el("p", "space-poly-cap",
    "亮线 = 已购节点连线 ｜ 实心 = 已购 ｜ 亮边 = 现在买得起 ｜ 虚线 = 本阶段暂缓"));
  if (parent) parent.appendChild(box);
  return h;
}

const STATUS_TEXT = {
  owned: "已购", ready: "可买", poor: "差 ST", deferred: "暂缓", locked: "未解锁",
};

/** @param {{status:string}[]} nodes 与建图同序 */
export function updatePentaLadder(h, nodes) {
  if (!h) return;
  nodes.forEach((n, i) => {
    const lab = h.labels[i];
    if (!lab) return;
    const text = STATUS_TEXT[n.status] ?? "";
    if (lab.st.textContent !== text) lab.st.textContent = text;
    const cls = `sp-label sp-label--ladder sp-label--${n.status}`;
    if (lab.lab.className !== cls) lab.lab.className = cls;
    const poly = h.polys[i];
    if (poly) {
      const pc = `sp-node sp-node--${n.status}`;
      if (poly.getAttribute("class") !== pc) poly.setAttribute("class", pc);
    }
  });
  if (!h.supported || !h.owned) return;
  // 五条 ST 单次互相独立，不是顺序解锁链：只连接真正已购的节点，绝不能把中间的未购/暂缓节点点亮。
  const pts = [];
  nodes.forEach((n, i) => {
    if (n.status !== "owned") return;
    const p = polar(LADDER.cx, LADDER.cy, LADDER.R, -90 + i * 72);
    pts.push(`${f(p.x)},${f(p.y)}`);
  });
  const str = pts.length > 1 ? pts.join(" ") : "";
  if (h.owned.getAttribute("points") !== str) h.owned.setAttribute("points", str);
}

// ══════════════════════════════════════════════════════════
// ③ 六边形环（目标进度：6 段 × 400 个数量级）
// ══════════════════════════════════════════════════════════

const RING = { cx: 100, cy: 100, rOut: 94, rIn: 62, n: 6 };

export function buildHexRing(parent) {
  const box = el("div", "space-ring");
  const canvas = el("div", "space-poly-canvas space-poly-canvas--ring");
  const root = svg("svg", { viewBox: "0 0 200 200", class: "space-poly-svg", "aria-hidden": "true" });
  const h = { box, canvas, root, tracks: [], fills: [], pct: null, sub: null, supported: !!root };

  if (root) {
    const gt = svg("g", { class: "sp-ring-track" });
    const gf = svg("g", { class: "sp-ring-fill" });
    for (let i = 0; i < RING.n; i++) {
      const t = svg("path", { class: "sp-seg", d: ringSegmentPath(i, RING.n, { ...RING }) });
      const fl = svg("path", { class: "sp-seg-fill", d: "" });
      if (t) { gt.appendChild(t); h.tracks.push(t); }
      if (fl) { gf.appendChild(fl); h.fills.push(fl); }
    }
    root.appendChild(gt);
    root.appendChild(gf);
    canvas.appendChild(root);
  }

  const center = el("div", "space-ring-center");
  h.pct = el("b", "space-ring-pct", "0.0%");
  h.sub = el("span", "space-ring-sub", "");
  center.appendChild(h.pct);
  center.appendChild(h.sub);
  canvas.appendChild(center);
  box.appendChild(canvas);
  if (parent) parent.appendChild(box);
  return h;
}

/**
 * @param {ReturnType<typeof buildHexRing>} h
 * @param {number[]} segments 6 段各自的完成度 0..1
 * @param {string} pctText 中缝的百分比文本
 * @param {string} subText 中缝第二行（当前 EP）
 */
export function updateHexRing(h, segments, pctText, subText) {
  if (!h) return;
  if (h.pct && h.pct.textContent !== pctText) h.pct.textContent = pctText;
  if (h.sub && h.sub.textContent !== subText) h.sub.textContent = subText;
  if (!h.supported) return;
  segments.forEach((p, i) => {
    const node = h.fills[i];
    if (!node) return;
    const t0 = 0.07;
    const d = ringSegmentPath(i, RING.n, { ...RING, t0, t1: t0 + (0.93 - t0) * Math.max(0, Math.min(1, p)) });
    if (node.getAttribute("d") !== d) node.setAttribute("d", d);
  });
}
