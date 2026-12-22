#!/usr/bin/env node
/**
 * tools/space-lab.mjs —— 空间膨胀核心（SE / ST / 挑战 / du）的定点断言
 *
 * du7 自动化已接；du8/du10 按设计暂缓。挑战惩罚的口径是 **^0.5**（指数），
 * 不是 ×0.5；所有最终收益都必须经过 spaceApplyFinalGain。
 */
import Decimal from "../dist/break_eternity.esm.js";
import { newState, serialize, deserialize } from "../src/state.js";
import { bigCrunchGain, conversion, darkEnergyMultiplier, darkEnergyRate, globalMultiplier, overloadFactor, zpeBaseMultiplier } from "../src/formulas.js";
import {
  darkMatterAdditiveTerm, deGrowthRate, effectiveEngineLevel, eternityGain,
  quantumPerPair, zpeEngineCountFreqUnlocked,
} from "../src/config.js";
import { doEternity, startSpaceChallenge, tick } from "../src/engine.js";
import { doClick } from "../src/engine/actions.js";
import { autoBuySpaceDu, buySpaceUpgrade, spaceAffordableLevels, spaceUpgradeCost } from "../src/space/upgrades.js";
import {
  SPACE_UNLOCK_EP, spaceSeFromIp, spaceStRate, spaceChallengePower, spaceApplyFinalGain,
  enterSpaceChallenge, exitSpaceChallenge, spaceTick, spaceLevel,
  spaceDuMult, spaceDu4EngineLevels, spaceDu5Mult, spaceDu6Mult, spaceDu9Mult, spaceDu11Floor,
} from "../src/space/core.js";
import { tangramPassiveIpGain } from "../src/tangram/passive.js";
import { tangramConvRateMult, tangramCountFreqMult } from "../src/tangram/bonus.js";
import { countFreqAddTerm } from "../src/formulas/global.js";
import { dreamCoefficient } from "../src/formulas/core.js";
import {
  spaceEffectNow, spaceFormulaText, spaceGoalView, spaceLadderView, spaceProgressPercent,
  spaceRadarView, spaceSeView, spaceStRateView, spaceViewState,
} from "../src/space/view.js";
import { polar, polygonPoints, radialPoints, ringSegmentPath } from "../src/space/polygon.js";

const D = (x) => new Decimal(x);
let fails = 0;
const ck = (label, ok, detail) => {
  if (!ok) fails++;
  console.log(`  ${ok ? "✅" : "❌"} ${label.padEnd(46)} ${detail}`);
};

console.log("=".repeat(96));
console.log("空间膨胀核心 · SE / ST / 挑战 / ^0.5");
console.log("=".repeat(96));

{
  const cases = [
    ["1e308", "5"],
    ["1e400", "1000"],
    ["1e1200", "1e23"],
    ["1e280", "1"],
    ["1e279.999", "0"],
  ];
  const rows = cases.map(([ip, want]) => [ip, spaceSeFromIp(D(ip)).toString(), want]);
  ck("SE 端点", rows.every(([, got, want]) => got === want), rows.map(([ip, got]) => `${ip}⇒${got}`).join("｜"));
}

{
  const s = newState();
  s.space.se = D(999);
  const normal = spaceStRate(s, D(10));
  const challenged = (() => { s.space.challenge = true; const r = spaceStRate(s, D(10)); s.space.challenge = false; return r; })();
  const want = D(0.01).mul(D(1000).log10());   // 0.03
  const wantChallenged = want.pow(0.5);
  ck("ST 基础公式 / 挑战 ^0.5（指数，不是 ×0.5）",
    normal.eq(want) && challenged.sub(wantChallenged).abs().lt(1e-15),
    `SE=999,gm=10 ⇒ ${normal.toString()}｜挑战内 ${challenged.toString()}（应 ${wantChallenged.toString()}）`);
}

{
  const s = newState();
  const base = D("1e1000");
  const off = spaceApplyFinalGain(s, base);
  s.space.challenge = true;
  const on = spaceApplyFinalGain(s, base);
  const zero = spaceApplyFinalGain(s, D(0));
  const wantOn = D("1e500");
  ck("最终收益唯一包装：1e1000 ^0.5 = 1e500，0 仍为 0",
    off.eq(base) && on.sub(wantOn).abs().div(wantOn).lt(1e-12) && zero.eq(0),
    `挑战外 ${off.toString()}｜挑战内 ${on.toString()}｜0⇒${zero.toString()}`);
}

{
  const s = newState();
  s.eternityPoints = D("1e1200");
  s.eternityCount = D(1);
  s.infinityPoints = D("1e308");
  const enter = enterSpaceChallenge(s);
  const base = s.space.challengeSeBase;
  s.infinityPoints = D("1e400");
  spaceTick(s, 1, D(10));
  const earned = s.space.se;
  const challengeEarned = s.space.challengeSe;
  exitSpaceChallenge(s);
  const seAfterExit = s.space.se;
  spaceTick(s, 1, D(10));   // 挑战外不再结算 SE
  ck("挑战：进入记基线 / 增量结算 / 退出停止",
    enter.ok && base.eq(5) && earned.eq(995) && challengeEarned.eq(995)
      && seAfterExit.eq(995) && s.space.se.eq(995) && s.space.challenge === false,
    `baseline=${base.toString()}｜earned=${earned.toString()}｜退出后 ${s.space.se.toString()} ✓`);
}

