/**
 * space-config.js —— 空间膨胀的**UI 文案 / 升级元数据**
 *
 * 这里放“页面要显示什么”与**唯一价格源**（baseCost / costMult）；
 * 购买/扣款在 `space/upgrades.js`，效果在 `space/core.js` 的 du 辅助函数 + 各落点。
 *
 * 设计依据：docs/SPACE-EXPANSION-FINAL.md（**测试中 · 待用户验收**，0.8.x）
 *   · du7 = 解锁 du1~du6 自动化；du8 / du10 是价格侧，本阶段暂缓
 *   · du1~du6 用 SE 复购；du7~du11 用 ST 单次
 */
export const SPACE_DESIGN = {
  challengePower: 0.5,
  seDivisor: 40,
  seOffset: -7,
  stRate: 0.01,
  /**
   * ★ 2026-10-25 实测修正：挂机 EP 已达 1e1296，旧目标 1e10 已越过。
   * 当前阶段目标 = 1e3600（见 docs/SPACE-EXPANSION-FINAL.md §2.7）。
   */
  targetEp: "1e3600",
  /** 2026-10-25 用户裁定：空间膨胀改为 EP ≥ 1e1200 解锁（不是第一次永恒）。 */
  unlockEp: "1e1200",
  /** 已接线；du8/du10 仍按设计暂缓 */
  wired: true,
};

/**
 * du7 解锁后的自动购买速率（**按游戏秒计，与帧率无关**）。
 * 每条可重复 du 各自有预算；带小数进位。
 * 内部按固定 `stepSeconds` 结算，避免「一口气买」与「逐帧买」在缺 SE 时分配不同；
 * `maxBurstSeconds` 是单次调用的离线安全阀（100 秒 × 100 级/秒 = 旧 1e4 级上限）。
 */
export const SPACE_DU_AUTO = { buyPerSecond: 100, stepSeconds: 0.1, maxBurstSeconds: 100 };

/** du4 / du6 的软上限起点（级）；超过后仍可购买，等效等级按核心公式收敛。 */
export const SPACE_SOFT_CAPS = Object.freeze({ du4: 1e6, du6: 1e8 });

/** du11 下限曲线的唯一参数：knee = 1e5 ST，0.3 起、渐近封顶 0.95。 */
export const SPACE_DU11_CURVE = Object.freeze({ knee: "1e5", start: 0.3, span: 0.7, ceiling: 0.95 });

/**
 * 升级表。`cost` 是**展示文案**；实际价格公式等引擎接线时再放进这里。
 * @typedef {{
 *   id:string, name:string, slot:string, currency:"se"|"st",
 *   repeatable:boolean, effect:string, desc:string, cost:string,
 *   baseCost:string, costMult?:number,
 *   pending?:boolean, pendingReason?:string,
 *   deferred?:boolean, deferredReason?:string
 * }} SpaceUpgrade
 * @type {SpaceUpgrade[]}
 */
