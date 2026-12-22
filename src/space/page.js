/**
 * space/page.js —— 空间膨胀页面（**已接线**）
 *
 * SE / ST、挑战进出、du1~du11 购买与效果都走引擎；本文件只负责渲染与按钮。
 * du8 / du10 按设计暂缓（价格侧），du7 的自动化开关在梦想页。
 *
 * ★ 2026-12-22（多边形 UI 轮）—— 这一版只改「怎么画」，**一个数值公式都没动**：
 *   ① 三个多边形（几何在 `polygon.js`，数值在 `view.js`）：
 *        六边形雷达 = du1~du6（6 条 SE 复购 ⇒ 6 个轴）
 *        五边形阶梯 = du7~du11（5 条 ST 单次 ⇒ 5 个顶点）
 *        六边形环   = 目标进度（1e1200 → 1e3600 均分 6 段，每段 400 个数量级）
 *   ② 可读性：长说明拆成可扫的 chip；du 卡片给出**当前效果实值**与「可买 N 级」；
 *      SE / ST 两张货币卡补上**速率与代入当前值的公式**（原来只有余额）。
 *   ③ 兼容性：#space-root 与全部既有动态 id / class / ARIA 一律保留，
 *      新增的 id 全部以 `space-` 开头；按钮仍是唯一购买入口。
 */
import Decimal from "../../dist/break_eternity.esm.js";
import { markPageUnlocked } from "../config.js";
import { startSpaceChallenge } from "../engine.js";
import {
  buySpaceUpgrade, spaceCanBuy, spaceUpgradeCost, spaceUpgradeLevel,
} from "./upgrades.js";
import { exitSpaceChallenge } from "./core.js";
import { fmt, sci } from "../ui-core.js";
import { SPACE_DESIGN, SPACE_UPGRADES } from "./config.js";
import {
  spaceEffectNow, spaceFormulaText, spaceGoalView, spaceLadderView, spaceRadarView,
  spaceSeView, spaceStRateView, spaceViewState,
} from "./view.js";
import {
  buildHexRadar, buildHexRing, buildPentaLadder,
  updateHexRadar, updateHexRing, updatePentaLadder,
} from "./polygon.js";

const D = (x) => new Decimal(x ?? 0);
const cardRefs = new Map();
let built = false;
let lastState = null;
let progressBar = null;
let progressFill = null;
let challengeBtn = null;
const textCache = new Map();
let lastPct = null;
let flyoutEl = null;
let flyoutUnlocked = null;
let challengeCache = null;

// ── 多边形句柄 + 「值没变就不重算」的签名 ──────────────────────────
let radar = null;
let ladder = null;
let ring = null;
let radarSig = null;
let radarSeObj = null;
let radarView = null;
const affordById = new Map();

const FORMULA = spaceFormulaText();
const SE_LIST = SPACE_UPGRADES.filter((u) => u.currency === "se");
const ST_LIST = SPACE_UPGRADES.filter((u) => u.currency === "st");
const GOAL_MID_TEXT = `中点 ${sci(D(10).pow(
  D(SPACE_DESIGN.unlockEp).log10().add(D(SPACE_DESIGN.targetEp).log10()).div(2),
))}`;

function h(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = String(text);
  return n;
}

function currencyCard(label, id, hint, kind) {
  const box = h("div", `space-cur space-cur--${kind}`);
  box.appendChild(h("span", "space-cur-label", label));
  const val = h("b", "space-cur-value", "0");
  val.id = id;
  box.appendChild(val);
  const rate = h("span", "space-cur-rate", "");
  rate.id = `${id}-rate`;
  box.appendChild(rate);
  const sub = h("small", "space-cur-sub", "");
  sub.id = `${id}-sub`;
  box.appendChild(sub);
  const formula = h("small", "space-cur-formula", "");
  formula.id = `${id}-formula`;
  box.appendChild(formula);
  box.appendChild(h("small", "space-cur-hint", hint));
  return box;
}