{
  const s = newState();
  s.eternityPoints = D("1e1200");
  s.eternityCount = D(1);
  s.infinityPoints = D("1e400");
  enterSpaceChallenge(s);                   // 基线 = 1000
  spaceTick(s, 1, D(10));
  ck("重进同一峰值不刷 SE", s.space.se.eq(0) && s.space.challengeSe.eq(0),
    `se=${s.space.se.toString()}（进入时 IP=1e400，基线已吃掉旧峰值）`);
}

{
  const mk = (challenge) => {
    const s = newState();
    s.brokenInfinity = true;
    s.resources.matter = D("1e2000");
    s.space.challenge = challenge;
    return s;
  };
  const a = bigCrunchGain(mk(false));
  const b = bigCrunchGain(mk(true));
  const wantB = a.pow(0.5);
  ck("最终 IP 收益（大坍缩）：挑战内严格 ^0.5",
    a.gt(1) && b.gt(1) && b.sub(wantB).abs().div(wantB).lt(1e-12),
    `全额=${a.toString()}｜挑战=${b.toString()}｜应=${wantB.toString()}`);
  ck("挑战系数 / 解锁常量", spaceChallengePower({ space: { challenge: true } }) === 0.5
    && SPACE_UNLOCK_EP.eq(D("1e1200")), `系数 0.5｜解锁 ${SPACE_UNLOCK_EP.toString()}`);
}

{
  const mk = (challenge) => {
    const s = newState();
    s.infinityPoints = D("1e2000");
    s.eternityCount = D(3);
    s.epMultLevel = 2;
    s.space.challenge = challenge;
    return s;
  };
  const a = eternityGain(mk(false));
  const b = eternityGain(mk(true));
  const want = a.pow(0.5);
  ck("最终 EP 收益：挑战内同样 ^0.5（UI/实发同源）",
    a.gt(1) && b.sub(want).abs().div(want).lt(1e-12),
    `全额=${a.toString()}｜挑战=${b.toString()}｜应=${want.toString()}`);
}

{
  const mk = (challenge) => ({
    brokenInfinity: true,
    maxIpThisEternity: D("1e1000"),
    tangramCleared: [6, 6, 6, 6, 0, 0],
    space: { challenge },
  });
  const a = tangramPassiveIpGain(mk(false), 1000, () => D(0));
  const b = tangramPassiveIpGain(mk(true), 1000, () => D(0));
  const split = tangramPassiveIpGain(mk(true), 500, () => D(0)).mul(2);
  const want = a.pow(0.5);
  ck("最终 IP 收益（巧板被动）：挑战内严格 ^0.5，且帧长无关",
    a.gt(0) && b.sub(want).abs().div(want).lt(1e-12)
      && split.sub(b).abs().div(b).lt(1e-12),
    `全额=${String(a).slice(0, 20)}｜挑战=${String(b).slice(0, 20)}｜应=${String(want).slice(0, 20)}｜拆两帧=${String(split).slice(0, 20)}`);
}

{
  const mk = () => {
    const s = newState();
    s.ipTimeBought = true;
    s.space.challenge = true;
    return s;
  };
  const one = mk();
  tick(one, 1);
  const many = mk();
  for (let i = 0; i < 100; i++) tick(many, 0.01);
  const a = one.infinityPoints;
  const b = many.infinityPoints;
  ck("最终 IP 收益（无限长河）：挑战内按速率 ^0.5，1×1s == 100×0.01s",
    a.gt(0) && a.sub(b).abs().div(a).lt(1e-9),
    `1×1s=${String(a).slice(0, 20)}｜100×0.01s=${String(b).slice(0, 20)}`);
}

{
  const mk = (challenge) => {
    const s = newState();
    s.brokenInfinity = true;
    s.maxIpThisEternity = D("1e1000");
    s.tangramCleared = [6, 6, 6, 6, 0, 0];
    s.space.challenge = challenge;
    s.pageUnlocked.space = true;
    return s;
  };
  const off = mk(false);
  tick(off, 1);
  const on = mk(true);
  tick(on, 1);
  const want = off.infinityPoints.pow(0.5);
  ck("挂机被动 IP 接真实 tick：1 秒到账 1%×峰值；挑战内 ^0.5",
    off.infinityPoints.eq(D("1e998")) && on.infinityPoints.gt(0)
      && on.infinityPoints.sub(want).abs().div(want).lt(1e-12)
      && on.space.se.gt(0),
    `普通=${String(off.infinityPoints).slice(0, 18)}｜挑战=${String(on.infinityPoints).slice(0, 18)}｜SE=${String(on.space.se).slice(0, 14)}`);
}

{
  const s = newState();
  const initial = D("1e1000");
  s.brokenInfinity = true;
  s.infinityPoints = initial;
  s.maxIpThisEternity = initial;
  s.tangramCleared = [6, 6, 6, 6, 0, 0];
  for (let i = 0; i < 3600; i++) tick(s, 1);
  const ratio = s.infinityPoints.div(initial).toNumber();
  const baseRatio = s.passiveIpPeakBase.div(initial).toNumber();
  ck("被动 IP 防复利：1e1000 起挂机 3600 秒 ⇒ 约 ×37（线性），不是 ×3.6e15",
    Math.abs(ratio - 37) / 37 < 1e-8 && Math.abs(baseRatio - 1) < 1e-8
      && s.passiveIpAccrued.gt(0),
    `3600s=${ratio.toFixed(6)}×（应37）｜合格峰值基数=${baseRatio.toFixed(12)}×｜累计被动=${String(s.passiveIpAccrued).slice(0, 12)}`);
}

