#!/usr/bin/env node
/**
 * tools/plugin-bridge-lab.mjs —— 插件通道**纯逻辑**回归（评审第 7 条）
 *
 * 只测不碰网络的三个导出纯函数：
 *   · createExecCache            —— localStorage 执行记录 / 降级内存
 *   · processActionBatch         —— 至多一次：in_progress → dispatch → 落缓存 → 回执
 *   · trimSnapshotForTransport   —— log 12×300；>16KB 逐级降级到最小摘要
 *
 * 为什么单独测：`dom-smoke` 跑在独立页（`/`），走不到 `/plugin/<id>/ui/`；
 * 而这三个函数是「刷新不重复购买」和「快照不超限」的最后一道防线。
 *
 * 环境：动态 import 之前先塞好 `globalThis.window`（localStorage 假件）与
 * fake fetch（纯函数一旦联网就当场失败）。
 *
 * 退出码：0 = 全过；1 = 有失败（`run-all` 会据此判失败）
 */
import { isDeepStrictEqual } from "node:util";

const names = [];
const failures = [];

function check(name, cond) {
  names.push(name);
  if (cond) return;
  failures.push(name);
  console.log(`     ❌ ${name}`);
}

function eq(name, actual, expected) {
  names.push(name);
  if (isDeepStrictEqual(actual, expected)) return;
  failures.push(name);
  console.log(`     ❌ ${name}\n        实际: ${JSON.stringify(actual)}\n        期望: ${JSON.stringify(expected)}`);
}

// ══════════════════════════════════════════════════════════
// 假浏览器环境（**必须在动态 import 之前**）
// ══════════════════════════════════════════════════════════
const LOCATION = { pathname: "/plugin/lab/ui/", origin: "http://lab.local" };