function statusCard(title, id, extraCls) {
  const box = h("div", `space-status-card${extraCls ? ` ${extraCls}` : ""}`);
  const head = h("div", "space-status-head");
  head.appendChild(h("h3", null, title));
  const badge = h("span", "badge space-badge", "测试中");
  badge.id = id;
  head.appendChild(badge);
  box.appendChild(head);
  return box;
}

function kvLine(label, id) {
  const row = h("div", "space-kv");
  row.appendChild(h("span", null, label));
  const val = h("b", null, "0");
  val.id = id;
  row.appendChild(val);
  return row;
}

/** 目标卡：六边形环（形）+ 数字与 log 标尺（数）。 */
function goalCard() {
  const box = statusCard("本阶段目标", "space-target-badge", "space-goal");
  const body = h("div", "space-goal-body");
  ring = buildHexRing(body);

  const info = h("div", "space-goal-info");
  info.appendChild(h("div", "space-kv", `空间膨胀目标：EP ≥ ${sci(D(SPACE_DESIGN.targetEp))}`));
  const grid = h("div", "space-kv-grid");
  grid.appendChild(kvLine("当前 EP", "space-ep-now"));
  grid.appendChild(kvLine("IP 峰值", "space-ip-peak"));
  grid.appendChild(kvLine("距目标", "space-goal-left"));
  grid.appendChild(kvLine("每段", "space-goal-seg"));
  info.appendChild(grid);

  const bar = h("div", "space-progress");
  bar.setAttribute("role", "progressbar");
  bar.setAttribute("aria-label", "空间膨胀目标进度");
  bar.setAttribute("aria-valuemin", "0");
  bar.setAttribute("aria-valuemax", "100");
  bar.setAttribute("aria-valuenow", "0");
  progressBar = bar;
  const barFill = h("div", "space-progress-fill");
  barFill.id = "space-ep-progress";
  progressFill = barFill;
  bar.appendChild(barFill);
  info.appendChild(bar);
  const ticks = h("div", "space-progress-ticks");
  ticks.appendChild(h("span", null, `解锁 ${sci(D(SPACE_DESIGN.unlockEp))}`));
  const mid = h("span", null, "");
  mid.id = "space-goal-mid";
  ticks.appendChild(mid);
  ticks.appendChild(h("span", null, `目标 ${sci(D(SPACE_DESIGN.targetEp))}`));
  info.appendChild(ticks);

  body.appendChild(info);
  box.appendChild(body);
  return box;
}

/** 挑战卡：规则 + ^0.5 的**实时对照**（ST 速率，全额 vs 挑战内）。 */
function challengeCard() {
  const box = statusCard("挑战模式", "space-challenge-badge", "space-chal");
  box.appendChild(h("div", "space-kv",
    "进入后：所有最终收益 ^0.5 ｜ 可随时退出 ｜ 不改价格/门槛/上限"));
  const chalLine = h("div", "space-status-line", "当前：未进入");
  chalLine.id = "space-challenge-line";
  box.appendChild(chalLine);

  const cmp = h("div", "space-cmp");
  const row = (label, id) => {
    const r = h("div", "space-cmp-row");
    r.appendChild(h("span", null, label));
    const v = h("b", null, "0");
    v.id = id;
    r.appendChild(v);
    return r;
  };
  cmp.appendChild(row("ST 速率 · 全额", "space-cmp-full"));
  cmp.appendChild(row("ST 速率 · 挑战内 ^0.5", "space-cmp-in"));
  cmp.appendChild(h("p", "space-cmp-note",
    "按字面 ^0.5：速率 >1 时降低，<1 时反而升高；这不是 ×0.5。"));
  box.appendChild(cmp);

  const chalBtn = h("button", "btn space-challenge-btn", "进入挑战");
  challengeBtn = chalBtn;
  chalBtn.id = "space-challenge-btn";
  chalBtn.type = "button";
  chalBtn.disabled = true;
  chalBtn.title = "需要 EP 1e1200";
  chalBtn.addEventListener("click", () => {
    if (!lastState) return;
    const result = lastState.space?.challenge === true
      ? exitSpaceChallenge(lastState)
      : startSpaceChallenge(lastState);
    if (result?.ok) renderSpace(lastState);
  });
  box.appendChild(chalBtn);
  return box;
}