{
  const s = newState();
  s.eternityPoints = D("1e1200");
  s.eternityCount = D(1);
  s.infinityPoints = D("1e400");
  enterSpaceChallenge(s);
  s.space.se = D("1e9");
  const raw = serialize(s);
  const back = deserialize(raw).state;
  ck("空间状态存档往返", back.space.challenge === true && back.space.se.eq(D("1e9"))
    && back.space.challengeSeBase.eq(D(1000)), `challenge=${back.space.challenge}｜se=${back.space.se.toString()}`);
}

{
  const raw = { space: {
    se: "-5", st: "Infinity", ipPeak: "NaN", bestIp: -7, bestEp: "NaN",
    challenge: true, challengeSe: "-3", challengeSeBase: "4",
    upgrades: { du1: 3.9, du2: true, du7: 1, du11: "true", evil: 99 },
  } };
  const sp = deserialize(raw).state.space;
  ck("损坏空间存档：负值/非有限值归零、等级取整、单次归一、未知 du 丢弃",
    sp.se.eq(0) && sp.st.eq(0) && sp.ipPeak.eq(0) && sp.bestIp.eq(0)
      && sp.bestEp.eq(0) && sp.challengeSe.eq(0) && sp.bestEp.eq(0)
      && sp.challengeSeBase.eq(4) && sp.upgrades.du1 === 3 && sp.upgrades.du2 === 1
      && sp.upgrades.du7 === true && sp.upgrades.du11 === undefined && sp.upgrades.evil === undefined,
    `upgrades=${JSON.stringify(sp.upgrades)}｜se=${sp.se}｜st=${sp.st}`);
  ck("spaceLevel 对非法实时值不产生 Infinity/NaN",
    spaceLevel({ space: { upgrades: { du1: Infinity, du2: -3, du3: "NaN", du4: true } } }, "du1") === 0
      && spaceLevel({ space: { upgrades: { du1: Infinity, du2: -3, du3: "NaN", du4: true } } }, "du2") === 0
      && spaceLevel({ space: { upgrades: { du1: Infinity, du2: -3, du3: "NaN", du4: true } } }, "du3") === 0
      && spaceLevel({ space: { upgrades: { du1: Infinity, du2: -3, du3: "NaN", du4: true } } }, "du4") === 1,
    "Infinity/-3/NaN⇒0｜true⇒1");
}

{
  const half = (() => {
    const s = newState();
    s.pageUnlocked.space = true;
    s.eternityPoints = D("1e2400");
    return spaceViewState(s);
  })();
  const reset = newState();
  reset.pageUnlocked.space = true;
  reset.eternityPoints = D(0);
  reset.space.bestEp = D("1e3600");
  reset.space.bestIp = D("1e2000");
  reset.infinityPoints = D(0);
  const achieved = spaceViewState(reset);
  ck("目标进度：解锁点0%、1e2400=50%、达到1e3600后重置仍显示已达成100%",
    Math.abs(spaceProgressPercent(D("1e1200"))) < 1e-12
      && Math.abs(half.progressPct - 50) < 1e-9
      && achieved.targetReached === true && achieved.progressPct === 100
      && achieved.bestIp.eq(D("1e2000")) && achieved.unlocked === true,
    `解锁=${spaceProgressPercent(D("1e1200")).toFixed(3)}%｜1e2400=${half.progressPct.toFixed(3)}%`
      + `｜已达成=${achieved.targetReached} ${achieved.progressPct}%｜峰值IP=${String(achieved.bestIp).slice(0, 12)}`);
}

{
  const s = newState();
  s.eternityPoints = D("1e1200");
  s.eternityCount = D(5);
  s.eternityDarkMatter = D(7);
  s.tangramOwned.largeA = true;
  s.space.upgrades.du1 = 3;
  s.space.se = D(9);
  const epBefore = s.eternityPoints.toString();
  const r = startSpaceChallenge(s);
  ck("进入挑战：自动永恒重置 + 清 EP + 保留七巧板/暗物质/空间",
    !!r?.ok && String(s.eternityCount) === "5" && s.eternityPoints.eq(0)
      && s.eternityPointsTotal.eq(0) && s.space.challenge === true
      && s.tangramOwned.largeA === true && s.eternityDarkMatter.eq(7)
      && s.space.upgrades.du1 === 3 && s.space.se.eq(9),
    `EP ${epBefore}→${s.eternityPoints}｜永恒=${s.eternityCount}｜七巧板=${s.tangramOwned.largeA}`
      + `｜暗物质=${s.eternityDarkMatter}｜du1=${s.space.upgrades.du1}｜challenge=${s.space.challenge}`);
}

{
  const s = newState();
  s.eternityPoints = D("1e1199");
  const locked = startSpaceChallenge(s);
  const s2 = newState();
  s2.eternityPoints = D("1e1200");
  s2.dreamUpgrades.keepDeEternity = true;
  s2.log = [];
  const first = startSpaceChallenge(s2);
  const snapshot = {
    unlocked: s2.pageUnlocked.space === true,
    se: s2.space.se.toString(),
    count: s2.eternityCount.toString(),
  };
  s2.space.se = D(42);
  const again = startSpaceChallenge(s2);
  // 重置后 EP=0，但永久解锁记录仍在，空间 tick 必须继续工作。
  s2.space.st = D(0);
  s2.space.se = D("1e40");
  spaceTick(s2, 1, D(100));
  ck("挑战生命周期：低 EP 拒绝 / 成功后永久解锁 / 重复进入不二次重置 / 无提示日志 / 重置后仍产 ST",
    locked.ok === false && locked.reason === "locked" && first.ok === true
      && snapshot.unlocked && snapshot.se === "0" && snapshot.count === "0"
      && again.ok === false && again.reason === "active" && s2.space.se.eq(D("1e40"))
      && s2.space.challenge === true && s2.log.length === 0 && s2.space.st.gt(0),
    `低EP=${locked.reason}｜首次=${first.ok}｜重复=${again.reason}｜解锁=${snapshot.unlocked}`
      + `｜日志条数=${s2.log.length}｜重置后ST=${String(s2.space.st).slice(0, 12)}`);
}

