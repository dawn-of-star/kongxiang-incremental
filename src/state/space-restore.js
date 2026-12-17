/**
 * state/space-restore.js —— 空间膨胀存档字段的白名单还原与清洗。
 *
 * 独立成模块：serialize.js 有 350 行预算；这里只处理空间状态，不碰存档格式其他部分。
 */
import { SPACE_UPGRADES } from "../space/config.js";
import { D } from "./helpers.js";

const KNOWN_UPGRADES = new Map(SPACE_UPGRADES.map((u) => [u.id, u]));

/**
 * @param {object|undefined} raw 存档里的 raw.space
 * @param {(v:any)=>any} dec Decimal 解码（非有限/损坏 ⇒ 0）
 */
export function restoreSpace(raw, dec) {
  const sp = raw && typeof raw === "object" ? raw : {};
  const upgrades = {};
  if (sp.upgrades && typeof sp.upgrades === "object") {
    for (const [id, v] of Object.entries(sp.upgrades)) {
      const cfg = KNOWN_UPGRADES.get(id);
      if (!cfg) continue;                         // 只认配置表里的 du，丢弃未知键
      if (cfg.repeatable) {
        const n = v === true ? 1 : Number(v);
        if (Number.isFinite(n) && n > 0) upgrades[id] = Math.min(Number.MAX_SAFE_INTEGER, Math.floor(n));
      } else if (v === true || (Number.isFinite(Number(v)) && Number(v) > 0)) {
        upgrades[id] = true;                      // 单次升级统一成 true
      }
    }
  }
  const nonNeg = (v) => {
    const d = dec(v);
    return d.lt(0) ? D(0) : d;
  };
  return {
    se: nonNeg(sp.se),
    st: nonNeg(sp.st),
    challenge: sp.challenge === true,
    ipPeak: nonNeg(sp.ipPeak),
    bestIp: nonNeg(sp.bestIp),
    bestEp: nonNeg(sp.bestEp),
    challengeSe: nonNeg(sp.challengeSe),
    challengeSeBase: nonNeg(sp.challengeSeBase),
    upgrades,
  };
}
