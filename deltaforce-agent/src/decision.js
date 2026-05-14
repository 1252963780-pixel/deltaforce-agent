"use strict";

/**
 * 决策 Agent — 长链推理引擎
 *
 * 输入：游戏状态 + 市场行情 + 用户配置
 * 输出：结构化的制造计划
 *
 * 推理链：
 *   Step 1: 解析游戏状态，识别可操作的制造台
 *   Step 2: 拉取市场行情，计算所有物品利润
 *   Step 3: 匹配用户约束 (优先级、材料库存、策略模式)
 *   Step 4: 生成短期操作指令 + 长期制造排期
 *   Step 5: 输出结构化指令给操作 Agent
 */

const market = require("./market");

// ---- 决策 Agent 主入口 ----
async function decide(gameState, config) {
  console.log("\n═══════════════════════════════════════");
  console.log("  [决策 Agent] 开始长链推理");
  console.log("═══════════════════════════════════════");

  const reasoningTrace = [];

  // ============ Step 1: 解析游戏状态 ============
  console.log("\n[Step 1/5] 解析游戏状态...");
  const parsedState = parseGameState(gameState);

  // 如果有弹窗，优先级最高：生成关闭弹窗指令
  if (parsedState.pendingPopup) {
    console.log("  ⚠ 检测到弹窗，优先处理");
    const instruction = {
      priority: "critical",
      action: "close_popup",
      reason: `关闭弹窗: ${parsedState.pendingPopup.type}`,
    };
    reasoningTrace.push({ step: "state_analysis", result: "popup_detected", instruction });
    return { instructions: [instruction], reasoningTrace, state: parsedState };
  }

  // 检查是否有待收取的成品
  const collectibleBenches = Object.entries(parsedState.workbenches)
    .filter(([, wb]) => wb.status === "有成品待收取")
    .map(([name]) => name);

  if (collectibleBenches.length > 0) {
    console.log(`  发现 ${collectibleBenches.length} 个制造台有成品待收取: ${collectibleBenches.join(", ")}`);
  }

  reasoningTrace.push({
    step: "state_analysis",
    result: {
      screen: parsedState.screen,
      workbenchStatuses: parsedState.workbenches,
      collectibleBenches,
    },
  });

  // ============ Step 2: 获取市场行情 & 利润计算 ============
  console.log("\n[Step 2/5] 拉取市场行情，计算利润...");

  const marketPrices = await market.fetchPrices(
    process.env.MARKET_API_URL || "https://api.kkrb.net/deltaforce/prices"
  );

  const rankedAll = market.rankAllItems(marketPrices, config.crafting);

  console.log("  Top 5 利润排行:");
  for (const item of rankedAll.slice(0, 5)) {
    console.log(`    ${item.item} — 净利: ${item.netProfit.toLocaleString()} 哈夫币 | 时利: ${item.profitPerHour.toLocaleString()}/h | ROI: ${item.roi}%`);
  }

  reasoningTrace.push({
    step: "market_analysis",
    result: { topItems: rankedAll.slice(0, 5).map((i) => i.item), dataSource: marketPrices ? "api" : "fallback" },
  });

  // ============ Step 3: 约束匹配 ============
  console.log("\n[Step 3/5] 匹配约束条件...");

  const strategy = config.crafting?.strategy || "max_profit";
  const priorityLists = {
    priority_ammo: config.crafting?.priority_ammo || [],
    priority_armor: config.crafting?.priority_armor || [],
  };

  const recommended = market.getRecommendedItems(rankedAll, strategy, priorityLists);

  // 检查哪些工作台空闲
  const idleBenches = Object.entries(parsedState.workbenches)
    .filter(([, wb]) => wb.status === "空闲")
    .map(([name]) => name);

  console.log(`  策略: ${strategy}`);
  console.log(`  空闲制造台: ${idleBenches.length > 0 ? idleBenches.join(", ") : "无"}`);
  console.log(`  弹药推荐: ${recommended.ammo.slice(0, 3).map((i) => i.item).join(", ")}`);
  console.log(`  护甲推荐: ${recommended.armor.slice(0, 3).map((i) => i.item).join(", ")}`);

  reasoningTrace.push({
    step: "constraint_matching",
    result: {
      strategy,
      idleBenches,
      recommendedAmmo: recommended.ammo.slice(0, 3),
      recommendedArmor: recommended.armor.slice(0, 3),
    },
  });

  // ============ Step 4: 生成制造计划 ============
  console.log("\n[Step 4/5] 生成制造计划...");

  const instructions = [];

  // 4a: 优先收取成品
  for (const benchName of collectibleBenches) {
    instructions.push({
      priority: "high",
      action: "collect",
      target: benchName,
      reason: `收取 ${parsedState.workbenches[benchName].crafting_item || "成品"}`,
      workbenchType: benchToType(benchName),
    });
  }

  // 4b: 为空闲制造台分配制造任务
  for (const benchName of idleBenches) {
    const benchType = benchToType(benchName);
    const candidates =
      benchType === "workbench" ? recommended.ammo : recommended.armor;

    // 找到能制造的第一个物品
    const chosen = candidates.length > 0 ? candidates[0] : null;

    if (chosen) {
      instructions.push({
        priority: "normal",
        action: "start_craft",
        target: benchName,
        item: chosen.item,
        itemType: chosen.type,
        expectedProfit: chosen.netProfit,
        expectedProfitPerHour: chosen.profitPerHour,
        reason: `制造 ${chosen.item} — 预计净利 ${chosen.netProfit.toLocaleString()} 哈夫币 (${chosen.profitPerHour.toLocaleString()}/h)`,
        workbenchType: benchType,
      });
    } else {
      console.log(`  ⚠ ${benchName} 空闲但无可制造物品，跳过`);
    }
  }

  reasoningTrace.push({
    step: "plan_generation",
    result: { instructionCount: instructions.length, summary: instructions.map((i) => i.reason) },
  });

  // ============ Step 5: 输出指令 ============
  console.log("\n[Step 5/5] 输出决策结果:");
  console.log("───────────────────────────────────────");

  if (instructions.length === 0) {
    console.log("  无待执行操作 — 所有制造台正在工作中");
    instructions.push({
      priority: "low",
      action: "idle",
      reason: "所有制造台工作中，等待下次检查",
    });
  } else {
    for (const inst of instructions) {
      const icon = inst.priority === "critical" ? "🔴" : inst.priority === "high" ? "🟡" : "🟢";
      console.log(`  ${icon} [${inst.priority}] ${inst.action}: ${inst.reason}`);
    }
  }

  console.log("───────────────────────────────────────\n");

  return {
    instructions,
    reasoningTrace,
    state: parsedState,
    marketSnapshot: {
      topAmmo: recommended.ammo.slice(0, 3).map((i) => ({ name: i.item, profitPerHour: i.profitPerHour })),
      topArmor: recommended.armor.slice(0, 3).map((i) => ({ name: i.item, profitPerHour: i.profitPerHour })),
    },
  };
}

