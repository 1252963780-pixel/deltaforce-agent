"use strict";

/**
 * 市场行情模块 — 价格获取 + 利润计算
 *
 * 从社区 API 获取交易行实时价格，
 * 结合材料成本和制造时间，计算每个物品的预期利润。
 */

const axios = require("axios");
const fs = require("fs");
const path = require("path");

// ---- 默认材料成本 (哈夫币) ----
const DEFAULT_MATERIAL_COSTS = {
  // 弹药材料
  火药: 3500,
  弹壳: 800,
  底火: 600,
  中级子弹零件: 12000,
  高级子弹零件: 35000,
  // 护甲材料
  钛合金: 45000,
  特种钢: 18000,
  聚乙烯: 5000,
  芳纶纤维: 12000,
  电钻: 25000,
  粉碎钳: 8000,
  陶瓷板: 15000,
  // 通用
  电子元件: 4000,
  螺丝: 500,
};

// ---- 制造配方数据库 ----
const RECIPES = {
  // ---- 弹药 ----
  ".300 BLK": {
    type: "ammo",
    workbench: "workbench",
    output: 120,
    craft_time_hours: 8,
    materials: { 火药: 3, 弹壳: 2, 底火: 1, 中级子弹零件: 1 },
  },
  "7.62x39mm AP": {
    type: "ammo",
    workbench: "workbench",
    output: 120,
    craft_time_hours: 8,
    materials: { 火药: 3, 弹壳: 2, 底火: 1, 中级子弹零件: 1 },
  },
  "5.8x42 DBP87": {
    type: "ammo",
    workbench: "workbench",
    output: 120,
    craft_time_hours: 8,
    materials: { 火药: 3, 弹壳: 2, 底火: 2, 中级子弹零件: 1 },
  },
  "7.62x54 SNB": {
    type: "ammo",
    workbench: "workbench",
    output: 60,
    craft_time_hours: 8,
    materials: { 火药: 4, 弹壳: 2, 底火: 1, 高级子弹零件: 1 },
  },
  "5.56x45 M995": {
    type: "ammo",
    workbench: "workbench",
    output: 90,
    craft_time_hours: 8,
    materials: { 火药: 3, 弹壳: 2, 底火: 1, 高级子弹零件: 1 },
  },
  "4.6x30mm AP SX": {
    type: "ammo",
    workbench: "workbench",
    output: 120,
    craft_time_hours: 6,
    materials: { 火药: 3, 弹壳: 2, 底火: 1, 中级子弹零件: 1 },
  },
  "45-70 Govt FTX": {
    type: "ammo",
    workbench: "workbench",
    output: 60,
    craft_time_hours: 8,
    materials: { 火药: 3, 弹壳: 2, 底火: 1, 中级子弹零件: 1 },
  },

  // ---- 护甲 ----
  精英防弹背心: {
    type: "armor",
    workbench: "armor_bench",
    output: 1,
    craft_time_hours: 8,
    materials: { 钛合金: 3, 特种钢: 2, 芳纶纤维: 2 },
  },
  "FS 复合防弹衣": {
    type: "armor",
    workbench: "armor_bench",
    output: 1,
    craft_time_hours: 8,
    materials: { 钛合金: 2, 陶瓷板: 3, 聚乙烯: 3 },
  },
  "HVK 防弹衣": {
    type: "armor",
    workbench: "armor_bench",
    output: 1,
    craft_time_hours: 8,
    materials: { 特种钢: 3, 芳纶纤维: 2, 聚乙烯: 2 },
  },
  "DAR 突击手胸挂": {
    type: "armor",
    workbench: "armor_bench",
    output: 1,
    craft_time_hours: 8,
    materials: { 钛合金: 2, 特种钢: 2, 粉碎钳: 1 },
  },
  重型突击背心: {
    type: "armor",
    workbench: "armor_bench",
    output: 1,
    craft_time_hours: 10,
    materials: { 钛合金: 4, 特种钢: 3, 电钻: 1, 芳纶纤维: 2 },
  },
};

// ---- 缓存行情数据 ----
let priceCache = null;
let lastFetchTime = 0;
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 分钟缓存

// ---- 获取市场行情 ----
async function fetchPrices(apiUrl) {
  // 检查缓存
  if (priceCache && Date.now() - lastFetchTime < CACHE_TTL_MS) {
    return priceCache;
  }

  try {
    const { data } = await axios.get(apiUrl, { timeout: 10000 });

    // 标准化为 { 物品名: { buy: 买入价, sell: 卖出价 } }
    const normalized = normalizePrices(data);
    priceCache = normalized;
    lastFetchTime = Date.now();
    return normalized;
  } catch (err) {
    console.warn("[Market] 行情获取失败，使用缓存或默认价格:", err.message);
    // 如果有缓存，返回过期的缓存
    if (priceCache) return priceCache;
    // 否则使用空对象，后续用默认价格
    return {};
  }
}

// ---- 标准化不同数据源的格式 ----
function normalizePrices(raw) {
  const prices = {};
  const items = raw?.data || raw?.items || raw?.prices || raw || {};

  if (Array.isArray(items)) {
    for (const item of items) {
      prices[item.name || item.item_name] = {
        buy: item.buy_price || item.bid || 0,
        sell: item.sell_price || item.ask || 0,
      };
    }
  } else if (typeof items === "object") {
    for (const [name, data] of Object.entries(items)) {
      prices[name] = {
        buy: data.buy_price || data.bid || data.buy || 0,
        sell: data.sell_price || data.ask || data.sell || 0,
      };
    }
  }

  return prices;
}

