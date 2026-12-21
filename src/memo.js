/**
 * src/memo.js —— 纯公式「同一次求值」内的 memo 作用域
 *
 * ── 为什么需要它 ──
 *   tick 的热点不是某条公式太慢，而是**同一条纯公式在一次求值里被反复重算**：
 *   2026-12-18 在 48h 贪心仿真的永恒前终态用 V8 coverage 实测（每 tick）：
 *     effectiveEngineLevel 96 次、zpeEngineTotalCost 72 次、zpeEngineMultBonus 55 次、
 *     engineBonusMult 36 次、countFreqAddTerm 29 次、zpeMultiplier 16 次、
 *     darkEnergyMultiplier 17 次、tangramAxisParams 126 次…
 *   它们都是「只读 state → 返回新 Decimal」的纯函数 ⇒ 同一次求值里重算 N 次结果完全相同。
 *
 * ── 怎么用（边界必须记牢）──
 *   · 只包**只读**的纯求值：`withMemo(() => 公式(state))`。
 *     被包的函数**绝不能**写 state / 调购买 / 改模块级会变的状态（缓存会把它当成没发生）。
 *   · 最外层进入时 `epoch++`，嵌套的 `withMemo` / 被包公式共享同一个 epoch。
 *   · 被缓存函数用 `memoEpoch()` 取当前 epoch：**0 = 不在作用域 ⇒ 一律不缓存**。
 *     ⇒ 测试 / UI / 别处直接调公式时行为与未加 memo 时**逐位相同**；
 *        state 一旦被改，下一次 `withMemo` 自然是新 epoch ⇒ 旧结果不会被读到。
 *   · epoch 只是模块里的一个整数：不写 state、不进存档、不跨 tick。
 */

let depth = 0;
let epoch = 0;

/** 当前求值 epoch；0 = 未处于 `withMemo` 作用域（此时所有缓存都必须绕过）。 */
export function memoEpoch() {
  return depth > 0 ? epoch : 0;
}

/**
 * 在一个「只读的纯求值」作用域里执行 fn。
 * 只加一层整数计数：热路径开销是一次自增 / 自减 + try/finally。
 */
export function withMemo(fn) {
  if (depth === 0) epoch += 1;
  depth += 1;
  try {
    return fn();
  } finally {
    depth -= 1;
  }
}