{
  const s = newState();
  s.eternityPoints = D("1e1200");
  const entered = startSpaceChallenge(s);
  s.space.se = D(123);
  s.infinityPoints = D("1e400");
  s.maxIpThisEternity = D("1e400");
  s.passiveIpAccrued = D(7);
  s.passiveIpPeakBase = D(11);
  const r = doEternity(s);
  ck("挑战内手动永恒：打断挑战、保留 SE、清空本永恒 IP 峰值与被动账本",
    entered.ok && !!r && s.space.challenge === false && s.space.se.eq(123)
      && s.maxIpThisEternity.eq(0) && s.passiveIpAccrued.eq(0) && s.passiveIpPeakBase.eq(0),
    `challenge=${s.space.challenge}｜SE=${s.space.se}｜maxIp=${s.maxIpThisEternity}`
      + `｜passiveAccrued=${s.passiveIpAccrued}｜passiveBase=${s.passiveIpPeakBase}`);
}

{
  const s = newState();
  s.eternityPoints = D("1e1200");
  s.space.se = D(100);
  s.space.st = D("2e5");
  const c1 = spaceUpgradeCost(s, "du1");
  const b1 = buySpaceUpgrade(s, "du1");
  const c2 = spaceUpgradeCost(s, "du1");
  const b7 = buySpaceUpgrade(s, "du7");
  const b11 = buySpaceUpgrade(s, "du11");
  ck("du 购买 / 价格 / du7 自动化解锁 / du11 单次",
    c1.eq(1) && b1.ok && s.space.se.eq(99) && c2.eq(1.5)
      && b7.ok && s.space.upgrades.du7 === true
      && b11.ok && s.space.st.eq(D("99990")) && s.space.upgrades.du11 === true
      && Math.abs(spaceDu11Floor(s) - 0.3) < 1e-12,
    `du1 ${c1}→${c2}｜SE=${s.space.se}｜du7=${b7.ok}｜du11 ST=${s.space.st}｜floor=${spaceDu11Floor(s)}`);
}

{
  const s = newState();
  s.eternityPoints = D("1e1200");
  s.space.upgrades.du7 = true;
  s.space.se = D("1e15");
  s.autoToggles.autoSpaceDu = true;
  const bought = autoBuySpaceDu(s, 1);
  ck("du7 自动化：按秒买 du1~du6、与手动开关联动",
    bought > 0 && spaceLevel(s, "du1") > 0 && spaceLevel(s, "du6") > 0
      && spaceLevel(s, "du7") === 1 && spaceLevel(s, "du4") > 0
      && !Object.prototype.hasOwnProperty.call(s.space, "autoDuCarry")
      && !JSON.stringify(serialize(s)).includes("autoDuCarry"),
    `1 秒买 ${bought} 级｜du1=${spaceLevel(s, "du1")}｜du4=${spaceLevel(s, "du4")}｜du6=${spaceLevel(s, "du6")}`);
  const before = spaceLevel(s, "du1");
  s.autoToggles.autoSpaceDu = false;
  const off = autoBuySpaceDu(s, 1);
  ck("du7 自动开关关闭则不再买", off === 0 && spaceLevel(s, "du1") === before,
    `off bought=${off}｜du1=${spaceLevel(s, "du1")}`);
}

{
  const mk = () => {
    const s = newState();
    s.eternityPoints = D("1e1200");
    s.space.upgrades.du7 = true;
    s.space.se = D("1e30");
    s.autoToggles.autoSpaceDu = true;
    return s;
  };
  const one = mk();
  const n1 = autoBuySpaceDu(one, 1);
  const many = mk();
  let n2 = 0;
  for (let i = 0; i < 1000; i++) n2 += autoBuySpaceDu(many, 0.001);
  const sameLevels = ["du1", "du2", "du3", "du4", "du5", "du6"]
    .every((id) => spaceLevel(one, id) === spaceLevel(many, id));
  const rel = one.space.se.sub(many.space.se).abs().div(one.space.se);
  ck("du7 自动化：按秒预算帧率无关（1s == 1000×1ms；批量与逐帧同结果）",
    n1 === n2 && n1 === 600 && sameLevels && rel.lt(1e-12),
    `1s=${n1} 级｜1000×1ms=${n2} 级｜等级一致=${sameLevels}｜SE相对差=${rel.toString()}`);
}

