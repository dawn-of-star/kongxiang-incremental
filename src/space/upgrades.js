/**
 * space-upgrades.js —— 空间膨胀 du 的购买 / 价格 / 等级
 *
 * 单一价格源：`space-config.js` 的 `baseCost` / `costMult`；UI 与引擎都走这里，
 * 不要按钮写一个价、扣款写另一个价。
 *
 * 购买规则：
 *   · du1~du6：SE 复购，价格 ×1.5^n / ×1.6^n；
 *   · du7 / du9 / du11：ST 单次；
 *   · du8 / du10：价格侧，本阶段 deferred，不实现。
 */
import Decimal from "../../dist/break_eternity.esm.js";
import { spaceLevel, spaceUnlocked } from "./core.js";
import { SPACE_DU_AUTO, SPACE_UPGRADES, spaceUpgradeById } from "./config.js";

const D = (x) => new Decimal(x ?? 0);
/**
 * du 自动购买的运行时状态（只活在当前 state 对象上，不进存档）：
 * `time` = 尚未结算的游戏秒（< stepSeconds 的零头），`carry[id]` = 每条 du 的小数级预算。
 */
const autoDuRuntime = new WeakMap();

/** 可自动购买的可重复 du（du8/10 暂缓，不参与）。 */
const AUTO_DU_CONFIGS = SPACE_UPGRADES.filter(
  (u) => u.repeatable && !u.deferred && !u.pending,
);

export function spaceUpgradeConfig(id) {
  return spaceUpgradeById(id);
}

/** 当前等级；单次升级返回 0/1。 */
export function spaceUpgradeLevel(state, id) {
  return spaceLevel(state, id);
}

/** 是否已拥有（单次升级只看 true / >0）。 */
export function spaceUpgradeOwned(state, id) {
  return spaceUpgradeLevel(state, id) > 0;
}

/** 下一级价格（Decimal）。 */
export function spaceUpgradeCost(state, id) {
  const cfg = spaceUpgradeConfig(id);
  if (!cfg) return D(Infinity);
  const base = D(cfg.baseCost);
  if (!cfg.repeatable) return base;
  const mult = Number(cfg.costMult) || 1;
  return base.mul(Decimal.pow(mult, spaceLevel(state, id)));
}

/** 货币余额。 */
export function spaceCurrencyBalance(state, id) {
  const cfg = spaceUpgradeConfig(id);
  if (!cfg) return D(0);
  return D(cfg.currency === "se" ? state?.space?.se : state?.space?.st);
}

/**
 * 当前能否买（供 UI 与引擎共用）。`knownCost` 可传已算好的 `spaceUpgradeCost`
 * 结果，让每帧渲染不必第二次做 Decimal.pow / 配置查找。
 */
export function spaceCanBuy(state, id, knownCost) {
  const cfg = spaceUpgradeConfig(id);
  if (!cfg || cfg.deferred || cfg.pending) return false;
  if (!spaceUnlocked(state)) return false;
  if (!cfg.repeatable && spaceUpgradeOwned(state, id)) return false;
  return spaceCurrencyBalance(state, id).gte(knownCost ?? spaceUpgradeCost(state, id));
}

/**
 * 当前余额在这一条 du 上**最多能连买几级**（`batchCost` 的闭式反解 + 一次校正）。
 *   batchCost(n,k) = base·m^n·(m^k − 1)/(m − 1) ≤ B
 *   ⇒ m^k ≤ 1 + B·(m−1)/(base·m^n)  ⇒  k = ⌊ log_m(1 + X) ⌋
 * ⚠️ 只用于**显示**（「可买 N 级」/ 雷达虚线外圈），不改价格、不扣款、不写 state。
 *    闭式取整可能被 log 的舍入带偏 ±1 ⇒ 用真正的 `batchCost` 校正，价格源仍然唯一。
 */
export function spaceAffordableLevels(state, id) {
  const cfg = spaceUpgradeConfig(id);
  if (!cfg || !cfg.repeatable || cfg.deferred || cfg.pending) return 0;
  if (!spaceUnlocked(state)) return 0;
  const mult = D(cfg.costMult ?? 1);
  if (!mult.gt(1)) return 0;
  const balance = spaceCurrencyBalance(state, id);
  if (!balance.gt(0)) return 0;
  const level = spaceUpgradeLevel(state, id);
  const limit = Math.max(0, Number.MAX_SAFE_INTEGER - level);
  if (!(limit > 0)) return 0;
  const x = balance.mul(mult.sub(1)).div(baseCostOf(cfg, level));
  if (!x.gt(0) || !x.isFinite()) return 0;
  const raw = x.add(1).log10().div(mult.log10()).toNumber();
  if (!Number.isFinite(raw) || !(raw > 0)) return 0;
  let k = Math.max(0, Math.min(limit, Math.floor(raw)));
  // 闭式取整 ±1 的舍入风险 ⇒ 用真正的 batchCost 校正（最多各走一步）。
  while (k > 0 && batchCost(cfg, level, k).gt(balance)) k--;
  while (k < limit && batchCost(cfg, level, k + 1).lte(balance)) k++;
  return k;
}

