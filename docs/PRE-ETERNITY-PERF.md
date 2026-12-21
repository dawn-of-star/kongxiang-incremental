# 第一次永恒之前 · 热路径 memo（性能与不变量）

> **状态：✅ 权威（2026-12-18，第一次永恒之前的性能机制）**
> 范围：只涉及 **第一次永恒之前** 在跑的公式/渲染热路径；不改任何游戏数值、不改导出签名、不改存档字段。
> 相关：结构见 [`ARCHITECTURE.md`](ARCHITECTURE.md)；机械计数见 [`CONFIG-FACTS.md`](CONFIG-FACTS.md)。

---

## 1. 问题不是「某条公式慢」，而是「同一条纯公式被反复重算」

用 `tools/stage-timing.mjs` 的 **48h 贪心仿真终态**（还没到第一次永恒门槛；DE ≈ 1e3629、已大坍缩数万次）
做 fixture，在 Node 里测量单次 `tick`，并用 V8 coverage 数「每次 tick 各函数被调用几次」：

| 函数（每次 tick） | 改前调用次数 |
|---|---:|
| `effectiveEngineLevel` | 96 |
| `tangramAxisParams` | 126 |
| `tangramRewardEffects` | 105 |
| `zpeEngineTotalCost`（含 `geo` 的 `Decimal.pow`） | 72 |
| `zpeEngineMultBonus` | 55 |
| `engineBonusMult` | 36 |
| `countFreqAddTerm` | 29 |
| `zpeMultiplier` | 16 |
| `darkEnergyMultiplier` | 17 |

它们都是「只读 state → 返回新 Decimal」的**纯函数**；在一次 `zpeRate` / `matterGainOver` / `darkEnergyRate` / 一次 `render` 的求值里，
同一份 state 上同一个函数被重算 N 次，结果完全一样。

**实测（Node，同一台机器，同一份 300 tick fixture）**

| | 改前 | 改后 |
|---|---:|---:|
| `tick(state, 1/60)` 平均 | **1.51 ~ 1.57 ms** | **0.58 ~ 0.68 ms**（约 −60%） |
| `render(state)`（`tools/render-profile.mjs`，mock DOM 默认后期态） | **2.77 ms/帧** | **1.94 ms/帧**（约 −30%） |

> 测量是 Node 同步 JS 时间；真实浏览器的 DOM / 样式重算成本不在其中（那部分另有会话在优化）。
> 绝对数字随机器 / 并发负载浮动；用**同一 fixture 的 A/B** 比较才有意义。

---

## 2. 机制：`src/memo.js` 的求值作用域

`withMemo(fn)` 只做一件事：最外层进入时 `epoch += 1`，嵌套调用共享同一个 `epoch`，退出时层数归零。
`memoEpoch()` 在作用域外返回 **0**（此时所有被缓存函数都不读不写缓存 ⇒ 测试 / UI / 别处直接调公式与未加 memo 时**逐位相同**）。

被缓存的函数模式统一为：

```
const ep = memoEpoch();
if (ep !== 0 && ep === 上次的 epoch && state === 上次的 state) return 上次的 Decimal;
… 原公式一字不动 …
if (ep !== 0) { 记下 (ep, state, 结果); }
```

**硬边界（加缓存前必须对照）**

1. `withMemo` 只包**只读**纯求值：函数内部不得改 state、不得调购买、不得依赖外部可变状态。
2. state 一旦改变，下一次 `withMemo` 自动是新 epoch ⇒ 旧结果永远不会被读到；不需要手动失效。
3. 键里带 `state` 身份 ⇒ 换一个 state 对象（测试 / 对照 / 模拟）不会误命中。
4. epoch 是 `src/memo.js` 里的模块整数：**不写 state、不进存档、不跨 tick**。
5. 返回值都是 `break_eternity` 的不可变 Decimal / 只读结果；调用方不得改它。

### 加在哪（第一次永恒之前的公式）

| 文件 | 函数 | 说明 |
|---|---|---|
| `src/formulas/global.js` | `countFreqAddTerm`、`globalMultiplier` | 同 epoch 缓存 |
| `src/formulas/zpe.js` | `zpeMultiplier`（缓存）、`zpeRate`（整体 `withMemo`，内部 `globalMultiplier(state)` 两次调用先取一次 `gm` 再用两次） | 数值完全相同 |
| `src/formulas/dark-energy.js` | `darkEnergyMultiplier`（缓存）；给 `effectiveDarkEnergyLog10Of` 传已算好的 `rawLog10.toNumber()` | 少一次大数 `log10` |
| `src/formulas/dark-energy-rate.js` | `darkEnergyRate` | 整体 `withMemo`（内部 `zpeRate` 嵌套共享） |
| `src/formulas/matter.js` | `matterGainOver` | 整体 `withMemo`（`entropyRate` / `matterCoeff` / `particleTimeBoost` 共享） |
| `src/config/zpe-engine/economy.js` | `engineBonusMult` | **按纯数字等级持久缓存**（见 §3） |
| `src/config/zpe-engine/config.js` | `effectiveEngineLevel`（epoch 缓存）、`zpeEngineAddBonus` / `zpeEngineMultBonus` / `zpeEngineProdMult`（**按有效等级持久缓存**）、`effectiveDarkEnergyLog10Of` 可选第二参 | 见 §3 |
| `src/config/dream.js` | `dreamUpgradeEffects` | 同 epoch 缓存（调用方只读字段） |
| `src/config/dark-energy.js` | `effectiveDarkEnergyLog10Of(value, precomputedLog10?)` | 第二参可选；不传时原路径逐位相同 |
| `src/ui.js` | `render(state)` | **整次渲染**包一层 `withMemo`：各面板共享同一份 state 的公式结果。渲染只写 DOM 与解锁打点，不改喂公式的数值字段。 |

