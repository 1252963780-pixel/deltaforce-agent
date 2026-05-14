"use strict";

/**
 * 动作执行模块 — 鼠标/键盘模拟
 *
 * Windows: 通过 PowerShell + Win32 API 实现，零原生编译依赖
 * 备选:   @nut-tree/nut-js (需 npm install @nut-tree/nut-js)
 *
 * 安全性: 仅模拟前台键鼠操作，不读写游戏内存
 */

const { execSync } = require("child_process");
const { platform } = require("os");

const IS_WINDOWS = platform() === "win32";

// ---- 底层点击实现 (Windows PowerShell) ----
function clickWindows(x, y) {
  const ps = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class ClickHelper {
    [DllImport("user32.dll")]
    public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")]
    public static extern void mouse_event(int dwFlags, int dx, int dy, int dwData, int dwExtraInfo);
    private const int MOUSEEVENTF_LEFTDOWN = 0x02;
    private const int MOUSEEVENTF_LEFTUP = 0x04;
    public static void LeftClick(int x, int y) {
        SetCursorPos(x, y);
        System.Threading.Thread.Sleep(30);
        mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0);
        System.Threading.Thread.Sleep(30);
        mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, 0);
    }
}
"@
[ClickHelper]::LeftClick(${x}, ${y})
`.trim();

  try {
    execSync(`powershell -NoProfile -Command "${ps.replace(/"/g, '\\"')}"`, {
      timeout: 3000,
      windowsHide: true,
    });
    return true;
  } catch (err) {
    console.error(`[Action] PowerShell 点击失败:`, err.message);
    return false;
  }
}

// ---- 底层移动 (Windows PowerShell) ----
function moveWindows(x, y) {
  const ps = `
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(${x}, ${y})
`.trim();

  try {
    execSync(`powershell -NoProfile -Command "${ps}"`, {
      timeout: 2000,
      windowsHide: true,
    });
    return true;
  } catch (err) {
    console.error(`[Action] PowerShell 移动失败:`, err.message);
    return false;
  }
}

// ---- 键盘输入 (Windows PowerShell) ----
function typeWindows(text) {
  const ps = `
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.SendKeys]::SendWait('${text.replace(/'/g, "''")}')
`.trim();

  try {
    execSync(`powershell -NoProfile -Command "${ps}"`, {
      timeout: 3000,
      windowsHide: true,
    });
    return true;
  } catch (err) {
    console.error(`[Action] PowerShell 键盘输入失败:`, err.message);
    return false;
  }
}

// ---- 按键 (Windows PowerShell) ----
function keyPressWindows(key) {
  const keyMap = {
    escape: "{ESC}",
    enter: "{ENTER}",
    tab: "{TAB}",
    space: " ",
    backspace: "{BACKSPACE}",
    delete: "{DELETE}",
    up: "{UP}",
    down: "{DOWN}",
    left: "{LEFT}",
    right: "{RIGHT}",
    f5: "{F5}",
  };

  const sendKey = keyMap[key.toLowerCase()] || key;
  return typeWindows(sendKey);
}

// ---- 公开 API ----

/**
 * 点击指定坐标
 */
async function click(x, y) {
  console.log(`  🖱 click(${x}, ${y})`);
  if (IS_WINDOWS) return clickWindows(Math.round(x), Math.round(y));
  // macOS / Linux 使用 nut-js (需安装)
  return fallbackClick(x, y);
}

/**
 * 移动鼠标 (不点击)
 */
async function move(x, y) {
  if (IS_WINDOWS) return moveWindows(Math.round(x), Math.round(y));
  return fallbackMove(x, y);
}

/**
 * 双击
 */
async function doubleClick(x, y) {
  await click(x, y);
  await sleep(150);
  await click(x, y);
}

/**
 * 右键点击
 */
async function rightClick(x, y) {
  console.log(`  🖱 rightClick(${x}, ${y})`);
  if (IS_WINDOWS) {
    const ps = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class ClickHelper {
    [DllImport("user32.dll")]
    public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")]
    public static extern void mouse_event(int dwFlags, int dx, int dy, int dwData, int dwExtraInfo);
    private const int MOUSEEVENTF_RIGHTDOWN = 0x08;
    private const int MOUSEEVENTF_RIGHTUP = 0x10;
    public static void RightClick(int x, int y) {
        SetCursorPos(x, y);
        System.Threading.Thread.Sleep(30);
        mouse_event(MOUSEEVENTF_RIGHTDOWN, 0, 0, 0, 0);
        System.Threading.Thread.Sleep(30);
        mouse_event(MOUSEEVENTF_RIGHTUP, 0, 0, 0, 0);
    }
}
"@
[ClickHelper]::RightClick(${Math.round(x)}, ${Math.round(y)})
`.trim();
    try {
      execSync(`powershell -NoProfile -Command "${ps.replace(/"/g, '\\"')}"`, {
        timeout: 3000,
        windowsHide: true,
      });
      return true;
    } catch (err) {
      console.error(`[Action] 右键点击失败:`, err.message);
      return false;
    }
  }
  return fallbackRightClick(x, y);
}

/**
 * 拖拽 (从当前位置拖到目标位置)
 */