/**
 * 买一级/一次。
 * @returns {{ok:boolean, reason?:string, cost?:Decimal, level?:number}}
 */
export function buySpaceUpgrade(state, id) {
  const cfg = spaceUpgradeConfig(id);
  if (!cfg) return { ok: false, reason: "unknown" };
  if (cfg.deferred) return { ok: false, reason: "deferred" };
  if (cfg.pending) return { ok: false, reason: "pending" };
  if (!spaceUnlocked(state)) return { ok: false, reason: "locked" };
  if (!cfg.repeatable && spaceUpgradeOwned(state, id)) return { ok: false, reason: "owned" };

  const cost = spaceUpgradeCost(state, id);
  const key = cfg.currency === "se" ? "se" : "st";
  const balance = D(state?.space?.[key]);
  if (balance.lt(cost)) return { ok: false, reason: "poor", cost };

  state.space[key] = balance.sub(cost);
  state.space.upgrades ??= {};
  const level = spaceUpgradeLevel(state, id) + 1;
  state.space.upgrades[id] = cfg.repeatable ? level : true;
  return { ok: true, cost, level };
}

/**
 * du7 解锁后的自动购买：只买可重复 du（du1~du6），按 `buyPerSecond × dt`
 * 给每条预算，带小数进位；与帧率无关。开关在梦想（自动化）页。
 *
 * 与帧率无关的关键：把 dt 累积到固定 `stepSeconds` 才结算。否则 1×1s 会先集中
 * 把 SE 花在 du1，60×(1/60)s 则六条交替花，缺 SE 时买到不同等级（旧实现的问题）。
 * 每个固定步内用等比价格闭式 + 二分一次买入最多可负担级数；若整段预算连全部
 * 供应量都买得起，则一次批量成交（与逐步结果等价，但离线大 dt 不再逐项 Decimal.pow）。
 * 余量与未满一步的时间都放在 WeakMap 运行时，不进存档。
 */
export function autoBuySpaceDu(state, dt) {
  if (state?.autoToggles?.autoSpaceDu !== true) return 0;
  if (spaceLevel(state, "du7") <= 0) return 0;
  if (!spaceUnlocked(state)) return 0;
  const d = Math.max(0, Number(dt) || 0);
  if (!(d > 0)) return 0;
  const sp = state.space;
  if (!sp) return 0;
  let rt = autoDuRuntime.get(state);
  if (!rt) {
    rt = { time: 0, carry: Object.create(null) };
    autoDuRuntime.set(state, rt);
  }
  const step = Number(SPACE_DU_AUTO.stepSeconds) > 0 ? Number(SPACE_DU_AUTO.stepSeconds) : 0.1;
  const maxBurst = Number(SPACE_DU_AUTO.maxBurstSeconds) >= 0 ? Number(SPACE_DU_AUTO.maxBurstSeconds) : 100;
  rt.time = Math.min(maxBurst, rt.time + d);
  // 0.001 加一百次可能只差 1e-17 到 0.1；容差避免永久吞掉最后一步。
  const steps = Math.floor((rt.time + 1e-9) / step);
  if (!(steps > 0)) return 0;
  const carry = rt.carry;
  const rate = SPACE_DU_AUTO.buyPerSecond;
  const se = D(sp.se);
  if (!se.gt(0)) {
    // 余额为 0：这一步买不了任何东西，也没有可保留的小数预算。
    rt.time = 0;
    for (const cfg of AUTO_DU_CONFIGS) carry[cfg.id] = 0;
    return 0;
  }

  // ── 快路径：整段（steps 个固定步）的全部供应量当前余额都买得起 ──
  // 总额 <= 起始余额 ⇒ 逐步买也永远买得起；交换乘法顺序不改变结果。
  let canBuyAll = true;
  let totalCost = D(0);
  const offers = [];
  for (const cfg of AUTO_DU_CONFIGS) {
    const prev = Number(carry[cfg.id]);
    const budget = (Number.isFinite(prev) ? prev : 0) + rate * step * steps;
    const wanted = Math.floor(budget + 1e-9);
    const level = spaceLevel(state, cfg.id);
    if (wanted > Number.MAX_SAFE_INTEGER - level) {
      canBuyAll = false;
      break;
    }
    totalCost = totalCost.add(batchCost(cfg, level, wanted));
    if (totalCost.gt(se)) {
      canBuyAll = false;
      break;
    }
    offers.push({ cfg, level, budget, wanted });
  }
  if (canBuyAll && totalCost.lte(se)) {
    let boughtAll = 0;
    for (const o of offers) {
      carry[o.cfg.id] = Math.max(0, o.budget - o.wanted);
      if (o.wanted <= 0) continue;
      sp.upgrades ??= {};
      sp.upgrades[o.cfg.id] = o.level + o.wanted;
      boughtAll += o.wanted;
    }
    sp.se = se.sub(totalCost);
    rt.time = Math.max(0, rt.time - step * steps);
    return boughtAll;
  }

  // ── 慢路径（SE 紧张）：按固定步逐个结算，每一步六条都轮流获得各自的预算 ──
  let bought = 0;
  for (let i = 0; i < steps; i++) {
    rt.time = Math.max(0, rt.time - step);
    let stepBought = 0;
    let attempted = false;
    for (const cfg of AUTO_DU_CONFIGS) {
      const prev = Number(carry[cfg.id]);
      const budget = (Number.isFinite(prev) ? prev : 0) + rate * step;
      const wanted = Math.floor(budget + 1e-9);
      if (!(wanted > 0)) {
        carry[cfg.id] = budget;
        continue;
      }
      attempted = true;
      const r = spendAutoBudget(state, cfg, budget, wanted);
      carry[cfg.id] = r.carry;
      stepBought += r.bought;
    }
    bought += stepBought;
    // 这一整步一次也买不起 ⇒ 余额在本调用内不会恢复，剩余时间不再空转。
    if (attempted && stepBought === 0) {
      rt.time = 0;
      break;
    }
  }
  return bought;
}