{
  // 稀缺预算：旧实现 1×1s 会先把 du1 买到买不起，60 帧则六条交替；结果不同。
  const mk = () => {
    const s = newState();
    s.eternityPoints = D("1e1200");
    s.space.upgrades.du7 = true;
    s.space.se = D("1e8");
    s.autoToggles.autoSpaceDu = true;
    return s;
  };
  const one = mk();
  const n1 = autoBuySpaceDu(one, 1);
  const many = mk();
  let n2 = 0;
  for (let i = 0; i < 60; i++) n2 += autoBuySpaceDu(many, 1 / 60);
  const ids = ["du1", "du2", "du3", "du4", "du5", "du6"];
  const sameLevels = ids.every((id) => spaceLevel(one, id) === spaceLevel(many, id));
  const rel = one.space.se.sub(many.space.se).abs().div(one.space.se);
  ck("du7 稀缺 SE：1×1s 与 60×1/60s 买到完全相同的等级与近乎相同的余额",
    n1 === n2 && n1 === 205 && sameLevels && rel.lt(1e-12),
    `等级 ${ids.map((id) => spaceLevel(one, id)).join("/")}｜1s=${n1} 级｜60帧=${n2} 级｜SE相对差=${rel.toString()}`);
}

{
  const s = newState();
  s.space.upgrades = { du1: 1, du4: 1e8, du5: 1, du6: 1, du9: true };
  s.quantum = D(100);
  s.space.st = D("2e5");
  const d1 = spaceDuMult(s, "du1");
  const d4 = spaceDu4EngineLevels(s);
  const d5 = spaceDu5Mult(s);
  const d6 = spaceDu6Mult(s);
  const d9 = spaceDu9Mult(s);
  ck("du 效果：du1/4/5/6/9 数值",
    d1.eq(10) && d4 > 0 && d5.eq(10) && d6.eq(1.5) && Math.abs(d9 - (1 + Math.log10(101))) < 1e-12,
    `du1=${d1}｜du4Levels=${d4.toFixed(0)}｜du5=${d5}｜du6=${d6}｜du9=${d9.toFixed(4)}`);
  s.space.upgrades.du11 = true;
  ck("du11 floor 随 ST 0.3→0.65", Math.abs(spaceDu11Floor(s) - 0.65) < 1e-9,
    `ST=2e5 ⇒ floor=${spaceDu11Floor(s)}`);
  s.space.st = D(1e6);
  ck("du11 floor 10C ⇒ 0.93（未封顶 0.95）", Math.abs(spaceDu11Floor(s) - 0.93) < 1e-9,
    `ST=1e6 ⇒ floor=${spaceDu11Floor(s)}`);
  s.space.st = D("1e309");
  ck("du11 超大 ST 封顶 0.95", Math.abs(spaceDu11Floor(s) - 0.95) < 1e-12,
    `ST=1e309 ⇒ floor=${spaceDu11Floor(s)}`);
  s.space.st = D(0);
  ck("du11 ST<C 保留下限 0.3", Math.abs(spaceDu11Floor(s) - 0.3) < 1e-12,
    `ST=0 ⇒ floor=${spaceDu11Floor(s)}`);
  s.space.upgrades.du11 = false;
  ck("du11 未购买不改变下限", spaceDu11Floor(s) === 0,
    `未购买 ⇒ floor=${spaceDu11Floor(s)}`);
}

{
  const s = newState();
  s.pageUnlocked.space = true;
  s.space.challenge = true;
  s.space.se = D(0);
  s.space.ipPeak = D(0);
  s.infinityPoints = D("1e1000");
  s.dreamPoints = D("1e12");                     // 让 globalMultiplier 的 log10 明显 > 1
  tick(s, 1);
  const gm = globalMultiplier(s);
  const rate = spaceStRate(s, gm);
  ck("挑战首 tick：SE 从 0 新结算后，ST 仍用真实 globalMult 而非占位 0",
    s.space.se.gt(0) && s.space.st.gt(0) && gm.gt(10)
      && s.space.st.sub(rate).abs().div(rate).lt(1e-12),
    `SE=${String(s.space.se).slice(0, 14)}｜ST=${String(s.space.st).slice(0, 14)}｜期望速率=${String(rate).slice(0, 14)}`);
}

{
  const s = newState();
  s.space.upgrades = { du4: 1e6, du6: 1e8 };
  const atCap = { d4: spaceDu4EngineLevels(s), d6: spaceDu6Mult(s).toNumber() };
  s.space.upgrades.du4 = 1e8;
  s.space.upgrades.du6 = 1e10;
  const over = { d4: spaceDu4EngineLevels(s), d6: spaceDu6Mult(s).toNumber() };
  ck("du4/du6 软上限：1e6/1e8 前原值、之后仍增长；100C 等效平均效率 50%",
    atCap.d4 === 1e7 && Math.abs(atCap.d6 - 5001) < 1e-9
      && Math.abs(over.d4 - 5.05e8) < 1 && over.d6 > atCap.d6
      && Math.abs(over.d6 - (1 + 0.5 * Math.sqrt(5.05e9))) < 1e-6
      && [atCap.d4, atCap.d6, over.d4, over.d6].every(Number.isFinite),
    `C⇒du4=${atCap.d4.toExponential(3)}/du6=${atCap.d6.toFixed(2)}｜100C⇒du4=${over.d4.toExponential(3)}/du6=${over.d6.toFixed(2)}`);
}

