/**
 * space/view.js —— 空间膨胀页面的纯数据投影（无 DOM、无副作用，可在 Node 断言）
 *
 * 目标进度与「已达成」用历史峰值：进入挑战/永恒会清当前 EP，但不该把已达成翻回未完成。
 */
import Decimal from "../../dist/break_eternity.esm.js";
import { SPACE_DESIGN } from "./config.js";
import { spaceUnlocked } from "./core.js";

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