// ---- 计算单个物品的制造利润 ----
function calculateProfit(itemName, recipe, marketPrices, materialOverrides = {}) {
  const materials = materialOverrides.DEFAULT_MATERIAL_COSTS || DEFAULT_MATERIAL_COSTS;

  // 材料成本
  let materialCost = 0;
  const breakdown = [];
  for (const [mat, qty] of Object.entries(recipe.materials)) {
    const unitPrice = materials[mat] || 5000;
    const cost = unitPrice * qty;
    materialCost += cost;
    breakdown.push({ material: mat, qty, unitPrice, cost });
  }

  // 预期售价 (使用市场行情或默认估算)
  const marketPrice = marketPrices[itemName]?.sell || estimateDefaultPrice(itemName, recipe);
  const totalRevenue = marketPrice * recipe.output;

  // 制造时间机会成本 (每小时约 5000 哈夫币)
  const timeCost = recipe.craft_time_hours * 5000;

  // 净利润
  const grossProfit = totalRevenue - materialCost;
  const netProfit = grossProfit - timeCost;

  // 利润率 (ROI)
  const roi = materialCost > 0 ? (netProfit / materialCost) * 100 : 0;

  // 每小时利润
  const profitPerHour = recipe.craft_time_hours > 0 ? netProfit / recipe.craft_time_hours : 0;

  return {
    item: itemName,
    type: recipe.type,
    workbench: recipe.workbench,
    materialCost,
    estimatedRevenue: totalRevenue,
    grossProfit,
    netProfit,
    roi: Math.round(roi),
    profitPerHour: Math.round(profitPerHour),
    output: recipe.output,
    craftTimeHours: recipe.craft_time_hours,
    breakdown,
  };
}

// ---- 默认估价 (没有行情数据时的 fallback) ----
function estimateDefaultPrice(itemName, recipe) {
  // 粗略估算，基于物品类型
  if (recipe.type === "ammo") {
    // 4 级弹每发约 1000-3000
    return 1500;
  }
  if (recipe.type === "armor") {
    // 护甲每件约 50000-200000
    return 100000;
  }
  return 5000;
}

// ---- 计算所有可制造物品的利润排名 ----
function rankAllItems(marketPrices, craftingConfig = {}) {
  const results = [];

  for (const [name, recipe] of Object.entries(RECIPES)) {
    const profit = calculateProfit(name, recipe, marketPrices);
    results.push(profit);
  }

  // 按每小时利润降序排列
  results.sort((a, b) => b.profitPerHour - a.profitPerHour);

  return results;
}

// ---- 根据策略筛选推荐制造物品 ----
function getRecommendedItems(rankedItems, strategy, priorityLists = {}) {
  const { priority_ammo = [], priority_armor = [] } = priorityLists;

  if (strategy === "priority_first") {
    // 优先制造用户指定物品，其余按利润
    const prioritySet = new Set([...priority_ammo, ...priority_armor]);
    const priorityItems = rankedItems.filter((i) => prioritySet.has(i.item));
    const otherItems = rankedItems.filter((i) => !prioritySet.has(i.item));
    return {
      ammo: priorityItems.filter((i) => i.type === "ammo").concat(otherItems.filter((i) => i.type === "ammo")),
      armor: priorityItems.filter((i) => i.type === "armor").concat(otherItems.filter((i) => i.type === "armor")),
    };
  }

  if (strategy === "balanced") {
    // 弹药和护甲各取 top 3
    return {
      ammo: rankedItems.filter((i) => i.type === "ammo").slice(0, 3),
      armor: rankedItems.filter((i) => i.type === "armor").slice(0, 3),
    };
  }

  // max_profit: 完全按利润排名
  return {
    ammo: rankedItems.filter((i) => i.type === "ammo").slice(0, 5),
    armor: rankedItems.filter((i) => i.type === "armor").slice(0, 5),
  };
}

// ---- 检查材料库存 ----
function checkMaterialAvailability(recommendedItems, inventory, minMaterials) {
  const available = [];

  for (const item of recommendedItems) {
    const recipe = RECIPES[item.item];
    if (!recipe) continue;

    let canCraft = true;
    const missing = [];

    for (const [mat, qty] of Object.entries(recipe.materials)) {
      const min = minMaterials?.[mat] || 0;
      const available = (inventory?.[mat] || 999) - min;

      if (available < qty) {
        canCraft = false;
        missing.push({ material: mat, needed: qty, available, shortfall: qty - available });
      }
    }

    available.push({ ...item, canCraft, missing });
  }

  return available;
}

// ---- 使用本地/内置价格 (离线模式) ----
function useLocalFallback() {
  console.log("[Market] 使用内置参考价格");
  return {};
}

module.exports = {
  fetchPrices,
  calculateProfit,
  rankAllItems,
  getRecommendedItems,
  checkMaterialAvailability,
  RECIPES,
  DEFAULT_MATERIAL_COSTS,
};
