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
import { SPACE_DU_AUTO, SPACE_UPGRADES } from "./config.js";

const D = (x) => new Decimal(x ?? 0);
/** du 自动购买的运行时余量：只活在当前 state 对象上，不进存档、不污染 state 键空间。 */
const autoDuCarry = new WeakMap();

/** 可自动购买的可重复 du（du8/10 暂缓，不参与）。 */
const AUTO_DU_CONFIGS = SPACE_UPGRADES.filter(
  (u) => u.repeatable && !u.deferred && !u.pending,
);

export function spaceUpgradeConfig(id) {
  return SPACE_UPGRADES.find((u) => u.id === id) ?? null;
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

/** 当前能否买（不含 UI 的“暂缓”提示）。 */
export function spaceCanBuy(state, id) {
  const cfg = spaceUpgradeConfig(id);
  if (!cfg || cfg.deferred || cfg.pending) return false;
  if (!spaceUnlocked(state)) return false;
  if (!cfg.repeatable && spaceUpgradeOwned(state, id)) return false;
  return spaceCurrencyBalance(state, id).gte(spaceUpgradeCost(state, id));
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
 * 每次预算内用等比价格闭式 + 二分一次买入最多可负担的级数（结果等价于逐级买，
 * 但离线大 dt 不再执行上万次 Decimal.pow）。余量用 WeakMap 存在运行时，不进存档。
 */
export function autoBuySpaceDu(state, dt) {
  if (state?.autoToggles?.autoSpaceDu !== true) return 0;
  if (spaceLevel(state, "du7") <= 0) return 0;
  if (!spaceUnlocked(state)) return 0;
  const d = Math.max(0, Number(dt) || 0);
  if (!(d > 0)) return 0;
  const sp = state.space;
  if (!sp) return 0;
  let carry = autoDuCarry.get(state);
  if (!carry) {
    carry = Object.create(null);
    autoDuCarry.set(state, carry);
  }
  let bought = 0;
  for (const cfg of AUTO_DU_CONFIGS) {
    const prev = Number(carry[cfg.id]);
    let budget = (Number.isFinite(prev) ? prev : 0) + SPACE_DU_AUTO.buyPerSecond * d;
    budget = Math.min(budget, 1e4);          // 安全阀：离线大 dt 也只买 1e4/条
    // 0.1 加十次可能是 0.9999999999999999；向下取整会吞掉一整级。允许 1e-9 级容差，
    // 求得差额若为负就归零（不免费预支预算）。
    const wanted = Math.floor(budget + 1e-9);
    if (!(wanted > 0)) {
      carry[cfg.id] = budget;
      continue;
    }

    const level = spaceLevel(state, cfg.id);
    const maxBySafeInt = Number.MAX_SAFE_INTEGER - level;
    const limit = Math.min(wanted, Math.max(0, maxBySafeInt));
    if (!(limit > 0)) {
      carry[cfg.id] = 0;
      continue;
    }

    // 常见的小 dt（每帧 1~2 级）走直购，避免为 1 级付出二分 + 多次 Decimal.pow。
    if (wanted <= 8) {
      let n = 0;
      while (n < wanted) {
        const level = spaceLevel(state, cfg.id);
        const key = cfg.currency === "se" ? "se" : "st";
        const balance = D(sp[key]);
        const cost = baseCostOf(cfg, level);
        if (!Number.isSafeInteger(level + 1) || balance.lt(cost)) break;
        sp[key] = balance.sub(cost);
        sp.upgrades ??= {};
        sp.upgrades[cfg.id] = level + 1;
        n++;
        bought++;
      }
      carry[cfg.id] = n < wanted ? 0 : Math.max(0, budget - wanted);
      continue;
    }

    const balance = D(sp[cfg.currency === "se" ? "se" : "st"]);
    let lo = 0;
    let hi = limit;
    // 总价随级数单调递增 ⇒ 二分最大可负担级数。
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (batchCost(cfg, level, mid).lte(balance)) lo = mid;
      else hi = mid - 1;
    }
    if (lo > 0) {
      const total = batchCost(cfg, level, lo);
      const key = cfg.currency === "se" ? "se" : "st";
      sp[key] = balance.sub(total);
      sp.upgrades ??= {};
      sp.upgrades[cfg.id] = level + lo;
      bought += lo;
    }
    // 买不起下一级（或已到安全整数上限）⇒ 余量清零；预算用完 ⇒ 保留小数进位。
    carry[cfg.id] = lo < limit || lo < wanted ? 0 : Math.max(0, budget - wanted);
  }
  return bought;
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