function makeStorage() {
  const map = new Map();
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

function installWindow(storage = makeStorage()) {
  globalThis.window = { location: { ...LOCATION }, localStorage: storage };
  return storage;
}

installWindow();
globalThis.fetch = async (url) => {
  throw new Error(`纯逻辑测试不应联网：${url}`);
};

const { createExecCache, processActionBatch, trimSnapshotForTransport } =
  await import(new URL("../src/neko/plugin-bridge.js", import.meta.url).href);
const { createControlHandler } = await import(new URL("../src/neko/control.js", import.meta.url).href);

const action = (id, extra = {}) => ({
  action_id: id,
  type: "buyRepeatable",
  payload: { id: "particleBoost", max: false, ...(extra.payload ?? {}) },
  reason: extra.reason ?? "",
});

console.log("=".repeat(78));
console.log("plugin-bridge 纯逻辑回归：执行缓存 / 至多一次 / 快照裁剪");
console.log("=".repeat(78));

// ══════════════════════════════════════════════════════════
// a) 新动作：dispatch 前写 in_progress，执行后写 ok/rejected，只 dispatch 一次
// ══════════════════════════════════════════════════════════
console.log("\n  a) 新动作：dispatch 前 in_progress，执行后 ok/rejected");
{
  installWindow();
  const cache = createExecCache("lab");
  const dispatched = [];
  const reports = [];
  let statusDuringDispatch = null;

  const count = await processActionBatch([action("proc:a1", { reason: "test" })], {
    execCache: cache,
    dispatchActions: async (batch) => {
      statusDuringDispatch = cache.get("proc:a1")?.status ?? null;
      dispatched.push(batch);
      return { results: [{ status: "ok", reason: null }] };
    },
    reportResult: async (...args) => { reports.push(args); return true; },
  });

  eq("a1 返回本批条数", count, 1);
  eq("a2 dispatch 期间缓存 = in_progress", statusDuringDispatch, "in_progress");
  eq("a3 dispatch 只发生一次", dispatched.length, 1);
  eq("a4 dispatch 载荷保留 reason", dispatched[0], [
    { type: "buyRepeatable", payload: { id: "particleBoost", max: false, reason: "test" } },
  ]);
  eq("a5 执行后缓存 = ok", cache.get("proc:a1")?.status ?? null, "ok");
  eq("a6 ok 回执（reason 空）", reports[0], ["proc:a1", "ok", ""]);

  const rejectedReports = [];
  await processActionBatch([action("proc:a2")], {
    execCache: cache,
    dispatchActions: async () => ({ results: [{ status: "rejected", reason: "未到阶段" }] }),
    reportResult: async (...args) => { rejectedReports.push(args); return true; },
  });
  eq("a7 rejected 落缓存", cache.get("proc:a2")?.status ?? null, "rejected");
  eq("a8 rejected 回执保留原因", rejectedReports[0], ["proc:a2", "rejected", "未到阶段"]);
}

// ══════════════════════════════════════════════════════════
// b) 重投 ok/rejected：只补回执，不再 dispatch
// ══════════════════════════════════════════════════════════
console.log("\n  b) 重投 ok/rejected：只补回执，不再 dispatch");
{
  installWindow();
  const cache = createExecCache("lab");
  cache.set("dup:ok", { status: "ok", reason: "", t: 1 });
  cache.set("dup:no", { status: "rejected", reason: "未到阶段", t: 2 });
  let dispatchCalls = 0;
  const reports = [];

  await processActionBatch([action("dup:ok"), action("dup:no")], {
    execCache: cache,
    dispatchActions: async () => { dispatchCalls += 1; return { results: [] }; },
    reportResult: async (...args) => { reports.push(args); return true; },
  });

  eq("b1 重投不 dispatch", dispatchCalls, 0);
  eq("b2 ok 补回执", reports[0], ["dup:ok", "ok", ""]);
  eq("b3 rejected 补回执", reports[1], ["dup:no", "rejected", "未到阶段"]);
  eq("b4 缓存状态未被改写",
    [cache.get("dup:ok")?.status, cache.get("dup:no")?.status], ["ok", "rejected"]);
}

// ══════════════════════════════════════════════════════════
// c) 重投 in_progress：报 uncertain、不 dispatch、ack 成功才推进缓存
// ══════════════════════════════════════════════════════════
console.log("\n  c) 重投 in_progress：uncertain、不 dispatch、ack 成功才推进");
{
  installWindow();
  const cache = createExecCache("lab");
  let dispatchCalls = 0;
  const reports = [];
  const deps = (reportResult) => ({
    execCache: cache,
    dispatchActions: async () => { dispatchCalls += 1; return { results: [] }; },
    reportResult,
  });

  cache.set("mid:1", { status: "in_progress", reason: "", t: 1 });
  await processActionBatch([action("mid:1")], deps(async (...args) => { reports.push(args); return true; }));
  eq("c1 in_progress 不 dispatch", dispatchCalls, 0);
  eq("c2 回执 = uncertain + 固定文案", reports[0], ["mid:1", "uncertain", "页面中断，未确认是否执行"]);
  eq("c3 ack 成功才推进缓存", cache.get("mid:1")?.status ?? null, "uncertain");

  cache.set("mid:2", { status: "in_progress", reason: "", t: 2 });
  const reports2 = [];
  await processActionBatch([action("mid:2")], deps(async (...args) => { reports2.push(args); return false; }));
  eq("c4 ack 失败：仍不 dispatch", dispatchCalls, 0);
  eq("c5 ack 失败：缓存保持 in_progress", cache.get("mid:2")?.status ?? null, "in_progress");
  eq("c6 ack 失败仍尝试过回执", reports2.length, 1);
}

// ══════════════════════════════════════════════════════════
// d) trimSnapshot：12×300；>16KB 逐级删 log / rates / multipliers；最小摘要
// ══════════════════════════════════════════════════════════
console.log("\n  d) trimSnapshot：12×300；>16KB 逐级降级；最小摘要");
{
  const bigLog = Array.from({ length: 40 }, (_, i) => ({ t: i, kind: "system", text: "x".repeat(1000) }));
  const snapshot = {
    schema: 1, t: 111, resources: { matter: 1 }, progress: {},
    log: bigLog, rates: { a: 1 }, multipliers: { b: 2 },
  };
  const trimmed = trimSnapshotForTransport(snapshot);
  eq("d1 log 裁到 12 条", trimmed.log.length, 12);
  check("d2 每条 text ≤ 300 字", trimmed.log.every((entry) => entry.text.length <= 300));
  check("d3 整包 JSON ≤ 16KB", JSON.stringify(trimmed).length <= 16 * 1024);
  eq("d4 rates/multipliers 保留", [trimmed.rates, trimmed.multipliers], [{ a: 1 }, { b: 2 }]);
  check("d5 不改原快照", bigLog[0].text.length === 1000 && snapshot.log.length === 40);

  const heavy = {
    schema: 1, t: 222, resources: { matter: 1 },
    log: [{ t: 0, kind: "system", text: "ok" }],
    rates: { big: "y".repeat(20000) }, multipliers: { big: "z".repeat(20000) },
  };
  const noHeavy = trimSnapshotForTransport(heavy);
  check("d6 >16KB 先删 log", noHeavy.log === undefined);
  check("d7 再删 rates/multipliers", noHeavy.rates === undefined && noHeavy.multipliers === undefined);
  eq("d8 其余字段保留", noHeavy.resources, { matter: 1 });

  const huge = { schema: 1, t: 333, resources: { huge: "q".repeat(20000) }, log: [] };
  eq("d9 仍超限 ⇒ 最小摘要", trimSnapshotForTransport(huge),
    { schema: 1, t: 333, error: "snapshot_too_large" });
  eq("d10 非对象原样返回",
    [trimSnapshotForTransport(null), trimSnapshotForTransport(undefined)], [null, undefined]);
}

// ══════════════════════════════════════════════════════════
// e) localStorage 抛错：退回内存 Map，不抛
// ══════════════════════════════════════════════════════════
console.log("\n  e) localStorage 不可用：退回内存 Map，不抛");
{
  const denied = { location: { ...LOCATION } };
  Object.defineProperty(denied, "localStorage", {
    configurable: true,
    get() { throw new Error("localStorage denied"); },
  });
  globalThis.window = denied;
  let threw = null;
  let cache = null;
  try {
    cache = createExecCache("denied");
    cache.set("mem:1", { status: "ok", reason: "", t: 1 });
  } catch (err) { threw = err; }
  check("e1 读不到 localStorage 不抛", threw === null);
  eq("e2 内存缓存可读", cache?.get("mem:1")?.status ?? null, "ok");

  const quota = makeStorage();
  quota.setItem = () => { throw new Error("quota exceeded"); };
  globalThis.window = { location: { ...LOCATION }, localStorage: quota };
  threw = null;
  cache = null;
  try {
    cache = createExecCache("quota");
    cache.set("mem:2", { status: "rejected", reason: "x", t: 2 });
  } catch (err) { threw = err; }
  check("e3 写 localStorage 失败不抛", threw === null);
  eq("e4 写失败后内存仍可用", cache?.get("mem:2")?.status ?? null, "rejected");
}

// ══════════════════════════════════════════════════════════
// f) control → action：k 必须转发（buyEpMult / buyDarkMatter 买几级，不是买满）
// ══════════════════════════════════════════════════════════
console.log("\n  f) control 转发 k / max，且不同 k 不被 3 秒去重误伤");
{
  const calls = [];
  const api = {
    buyEpMult: (_s, k) => { calls.push({ type: "buyEpMult", k }); return 1; },
    buyDarkMatter: (_s, k) => { calls.push({ type: "buyDarkMatter", k }); return 1; },
  };
  const handle = createControlHandler({ getState: () => ({}), actionApi: api });
  const r1 = handle(null, { payload: { type: "buyEpMult", k: 1, max: false } });
  const r2 = handle(null, { payload: { type: "buyEpMult", k: 2, max: false } });
  const r3 = handle(null, { payload: { type: "buyDarkMatter", k: 3, max: false } });
  const r4 = handle(null, { payload: { type: "buyEpMult", max: true } });
  const dup = handle(null, { payload: { type: "buyEpMult", max: true } });
  check("f1 k=1 原样到达 engine（不再被 control 丢成买满）", r1.status === "ok" && calls[0]?.k === 1);
  check("f2 不同 k 不互相算 3 秒重复（k=2 也执行）", r2.status === "ok" && calls[1]?.k === 2);
  check("f3 buyDarkMatter 的 k 也保留", r3.status === "ok" && calls[2]?.k === 3);
  check("f4 不带 k 的旧 control 仍按 max 处理", r4.status === "ok" && calls[3]?.k === null);
  check("f5 完全相同的 control 仍 3 秒去重", dup.status === "duplicate");
}

// ══════════════════════════════════════════════════════════
// 汇总
// ══════════════════════════════════════════════════════════
console.log("\n" + "=".repeat(78));
if (failures.length) {
  console.log(`  ❌ ${failures.length}/${names.length} 项失败：`);
  for (const name of failures) console.log(`     - ${name}`);
  console.log("=".repeat(78));
  process.exit(1);
}
console.log(`  ✅ plugin-bridge 纯逻辑 ${names.length} 项断言全部通过`);
