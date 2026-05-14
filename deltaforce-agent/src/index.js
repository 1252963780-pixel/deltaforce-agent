"use strict";

/**
 * 三角洲行动 AI 智能制造助手 — 主入口
 *
 * 双 Agent 协作架构:
 *   决策 Agent (decision.js) — 长链推理，生成制造计划
 *   操作 Agent (operation.js) — 多步执行，逐步验证
 *
 * 视觉感知层: vision.js — 截图 → 多模态模型 → 结构化状态
 *
 * 运行方式:
 *   npm start              # 单次执行
 *   npm run dev            # 开发模式 (文件变更自动重启)
 *
 * 环境变量: 复制 .env.example 为 .env 并填入 API Key
 */

require("dotenv").config();

const fs = require("fs");
const path = require("path");
const yaml = require("js-yaml");
const cron = require("node-cron");

const vision = require("./vision");
const decision = require("./decision");
const operation = require("./operation");

// ---- 加载配置 ----
function loadConfig() {
  const configPath = path.join(__dirname, "..", "config.yaml");
  const raw = fs.readFileSync(configPath, "utf8");
  return yaml.load(raw);
}

// ---- 日志初始化 ----
function initLogger(config) {
  const logDir = path.dirname(config.logging?.file || "./logs/agent.log");
  if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });

  const levels = { debug: 0, info: 1, warn: 2, error: 3 };
  const currentLevel = levels[config.logging?.level || "info"] || 1;

  return {
    debug: (...args) => currentLevel <= 0 && console.log("[DEBUG]", ...args),
    info: (...args) => currentLevel <= 1 && console.log("[INFO]", ...args),
    warn: (...args) => currentLevel <= 2 && console.warn("[WARN]", ...args),
    error: (...args) => currentLevel <= 3 && console.error("[ERROR]", ...args),
  };
}

// ---- 主循环 — 单次执行 ----
async function runOnce(config, logger) {
  const startTime = Date.now();
  logger.info("═══════════════════════════════════════");
  logger.info(`  Delta Force AI Agent — ${new Date().toLocaleString("zh-CN")}`);
  logger.info("═══════════════════════════════════════");

  // ========== Phase 1: 视觉感知 ==========
  logger.info("[感知] 截图并分析游戏画面...");
  const perception = await vision.perceive(config);

  if (!perception.success) {
    logger.error(`[感知] 失败: ${perception.error}`);
    return { phase: "perception", success: false, error: perception.error };
  }

  const gameState = perception.state;
  logger.info(`[感知] 当前界面: ${gameState.screen}`);

  // 打印各制造台状态
  for (const [name, wb] of Object.entries(gameState.workbenches || {})) {
    const icon = wb.status === "有成品待收取" ? "🔔" : wb.status === "制造中" ? "⏳" : "⭕";
    logger.info(`  ${icon} ${name}: ${wb.status}${wb.crafting_item ? ` (${wb.crafting_item})` : ""}${wb.time_remaining ? ` [${wb.time_remaining}]` : ""}`);
  }

  // ========== Phase 2: 决策推理 ==========
  logger.info("[决策] 启动决策 Agent 长链推理...");
  const decisionResult = await decision.decide(gameState, config);

  // ========== Phase 3: 操作执行 ==========
  const autoCraft = config.schedule?.auto_craft !== false;

  if (!autoCraft) {
    logger.info("[操作] 自动制造已禁用 (auto_craft: false)，仅监控");
    return {
      phase: "monitor_only",
      success: true,
      gameState,
      decision: decisionResult,
      elapsed: Date.now() - startTime,
    };
  }

  logger.info("[操作] 启动操作 Agent 执行指令...");
  const execResults = await operation.executeInstructions(decisionResult, config);

  const elapsed = Date.now() - startTime;
  const successCount = execResults.filter((r) => r.success).length;
  const failCount = execResults.filter((r) => !r.success).length;

  logger.info("═══════════════════════════════════════");
  logger.info(`  执行完毕 | 耗时: ${(elapsed / 1000).toFixed(1)}s | 成功: ${successCount} | 失败: ${failCount}`);
  logger.info("═══════════════════════════════════════\n");

  return {
    phase: "full_cycle",
    success: failCount === 0,
    gameState,
    decision: decisionResult,
    execResults,
    elapsed,
  };
}