{
  // ── du1~du6/du9 的真实落点，不只测 helper ──
  const mkDM = () => {
    const s = newState();
    s.eternityCount = D(4);
    s.eternityDarkMatter = 122;
    s.v1Log10 = 130;
    s.darkEnergy = D("1e300");
    s.darkEnergyTotal = D("1e300");
    s.zpe = D("1e300");
    s.phaseTransmuterUnlocked = true;
    s.zpeEngineUnlocked = true;
    s.zpeEngineLevel = D(100);
    return s;
  };
  const dmOff = darkMatterAdditiveTerm(mkDM());
  const dmOnState = mkDM();
  dmOnState.space.upgrades.du1 = 1;
  const dmOn = darkMatterAdditiveTerm(dmOnState);

  const tg = newState();
  const convOff = tangramConvRateMult(tg).toNumber();
  const freqOff = tangramCountFreqMult(tg).toNumber();
  tg.space.upgrades.du2 = 1;
  const convOn = tangramConvRateMult(tg).toNumber();
  const freqOn = tangramCountFreqMult(tg).toNumber();

  const qu = newState();
  const qpOff = quantumPerPair(qu);
  qu.space.upgrades.du3 = 1;
  const qpOn = quantumPerPair(qu);

  const eng = newState();
  eng.zpeEngineUnlocked = true;
  const engOff = effectiveEngineLevel(eng).toNumber();
  eng.space.upgrades.du4 = 10;
  const engOn = effectiveEngineLevel(eng).toNumber();

  const du4A = newState();
  du4A.zpeEngineUnlocked = true;
  du4A.space.upgrades.du4 = 10;
  du4A.darkEnergy = D("1e10");
  du4A.darkEnergyTotal = D("1e10");
  const du4Base = newState();
  du4Base.zpeEngineUnlocked = true;
  du4Base.darkEnergy = D("1e10");
  du4Base.darkEnergyTotal = D("1e10");
  tick(du4A, 0.01);
  tick(du4Base, 0.01);

  const ent = newState();
  ent.levels.entropyCoeff = D(10);
  const convEntOff = conversion(ent).output;
  ent.space.upgrades.du5 = 1;
  const convEntOn = conversion(ent).output;

  const freq = newState();
  const freqBase = countFreqAddTerm(freq).toNumber();
  freq.space.upgrades.du6 = 1;
  const freqBoost = countFreqAddTerm(freq).toNumber();

  const vdOffState = newState();
  vdOffState.quantum = D(100);
  vdOffState.voidUpgrades = { v1: true, v4: true, v5: true, v7: true };
  vdOffState.levels.entropyCoeff = D(10);
  const vdOff = {
    v1: zpeBaseMultiplier(vdOffState).toNumber(),
    v4: dreamCoefficient(vdOffState),
    v5: conversion(vdOffState).output.toNumber(),
    v7: doClick(vdOffState).toNumber(),
  };
  const vdOnState = newState();
  vdOnState.quantum = D(100);
  vdOnState.voidUpgrades = { v1: true, v4: true, v5: true, v7: true };
  vdOnState.levels.entropyCoeff = D(10);
  vdOnState.space.upgrades.du9 = true;
  const vdOn = {
    v1: zpeBaseMultiplier(vdOnState).toNumber(),
    v4: dreamCoefficient(vdOnState),
    v5: conversion(vdOnState).output.toNumber(),
    v7: doClick(vdOnState).toNumber(),
  };
  const du9 = spaceDu9Mult(vdOnState);
  const ratio9 = (a, b) => a > 0 && Math.abs(b / a - du9) / du9 < 1e-12;
  const engFreqUnlocked = (() => {
    const s = newState();
    s.zpeEngineUnlocked = true;
    s.space.upgrades.du4 = 1;                    // 10 个免费引擎等级 ≥ 门槛 5
    return zpeEngineCountFreqUnlocked(s);
  })();

  ck("du1 落点：暗物质加法项 ×10", dmOff.gt(0) && dmOn.eq(dmOff.mul(10)),
    `${String(dmOff).slice(0, 14)} → ${String(dmOn).slice(0, 14)}`);
  ck("du2 落点：七巧板转化/计数倍率 ×10", convOff > 0 && convOn === convOff * 10 && freqOn === freqOff * 10,
    `转化 ${convOff}→${convOn}｜计数 ${freqOff}→${freqOn}`);
  ck("du3 落点：每对量子 2→20", qpOff === 2 && qpOn === 20, `${qpOff}→${qpOn}`);
  ck("du4 落点：有效引擎等级 0→100，且解锁计数频率、加速 DE 自增长",
    engOff === 0 && engOn === 100 && engFreqUnlocked && du4A.darkEnergy.gt(du4Base.darkEnergy),
    `有效等级 ${engOff}→${engOn}｜计数频率解锁=${engFreqUnlocked}｜DE ${du4Base.darkEnergy}→${du4A.darkEnergy}`);
  ck("du5 落点：熵→粒子 output ×10", convEntOff.gt(0) && convEntOn.eq(convEntOff.mul(10)),
    `${convEntOff.toString()}→${convEntOn.toString()}`);
  ck("du6 落点：计数频率 1→1.5", freqBase === 1 && freqBoost === 1.5,
    `${freqBase}→${freqBoost}`);
  ck("du9 落点：v1/v4/v5/v7 数值型虚空升级强度均 ×du9Mult（≈3.004）",
    ratio9(vdOff.v1, vdOn.v1) && ratio9(vdOff.v4, vdOn.v4) && vdOn.v5 > vdOff.v5
      && ratio9(vdOff.v7, vdOn.v7),
    `du9=${du9.toFixed(4)}｜v1 ${vdOff.v1}→${vdOn.v1}｜v4 ${vdOff.v4}→${vdOn.v4}`
      + `｜v5 ${vdOff.v5}→${vdOn.v5}｜v7 ${vdOff.v7}→${vdOn.v7}`);
}

