"use strict";

/**
 * 视觉模块测试 — 截图后分析游戏画面，不执行任何操作
 *
 * 用于:
 *   1. 验证 API Key 和视觉模型是否正常工作
 *   2. 辅助校准屏幕坐标
 *   3. 调试视觉识别效果
 *
 * 用法: npm run test-vision
 */

require("dotenv").config();

const path = require("path");
const yaml = require("js-yaml");
const fs = require("fs");
const vision = require("./vision");

async function main() {
  console.log("🔍 视觉模块测试\n");

  // 加载配置
  const configPath = path.join(__dirname, "..", "config.yaml");
  const config = yaml.load(fs.readFileSync(configPath, "utf8"));

  // 检查 API Key
  if (!process.env.VISION_API_KEY || process.env.VISION_API_KEY === "sk-your-api-key-here") {
    console.error("❌ 请先设置 .env 中的 VISION_API_KEY");
    console.error("   cp .env.example .env 然后编辑填入 API Key");
    process.exit(1);
  }

  console.log("📸 正在截图...");
  const result = await vision.perceive(config);

  if (!result.success) {
    console.error(`❌ 感知失败: ${result.error}`);
    process.exit(1);
  }

  console.log("✅ 感知成功!\n");
  console.log("═══════════════════════════════════════");
  console.log("  游戏状态分析结果:");
  console.log("═══════════════════════════════════════");
  console.log(JSON.stringify(result.state, null, 2));
  console.log("═══════════════════════════════════════\n");

  // 截图保存位置
  if (config.vision?.save_screenshots) {
    console.log(`📁 截图已保存至: ${config.vision.screenshot_dir || "./screenshots/"}`);
  }
}

main().catch((err) => {
  console.error("测试失败:", err);
  process.exit(1);
});
