/**
 * space/view.js —— 空间膨胀页面的纯数据投影（无 DOM、无副作用，可在 Node 断言）
 *
 * 目标进度与「已达成」用历史峰值：进入挑战/永恒会清当前 EP，但不该把已达成翻回未完成。
 *
 * ★ 2026-12-22（多边形 UI 轮）：新增六组**只读投影**，全部委托 core / upgrades 的真实公式，
 *   页面与多边形只负责"画"，自己一个数都不算：
 *     · spaceSeView      SE 卡：挑战结算口径（spaceSeFromIp）
 *     · spaceStRateView  ST 卡：当前速率 / 退出挑战后的全额速率（spaceStRate）
 *     · spaceGoalView    目标卡：六边形环的 6 段 + 剩余量级
 *     · spaceRadarView   六边形雷达：du1~du6 等级 + 「当前 SE 全押这条能买几级」
 *     · spaceLadderView  五边形阶梯：du7~du11 的状态
 *     · spaceEffectNow   du 卡片上的「当前效果」（core 的 du helper，不是手写文案）
 *   ⚠️ `spaceProgressPercent` / `spaceViewState` 的返回值与语义**一个都没改**
 *      （tools/space-lab.mjs 盯着它们；新增字段一律走新函数）。
 *
 * ⚠️ 本文件不能 import `ui-core.js`（它会带 DOM 缓存层）—— 格式化直接取 `format.js`，
 *    这样 tools/space-lab.mjs 在 Node 里 import 本文件仍然是零 DOM。
 */
import Decimal from "../../dist/break_eternity.esm.js";
import { SPACE_DESIGN, SPACE_UPGRADES } from "./config.js";
import {
  spaceDu4EngineLevels, spaceDu5Mult, spaceDu6Mult, spaceDu9Mult, spaceDu11Floor,
  spaceDuMult, spaceSeFromIp, spaceStRate, spaceUnlocked,
} from "./core.js";
import {
  spaceAffordableLevels, spaceCanBuy, spaceUpgradeCost, spaceUpgradeLevel,
} from "./upgrades.js";
import { globalMultiplier } from "../formulas.js";
import { fmt, sci } from "../format.js";

const D = (x) => new Decimal(x ?? 0);

/** 解锁点 → 目标的 log10 线性进度（0..100）；低于解锁点 0%，达到目标 100%。 */
export function spaceProgressPercent(bestEp) {
  const unlock = D(SPACE_DESIGN.unlockEp);
  const target = D(SPACE_DESIGN.targetEp);
  const cur = D(bestEp);
  if (!(cur > 0) || !target.gt(unlock) || !unlock.gt(0)) return 0;
  if (cur.gte(target)) return 100;
  if (cur.lte(unlock)) return 0;
  const span = target.log10().sub(unlock.log10());
  if (!span.gt(0)) return 0;
  const p = cur.log10().sub(unlock.log10()).div(span).toNumber() * 100;
  return Number.isFinite(p) ? Math.max(0, Math.min(100, p)) : 0;
}

/** 页面渲染所需的全部数值；当前 EP/IP 与历史峰值取较大者。 */
export function spaceViewState(state) {
  const sp = state?.space ?? {};
  const ep = D(state?.eternityPoints);
  const se = D(sp.se);
  const st = D(sp.st);
  const bestIp = Decimal.max(D(sp.bestIp), D(state?.infinityPoints));
  const bestEp = Decimal.max(D(sp.bestEp), ep);
  const targetReached = bestEp.gte(D(SPACE_DESIGN.targetEp));
  return {
    se, st, ep, bestIp, bestEp,
    challenge: sp.challenge === true,
    unlocked: spaceUnlocked(state),
    targetReached,
    progressPct: spaceProgressPercent(bestEp),
  };
}

// ══════════════════════════════════════════════════════════
// 以下为多边形 UI 轮的**新增只读投影**
// ══════════════════════════════════════════════════════════

/**
 * SE 卡：挑战内按 IP 峰值结算的三个口径（全部来自 `spaceSeFromIp`）。
 *   · target  = 当前挑战内 IP 峰值值多少 SE（结算目标）
 *   · earned  = 本次挑战已结算进账的 SE
 *   · pending = 还没结的差额（target − 基线 − 已结）
 * 挑战外 `ipPeak` 通常为 0 ⇒ target = 0，此时页面显示「未在挑战中 · 不结算 SE」。
 */
export function spaceSeView(state) {
  const sp = state?.space ?? {};
  const ipPeak = D(sp.ipPeak);
  const target = spaceSeFromIp(ipPeak);
  const earned = D(sp.challengeSe);
  const base = D(sp.challengeSeBase);
  const pending = Decimal.max(D(0), target.sub(base).sub(earned));
  return { ipPeak, target, earned, base, pending, inChallenge: sp.challenge === true };
}

/**
 * ST 卡：当前每秒产量，以及「退出挑战后」的全额产量。
 * 两个数都走 `spaceStRate`（唯一公式），第二个只是把 challenge 换成 false 的**浅拷贝**，
 * 绝不自己写一遍 ^0.5 —— 挑战系数改了这里自动跟着改。
 */
export function spaceStRateView(state) {
  const gm = globalMultiplier(state);
  const calm = { ...state, space: { ...(state?.space ?? {}), challenge: false } };
  const hot = { ...state, space: { ...(state?.space ?? {}), challenge: true } };
  const rate = spaceStRate(state, gm);
  const rateFull = spaceStRate(calm, gm);
  const rateIn = spaceStRate(hot, gm);
  const se = D(state?.space?.se);
  return {
    rate, rateFull, rateIn, gm,
    /** `spaceStRate` 里 log10(全局加成) 的实际取值（gm ≤ 10 时按 1 计，不是 0）。 */
    logGm: gm.gt(10) ? gm.log10() : D(1),
    logSe: se.gt(0) ? se.add(1).log10() : D(0),
  };
}

