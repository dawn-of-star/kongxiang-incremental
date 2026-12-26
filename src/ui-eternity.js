/**
 * ui-eternity.js —— 永恒面板的渲染（永恒升级 + 8 条里程碑）
 *
 * ★ 2026 模块化：从 ui.js 抽出的**独立面板渲染器**。
 *   · DOM 缓存/去重/格式化一律来自 `./ui-core.js`（本文件不定义地基）
 *   · 只被 `ui.js` 的 render() 调用（单向依赖）
 */

import { ETERNITY_MILESTONES, ETERNITY_UPGRADES, em2BonusMult, em5IpMult, epMultAffordableIn, epMultFactor, epMultPriceAt, hasEternityMilestone } from "./config.js";
import { D } from "./formulas.js";
import { $, el, fmt } from "./ui-core.js";

export function renderEternityUpgrades(state) {
  const lv = Math.max(0, Number(state.epMultLevel ?? 0) || 0);
  const f = epMultFactor(state);
  const price = epMultPriceAt(lv);
  const ep = state.eternityPoints ?? D(0);
  const can = ep.gte(price);
  const nextF = f.mul(ETERNITY_UPGRADES.epMult.effectMult);

  if (el["eternity-upg-epMult-lv"]) el["eternity-upg-epMult-lv"].textContent = `Lv ${lv}`;
  if (el["eternity-upg-epMult-desc"]) {
    el["eternity-upg-epMult-desc"].textContent = lv > 0
      ? `最终获得的永恒点 ×${fmt(f, 0)}（下一级 ×${fmt(nextF, 0)}）`
      : ETERNITY_UPGRADES.epMult.desc;
  }
  if (el["eternity-upg-epMult-cost"]) {
    el["eternity-upg-epMult-cost"].textContent = `花费 ${fmt(price, 0)} 永恒点`;
  }
  // ★ 2026-12：一次调用（原来显示与按钮可用判断各调一次 `epMultAffordableIn` ✓）
  const affordable = epMultAffordableIn(lv, ep);
  if (el["max-eternity-upg-epMult-n"]) {
    el["max-eternity-upg-epMult-n"].textContent = fmt(affordable, 0);
  }
  const b = el["btn-eternity-upg-epMult"];
  if (b) {
    b.classList.toggle("affordable", can);
    b.disabled = !can;
  }
  const bm = el["btn-max-eternity-upg-epMult"];
  if (bm) bm.disabled = !(affordable > 0);
}

/**
 * ★★★ 2026（用户 2026 重写的规则）：**暗物质面板**（暗能量的第二个子页）。
 *
 * 守「显示 == 实发」：**每一项都调 `config.js` 的唯一入口**，UI 自己不算任何数：
 *   `darkMatterCount` / `darkMatterPriceAt` / `darkMatterAffordableIn` /
 *   `secondTransmuterSpeed` / `darkMatterTargetMult` / `darkMatterEffectMult` / `darkMatterAdditiveTerm`
 *   （本项目在"显示 ≠ 实发"上栽过 4 次，所以这条是硬纪律 ✓）
 *
 * ⚠️ 它必须**无条件刷新**：解锁判据是 `eternityCount >= 4`（em4），
 *   而 `renderDe` 那段会因"相变仪本轮未解锁"提前 return ⇒ 放进去就会被跳过 ✗
 *   （与 `renderSpanLayer` 同一个坑，见那边的说明）
 */
/**
 * ★ 2026-12：里程碑的 DOM 节点查一次就存下来
 *   （原来每帧 `document.getElementById` ×16 —— 真浏览器 CPU profile 里 getElementById 是
 *   页面前几名的自耗时函数 ✓；这些节点由 initUI 的 buildEternityMilestones 一次建好）
 */
let _msRows = null;
function eternityMilestoneRows() {
  if (_msRows) return _msRows;
  const rows = [];
  for (const m of ETERNITY_MILESTONES) {
    const node = document.getElementById(`ems-${m.id}`);
    if (!node) continue;
    // ★ 2026-12-26（MiniMax-M4）：desc 里的 **强调**（em7）原来会原样显示成星号 ✗ ⇒ 一次性转成 <b>
    //   先转义再替换（desc 来自 config，不是玩家输入）；只在首次建表时跑一次 ✓
    const txt = node.querySelector?.(".txt");
    if (txt && String(txt.textContent ?? "").includes("**")) {
      txt.innerHTML = String(txt.textContent)
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
    }
    rows.push({ m, node, need: document.getElementById(`ems-${m.id}-need`) });
  }
  if (rows.length) _msRows = rows;
  return rows;
}

export function renderEternityMilestones(state) {
  const box = el["eternity-milestone-list"];
  if (!box) return;
  let doneCount = 0;
  let nextFound = false;
  for (const { m, node, need } of eternityMilestoneRows()) {
    const reached = hasEternityMilestone(state, m.id);
    if (reached) doneCount++;
    const isNext = !reached && !nextFound;
    if (isNext) nextFound = true;
    node.classList.toggle("done", reached);
    node.classList.toggle("next", isNext);
    // `pending` 的条目**即使达成也标成待实装**（避免"拿到了却没效果"的误解）
    node.classList.toggle("pending", m.pending === true);
    if (need) {
      if (m.pending) need.textContent = reached ? `已达成 · 待实装` : `第 ${m.need} 次永恒 · 待实装`;
      else if (m.id === "em5" && reached) need.textContent = `已达成 · 当前 ×${fmt(em5IpMult(state), 2)}`;
      // ★★★ 2025：em2 已实装 ⇒ 显示**当前加成倍数**（与 em5 同一套做法）✓
      //   ⚠️ 倍率走唯一入口 `em2BonusMult`，UI 不许自己判 `eternityCount >= 2` ✗
      else if (m.id === "em2" && reached) need.textContent = `已达成 · 加成 ×${fmt(em2BonusMult(state), 0)}`;
      else need.textContent = reached ? "已达成" : `第 ${m.need} 次永恒`;
    }
    // ⚠️ pending **不再是 true** 的条目要把旧 title 清掉 ——
    //   否则 em2 会**一直挂着**"等 neko 上线"的过期解释 ✗（它现在已实装）
    if (m.pending) { if (node.title !== (m.pendingWhy ?? "")) node.title = m.pendingWhy ?? ""; }
    else if (node.title) node.title = "";
  }
  if (el["eternity-ms-badge"]) el["eternity-ms-badge"].textContent = `${doneCount} / ${ETERNITY_MILESTONES.length}`;
}

/** 虚空科技的父标签 / 子页映射（子页激活时父标签也要亮着） */