{
  const s = newState();
  s.brokenInfinity = true;
  s.space.st = D("1e5");
  const raw = overloadFactor(s, D("1e100000"));
  s.space.upgrades.du11 = true;
  const after = overloadFactor(s, D("1e100000"));
  ck("du11 已离开物质超载（overloadFactor 不吃 du11）", raw.eq(after),
    `无du11=${raw.toPrecision?.(4) ?? raw}｜有du11=${after.toPrecision?.(4) ?? after}`);
}

{
  const mk = (owned) => {
    const s = newState();
    s.darkEnergyTotal = D("1e2000");
    s.space.st = D("1e5");
    if (owned) s.space.upgrades.du11 = true;
    return darkEnergyMultiplier(s);
  };
  const m0 = mk(false);
  const m1 = mk(true);
  ck("du11 接到新 DE 倍率削弱：0.3 floor 生效", m1.gt(m0) && m1.isFinite(),
    `无du11=${String(m0).slice(0, 18)}｜有du11=${String(m1).slice(0, 18)}（ST=1e5 ⇒ floor=0.3）`);
}

{
  const s = newState();
  s.eternityCount = D(4);
  s.eternityDarkMatter = D(122);
  s.v1Log10 = 130;
  s.darkEnergy = D("1e300");
  s.darkEnergyTotal = D("1e300");
  s.zpe = D("1e300");
  s.phaseTransmuterUnlocked = true;
  s.zpeEngineUnlocked = true;
  s.zpeEngineLevel = D(100);
  s.space.upgrades = { du1: 1e6, du2: 1e6, du3: 1e6 };
  const term = darkMatterAdditiveTerm(s);
  const dm = darkEnergyMultiplier(s);
  const dr = darkEnergyRate(s);
  ck("du 大等级 + 暗物质：DE 倍率/速率/加法项都不 ∞",
    term.isFinite() && dm.isFinite() && dr.isFinite(),
    `du=1e6 ⇒ term=${String(term).slice(0, 20)}｜mult=${String(dm).slice(0, 20)}｜rate=${String(dr).slice(0, 20)}`);
}

{
  const a = newState();
  a.darkEnergy = D("1e300");
  const b = newState();
  b.darkEnergy = D("1e5000");
  const a1 = deGrowthRate(a, 1);
  const a2 = deGrowthRate(b, 1);
  const m1s = newState();
  m1s.darkEnergyTotal = D("1e1000");
  const m2s = newState();
  m2s.darkEnergyTotal = D("1e2000");
  const m1 = darkEnergyMultiplier(m1s);
  const m2 = darkEnergyMultiplier(m2s);
  ck("归一化：DE 自增长不随量级衰减，倍率只吃有效量上限",
    Math.abs(a2 / a1 - 1) < 1e-12 && m1.isFinite() && m2.isFinite()
      && m2.sub(m1).abs().lt(1) && m2.lt(400),
    `a(1e300)=${a1}｜a(1e5000)=${a2}｜mult(1e1000)=${String(m1).slice(0, 18)}｜mult(1e2000)=${String(m2).slice(0, 18)}`);
}

{
  const huge = D(10).pow(D(10).pow(309));         // log10(DE)=1e309 ⇒ 超出 Number 上限
  const a = newState();
  a.darkEnergyTotal = huge;
  const off = darkEnergyMultiplier(a);
  a.space.st = D("1e300");
  a.space.upgrades.du11 = true;
  const on = darkEnergyMultiplier(a);
  ck("du11 对超 Number 范围的 log10(DE) 仍生效（全程 Decimal，不静默跳过）",
    off.isFinite() && on.isFinite() && on.gt(off)
      && on.div(off).gt("1e300"),
    `无du11=${off.toString()}｜有du11=${String(on).slice(0, 22)}｜比值≈${on.div(off).toExponential(3)}`);
}

// ── 多边形 UI 的数据投影 / 可买级数 / 几何（M4 提案，lead 合并回归） ──────
{
  const cases = ["0", "1", "3", "10", "100", "1e6", "1e25"];
  let allOk = true;
  const detail = [];
  for (const bal of cases) {
    for (const id of ["du1", "du4", "du6"]) {
      const probe = newState();
      probe.eternityPoints = D("1e1200");
      probe.pageUnlocked.space = true;
      probe.space.se = D(bal);
      const want = spaceAffordableLevels(probe, id);
      let bought = 0;
      while (bought < 5000 && buySpaceUpgrade(probe, id).ok) bought++;
      const atMax = !buySpaceUpgrade(probe, id).ok;
      const ok = want === bought && atMax;
      if (!ok) allOk = false;
      detail.push(`${id}@${bal}=${want}/${bought}`);
    }
  }
  ck("UI 可买级数 == 实际连买（du1/du4/du6 × 7 档余额，下一级必失败）", allOk, detail.slice(0, 6).join("｜") + " …");

  const zero = newState();
  zero.pageUnlocked.space = true;
  const noRepeat = ["du1", "du2", "du3", "du4", "du5", "du6"].map((id) => spaceAffordableLevels(zero, id));
  const singles = ["du7", "du9", "du11"].map((id) => spaceAffordableLevels(zero, id));
  const deferred = ["du8", "du10"].map((id) => spaceAffordableLevels(zero, id));
  const huge = newState();
  huge.pageUnlocked.space = true;
  huge.space.upgrades.du1 = 1e6;
  huge.space.se = D("1e200000");
  const hn = spaceAffordableLevels(huge, "du1");
  ck("UI 可买级数边界：零余额/单次/暂缓为 0；大等级仍安全整数",
    noRepeat.every((n) => n === 0) && singles.every((n) => n === 0) && deferred.every((n) => n === 0)
      && Number.isSafeInteger(hn) && hn > 0,
    `零余额=${noRepeat.join("/")}｜单次=${singles.join("/")}｜暂缓=${deferred.join("/")}｜大等级可买=${hn}`);
}

