/**
 * space/core.js —— 空间膨胀核心闭环（SE / ST / 挑战 / du 效果辅助）
 *
 * 页面与引擎都已接线；du8/du10 仍按设计暂缓。
 *   · EP ≥ 1e1200 解锁，之后随时能进；
 *   · **进入时自动执行一次永恒重置**（保留七巧板 / 暗物质；不发 EP、不涨永恒次数）；
 *     初始已有挑战会被永恒打断，重复进入就重复这套重置；
 *   · 挑战内：最终收益（IP / EP / ST / 被动 IP）^0.5，统一走 `spaceApplyFinalGain()`；
 *   · SE：挑战内按 IP 峰值增量结算（进入时记基线，避免“进出刷 SE”）；
 *   · ST：基础公式按游戏秒生产，挑战内也吃 ^0.5；
 *   · 退出挑战后 IP 收益恢复全额，已结算 SE 不退。
 *
 * ⚠️ 所有“最终收益”必须走唯一包装 `spaceApplyFinalGain()`；不要在公式各处手写 sqrt。
 */
import Decimal from "../../dist/break_eternity.esm.js";
import { SPACE_DESIGN, SPACE_DU11_CURVE, SPACE_SOFT_CAPS } from "./config.js";

const D = (x) => new Decimal(x ?? 0);
/** 每个 state 的挑战 SE 目标缓存：IP 峰值不变时不重复做 log10/pow/floor。 */
const seTargetCache = new WeakMap();
export const SPACE_UNLOCK_EP = new Decimal(SPACE_DESIGN.unlockEp);
export const SPACE_SE_DIVISOR = SPACE_DESIGN.seDivisor;
export const SPACE_SE_OFFSET = SPACE_DESIGN.seOffset;

/** 是否已解锁空间膨胀：EP 达标，或曾经达标（挑战重置会清 EP，但页面永久解锁）。 */
export function spaceUnlocked(state) {
  return state?.pageUnlocked?.space === true || D(state?.eternityPoints).gte(SPACE_UNLOCK_EP);
}

/** 挑战内最终收益系数；退出后 1。 */
export function spaceChallengePower(state) {
  return state?.space?.challenge === true ? SPACE_DESIGN.challengePower : 1;
}

/**
 * 唯一最终收益包装：挑战内 `Decimal.pow(value, 0.5)`，普通状态原样返回。
 * 连续产出（ST、无限长河、被动 IP）必须先对「每秒速率」应用本函数，再乘 dt；
 * 若对每帧增量开方，奖励会随帧率变化（60fps 比 1fps 多很多）。
 */
export function spaceApplyFinalGain(state, value) {
  const v = D(value);
  const p = spaceChallengePower(state);
  if (p === 1 || !v.gt(0)) return v;
  // ★ 设计原文是「所有最终收益 ^0.5」，不是把收益乘 0.5。
  //   这里必须是指数运算：log10(v) 在挑战内折半，退出后恢复。
  return Decimal.pow(v, p);
}

/** SE 公式：floor(10^(log10(IP_peak)/40 − 7))；低于 1 时为 0。 */
export function spaceSeFromIp(ip) {
  const v = D(ip);
  if (!v.gt(0)) return D(0);
  const exp = v.log10().div(SPACE_SE_DIVISOR).add(SPACE_SE_OFFSET);
  if (exp.lt(0)) return D(0);           // exp=0 ⇒ 10^0=1，边界必须给 1（不是 0）
  return Decimal.pow(10, exp).floor();
}

/** ST 基础产量（每秒）；`globalMult` 由 tick 传入，挑战内对速率 ^0.5。 */
export function spaceStRate(state, globalMult) {
  const se = D(state?.space?.se);
  const gm = D(globalMult);
  const logGm = gm.gt(10) ? gm.log10() : D(1);
  const logSe = se.gt(0) ? se.add(1).log10() : D(0);
  const base = logGm.mul(logSe).mul(SPACE_DESIGN.stRate);
  // ST 产量也是最终收益：挑战内整体 ^0.5（不是 ×0.5）。
  return spaceApplyFinalGain(state, base);
}

/**
 * 每 tick 推进：挑战内按 IP 峰值增量结算 SE；ST 按秒生产。
 * @param {object} state
 * @param {number} dt 游戏秒
 * @param {Decimal|number} globalMult 当前全局加成
 */
export function spaceTick(state, dt, globalMult) {
  if (!spaceUnlocked(state)) return;
  const sp = state.space;
  if (!sp) return;
  const d = Math.max(0, Number(dt) || 0);
  if (!(d > 0)) return;

  const ip = D(state.infinityPoints);
  const ep = D(state.eternityPoints);
  if (ip.gt(sp.bestIp)) sp.bestIp = ip;
  if (ep.gt(sp.bestEp)) sp.bestEp = ep;

  if (sp.challenge === true) {
    if (ip.gt(sp.ipPeak)) sp.ipPeak = ip;
    const cached = seTargetCache.get(sp);
    let target;
    if (cached && cached.peak.eq(sp.ipPeak)) target = cached.target;
    else {
      target = spaceSeFromIp(sp.ipPeak);
      seTargetCache.set(sp, { peak: D(sp.ipPeak), target });
    }
    const base = D(sp.challengeSeBase);
    const already = D(sp.challengeSe);
    const delta = target.sub(base).sub(already);
    if (delta.gt(0)) {
      sp.se = D(sp.se).add(delta);
      sp.challengeSe = already.add(delta);
    }
  }

  const rate = spaceStRate(state, globalMult);
  if (rate.gt(0)) sp.st = D(sp.st).add(rate.mul(d));
}