---

## 3. 两种**持久**缓存（不需要 epoch，键是纯数值）

只对「结果只由某个数值决定，且该数值可直接拿到」的纯函数使用：

- `engineBonusMult(state)` → 只依赖 `state.zpeEngineLevel`（与 `ZPE_ENGINE` 定价常量）⇒ `Map<number, Decimal>`，上限 256。
- `zpeEngineAddBonus` / `zpeEngineMultBonus` / `zpeEngineProdMult` → 只依赖 `effectiveEngineLevel(state)` ⇒ `Map<等级字符串, Decimal>`，各上限 256。
  （`ENGINE_MECH` 是模块静态常量；`effectiveEngineLevel` 自身仍由 epoch 缓存合并。）

选它们是因为调用次数最多、每次都有 `Decimal.pow` / 多次 `zpeEngineTotalCost`；
**不是**对所有函数都做持久缓存——带十几个状态输入的公式没有廉价可靠的键，仍走 epoch 作用域。

---

## 4. 顺带修掉的两处纯浪费（数值语义不变）

- `src/config/milestones.js` 的 `hasCollapse(state, id)`：
  原来每次都 `COLLAPSE_MILESTONES.find(...)` + `new Decimal(state.bigCrunchCount)`；
  改成模块级 `Map` 查表，且 `bigCrunchCount` 已是 Decimal 时直接比较（原来每 tick 约 21 次无谓构造）。
  非 Decimal（number/字符串）输入仍走 `new Decimal(...)`，语义相同。
- `src/formulas/dark-energy.js`：`rawLog10 = de.log10()` 已经算过，`effectiveDarkEnergyLog10Of(de)` 里又算一遍；
  现在把 `rawLog10.toNumber()` 作为可选第二参传进去（超 `1e308` 的 `Infinity` 仍按原分支走 `knee + span`）。

---

## 5. 断言（都在 `tools/consistency.mjs` 末尾「2026-12-18：永恒前热路径 memo」段）

1. `withMemo` 嵌套共享 epoch；退出后 `memoEpoch() === 0`。
2. 13 个热路径纯函数：**`withMemo` 内（含缓存命中）== 外部无缓存直算**，逐位字符串相同。
3. state 一改 ⇒ 新的 `withMemo` 自动换 epoch：`globalMultiplier` / `zpeMultiplier` 都拿到新值且与外部直算一致。
4. `engineBonusMult` 的持久缓存对 8 个等级（含 975 / 1990 / 2000 / 2500）逐级 `== zpeEngineTotalCost(0,lv)/分母`。
5. 引擎三加成在等级从 1990 换到 50 后，缓存跟着换且与按新有效等级直算逐位相同。
6. `hasCollapse`：7 档坍缩数 × 8 个里程碑 + number 输入，与旧参考实现逐条一致。
7. `effectiveDarkEnergyLog10Of`：传 / 不传预计算 `log10` 在 8 个量级（含 0、knee 两侧、1e5000、1e1e8）逐位一致。
8. `dreamUpgradeEffects`：同 epoch 返回同一份；把 `autoPhase` 关掉后重新汇总不再含 `phaseShift`。

验收：`node tools/consistency.mjs` 的新增 8 条全部通过；`node tools/run-all.mjs` 默认批跑全部通过
（`--strict` 的已知失败口径见 [`README-STATUS.md`](README-STATUS.md)）。

---

## 6. 别做什么（踩坑/回退警报）

- **不要**把 `withMemo` 包在会改 state 的代码上（购买、tick 阶段写回、`advance`）—— 缓存会看不到改动。
  当前只有纯公式 / 整次 `render`（只写 DOM 与 `pageUnlocked` 打点）使用它。
- **不要**给 `engineBonusMult` / 引擎三加成的持久 Map 加「state 变化自动失效」之类的复杂机制：
  它们的键是纯等级，已经与 state 其它字段无关。
- 若在控制台或测试里改 `ZPE_ENGINE` / `ENGINE_MECH` 的常量，需要重启（或清对应 Map）——
  现无此用法（tools 里没有对它们的赋值）。
- `src/formulas/matter.js` 已贴着 300 行文件预算：再加逻辑请先拆函数 / 把注释移到本文。