/** 目标卡：把「解锁点 → 目标」的 log10 行程均分成 6 段（每段 = 一个六边形环段）。 */
export function spaceGoalView(state) {
  const v = spaceViewState(state);
  const unlockLog = D(SPACE_DESIGN.unlockEp).log10();
  const targetLog = D(SPACE_DESIGN.targetEp).log10();
  const span = targetLog.sub(unlockLog);
  const frac = spaceProgressPercent(v.bestEp) / 100;   // ← 与进度条**同源**，不另算一套
  const SEGMENTS = 6;
  const segments = [];
  for (let i = 0; i < SEGMENTS; i++) segments.push(Math.max(0, Math.min(1, frac * SEGMENTS - i)));
  const curLog = v.bestEp.gt(0) ? v.bestEp.log10() : unlockLog;
  const decadesLeft = Math.max(0, span.gt(0) ? targetLog.sub(curLog).toNumber() : 0);
  return {
    frac, segments, decadesLeft,
    /** 每段跨多少个数量级（1e1200 → 1e3600 = 2400 ⇒ 400）。 */
    decadesPerSegment: span.gt(0) ? span.div(SEGMENTS).toNumber() : 0,
    bestEp: v.bestEp,
    targetReached: v.targetReached,
  };
}

/**
 * 六边形雷达：du1~du6（正好 6 条 SE 复购 ⇒ 六边形）。
 *   · level  当前等级
 *   · afford 当前 SE **全押这一条**能连买几级（upgrades.spaceAffordableLevels，闭式 + 校正）
 *   · ref    = level + afford（虚线外圈的落点）
 *   · maxRef 六条里最大的 ref ⇒ 雷达外圈刻度（半径按 log10(等级+1) 归一）
 */
export function spaceRadarView(state) {
  const axes = [];
  let maxRef = 0;
  for (const u of SPACE_UPGRADES) {
    if (u.currency !== "se" || !u.repeatable) continue;
    const level = spaceUpgradeLevel(state, u.id);
    const afford = spaceAffordableLevels(state, u.id);
    const ref = level + afford;
    if (ref > maxRef) maxRef = ref;
    axes.push({ id: u.id, name: u.name, level, afford, ref });
  }
  return { axes, maxRef };
}

/** 五边形阶梯：du7~du11（正好 5 条 ST 单次 ⇒ 五边形）。 */
export function spaceLadderView(state) {
  const unlocked = spaceUnlocked(state);
  const nodes = [];
  for (const u of SPACE_UPGRADES) {
    if (u.currency !== "st") continue;
    const owned = spaceUpgradeLevel(state, u.id) > 0;
    const cost = spaceUpgradeCost(state, u.id);
    let status;
    if (u.deferred || u.pending) status = "deferred";
    else if (owned) status = "owned";
    else if (!unlocked) status = "locked";
    else status = spaceCanBuy(state, u.id, cost) ? "ready" : "poor";
    nodes.push({ id: u.id, name: u.name, status, cost, owned });
  }
  return { nodes, unlocked };
}

/**
 * du 卡片上的「当前效果」文案 —— **全部由 core 的 du helper 推导**（项目规矩：
 * 显示必须来自同一个公式，否则又会「显示 ≠ 实际」）。
 */
export function spaceEffectNow(state, id) {
  switch (id) {
    case "du1":
    case "du2":
    case "du3":
      return `当前 ×${sci(spaceDuMult(state, id))}`;
    case "du4":
      return `当前 +${fmt(D(spaceDu4EngineLevels(state)), 0)} 级`;
    case "du5":
      return `当前 ×${sci(spaceDu5Mult(state))}`;
    case "du6":
      return `当前 ×${sci(spaceDu6Mult(state))}`;
    case "du7":
      return spaceUpgradeLevel(state, "du7") > 0 ? "已解锁（开关在梦想页）" : "未购买";
    case "du9": {
      if (spaceUpgradeLevel(state, "du9") <= 0) return "未购买 · ×1.00";
      return `当前 ×${spaceDu9Mult(state).toFixed(2)}`;
    }
    case "du11": {
      const floor = spaceDu11Floor(state);
      return floor > 0 ? `当前下限 ${floor.toFixed(3)}` : "未购买 · 不改变下限";
    }
    default:
      return "";   // du8 / du10 暂缓：卡片只显示 config 里的效果文案
  }
}

/** 页面要显示的公式文案 —— 系数全部从 SPACE_DESIGN 读，改常量文案自动跟着改。 */
export function spaceFormulaText() {
  const { seDivisor, seOffset, stRate, challengePower } = SPACE_DESIGN;
  const pow = (n) => (Number.isInteger(n) ? String(n) : String(n));
  return {
    se: `SE = 10^(log10(IP峰值)/${pow(seDivisor)}${seOffset < 0 ? " − " : " + "}${Math.abs(seOffset)})`,
    st: `ST/秒 = ${stRate} × log10(max(10, 全局加成)) × log10(SE+1)`,
    challenge: `挑战内：最终收益 ^${challengePower}（指数，不是 ×${challengePower}）`,
    seStep: `IP 峰值 ×10^${seDivisor} ⇒ SE ×10`,
  };
}
