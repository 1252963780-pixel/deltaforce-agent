"use strict";

/**
 * 动作模块测试 — 测试鼠标移动和点击
 *
 * 会移动鼠标到配置中的各制造台坐标，不点击，
 * 仅用于验证坐标是否正确。
 *
 * 用法: npm run test-action
 *
 * ⚠ 运行后 3 秒开始，请将鼠标移开观察
 */

require("dotenv").config();

const path = require("path");
const yaml = require("js-yaml");
const fs = require("fs");
const action = require("./action");

async function main() {
  console.log("🖱 动作模块测试\n");

  const configPath = path.join(__dirname, "..", "config.yaml");
  const config = yaml.load(fs.readFileSync(configPath, "utf8"));
  const coords = config.coords?.workbenches || {};

  console.log("3 秒后开始测试，鼠标将移动到各制造台坐标...");
  await action.sleep(3000);

  for (const [name, pos] of Object.entries(coords)) {
    console.log(`\n→ ${name} (${pos.x}, ${pos.y})`);
    console.log("  移动鼠标 (不点击)...");
    await action.move(pos.x, pos.y);
    await action.sleep(1500);

    console.log("  单击...");
    // 不实际点击，避免误操作
    // await action.click(pos.x, pos.y);
    // await action.sleep(500);
  }

  console.log("\n✅ 测试完成。如果鼠标位置不对，请修改 config.yaml 中的 coords");
}

main().catch((err) => {
  console.error("测试失败:", err);
  process.exit(1);
});