function upgradeCard(u) {
  const box = h("div", `space-upg space-upg--${u.currency}` + (u.deferred ? " space-upg--deferred" : ""));
  const head = h("div", "space-upg-head");
  head.appendChild(h("span", "space-upg-id", u.id));
  head.appendChild(h("b", "space-upg-name", u.name));
  const lv = h("span", "space-upg-lv", u.repeatable ? "Lv 0" : "未购买");
  head.appendChild(lv);
  box.appendChild(head);
  box.appendChild(h("div", "space-upg-slot", `落点：${u.slot}`));

  const eff = h("div", "space-upg-effect");
  eff.appendChild(h("span", "space-upg-formula", u.effect));
  const now = h("b", "space-upg-now", "");
  eff.appendChild(now);
  box.appendChild(eff);

  box.appendChild(h("div", "space-upg-desc", u.desc));
  const meta = h("div", "space-upg-meta");
  const cost = h("span", "space-upg-cost", u.cost);
  meta.appendChild(cost);
  const afford = h("span", "space-upg-afford", "");
  meta.appendChild(afford);
  box.appendChild(meta);

  const btn = h("button", "btn space-upg-btn", u.deferred ? "暂缓（IP 禁令）" : "购买");
  btn.id = `space-btn-${u.id}`;
  btn.type = "button";
  btn.disabled = true;
  btn.title = u.deferred ? u.deferredReason : "";
  btn.addEventListener("click", () => {
    if (!lastState || u.deferred) return;
    const r = buySpaceUpgrade(lastState, u.id);
    if (r.ok) renderSpace(lastState);
  });
  box.appendChild(btn);
  cardRefs.set(u.id, { box, lv, btn, cost, now, afford, last: {} });
  return box;
}

/** 一组 du：左边多边形，右边卡片网格（窄屏自动上下叠）。 */
function familySection(title, polyKind, list, listId) {
  const wrap = h("section", "space-family");
  wrap.appendChild(h("h2", "space-section-title", title));
  const body = h("div", "space-family-body");
  const polyBox = h("div", "space-family-poly");
  if (polyKind === "radar") radar = buildHexRadar(polyBox, list);
  else ladder = buildPentaLadder(polyBox, list);
  body.appendChild(polyBox);
  const grid = h("div", "space-upgrade-grid");
  grid.id = listId;
  for (const u of list) grid.appendChild(upgradeCard(u));
  body.appendChild(grid);
  wrap.appendChild(body);
  return wrap;
}

function buildHead(root) {
  const head = h("div", "space-head");
  const intro = h("div", "space-intro");
  const title = h("p", "rule");
  title.appendChild(h("b", null, "空间膨胀"));
  title.appendChild(h("span", "space-title-sep", "  ——  "));
  const badge = h("span", "badge space-badge", "测试中");
  badge.id = "space-page-badge";
  title.appendChild(badge);
  intro.appendChild(title);

  // 规则从「一整段小字」拆成可扫的 chip：关键词加粗，一眼能数清有几条。
  const chips = h("ul", "space-chips");
  for (const [k, v] of [
    ["解锁", `EP ≥ ${sci(D(SPACE_DESIGN.unlockEp))}`],
    ["挑战内", "所有最终收益 ^0.5"],
    ["退出后", "收益恢复全额"],
    ["SE", "只在挑战内按 IP 峰值结算"],
    ["ST", "基础公式取上一轮 SE"],
  ]) {
    const li = h("li", "space-chip");
    li.appendChild(h("b", null, k));
    li.appendChild(h("span", null, v));
    chips.appendChild(li);
  }
  intro.appendChild(chips);
  intro.appendChild(h("p", "note",
    "实测 EP 1e1296，本阶段目标重定为 1e3600；挑战、SE/ST、du1~6/9/11 与 du7 自动化已接。"));
  head.appendChild(intro);

  const curs = h("div", "space-currencies");
  curs.appendChild(currencyCard("膨胀点数 SE", "space-se", "挑战内 IP 峰值结算", "se"));
  curs.appendChild(currencyCard("膨胀时间 ST", "space-st", "由全局加成主动生产", "st"));
  head.appendChild(curs);
  root.appendChild(head);
}