// ---- 解析游戏状态 ----
function parseGameState(gameState) {
  if (!gameState) {
    return {
      screen: "未知",
      pendingPopup: null,
      workbenches: {
        workbench: { status: "未知", crafting_item: null, time_remaining: null },
        armor_bench: { status: "未知", crafting_item: null, time_remaining: null },
        pharma_bench: { status: "未知", crafting_item: null, time_remaining: null },
        tech_center: { status: "未知", crafting_item: null, time_remaining: null },
      },
    };
  }

  // 标准化状态字段
  const normalizeStatus = (raw) => {
    if (!raw) return "未知";
    const s = typeof raw === "string" ? raw : raw.status || "未知";
    if (s.includes("成品") || s.includes("完成") || s.includes("收取")) return "有成品待收取";
    if (s.includes("制造") || s.includes("生产中") || s.includes("进行中")) return "制造中";
    if (s.includes("空闲") || s.includes("空")) return "空闲";
    return "未知";
  };

  return {
    screen: gameState.screen || "未知",
    pendingPopup: gameState.popup || null,
    anomalies: gameState.anomalies || [],
    workbenches: {
      workbench: gameState.workbenches?.workbench
        ? { ...gameState.workbenches.workbench, status: normalizeStatus(gameState.workbenches.workbench) }
        : { status: "未知", crafting_item: null, time_remaining: null },
      armor_bench: gameState.workbenches?.armor_bench
        ? { ...gameState.workbenches.armor_bench, status: normalizeStatus(gameState.workbenches.armor_bench) }
        : { status: "未知", crafting_item: null, time_remaining: null },
      pharma_bench: gameState.workbenches?.pharma_bench
        ? { ...gameState.workbenches.pharma_bench, status: normalizeStatus(gameState.workbenches.pharma_bench) }
        : { status: "未知", crafting_item: null, time_remaining: null },
      tech_center: gameState.workbenches?.tech_center
        ? { ...gameState.workbenches.tech_center, status: normalizeStatus(gameState.workbenches.tech_center) }
        : { status: "未知", crafting_item: null, time_remaining: null },
    },
  };
}

// ---- 工作台名称 → 类型映射 ----
function benchToType(name) {
  const map = {
    workbench: "workbench",
    armor_bench: "armor_bench",
    pharma_bench: "pharma_bench",
    tech_center: "tech_center",
  };
  return map[name] || name;
}

// ---- 生成 24 小时制造排期 ----
function generateDailySchedule(decisionResult, config) {
  const schedule = [];
  const now = new Date();

  for (const inst of decisionResult.instructions) {
    if (inst.action === "start_craft") {
      const recipe = market.RECIPES[inst.item];
      const startTime = new Date(now);
      const endTime = new Date(now.getTime() + (recipe?.craft_time_hours || 8) * 3600000);

      schedule.push({
        time: startTime.toLocaleTimeString("zh-CN"),
        action: `启动制造: ${inst.item}`,
        target: inst.target,
        expectedComplete: endTime.toLocaleTimeString("zh-CN"),
      });

      // 推算下一轮
      now.setTime(endTime.getTime());
    }
  }

  return schedule;
}

module.exports = { decide, generateDailySchedule };