export const SPACE_UPGRADES = [
  {
    id: "du1", name: "暗物质额外倍率", slot: "暗物质加法项",
    currency: "se", repeatable: true,
    effect: "×10^(n^1.5)",
    desc: "暗物质提供的额外倍率，按购买次数获得一个乘区。",
    cost: "1 SE 起 · ×1.5^n",
    baseCost: "1", costMult: 1.5,
  },
  {
    id: "du2", name: "巧板有效加成", slot: "七巧板三轴参数",
    currency: "se", repeatable: true,
    effect: "×10^(n^1.5)",
    desc: "七巧板的有效加成量按购买次数放大；只取非 IP 的巧板项。",
    cost: "2 SE 起 · ×1.5^n",
    baseCost: "2", costMult: 1.5,
  },
  {
    id: "du3", name: "量子强度", slot: "量子强度入口",
    currency: "se", repeatable: true,
    effect: "×10^(n^1.5)",
    desc: "按购买次数提升量子强度；接的是环上的量子产出。",
    cost: "3 SE 起 · ×1.5^n",
    baseCost: "3", costMult: 1.5,
  },
  {
    id: "du4", name: "免费 ZPE 引擎", slot: "有效引擎等级",
    currency: "se", repeatable: true,
    effect: "+10·n_eff 级 · 软上限 1e6 级后继续增长",
    desc: "按购买次数给 ZPE 引擎增加免费等级：1e6 级前 n_eff=n；超过后 n_eff=C+(n−C)/(1+0.5·log10(n/C))。到 1e8 级时超出部分的平均每级效率=初值 50%，总量仍增加。",
    cost: "4 SE 起 · ×1.6^n",
    baseCost: "4", costMult: 1.6,
  },
  {
    id: "du5", name: "熵→粒子倍率", slot: "七巧板转化奖励",
    currency: "se", repeatable: true,
    effect: "×10^(√n)",
    desc: "按购买次数提升七巧板提供的熵→粒子转化倍率。",
    cost: "5 SE 起 · ×1.6^n",
    baseCost: "5", costMult: 1.6,
  },
  {
    id: "du6", name: "计数频率倍率", slot: "计数频率加法项",
    currency: "se", repeatable: true,
    effect: "×(1 + 0.5√n_eff) · 软上限 1e8 级后继续增长",
    desc: "按购买次数开根给计数频率加成；1e8 级前 n_eff=n，超过后 n_eff=C+(n−C)/(1+0.5·log10(n/C))。到 1e10 级时超出部分的平均每级效率=初值 50%，总量仍增加。",
    cost: "6 SE 起 · ×1.6^n",
    baseCost: "6", costMult: 1.6,
  },
  {
    id: "du7", name: "膨胀自动化", slot: "梦想（自动化）页",
    currency: "st", repeatable: false,
    effect: "解锁 du1~du6 自动购买",
    desc: "单次购买；解锁所有可重复 du（du1~du6）的自动购买。自动化开关在梦想（自动化）页，买下后仍需手动打开。",
    cost: "10 ST · 单次",
    baseCost: "10",
  },
  {
    id: "du8", name: "ZPE 引擎价格削弱", slot: "ZPE 引擎价格",
    currency: "st", repeatable: false,
    effect: "渐近 10% 价格",
    desc: "ZPE 倍率削弱 ZPE 引擎购买价格；价格侧，不是环转化速率。",
    cost: "100 ST · 单次",
    baseCost: "100",
    deferred: true, deferredReason: "IP 倍率禁令：本阶段暂缓",
  },
  {
    id: "du9", name: "虚空升级强度", slot: "虚空升级效果（v1~v8 数值型）",
    currency: "st", repeatable: false,
    effect: "数值型 v1~v8 强度 ×1..×10（随 log10 量子数）",
    desc: "所有数值型虚空升级（v1~v8）的强度按量子数量获得有封顶的倍增；v9 是自动化/门槛结构，不参与倍率。",
    cost: "1e3 ST · 单次",
    baseCost: "1e3",
  },
  {
    id: "du10", name: "膨胀升级价格修正", slot: "SE 升级价格",
    currency: "st", repeatable: false,
    effect: "ZPE 倍率修正价格",
    desc: "ZPE 倍率对可重复膨胀升级执行价格修正；价格侧，暂缓。",
    cost: "1e4 ST · 单次",
    baseCost: "1e4",
    deferred: true, deferredReason: "IP 倍率禁令：本阶段暂缓",
  },
  {
    id: "du11", name: "暗能量倍率优化", slot: "DE 倍率削弱",
    currency: "st", repeatable: false,
    effect: "DE 倍率削弱后下限 0.3→0.95，随 ST 升高",
    desc: "单次购买；用购买后的当前 ST 抬高有效 DE 倍率的下限。ST=1e5 时保留 0.3 倍，越高越接近 1，封顶 0.95；作用于 darkEnergyMultiplier，不接物质超载。",
    cost: "1e5 ST · 单次",
    baseCost: "1e5",
  },
];

const SPACE_UPGRADE_MAP = new Map(SPACE_UPGRADES.map((u) => [u.id, u]));

export function spaceUpgradeById(id) {
  return SPACE_UPGRADE_MAP.get(id) ?? null;
}