async function drag(fromX, fromY, toX, toY) {
  console.log(`  🖱 drag(${fromX},${fromY} → ${toX},${toY})`);
  if (IS_WINDOWS) {
    const ps = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class DragHelper {
    [DllImport("user32.dll")]
    public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")]
    public static extern void mouse_event(int dwFlags, int dx, int dy, int dwData, int dwExtraInfo);
    private const int MOUSEEVENTF_LEFTDOWN = 0x02;
    private const int MOUSEEVENTF_LEFTUP = 0x04;
    private const int MOUSEEVENTF_MOVE = 0x01;
    public static void Drag(int fx, int fy, int tx, int ty) {
        SetCursorPos(fx, fy);
        System.Threading.Thread.Sleep(50);
        mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0);
        System.Threading.Thread.Sleep(50);
        int steps = 20;
        for (int i = 1; i <= steps; i++) {
            int cx = fx + (tx - fx) * i / steps;
            int cy = fy + (ty - fy) * i / steps;
            SetCursorPos(cx, cy);
            System.Threading.Thread.Sleep(8);
        }
        mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, 0);
    }
}
"@
[DragHelper]::Drag(${Math.round(fromX)}, ${Math.round(fromY)}, ${Math.round(toX)}, ${Math.round(toY)})
`.trim();
    try {
      execSync(`powershell -NoProfile -Command "${ps.replace(/"/g, '\\"')}"`, {
        timeout: 5000,
        windowsHide: true,
      });
      return true;
    } catch (err) {
      console.error(`[Action] 拖拽失败:`, err.message);
      return false;
    }
  }
  return false;
}

/**
 * 键盘输入文本
 */
async function type(text) {
  console.log(`  ⌨ type: "${text}"`);
  if (IS_WINDOWS) return typeWindows(text);
  return false;
}

/**
 * 按下特定按键
 */
async function pressKey(key) {
  console.log(`  ⌨ press: ${key}`);
  if (IS_WINDOWS) return keyPressWindows(key);
  return false;
}

/**
 * 组合键
 */
async function hotkey(modifier, key) {
  console.log(`  ⌨ hotkey: ${modifier}+${key}`);
  if (IS_WINDOWS) {
    const combo = {
      ctrl: "^",
      alt: "%",
      shift: "+",
      win: "#",
    };
    const mod = combo[modifier.toLowerCase()] || modifier;
    return typeWindows(`${mod}${key}`);
  }
  return false;
}

/**
 * 鼠标滚轮
 */
async function scroll(amount) {
  console.log(`  🖱 scroll(${amount})`);
  if (IS_WINDOWS) {
    const ps = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class ScrollHelper {
    [DllImport("user32.dll")]
    public static extern void mouse_event(int dwFlags, int dx, int dy, int dwData, int dwExtraInfo);
    private const int MOUSEEVENTF_WHEEL = 0x0800;
    public static void Scroll(int amount) {
        mouse_event(MOUSEEVENTF_WHEEL, 0, 0, amount * 120, 0);
    }
}
"@
[ScrollHelper]::Scroll(${amount})
`.trim();
    try {
      execSync(`powershell -NoProfile -Command "${ps.replace(/"/g, '\\"')}"`, {
        timeout: 2000,
        windowsHide: true,
      });
      return true;
    } catch (err) {
      console.error(`[Action] 滚轮失败:`, err.message);
      return false;
    }
  }
  return false;
}

/**
 * 等待
 */
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * 安全等待 (带随机抖动, 模拟人类操作)
 */
async function humanDelay(minMs = 200, maxMs = 800) {
  const jitter = Math.random() * (maxMs - minMs) + minMs;
  await sleep(Math.round(jitter));
}

// ---- Fallback (非 Windows 平台, 使用 nut-js) ----
let nutKit = null;

function getNutKit() {
  if (!nutKit) {
    try {
      nutKit = require("@nut-tree/nut-js");
    } catch {
      throw new Error("非 Windows 平台请安装 @nut-tree/nut-js: npm install @nut-tree/nut-js");
    }
  }
  return nutKit;
}

async function fallbackClick(x, y) {
  const { mouse } = getNutKit();
  await mouse.setPosition({ x: Math.round(x), y: Math.round(y) });
  await sleep(50);
  await mouse.leftClick();
}

async function fallbackMove(x, y) {
  const { mouse } = getNutKit();
  await mouse.setPosition({ x: Math.round(x), y: Math.round(y) });
}

async function fallbackRightClick(x, y) {
  const { mouse } = getNutKit();
  await mouse.setPosition({ x: Math.round(x), y: Math.round(y) });
  await mouse.rightClick();
}

// ---- 批量操作 ----

/**
 * 执行点击序列
 */
async function clickSequence(points, delayMs = 500) {
  for (const [x, y] of points) {
    await click(x, y);
    await sleep(delayMs);
  }
}

/**
 * 在坐标处点击后等待条件满足
 */
async function clickAndWait(x, y, waitMs = 3000) {
  await click(x, y);
  await sleep(waitMs);
}

module.exports = {
  click,
  move,
  doubleClick,
  rightClick,
  drag,
  type,
  pressKey,
  hotkey,
  scroll,
  sleep,
  humanDelay,
  clickSequence,
  clickAndWait,
};