// ---- 启动调度器 ----
function startScheduler(config, logger) {
  const checkCron = config.schedule?.check_cron || "*/30 * * * *";

  logger.info(`[调度] 制造检查周期: ${checkCron}`);
  logger.info(`[调度] 自动制造: ${config.schedule?.auto_craft !== false ? "开启" : "关闭"}`);

  // 启动时立即执行一次
  logger.info("[调度] 启动时立即执行一次...");
  runOnce(config, logger).catch((err) => logger.error("[调度] 启动执行失败:", err));

  // 定时执行
  cron.schedule(checkCron, () => {
    runOnce(config, logger).catch((err) => logger.error("[调度] 定时执行失败:", err));
  });

  logger.info("[调度] 定时任务已注册，等待触发...");
  logger.info("[调度] 按 Ctrl+C 退出\n");
}

// ---- CLI 参数处理 ----
function parseArgs() {
  const args = process.argv.slice(2);
  const flags = {
    once: args.includes("--once") || args.includes("-1"),
    calibrate: args.includes("--calibrate"),
    help: args.includes("--help") || args.includes("-h"),
  };

  if (flags.help) {
    console.log(`
三角洲行动 AI 智能制造助手

用法:
  npm start             启动定时调度模式 (按 config.yaml 中的 cron 表达式)
  npm start -- --once   单次执行
  npm start -- --calibrate  坐标校准模式

配置:
  复制 .env.example 为 .env，填入 VISION_API_KEY
  编辑 config.yaml 调整制造策略和屏幕坐标
`);
    process.exit(0);
  }

  return flags;
}

// ---- 校准模式 ----
async function calibrateMode(config) {
  console.log("\n🔧 坐标校准模式\n");
  console.log("请打开游戏并进入特勤处主界面");
  console.log("程序将在每个制造台坐标处悬停 2 秒，请确认鼠标位置是否正确\n");

  const coords = config.coords?.workbenches || {};
  const action = require("./action");

  for (const [name, pos] of Object.entries(coords)) {
    console.log(`校准: ${name} (${pos.x}, ${pos.y})`);
    await action.move(pos.x, pos.y);
    await action.sleep(2000);
  }

  console.log("\n校准完成。如需调整坐标，请编辑 config.yaml 中的 coords 配置。\n");
}

// ---- 入口 ----
async function main() {
  const flags = parseArgs();

  // 加载配置
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    console.error("配置文件加载失败:", err.message);
    console.error("请确保 config.yaml 存在于项目根目录");
    process.exit(1);
  }

  const logger = initLogger(config);

  // 检查 API Key
  if (!process.env.VISION_API_KEY || process.env.VISION_API_KEY === "sk-your-api-key-here") {
    logger.warn("⚠ VISION_API_KEY 未设置，视觉感知将不可用");
    logger.warn("  请复制 .env.example 为 .env 并填入你的 API Key");
    logger.warn("  支持 OpenAI / Xiaomi MiMo 及其他兼容接口\n");
  }

  // 校准模式
  if (flags.calibrate) {
    await calibrateMode(config);
    process.exit(0);
  }

  // 单次执行模式
  if (flags.once) {
    await runOnce(config, logger);
    process.exit(0);
  }

  // 默认：启动调度器
  startScheduler(config, logger);
}

// ---- 优雅退出 ----
process.on("SIGINT", () => {
  console.log("\n\n👋 Delta Force AI Agent 已停止");
  process.exit(0);
});

process.on("SIGTERM", () => {
  console.log("\n\n👋 Delta Force AI Agent 已停止");
  process.exit(0);
});

// ---- 未捕获异常 ----
process.on("uncaughtException", (err) => {
  console.error("[FATAL] 未捕获异常:", err);
  // 不退出，尝试继续运行
});

process.on("unhandledRejection", (reason) => {
  console.error("[FATAL] 未处理的 Promise 拒绝:", reason);
});

// ---- 启动 ----
main().catch((err) => {
  console.error("启动失败:", err);
  process.exit(1);
});