function build() {
  if (built) return;
  const root = document.getElementById("space-root");
  if (!root) return;

  buildHead(root);

  const statusRow = h("div", "space-status-row");
  statusRow.appendChild(challengeCard());
  statusRow.appendChild(goalCard());
  root.appendChild(statusRow);

  root.appendChild(familySection("SE 复购 · du1~du6", "radar", SE_LIST, "space-se-list"));
  root.appendChild(familySection("ST 单次 · du7~du11", "ladder", ST_LIST, "space-st-list"));

  const note = h("p", "note space-footnote");
  note.textContent = "du1~du6 用 SE 复购；du9/du11 用 ST 单次；du7 是单次解锁 du1~du6 自动化（开关在梦想页）。"
    + " du11 是单次 1e5 ST，用当前 ST 把有效 DE 倍率的削弱下限从 0.3 抬向 0.95（不会到 1）。";
  root.appendChild(note);

  built = true;
}

function setText(id, value) {
  const s = String(value);
  if (textCache.get(id) === s) return;
  const n = document.getElementById(id);
  if (!n) return;
  if (n.textContent !== s) n.textContent = s;
  textCache.set(id, s);
}

/** 只在该字段与上次写入不同时改 DOM（稳定状态下 0 次写）。 */
function pin(ref, key, node, prop, value) {
  if (ref.last[key] === value) return;
  ref.last[key] = value;
  if (node[prop] !== value) node[prop] = value;
}

/**
 * 每帧刷新（只改文本/进度，不重建）。
 * @param {object} state 主 state；没有空间字段时按 0 / 未解锁显示，不报错。
 */