{
  const s = newState();
  s.pageUnlocked.space = true;
  s.eternityPoints = D("1e2400");
  s.space.upgrades = { du1: 32, du2: 30, du3: 18, du4: 12, du5: 25, du6: 9, du7: true };
  s.space.se = D("1e6");
  s.space.st = D("2e5");
  s.quantum = D(100);
  const radar = spaceRadarView(s);
  const ladder = spaceLadderView(s);
  const goal = spaceGoalView(s);
  const full = spaceStRateView(s);
  ck("多边形投影：六边形 6 轴 / 五边形 5 点 / 目标环 6 段，且与公式同源",
    radar.axes.length === 6 && ladder.nodes.length === 5 && goal.segments.length === 6
      && radar.maxRef === Math.max(...radar.axes.map((a) => a.ref))
      && Math.abs(goal.frac * 100 - spaceProgressPercent(D("1e2400"))) < 1e-12
      && goal.segments.slice(0, 3).every((v) => v === 1) && goal.segments.slice(3).every((v) => v === 0)
      && ladder.nodes.find((n) => n.id === "du7").status === "owned"
      && ladder.nodes.find((n) => n.id === "du8").status === "deferred"
      && ladder.nodes.find((n) => n.id === "du9").status === "ready"
      && ladder.nodes.find((n) => n.id === "du11").status === "ready",
    `轴=${radar.axes.length}｜maxRef=${radar.maxRef}｜段=${goal.segments.join(",")}`
      + `｜阶梯=${ladder.nodes.map((n) => `${n.id}:${n.status}`).join(" ")}`);
  ck("挑战对照：普通状态下 rateIn = sqrt(rateFull)（不能把全额误标为挑战内）",
    full.rate.eq(full.rateFull) && full.rateIn.sub(full.rateFull.pow(0.5)).abs().div(full.rateIn).lt(1e-12),
    `全额=${full.rateFull}｜挑战内=${full.rateIn}`);
  const f = spaceFormulaText();
  ck("UI 公式文案：ST 写明 max(10,gm)，系数来自 SPACE_DESIGN，当前效果来自 helper",
    f.st.includes("max(10") && f.se.includes("/40") && f.st.includes("0.01") && f.challenge.includes("0.5")
      && spaceEffectNow(s, "du1").startsWith("当前 ×") && spaceEffectNow(s, "du7").includes("已解锁")
      && spaceEffectNow(s, "du8") === "",
    `ST=${f.st}｜du1=${spaceEffectNow(s, "du1")}｜du11=${spaceEffectNow(s, "du11")}`);
  s.space.st = D("2e5");
  s.space.upgrades.du11 = true;
  const floor1 = spaceEffectNow(s, "du11");
  s.space.st = D("1e6");
  const floor2 = spaceEffectNow(s, "du11");
  s.space.upgrades.du9 = true;
  s.quantum = D(1e9);
  const qBefore = spaceEffectNow(s, "du9");
  s.quantum = D(100);
  const qAfter = spaceEffectNow(s, "du9");
  ck("动态效果读数：du11 随 ST、du9 随量子变化（不被等级缓存冻住）",
    floor1 !== floor2 && qBefore !== qAfter && floor2.includes("0.930") && qBefore.includes("×10.00"),
    `du11 ${floor1}→${floor2}｜du9 ${qAfter}→${qBefore}`);
}

{
  const pts = polygonPoints(100, 100, 60, 6).split(" ").map((p) => p.split(",").map(Number));
  const inBox = pts.every(([x, y]) => x >= 0 && x <= 200 && y >= 0 && y <= 200);
  const top = pts[0];
  const zero = radialPoints(100, 100, 60, [0, 0, 0, 0, 0, 0]);
  const one = radialPoints(100, 100, 60, [1, 1, 1, 1, 1, 1]);
  const full = ringSegmentPath(0, 6, { cx: 100, cy: 100, rOut: 94, rIn: 62 });
  const half = ringSegmentPath(0, 6, { cx: 100, cy: 100, rOut: 94, rIn: 62, t0: 0.07, t1: 0.5 });
  const none = ringSegmentPath(0, 6, { cx: 100, cy: 100, rOut: 94, rIn: 62, t0: 0.07, t1: 0.07 });
  const p = polar(100, 100, 82, 30);
  ck("多边形几何：六点全在 viewBox、12点起、零半径退化/满半径贴外圈、环段可空可满",
    pts.length === 6 && inBox && Math.abs(top[0] - 100) < 0.01 && Math.abs(top[1] - 40) < 0.01
      && zero.split(" ").every((q) => q === "100,100") && one === polygonPoints(100, 100, 60, 6)
      && full.startsWith("M") && full.endsWith("Z") && half.length < full.length && none === ""
      && p.x > 100 && p.y > 100,
    `首点=(${top[0]},${top[1]})｜零半径=${zero.split(" ").length}点｜环段 满/半/空=${full.length}/${half.length}/${none.length}`);
}

console.log();
console.log("=".repeat(96));
console.log(fails === 0 ? "  ✅ 全部通过" : `  ❌ ${fails} 项失败`);
console.log("=".repeat(96));
process.exit(fails ? 1 : 0);
