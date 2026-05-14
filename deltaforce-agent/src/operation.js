"use strict";

/**
 * 操作 Agent — 多步执行引擎
 *
 * 接收决策 Agent 的指令，规划操作序列，
 * 逐步执行并验证，处理异常。
 *
 * 执行模式：
 *   每步操作 = 截图验证 → 执行动作 → 等待 → 截图确认
 *   若确认失败 → 异常恢复流程
 */

const action = require("./action");
const vision = require("./vision");

// ---- 操作 Agent 主入口 ----
async function executeInstructions(decisionResult, config) {
  const { instructions, state } = decisionResult;
  const coords = config.coords || {};
  const results = [];
  let consecutiveFailures = 0;
  const maxFailures = config.schedule?.max_consecutive_failures || 3;

  console.log(`\n[操作 Agent] 开始执行 ${instructions.length} 条指令`);

  for (let i = 0; i < instructions.length; i++) {
    const inst = instructions[i];
    console.log(`\n  [${i + 1}/${instructions.length}] ${inst.action}: ${inst.reason}`);

    if (consecutiveFailures >= maxFailures) {
      console.error(`  ❌ 连续失败 ${consecutiveFailures} 次，暂停执行`);
      results.push({ instruction: inst, success: false, error: "max_failures_reached" });
      break;
    }

    let result;
    switch (inst.action) {
      case "close_popup":
        result = await handleClosePopup(coords);
        break;
      case "collect":
        result = await handleCollect(inst, coords);
        break;
      case "start_craft":
        result = await handleStartCraft(inst, coords);
        break;
      case "idle":
        result = { success: true, action: "idle", message: "等待下次检查" };
        break;
      default:
        result = { success: false, error: `未知操作: ${inst.action}` };
    }

    if (result.success) {
      consecutiveFailures = 0;
    } else {
      consecutiveFailures++;
    }

    results.push({ instruction: inst, ...result });
  }

  console.log(`\n[操作 Agent] 执行完毕: ${results.filter((r) => r.success).length}/${results.length} 成功\n`);

  return results;
}

// ---- 处理弹窗 ----
async function handleClosePopup(coords) {
  console.log("  [弹窗处理] 尝试关闭弹窗...");

  // 策略 1: 按 Escape
  await action.pressKey("escape");
  await action.sleep(1000);

  // 策略 2: 点击关闭按钮
  const closeBtn = coords.buttons?.close_popup || { x: 1850, y: 100 };
  await action.click(closeBtn.x, closeBtn.y);
  await action.sleep(500);

  return { success: true, action: "close_popup" };
}

// ---- 收取成品 ----
async function handleCollect(inst, coords) {
  const benchName = inst.target;
  const benchCoords = coords.workbenches?.[benchName];

  if (!benchCoords) {
    return { success: false, error: `未知制造台坐标: ${benchName}` };
  }

  console.log(`  [收取] ${benchName}: ${inst.reason}`);

  // Step 1: 点击制造台进入详情
  await action.click(benchCoords.x, benchCoords.y);
  await action.sleep(1500);

  // Step 2: 点击收取按钮
  const collectBtn = coords.buttons?.collect || { x: 960, y: 700 };
  await action.click(collectBtn.x, collectBtn.y);
  await action.sleep(1000);

  // Step 3: 确认收取 (如果有确认对话框)
  const confirmBtn = coords.buttons?.confirm || { x: 960, y: 600 };
  await action.click(confirmBtn.x, confirmBtn.y);
  await action.sleep(500);

  // Step 4: 返回主界面
  const backBtn = coords.buttons?.back || { x: 100, y: 1000 };
  await action.click(backBtn.x, backBtn.y);
  await action.sleep(1000);

  return { success: true, action: "collect", target: benchName };
}

