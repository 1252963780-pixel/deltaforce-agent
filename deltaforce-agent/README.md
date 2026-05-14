# 三角洲行动 AI 智能制造助手

基于**双 Agent 协作架构**的三角洲行动特勤处智能制造自动化工具。

## 架构

```
决策 Agent (decision.js)          操作 Agent (operation.js)
     │                                  │
     ├─ 拉取市场行情                    ├─ 截图感知
     ├─ 计算物品利润                    ├─ 多步执行
     ├─ 匹配用户约束                    ├─ 逐步验证
     └─ 生成制造计划 ────指令────→      └─ 异常恢复
            │                                  │
            └────────── 视觉感知层 ─────────────┘
                  (vision.js + 多模态模型)
```

## 快速开始

```bash
# 1. 安装依赖
npm install

# 2. 配置 API Key
cp .env.example .env
# 编辑 .env，填入你的 VISION_API_KEY

# 3. 校准屏幕坐标
npm start -- --calibrate

# 4. 测试视觉模块
npm run test-vision

# 5. 启动 (定时模式)
npm start

# 或单次执行
npm start -- --once
```

## 配置

编辑 `config.yaml`:

- `coords` — 屏幕坐标校准
- `crafting.priority_ammo` — 优先制造的子弹
- `crafting.priority_armor` — 优先制造的护甲
- `crafting.strategy` — 策略: `max_profit` | `priority_first` | `balanced`
- `schedule.check_cron` — 检查频率 (默认每 30 分钟)
- `schedule.auto_craft` — 是否启用自动制造

## 环境变量

| 变量 | 说明 |
|------|------|
| `VISION_API_KEY` | 多模态模型 API Key |
| `VISION_API_BASE` | API 地址 (支持 OpenAI 兼容) |
| `VISION_MODEL` | 模型名称 (默认 gpt-4o) |
| `MARKET_API_URL` | 市场行情 API 地址 |

支持 OpenAI、Xiaomi MiMo 及其他兼容接口。