export function renderSpace(state) {
  if (typeof document === "undefined") return;
  build();
  if (!built || !state) return;
  lastState = state;

  const sp = state.space ?? {};
  // 展示口径：IP/EP 取历史峰值，避免达成目标后因挑战/永恒重置把「已达成」翻回「进行中」。
  const view = spaceViewState(state);
  const { se, st, ep, bestIp, challenge, unlocked } = view;
  const unlockEp = D(SPACE_DESIGN.unlockEp);
  if (unlocked && state.pageUnlocked?.space !== true) markPageUnlocked(state, "space");

  // 解锁点是 EP ≥ 1e1200，不是第一次永恒：flyout 保留可见，但未达成时锁住。
  flyoutEl ??= document.getElementById("flyout-eternity-space");
  if (flyoutEl && flyoutUnlocked !== unlocked) {
    flyoutUnlocked = unlocked;
    flyoutEl.classList.toggle("locked", !unlocked);
    flyoutEl.setAttribute("aria-disabled", unlocked ? "false" : "true");
    if (unlocked) {
      if (typeof flyoutEl.removeAttribute === "function") flyoutEl.removeAttribute("title");
      else flyoutEl.title = "";
    } else {
      flyoutEl.title = `尚未解锁：需要永恒点达到 ${sci(unlockEp)}`;
    }
  }

  if (challengeBtn) {
    const next = {
      disabled: !unlocked,
      textContent: challenge ? "退出挑战" : "进入挑战",
      title: !unlocked
        ? `需要永恒点达到 ${sci(unlockEp)}`
        : challenge
          ? "退出后最终收益恢复全额；已结算 SE 保留"
          : "进入时自动执行一次永恒重置（保留七巧板 / 暗物质）",
    };
    if (!challengeCache || Object.keys(next).some((k) => challengeCache[k] !== next[k])) {
      challengeCache = next;
      Object.assign(challengeBtn, next);
    }
    const canEnter = unlocked;
    if (challengeCache.canEnter !== canEnter) {
      challengeCache.canEnter = canEnter;
      challengeBtn.classList.toggle("affordable", canEnter);
    }
  }

  // ── 货币卡：余额 + 速率 + 代入当前值的公式 ─────────────────────────
  const seView = spaceSeView(state);
  setText("space-se", fmt(se, 0));
  setText("space-se-rate", seView.inChallenge
    ? `本轮挑战已结算 +${fmt(seView.earned, 0)} SE`
    : "未在挑战中 · 此刻不结算 SE");
  setText("space-se-sub", seView.inChallenge && seView.ipPeak.gt(0)
    ? `IP 峰值 ${sci(seView.ipPeak)} ⇒ 结算目标 ${sci(seView.target)} SE`
    : `进入挑战后按 IP 峰值结算 ｜ ${FORMULA.seStep}`);
  setText("space-se-formula", FORMULA.se);

  const stView = spaceStRateView(state);
  setText("space-st", fmt(st, 2));
  setText("space-st-rate", `+${fmt(stView.rate, 2)}/秒${challenge ? "（挑战内 ^0.5）" : ""}`);
  setText("space-st-sub",
    `log10(全局加成) = ${fmt(stView.logGm, 2)} ｜ log10(SE+1) = ${fmt(stView.logSe, 2)}`);
  setText("space-st-formula", FORMULA.st);

  setText("space-challenge-badge", !unlocked ? "未解锁" : (challenge ? "挑战中" : "未进入"));
  setText("space-target-badge", !unlocked ? "未解锁" : (view.targetReached ? "已达成" : "进行中"));
  setText("space-challenge-line", !unlocked
    ? `需要永恒点达到 ${sci(unlockEp)} 后解锁`
    : (challenge ? "当前：挑战中 · 最终收益 ^0.5" : "进入时自动执行一次永恒重置（保留七巧板 / 暗物质）"));
  setText("space-cmp-full", `${fmt(stView.rateFull, 2)}/秒`);
  setText("space-cmp-in", `${fmt(stView.rateIn, 2)}/秒`);

  // ── 目标卡：六边形环 + 数字 + log 标尺（进度从解锁点 1e1200 起算到目标 1e3600）──
  const goal = spaceGoalView(state);
  const pct = view.progressPct;
  const pctText = pct.toFixed(1);
  setText("space-ep-now", fmt(ep, 0));
  setText("space-ip-peak", fmt(bestIp, 0));
  setText("space-goal-left", goal.targetReached ? "已达成" : `还差 ${goal.decadesLeft.toFixed(0)} 个数量级`);
  setText("space-goal-seg", `${goal.decadesPerSegment.toFixed(0)} 个数量级 / 段`);
  setText("space-goal-mid", GOAL_MID_TEXT);
  if (lastPct !== pctText) {
    lastPct = pctText;
    if (progressFill) progressFill.style.width = `${pctText}%`;
    progressBar?.setAttribute("aria-valuenow", pctText);
    updateHexRing(ring, goal.segments, `${pctText}%`, `EP ${sci(view.bestEp)}`);
  }

  // ── du 卡片 ────────────────────────────────────────────────────────
  const levels = sp.upgrades ?? {};
  for (const u of SPACE_UPGRADES) {
    const ref = cardRefs.get(u.id);
    if (!ref) continue;
    const level = spaceUpgradeLevel(state, u.id);
    const owned = !u.repeatable && level > 0;
    const unit = u.currency === "se" ? "SE" : "ST";
    let lvText, costText, btnText, btnTitle, btnDisabled;
    if (u.deferred || u.pending) {
      lvText = u.repeatable ? "Lv 0" : "未购买";
      costText = u.cost;
      btnText = u.deferred ? "暂缓（IP 禁令）" : "效果待接";
      btnTitle = u.deferredReason ?? u.pendingReason ?? "本阶段暂缓";
      btnDisabled = true;
    } else {
      const cost = spaceUpgradeCost(state, u.id);
      lvText = u.repeatable ? `Lv ${fmt(D(level), 0)}` : (owned ? "已购买" : "未购买");
      costText = `${u.repeatable ? "下一级" : "价格"} ${sci(cost)} ${unit}`;
      const can = spaceCanBuy(state, u.id, cost);     // 复用已算价格，避免二次 Decimal.pow
      if (!unlocked) {
        btnText = "未解锁";
        btnDisabled = true;
        btnTitle = `需要永恒点达到 ${sci(unlockEp)}`;
      } else {
        btnText = owned ? "已购买" : can ? `购买 · ${sci(cost)} ${unit}` : `${unit} 不足`;
        btnDisabled = owned || !can;
        btnTitle = owned ? "单次升级已购买"
          : can ? "点击购买"
            : `还差 ${sci(cost.sub(D(u.currency === "se" ? sp.se : sp.st)))} ${unit}`;
      }
    }
    pin(ref, "lv", ref.lv, "textContent", lvText);
    pin(ref, "cost", ref.cost, "textContent", costText);
    pin(ref, "btn", ref.btn, "textContent", btnText);
    pin(ref, "disabled", ref.btn, "disabled", btnDisabled);
    pin(ref, "title", ref.btn, "title", btnTitle);
    // 买得起就点亮（与全站 `.btn.affordable` 同一套信号；原来这里**没接**，玩家看不出哪条能买）
    const lit = !btnDisabled;
    if (ref.last.lit !== lit) {
      ref.last.lit = lit;
      ref.btn.classList.toggle("affordable", lit);
    }
    const aria = `${u.id} ${u.name}：${btnText}`;
    if (ref.last.aria !== aria) {
      ref.last.aria = aria;
      ref.btn.setAttribute("aria-label", aria);
    }
    const ownedClass = !u.repeatable && (levels[u.id] === true || level > 0);
    if (ref.last.owned !== ownedClass) {
      ref.last.owned = ownedClass;
      ref.box.classList.toggle("space-upg--owned", ownedClass);
    }
    // 当前效果实值：等级不变时不重算；du9 还吃量子、du11 还吃 ST，动态项必须纳入签名。
    // （否则买完 du11 或量子变化后，“当前效果”会停在旧读数。）
    const effectSig = `${level}|${u.id === "du9" ? String(state.quantum ?? "") : u.id === "du11" ? String(sp.st ?? "") : ""}`;
    if (ref.last.effectSig !== effectSig) {
      ref.last.effectSig = effectSig;
      const nowText = spaceEffectNow(state, u.id);
      if (ref.now.textContent !== nowText) ref.now.textContent = nowText;
    }
  }

  // ── 六边形雷达：只在「等级或 SE 余额变了」时重算（稳态 0 次 Decimal.pow）──
  let sig = "";
  for (const u of SE_LIST) sig += `${levels[u.id] ?? 0},`;
  if (sig !== radarSig || sp.se !== radarSeObj) {
    radarSig = sig;
    radarSeObj = sp.se;
    radarView = spaceRadarView(state);
    affordById.clear();
    for (const a of radarView.axes) affordById.set(a.id, a.afford);
    updateHexRadar(radar, radarView.axes, radarView.maxRef);
  }
  for (const u of SE_LIST) {
    const ref = cardRefs.get(u.id);
    if (!ref) continue;
    const n = affordById.get(u.id) ?? 0;
    const text = u.deferred || u.pending ? "" : (n > 0 ? `可买 ${fmt(D(n), 0)} 级` : "");
    if (ref.last.afford !== text) {
      ref.last.afford = text;
      if (ref.afford.textContent !== text) ref.afford.textContent = text;
    }
  }

  // ── 五边形阶梯：du7~du11 全是单次（价格是常数，无 pow），每帧算得起 ──
  const ladderView = spaceLadderView(state);
  updatePentaLadder(ladder, ladderView.nodes);

  setText("space-page-badge", !unlocked
    ? "未解锁"
    : (SPACE_DESIGN.wired ? "测试中 · 待验收" : "未接线"));
}