/**
 * 在一条 du 的一个固定步预算内，买尽可能多的级数。
 * @returns {{bought:number, carry:number}}
 */
function spendAutoBudget(state, cfg, budget, wanted) {
  const sp = state.space;
  const key = cfg.currency === "se" ? "se" : "st";
  const level = spaceLevel(state, cfg.id);
  const maxBySafeInt = Number.MAX_SAFE_INTEGER - level;
  const limit = Math.min(wanted, Math.max(0, maxBySafeInt));
  if (!(limit > 0)) return { bought: 0, carry: 0 };
  const balance = D(sp[key]);
  if (!balance.gt(0)) return { bought: 0, carry: 0 };

  // 很小的预算（每步 1~8 级）走直购，避免为 1 级付出二分 + 多次 Decimal.pow。
  if (wanted <= 8) {
    let n = 0;
    while (n < limit) {
      const lv = spaceLevel(state, cfg.id);
      const bal = D(sp[key]);
      const cost = baseCostOf(cfg, lv);
      if (!Number.isSafeInteger(lv + 1) || bal.lt(cost)) break;
      sp[key] = bal.sub(cost);
      sp.upgrades ??= {};
      sp.upgrades[cfg.id] = lv + 1;
      n++;
    }
    return { bought: n, carry: n < wanted ? 0 : Math.max(0, budget - wanted) };
  }

  let lo = 0;
  let hi = limit;
  // 总价随级数单调递增 ⇒ 二分最大可负担级数。
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (batchCost(cfg, level, mid).lte(balance)) lo = mid;
    else hi = mid - 1;
  }
  if (lo > 0) {
    sp[key] = balance.sub(batchCost(cfg, level, lo));
    sp.upgrades ??= {};
    sp.upgrades[cfg.id] = level + lo;
  }
  // 买不起下一级（或已到安全整数上限）⇒ 余量清零；预算用完 ⇒ 保留小数进位。
  return { bought: lo, carry: lo < wanted ? 0 : Math.max(0, budget - wanted) };
}

/** 从 `level` 起连续买 `count` 级的总价（Decimal，等比数列闭式）。 */
function batchCost(cfg, level, count) {
  if (!(count > 0)) return D(0);
  const first = baseCostOf(cfg, level);
  if (count === 1) return first;
  const mult = D(cfg.costMult ?? 1);
  if (!mult.gt(1)) return first.mul(count);
  return first.mul(Decimal.pow(mult, count).sub(1)).div(mult.sub(1));
}

/** 从 `level` 起的下一级单价。 */
function baseCostOf(cfg, level) {
  const base = D(cfg.baseCost);
  const mult = D(cfg.costMult ?? 1);
  return base.mul(Decimal.pow(mult, level));
}
