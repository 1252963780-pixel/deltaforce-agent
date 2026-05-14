"use strict";

/**
 * 视觉感知模块 — 截图 + 多模态模型分析
 *
 * 核心思路：不依赖固定坐标的 OCR 模板匹配，
 * 而是用多模态大模型"看懂"游戏画面，输出结构化状态。
 */

const screenshot = require("screenshot-desktop");
const sharp = require("sharp");
const OpenAI = require("openai");
const path = require("path");
const fs = require("fs");

// ---- 初始化 OpenAI 兼容客户端 ----
const client = new OpenAI({
  apiKey: process.env.VISION_API_KEY || "sk-placeholder",
  baseURL: process.env.VISION_API_BASE || "https://api.openai.com/v1",
});

const MODEL = process.env.VISION_MODEL || "gpt-4o";

// ---- 状态分析 Prompt ----
const SYSTEM_PROMPT = `你是一个游戏界面分析器，专门分析《三角洲行动》(Delta Force) 的"特勤处"制造界面。

你的任务是看截图，返回当前游戏界面的精确结构化状态。

返回格式必须是严格的 JSON，不要有任何额外文字：

{
  "screen": "特勤处主页" | "工作台详情" | "防具台详情" | "制药台详情" | "技术中心详情" | "弹窗" | "加载中" | "未知",
  "popup": null | { "type": "活动广告" | "网络提示" | "确认对话框" | "其他", "has_close_btn": true | false },
  "workbenches": {
    "workbench": {
      "status": "空闲" | "制造中" | "有成品待收取" | "未知",
      "crafting_item": null | "物品名称",
      "time_remaining": null | "剩余时间描述"
    },
    "armor_bench": {
      "status": "空闲" | "制造中" | "有成品待收取" | "未知",
      "crafting_item": null | "物品名称",
      "time_remaining": null | "剩余时间描述"
    },
    "pharma_bench": {
      "status": "空闲" | "制造中" | "有成品待收取" | "未知",
      "crafting_item": null | "物品名称",
      "time_remaining": null | "剩余时间描述"
    },
    "tech_center": {
      "status": "空闲" | "制造中" | "有成品待收取" | "未知",
      "crafting_item": null | "物品名称",
      "time_remaining": null | "剩余时间描述"
    }
  },
  "materials": {
    "any_low": true | false,
    "details": "材料库存描述"
  },
  "anomalies": ["异常描述1", "异常描述2"]
}`;

// ---- 截图 ----
async function captureScreen(displayIndex = 0) {
  // screenshot-desktop v1.x API
  try {
    const displays = await screenshot.listDisplays();
    const target = displays[displayIndex] || displays[0];
    return await screenshot({ format: "png", screen: target.id });
  } catch {
    // 降级：不指定显示器
    return await screenshot({ format: "png" });
  }
}

// ---- 压缩图片以节省 API token ----
async function compressImage(imageBuffer, quality = 75, maxWidth = 1920) {
  return await sharp(imageBuffer)
    .resize({ width: maxWidth, withoutEnlargement: true })
    .jpeg({ quality })
    .toBuffer();
}

// ---- 保存截图 (调试用) ----
function saveScreenshot(imageBuffer, dir, label) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const ts = new Date().toISOString().replace(/[:.]/g, "-");
  const filepath = path.join(dir, `${label}_${ts}.jpg`);
  fs.writeFileSync(filepath, imageBuffer);
  return filepath;
}

// ---- 调用多模态模型分析画面 ----
async function analyzeScreen(imageBuffer, context = {}) {
  const base64Image = imageBuffer.toString("base64");

  const userMessage = context.previousState
    ? `上一轮状态: ${JSON.stringify(context.previousState)}\n预期执行的操作: ${context.expectedAction || "无"}\n请分析当前截图。`
    : "请分析当前截图。";

  const response = await client.chat.completions.create({
    model: MODEL,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content: [
          { type: "text", text: userMessage },
          {
            type: "image_url",
            image_url: {
              url: `data:image/jpeg;base64,${base64Image}`,
              detail: "low",
            },
          },
        ],
      },
    ],
    max_tokens: 800,
    temperature: 0.1,
    response_format: { type: "json_object" },
  });

  const raw = response.choices[0]?.message?.content || "{}";
  try {
    return JSON.parse(raw);
  } catch {
    // 尝试从可能包含多余文字的回复中提取 JSON
    const match = raw.match(/\{[\s\S]*\}/);
    return match ? JSON.parse(match[0]) : { screen: "未知", error: "parse_failed", raw };
  }
}

// ---- 完整感知流程：截图 → 压缩 → 分析 ----
async function perceive(config, context = {}) {
  const visionConfig = config.vision || {};
  const maxRetries = visionConfig.max_retries || 3;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      // Step 1: 截图
      const rawScreenshot = await captureScreen(config.display?.screen_index || 0);

      // Step 2: 压缩
      const compressed = await compressImage(
        rawScreenshot,
        visionConfig.jpeg_quality || 75
      );

      // Step 3: 保存 (调试用)
      if (visionConfig.save_screenshots) {
        saveScreenshot(compressed, visionConfig.screenshot_dir || "./screenshots", "capture");
      }

      // Step 4: 多模态分析
      const gameState = await analyzeScreen(compressed, context);

      return { success: true, state: gameState, screenshot: compressed };
    } catch (err) {
      console.error(`[Vision] 第 ${attempt} 次分析失败:`, err.message);
      if (attempt === maxRetries) {
        return { success: false, error: err.message, state: null };
      }
      // 重试前等待
      await sleep(2000 * attempt);
    }
  }
}

// ---- 针对性截图：只分析某个制造台详情 ----
async function analyzeWorkbenchDetail(config, workbenchName) {
  // 先确认在主界面
  const mainResult = await perceive(config);
  if (!mainResult.success) return mainResult;

  const state = mainResult.state;

  // 检查是否有弹窗需要关闭
  if (state.popup && state.popup.has_close_btn) {
    return { ...mainResult, action_required: "close_popup" };
  }

  return { success: true, state };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

module.exports = {
  perceive,
  analyzeScreen,
  analyzeWorkbenchDetail,
  captureScreen,
  compressImage,
  saveScreenshot,
  sleep,
};