/**
 * 低层入口：只标记挑战并记 IP 峰值基线，**不会执行重置**。
 * UI / 外部调用必须使用 `engine.startSpaceChallenge()`（先重置再进入）。
 */
export function enterSpaceChallenge(state) {
  if (!spaceUnlocked(state)) return { ok: false, reason: "locked" };
  const sp = state?.space;
  if (!sp || sp.challenge === true) return { ok: false, reason: "active" };
  // 挑战重置会清空当前 EP；用永久页面记录保持解锁。
  state.pageUnlocked ??= {};
  state.pageUnlocked.space = true;
  sp.challenge = true;
  sp.ipPeak = D(state.infinityPoints);
  sp.challengeSeBase = spaceSeFromIp(sp.ipPeak);
  sp.challengeSe = D(0);
  return { ok: true };
}

/** 永恒重置会打断当前挑战；下次进入时重新执行挑战重置。 */
export function spaceOnEternity(state) {
  const sp = state?.space;
  if (!sp?.challenge) return false;
  sp.challenge = false;
  return true;
}

/** 退出挑战：停止 SE/挑战系数；已结算的 SE 不退。 */
export function exitSpaceChallenge(state) {
  const sp = state?.space;
  if (!sp || sp.challenge !== true) return { ok: false, reason: "inactive" };
  sp.challenge = false;
  return { ok: true };
}

// ══════════════════════════════════════════════════════════
// du 效果辅助（只读 state；购买/价格在 space-upgrades.js）
// ══════════════════════════════════════════════════════════

/** du 等级；单次升级 true ⇒ 1。 */
export function spaceLevel(state, id) {
  const raw = state?.space?.upgrades?.[id];
  if (raw === true) return 1;
  const n = Number(raw ?? 0);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** du1~du3 的 ×10^(n^1.5)。 */
export function spaceDuMult(state, id) {
  const n = spaceLevel(state, id);
  if (!(n > 0)) return D(1);
  // ⚠️ 不要用 `Math.pow(n, 1.5)`：n 很大时它会先变成 Infinity，
  //    Decimal.pow 收到 Infinity 指数也会返回 Infinity ✗
  //    ⇒ 指数也走 Decimal，让 break_eternity 自己处理超大层数。
  return Decimal.pow(10, D(n).pow(1.5));
}

/**
 * du4/du6 的软上限等效等级：
 *   n_eff = C + (n−C)/(1+0.5·log10(n/C))，n>C
 * 到 100C 时超出部分的平均每级效率 = 50%。
 */
export function spaceSoftLevel(level, cap) {
  const n = Number(level);
  const c = Number(cap);
  if (!Number.isFinite(n) || !(n > 0)) return 0;
  if (!Number.isFinite(c) || !(c > 0) || n <= c) return n;
  return c + (n - c) / (1 + 0.5 * Math.log10(n / c));
}

/** du4：免费 ZPE 引擎等级（+10·n_eff）。 */
export function spaceDu4EngineLevels(state) {
  return 10 * spaceSoftLevel(spaceLevel(state, "du4"), SPACE_SOFT_CAPS.du4);
}

/** du5：熵→粒子倍率 ×10^√n。 */
export function spaceDu5Mult(state) {
  const n = spaceLevel(state, "du5");
  if (!(n > 0)) return D(1);
  return Decimal.pow(10, D(n).pow(0.5));
}

/** du6：计数频率 ×(1 + 0.5√n_eff)。 */
export function spaceDu6Mult(state) {
  const n = spaceSoftLevel(spaceLevel(state, "du6"), SPACE_SOFT_CAPS.du6);
  return n > 0 ? D(1).add(D(n).pow(0.5).mul(0.5)) : D(1);
}

/**
 * du9：所有“虚空增幅”类升级的全局强度倍率。
 * ∝ log10(1+量子数)，封顶 ×10（未购买 = ×1）。
 */
export function spaceDu9Mult(state) {
  if (spaceLevel(state, "du9") <= 0) return 1;
  const q = D(state?.quantum);
  const lg = q.gt(1) ? q.add(1).log10().toNumber() : 0;
  return 1 + Math.min(9, Math.max(0, lg));
}

/**
 * du11：新的 DE 倍率削弱下限（0.3→0.95）。
 * 未购买 ⇒ 0（不改变原行为）；购买后随当前 ST 抬升。
 * ⚠️ 落点是 `darkEnergyMultiplier` 的有效量，不再接物质 `overloadFactor()`。
 */
export function spaceDu11Floor(state) {
  if (spaceLevel(state, "du11") <= 0) return 0;
  const { knee, start, span, ceiling } = SPACE_DU11_CURVE;
  const C = D(knee);
  const st = D(state?.space?.st);
  if (st.lte(C)) return start;
  if (!st.isFinite()) return st.isNan?.() ? start : ceiling;
  const x = st.sub(C);
  return Math.min(ceiling, start + span * x.div(x.add(C)).toNumber());
}

/**
 * 给“DE 有效量”应用 du11 下限（全程 Decimal，rawLog10 可以是超过 Number 上限的巨数）：
 *   L_eff' = max(L_capped, floor × L_raw)
 * 因为 darkEnergyMultiplier 的 DE 项与 log 线性，这等价于
 * “被削弱后的倍率至少保留 floor 比例”。
 */
export function spaceDeEffectiveLog10(state, rawLog10, cappedLog10) {
  const floor = spaceDu11Floor(state);
  const capped = D(cappedLog10);
  if (!(floor > 0)) return capped;
  const raw = D(rawLog10);
  if (!raw.isFinite() || !capped.isFinite()) return capped;
  return Decimal.max(capped, raw.max(0).mul(floor));
}