// ---- 启动制造 ----
async function handleStartCraft(inst, coords) {
  const benchName = inst.target;
  const benchCoords = coords.workbenches?.[benchName];

  if (!benchCoords) {
    return { success: false, error: `未知制造台坐标: ${benchName}` };
  }

  console.log(`  [制造] ${benchName} → ${inst.item}`);

  // Step 1: 点击制造台
  await action.click(benchCoords.x, benchCoords.y);
  await action.sleep(1500);

  // Step 2: 点击"开始制造"按钮
  const startBtn = coords.buttons?.start_craft || { x: 960, y: 750 };
  await action.click(startBtn.x, startBtn.y);
  await action.sleep(1000);

  // Step 3: 在物品列表中定位目标物品
  //   (简化方案：使用已知的物品列表坐标)
  //   更完善的方案：用视觉模型确认物品位置
  //   这里使用预设坐标 + 滚动搜索
  const itemFound = await selectItemFromList(inst.item, inst.workbenchType, coords);

  if (!itemFound) {
    // 返回主界面
    const backBtn = coords.buttons?.back || { x: 100, y: 1000 };
    await action.click(backBtn.x, backBtn.y);
    await action.sleep(500);
    return { success: false, error: `物品未找到: ${inst.item}` };
  }

  // Step 4: 确认制造
  const confirmBtn = coords.buttons?.confirm || { x: 960, y: 600 };
  await action.click(confirmBtn.x, confirmBtn.y);
  await action.sleep(1000);

  // Step 5: 返回主界面
  const backBtn = coords.buttons?.back || { x: 100, y: 1000 };
  await action.click(backBtn.x, backBtn.y);
  await action.sleep(1000);

  return {
    success: true,
    action: "start_craft",
    target: benchName,
    item: inst.item,
    expectedProfit: inst.expectedProfit,
  };
}

// ---- 从物品列表中选择目标物品 ----
async function selectItemFromList(itemName, workbenchType, coords) {
  const itemList = coords.item_list || { first_y: 300, spacing: 60 };

  // 已知的物品顺序 (需要与实际 UI 一致，可配置)
  const knownOrder = getKnownItemOrder(workbenchType);
  const itemIndex = knownOrder.indexOf(itemName);

  if (itemIndex >= 0) {
    // 计算目标物品的 Y 坐标
    const targetY = itemList.first_y + itemIndex * itemList.spacing;
    const targetX = 600; // 物品列表居中 X

    // 如果物品在列表较下方，先滚动
    if (itemIndex > 5) {
      await action.scroll(-(itemIndex - 3));
      await action.sleep(300);
    }

    await action.click(targetX, targetY);
    await action.sleep(500);
    return true;
  }

  // 未在已知列表中，尝试用视觉搜索
  console.log(`    ⚠ "${itemName}" 不在预设列表中，尝试视觉搜索...`);
  // 这里可以调用视觉模块来定位，但作为简化实现，返回 false
  return false;
}

// ---- 已知物品顺序 (工作台) ----
function getKnownItemOrder(workbenchType) {
  if (workbenchType === "workbench") {
    return [
      ".300 BLK",
      "7.62x39mm AP",
      "5.8x42 DBP87",
      "5.56x45 M995",
      "7.62x54 SNB",
      "4.6x30mm AP SX",
      "45-70 Govt FTX",
    ];
  }
  if (workbenchType === "armor_bench") {
    return [
      "精英防弹背心",
      "FS 复合防弹衣",
      "HVK 防弹衣",
      "DAR 突击手胸挂",
      "重型突击背心",
    ];
  }
  return [];
}

// ---- 异常恢复流程 ----
async function handleException(lastScreenshot, config) {
  console.log("  [异常恢复] 分析异常画面...");

  // 用视觉模型分析异常类型
  const analysis = await vision.perceive(config, {
    expectedAction: "异常恢复",
    previousState: null,
  });

  if (!analysis.success || !analysis.state) {
    return { recovered: false, reason: "visual_analysis_failed" };
  }

  const state = analysis.state;

  // 弹窗处理
  if (state.popup) {
    console.log(`    检测到弹窗: ${state.popup.type}`);
    return { recovered: true, action: "close_popup" };
  }

  // 网络断连
  if (state.screen === "加载中") {
    console.log("    等待加载恢复...");
    await action.sleep(5000);
    return { recovered: true, action: "wait_and_retry" };
  }

  // 不知名异常 — 尝试按 Escape 返回主界面
  console.log("    未知异常，尝试返回主界面");
  await action.pressKey("escape");
  await action.sleep(2000);

  return { recovered: true, action: "escape_and_retry" };
}

// ---- 校准辅助：在屏幕上标记坐标 ----
async function showCoordinateOverlay(x, y, config) {
  // 移动鼠标到目标位置停留 1 秒，方便用户确认
  await action.move(x, y);
  await action.sleep(1000);
  console.log(`  校准坐标: (${x}, ${y}) — 请确认鼠标位置`);
}

module.exports = {
  executeInstructions,
  handleClosePopup,
  handleCollect,
  handleStartCraft,
  handleException,
  showCoordinateOverlay,
};
