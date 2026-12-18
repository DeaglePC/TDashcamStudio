'use strict';

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { runProcess } = require('./media');
const { resolveBinary, detectWeChatInstalled, invokeVisionCli } = require('./cli-adapters');
const { copyToClipboard } = require('./sz-suishoupai');

const ALLOWED_TEXT_FIELDS = new Set([
  'none',
  'plateNumber',
  'violationType',
  'violationTime',
  'location',
  'description',
  'reporterName',
  'reporterPhone',
  'custom'
]);

const COMPUTER_USE_STEP_SCHEMA = {
  type: 'object',
  properties: {
    thought: { type: 'string' },
    action: {
      type: 'string',
      enum: [
        'click',
        'click_and_paste',
        'scroll',
        'press_key',
        'select_file',
        'select_all_shots',
        'wait',
        'ready_for_user_submit',
        'need_user_intervention',
        'failed'
      ]
    },
    x_norm: { type: 'number' },
    y_norm: { type: 'number' },
    text_field: {
      type: 'string',
      enum: [
        'none',
        'plateNumber',
        'violationType',
        'violationTime',
        'location',
        'description',
        'reporterName',
        'reporterPhone',
        'custom'
      ]
    },
    custom_text: { type: 'string' },
    clear_first: { type: 'boolean' },
    scroll_dy: { type: 'number' },
    key_combo: { type: 'string' },
    file_key: {
      type: 'string',
      enum: ['none', 'video', 'shot1', 'shot2', 'shot3']
    },
    target_label: { type: 'string' },
    completed_items: {
      type: 'array',
      items: { type: 'string' }
    },
    message: { type: 'string' }
  },
  required: [
    'thought',
    'action',
    'x_norm',
    'y_norm',
    'text_field',
    'custom_text',
    'clear_first',
    'scroll_dy',
    'key_combo',
    'file_key',
    'target_label',
    'completed_items',
    'message'
  ],
  additionalProperties: false
};

// Forbidden destructive shortcuts & final-submit labels (hard safety guardrail)
const BLOCKED_KEY_COMBOS = /^(cmd\+q|cmd\+w|cmd\+shift\+q|cmd\+alt\+esc|ctrl\+cmd\+q|cmd\+shift\+delete)$/i;
const FINAL_SUBMIT_LABEL_RE = /(确认提交|立即提交|提交举报|完成提交|^提交$|submit\s*report|^submit$)/i;

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Computer Use 已取消'));
    const timer = setTimeout(() => {
      if (signal && onAbort) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Computer Use 已取消'));
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Convert 0..1000 normalized coordinates on the captured window/screen image
 * into macOS logical screen points (immune to Retina 2x/3x pixel scaling).
 */
function normalizedToScreenPoint(bounds, xNorm, yNorm) {
  const bx = Number(bounds?.x || 0);
  const by = Number(bounds?.y || 0);
  const bw = Math.max(1, Number(bounds?.width || 1440));
  const bh = Math.max(1, Number(bounds?.height || 900));
  const nx = Math.max(0, Math.min(1000, Number(xNorm) || 0));
  const ny = Math.max(0, Math.min(1000, Number(yNorm) || 0));
  return {
    x: Math.round(bx + (nx / 1000) * bw),
    y: Math.round(by + (ny / 1000) * bh)
  };
}

function isDangerousSubmitAction(decision) {
  if (!decision) return false;
  if (decision.action !== 'click' && decision.action !== 'press_key') return false;
  const label = String(decision.target_label || '').trim();
  const thought = String(decision.thought || '').trim();
  if (FINAL_SUBMIT_LABEL_RE.test(label)) return true;
  if (decision.action === 'click' && /点击.{0,6}(最终)?提交(按钮|举报)/.test(thought) && !/停在提交前|不点提交/.test(thought)) {
    return true;
  }
  return false;
}

/**
 * Prepare a clean staging directory containing ONLY the 3 original screenshots,
 * so macOS NSOpenPanel multi-file selection can jump into it and Cmd+A + Return cleanly.
 */
async function prepareThreeShotsStagingDir(violation) {
  const stagingDir = path.join(violation.bundleDir, '_shots_only');
  await fsp.rm(stagingDir, { recursive: true, force: true });
  await fsp.mkdir(stagingDir, { recursive: true });
  const copied = [];
  for (const s of (violation.screenshots || []).slice(0, 3)) {
    if (s.filePath && fs.existsSync(s.filePath)) {
      const dest = path.join(stagingDir, s.fileName);
      await fsp.copyFile(s.filePath, dest);
      copied.push(dest);
    }
  }
  return { stagingDir, files: copied };
}

/**
 * macOS Desktop Driver:
 * - Primary: `agent-desktop` CLI (accessibility + headed physical mouse/keyboard + window screenshots)
 * - Fallback: native macOS built-ins (`screencapture`, `osascript` JXA CoreGraphics + System Events, `pbcopy`)
 *   so Patrick can run this seamlessly on another Mac even without installing `agent-desktop`.
 */
class MacDesktopDriver {
  constructor() {
    this.agentDesktopBin = resolveBinary('agent-desktop');
  }

  getDriverName() {
    if (this.agentDesktopBin) return 'agent-desktop';
    if (process.platform === 'darwin') return 'macos-native';
    if (process.platform === 'win32') return 'windows-native';
    return 'unsupported';
  }

  async checkStatus() {
    this.agentDesktopBin = resolveBinary('agent-desktop');
    const wechatInstalled = detectWeChatInstalled();

    if (process.platform !== 'darwin' && process.platform !== 'win32') {
      return {
        supported: Boolean(this.agentDesktopBin),
        driver: this.getDriverName(),
        wechatInstalled,
        permissions: { accessibility: 'unknown', screenRecording: 'unknown' },
        note: 'Computer Use 桌面自动化主要适配 macOS 与 Windows'
      };
    }

    if (this.agentDesktopBin) {
      try {
        const res = await runProcess(this.agentDesktopBin, ['status'], { timeoutMs: 8000 });
        const parsed = JSON.parse(res.stdout || '{}');
        const perms = parsed?.data?.permissions || {};
        return {
          supported: true,
          driver: 'agent-desktop',
          version: parsed?.data?.version || '',
          platform: process.platform,
          wechatInstalled,
          permissions: {
            accessibility: perms.accessibility?.state || (process.platform === 'win32' ? 'granted' : 'unknown'),
            screenRecording: perms.screen_recording?.state || (process.platform === 'win32' ? 'granted' : 'unknown'),
            automation: perms.automation?.state || 'unknown'
          }
        };
      } catch {}
    }

    return {
      supported: true,
      driver: process.platform === 'win32' ? 'windows-native' : 'macos-native',
      platform: process.platform,
      wechatInstalled,
      permissions: {
        accessibility: process.platform === 'win32' ? 'granted' : 'unknown',
        screenRecording: process.platform === 'win32' ? 'granted' : 'unknown'
      },
      note: process.platform === 'win32'
        ? '使用 Windows 原生 PowerShell + Win32 驱动（兼容 Windows 微信随手e拍）'
        : '未安装 agent-desktop，将使用 macOS 内置 screencapture + CoreGraphics 兜底驱动（需在系统设置授予辅助功能与录屏权限）'
    };
  }

  async getPrimaryScreenBounds() {
    if (process.platform === 'darwin') {
      try {
        const res = await runProcess('/usr/bin/osascript', [
          '-l', 'JavaScript',
          '-e', 'ObjC.import("AppKit"); const f = $.NSScreen.mainScreen.frame; JSON.stringify({x: f.origin.x, y: f.origin.y, width: f.size.width, height: f.size.height});'
        ], { timeoutMs: 5000 });
        const parsed = JSON.parse((res.stdout || '').trim());
        if (parsed && parsed.width > 0 && parsed.height > 0) return parsed;
      } catch {}
    } else if (process.platform === 'win32') {
      try {
        const ps = 'Add-Type -AssemblyName System.Windows.Forms; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; @{x=$b.X;y=$b.Y;width=$b.Width;height=$b.Height}|ConvertTo-Json -Compress';
        const res = await runProcess('powershell', ['-NoProfile', '-Command', ps], { timeoutMs: 6000 });
        const parsed = JSON.parse((res.stdout || '').trim());
        if (parsed && parsed.width > 0 && parsed.height > 0) return parsed;
      } catch {}
    }
    return { x: 0, y: 0, width: 1440, height: 900 };
  }

  async listWindows() {
    const windows = [];

    if (this.agentDesktopBin) {
      try {
        const res = await runProcess(this.agentDesktopBin, ['list-windows'], { timeoutMs: 10000 });
        const parsed = JSON.parse(res.stdout || '{}');
        const list = Array.isArray(parsed?.data) ? parsed.data : [];
        for (const w of list) {
          const b = w.bounds || {};
          if (!w.visible || (b.width || 0) < 180 || (b.height || 0) < 180) continue;
          windows.push({
            id: w.id,
            appName: w.app_name || '',
            title: w.title || w.app_name || '',
            bounds: {
              x: Number(b.x || 0),
              y: Number(b.y || 0),
              width: Number(b.width || 0),
              height: Number(b.height || 0)
            },
            isFocused: Boolean(w.is_focused),
            pid: w.pid || null
          });
        }
      } catch {}
    } else if (process.platform === 'darwin') {
      // Native macOS window list via System Events
      try {
        const script = `
          ObjC.import("CoreGraphics");
          ObjC.import("Foundation");
          const opts = $.kCGWindowListOptionOnScreenOnly | $.kCGWindowListExcludeDesktopElements;
          const ref = $.CGWindowListCopyWindowInfo(opts, $.kCGNullWindowID);
          const info = ObjC.deepUnwrap(ObjC.castRefToObject(ref)) || [];
          const out = info
            .filter(w => (w.kCGWindowLayer === 0) && w.kCGWindowBounds && w.kCGWindowBounds.Width >= 180 && w.kCGWindowBounds.Height >= 180)
            .map(w => ({
              id: "cg-" + w.kCGWindowNumber,
              cgWindowNumber: w.kCGWindowNumber,
              appName: w.kCGWindowOwnerName || "",
              title: w.kCGWindowName || w.kCGWindowOwnerName || "",
              bounds: {
                x: Number(w.kCGWindowBounds.X || 0),
                y: Number(w.kCGWindowBounds.Y || 0),
                width: Number(w.kCGWindowBounds.Width || 0),
                height: Number(w.kCGWindowBounds.Height || 0)
              },
              pid: w.kCGWindowOwnerPID || null
            }));
          JSON.stringify(out);
        `;
        const res = await runProcess('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script], { timeoutMs: 8000 });
        const parsed = JSON.parse((res.stdout || '[]').trim());
        if (Array.isArray(parsed)) windows.push(...parsed);
      } catch {}
    } else if (process.platform === 'win32') {
      try {
        const ps = `
          Add-Type @"
          using System;
          using System.Runtime.InteropServices;
          public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
          public class Win32Helper {
            [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
            [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
          }
"@
          $out = @()
          foreach ($p in Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle }) {
            $r = New-Object RECT
            if ([Win32Helper]::IsWindowVisible($p.MainWindowHandle) -and [Win32Helper]::GetWindowRect($p.MainWindowHandle, [ref]$r)) {
              $w = $r.Right - $r.Left; $h = $r.Bottom - $r.Top
              if ($w -ge 180 -and $h -ge 180) {
                $out += @{ id="win-$($p.MainWindowHandle)"; hwnd=[int64]$p.MainWindowHandle; appName=$p.ProcessName; title=$p.MainWindowTitle; bounds=@{x=$r.Left;y=$r.Top;width=$w;height=$h}; pid=$p.Id }
              }
            }
          }
          ConvertTo-Json -InputObject $out -Compress
        `;
        const res = await runProcess('powershell', ['-NoProfile', '-Command', ps], { timeoutMs: 10000 });
        const parsed = JSON.parse((res.stdout || '[]').trim());
        if (Array.isArray(parsed)) windows.push(...parsed);
      } catch {}
    }

    // Score & prioritize Shenzhen Suishoupai / WeChat / iPhone Mirroring windows at the top
    const score = (w) => {
      const text = `${w.appName} ${w.title}`;
      if (/随手e拍|随手拍|深圳交警|交通违法举报/.test(text)) return 100;
      if (/WeChatAppEx|小程序/.test(text)) return 85;
      if (/WeChat|微信/.test(text)) return 75;
      if (/iPhone Mirroring|iPhone 镜像/.test(text)) return 65;
      if (/Chrome|Safari|Edge|Arc/i.test(text)) return 30;
      return 10;
    };

    windows.sort((a, b) => score(b) - score(a));

    const screenBounds = await this.getPrimaryScreenBounds();
    windows.push({
      id: '__fullscreen__',
      appName: '主屏幕全屏',
      title: `整个主屏幕 (${screenBounds.width}×${screenBounds.height})`,
      bounds: screenBounds,
      isFullScreen: true
    });

    return windows;
  }

  async focusWindow(win, signal) {
    if (!win || win.id === '__fullscreen__') return;
    if (this.agentDesktopBin && win.id && !String(win.id).startsWith('cg-')) {
      const res = await runProcess(this.agentDesktopBin, ['focus-window', '--window-id', String(win.id)], {
        timeoutMs: 8000,
        signal
      }).catch(() => null);
      if (res && res.code === 0) return;
    }
    if (win.appName && process.platform === 'darwin') {
      await runProcess('/usr/bin/osascript', [
        '-e', `tell application "${String(win.appName).replace(/"/g, '\\"')}" to activate`
      ], { timeoutMs: 6000, signal }).catch(() => {});
    } else if (win.hwnd && process.platform === 'win32') {
      const ps = `Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class F{[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);}'; [F]::ShowWindow([IntPtr]${Number(win.hwnd)}, 9); [F]::SetForegroundWindow([IntPtr]${Number(win.hwnd)})`;
      await runProcess('powershell', ['-NoProfile', '-Command', ps], { timeoutMs: 6000, signal }).catch(() => {});
    }
  }

  async captureScreenshot(win, outPath, signal) {
    await fsp.mkdir(path.dirname(outPath), { recursive: true });

    // Refresh window bounds if bound to a specific window
    let activeBounds = win?.bounds || (await this.getPrimaryScreenBounds());
    let isFullScreen = !win || win.id === '__fullscreen__';

    if (!isFullScreen) {
      const currentWindows = await this.listWindows().catch(() => []);
      const refreshed = currentWindows.find((w) => w.id === win.id);
      if (refreshed?.bounds) {
        activeBounds = refreshed.bounds;
      }
    }

    if (this.agentDesktopBin) {
      const args = isFullScreen
        ? ['screenshot', '--screen', '0', outPath]
        : ['screenshot', '--window-id', String(win.id), outPath];
      const res = await runProcess(this.agentDesktopBin, args, { timeoutMs: 12000, signal }).catch(() => null);
      if (res && res.code === 0 && fs.existsSync(outPath)) {
        return { filePath: outPath, bounds: activeBounds, isFullScreen };
      }
    }

    // Native OS screenshot fallback
    if (process.platform === 'win32') {
      const bx = Math.round(activeBounds.x || 0);
      const by = Math.round(activeBounds.y || 0);
      const bw = Math.max(100, Math.round(activeBounds.width || 1440));
      const bh = Math.max(100, Math.round(activeBounds.height || 900));
      const ps = `Add-Type -AssemblyName System.Drawing; $bmp=New-Object System.Drawing.Bitmap(${bw},${bh}); $g=[System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen(${bx},${by},0,0,$bmp.Size); $bmp.Save('${outPath.replace(/'/g, "''")}',[System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose()`;
      const res = await runProcess('powershell', ['-NoProfile', '-Command', ps], { timeoutMs: 12000, signal });
      if (res.code !== 0 || !fs.existsSync(outPath)) {
        throw new Error(`Windows 截屏失败: ${res.stderr || `exit ${res.code}`}`);
      }
      return { filePath: outPath, bounds: activeBounds, isFullScreen };
    }

    const scArgs = ['-x'];
    if (!isFullScreen && win?.cgWindowNumber) {
      scArgs.push('-l', String(win.cgWindowNumber));
    } else if (!isFullScreen && activeBounds && activeBounds.width > 0 && activeBounds.height > 0) {
      scArgs.push('-R', `${Math.round(activeBounds.x)},${Math.round(activeBounds.y)},${Math.round(activeBounds.width)},${Math.round(activeBounds.height)}`);
    }
    scArgs.push(outPath);
    const scRes = await runProcess('/usr/sbin/screencapture', scArgs, { timeoutMs: 12000, signal });
    if (scRes.code !== 0 || !fs.existsSync(outPath)) {
      throw new Error(`截屏失败，请检查 macOS「隐私与安全性 -> 录屏」权限: ${scRes.stderr || `exit ${scRes.code}`}`);
    }
    return { filePath: outPath, bounds: activeBounds, isFullScreen };
  }

  async mouseClick(x, y, count = 1, signal) {
    const xy = `${Math.round(x)},${Math.round(y)}`;
    if (this.agentDesktopBin) {
      const res = await runProcess(
        this.agentDesktopBin,
        ['--headed', 'mouse-click', `--xy=${xy}`, '--count', String(count)],
        { timeoutMs: 10000, signal }
      );
      if (res.code === 0) return;
    }

    if (process.platform === 'win32') {
      const ps = `Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class M{[DllImport("user32.dll")] public static extern bool SetCursorPos(int X,int Y); [DllImport("user32.dll")] public static extern void mouse_event(uint f,uint dx,uint dy,uint d,UIntPtr e);}'; [M]::SetCursorPos(${Math.round(x)},${Math.round(y)}); for($i=0;$i -lt ${Math.max(1, count)};$i++){ [M]::mouse_event(2,0,0,0,[UIntPtr]::Zero); [M]::mouse_event(4,0,0,0,[UIntPtr]::Zero); }`;
      const res = await runProcess('powershell', ['-NoProfile', '-Command', ps], { timeoutMs: 8000, signal });
      if (res.code !== 0) throw new Error(`Windows 鼠标点击失败: ${res.stderr}`);
      return;
    }

    // Native macOS CoreGraphics click fallback via JXA
    const script = `
      ObjC.import("CoreGraphics");
      const pt = $.CGPointMake(${Math.round(x)}, ${Math.round(y)});
      const move = $.CGEventCreateMouseEvent(null, $.kCGEventMouseMoved, pt, $.kCGMouseButtonLeft);
      $.CGEventPost($.kCGHIDEventTap, move);
      for (let i = 1; i <= ${Math.max(1, count)}; i++) {
        const down = $.CGEventCreateMouseEvent(null, $.kCGEventLeftMouseDown, pt, $.kCGMouseButtonLeft);
        const up = $.CGEventCreateMouseEvent(null, $.kCGEventLeftMouseUp, pt, $.kCGMouseButtonLeft);
        $.CGEventSetIntegerValueField(down, $.kCGMouseEventClickState, i);
        $.CGEventSetIntegerValueField(up, $.kCGMouseEventClickState, i);
        $.CGEventPost($.kCGHIDEventTap, down);
        $.CGEventPost($.kCGHIDEventTap, up);
      }
    `;
    const res = await runProcess('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script], { timeoutMs: 8000, signal });
    if (res.code !== 0) {
      throw new Error(`鼠标点击失败，请检查 macOS「辅助功能」权限: ${res.stderr}`);
    }
  }

  async mouseScroll(x, y, dy = -5, signal) {
    if (this.agentDesktopBin) {
      const res = await runProcess(
        this.agentDesktopBin,
        ['--headed', 'mouse-wheel', `--x=${Math.round(x)}`, `--y=${Math.round(y)}`, `--dy=${Math.round(dy)}`],
        { timeoutMs: 10000, signal }
      );
      if (res.code === 0) return;
    }

    if (process.platform === 'win32') {
      const delta = Math.round(dy) * 120;
      const ps = `Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class M{[DllImport("user32.dll")] public static extern bool SetCursorPos(int X,int Y); [DllImport("user32.dll")] public static extern void mouse_event(uint f,uint dx,uint dy,int d,UIntPtr e);}'; [M]::SetCursorPos(${Math.round(x)},${Math.round(y)}); [M]::mouse_event(0x0800,0,0,${delta},[UIntPtr]::Zero)`;
      await runProcess('powershell', ['-NoProfile', '-Command', ps], { timeoutMs: 8000, signal });
      return;
    }

    const script = `
      ObjC.import("CoreGraphics");
      const pt = $.CGPointMake(${Math.round(x)}, ${Math.round(y)});
      const move = $.CGEventCreateMouseEvent(null, $.kCGEventMouseMoved, pt, $.kCGMouseButtonLeft);
      $.CGEventPost($.kCGHIDEventTap, move);
      const wheel = $.CGEventCreateScrollWheelEvent(null, $.kCGScrollEventUnitLine, 1, ${Math.round(dy)});
      $.CGEventPost($.kCGHIDEventTap, wheel);
    `;
    await runProcess('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script], { timeoutMs: 8000, signal });
  }

  async pressKey(combo, signal) {
    let clean = String(combo || '').trim().toLowerCase();
    if (!clean) return;
    if (process.platform === 'win32') {
      clean = clean.replace(/\bcmd\b/g, 'ctrl');
    }
    if (BLOCKED_KEY_COMBOS.test(clean) || /^alt\+f4$/i.test(clean)) {
      throw new Error(`安全拦截：已禁止 Computer Use 执行危险快捷键 (${clean})`);
    }

    if (this.agentDesktopBin) {
      const res = await runProcess(this.agentDesktopBin, ['--headed', 'press', clean], { timeoutMs: 8000, signal });
      if (res.code === 0) return;
    }

    if (process.platform === 'win32') {
      const parts = clean.split('+').map((p) => p.trim()).filter(Boolean);
      const key = parts.pop();
      let prefix = '';
      for (const m of parts) {
        if (m === 'ctrl') prefix += '^';
        else if (m === 'shift') prefix += '+';
        else if (m === 'alt') prefix += '%';
      }
      const winKeyMap = {
        return: '{ENTER}', enter: '{ENTER}', escape: '{ESC}', esc: '{ESC}', tab: '{TAB}',
        backspace: '{BS}', delete: '{DEL}', up: '{UP}', down: '{DOWN}', left: '{LEFT}', right: '{RIGHT}', space: ' '
      };
      const sendStr = `${prefix}${winKeyMap[key] || key}`;
      const ps = `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${sendStr.replace(/'/g, "''")}')`;
      await runProcess('powershell', ['-NoProfile', '-Command', ps], { timeoutMs: 8000, signal });
      return;
    }

    // Native AppleScript keystroke fallback
    const parts = clean.split('+').map((p) => p.trim()).filter(Boolean);
    const key = parts.pop();
    const modMap = { cmd: 'command down', shift: 'shift down', alt: 'option down', option: 'option down', ctrl: 'control down' };
    const mods = parts.map((m) => modMap[m]).filter(Boolean);
    const usingClause = mods.length > 0 ? ` using {${mods.join(', ')}}` : '';

    const specialCodeMap = {
      return: 36, enter: 36, escape: 53, esc: 53, tab: 48, space: 49,
      backspace: 51, delete: 51, up: 126, down: 125, left: 123, right: 124
    };

    const cmd = specialCodeMap[key] !== undefined
      ? `tell application "System Events" to key code ${specialCodeMap[key]}${usingClause}`
      : `tell application "System Events" to keystroke "${key.replace(/"/g, '\\"')}"${usingClause}`;

    const res = await runProcess('/usr/bin/osascript', ['-e', cmd], { timeoutMs: 8000, signal });
    if (res.code !== 0) {
      throw new Error(`按键发送失败 (${clean}): ${res.stderr}`);
    }
  }

  async pasteTextAt(x, y, text, clearFirst = true, signal) {
    const mod = process.platform === 'win32' ? 'ctrl' : 'cmd';
    await this.mouseClick(x, y, 1, signal);
    await sleep(220, signal);
    if (clearFirst) {
      await this.pressKey(`${mod}+a`, signal);
      await sleep(100, signal);
      await this.pressKey('backspace', signal);
      await sleep(100, signal);
    }
    await copyToClipboard(String(text || ''));
    await sleep(100, signal);
    await this.pressKey(`${mod}+v`, signal);
    await sleep(260, signal);
  }

  /**
   * Deterministically select one exact file in an open OS file dialog (macOS NSOpenPanel / Windows Open Dialog).
   */
  async selectSingleFileInOpenDialog(filePath, signal) {
    if (!filePath || !fs.existsSync(filePath)) {
      throw new Error(`待上传文件不存在: ${filePath}`);
    }
    if (process.platform === 'win32') {
      await sleep(550, signal);
      await copyToClipboard(filePath);
      await sleep(120, signal);
      await this.pressKey('alt+n', signal); // Focus "File name" box in Windows Open Dialog
      await sleep(200, signal);
      await this.pressKey('ctrl+a', signal);
      await this.pressKey('ctrl+v', signal);
      await sleep(250, signal);
      await this.pressKey('return', signal);
      await sleep(700, signal);
      return;
    }
    await sleep(500, signal);
    await this.pressKey('cmd+shift+g', signal);
    await sleep(400, signal);
    await copyToClipboard(filePath);
    await sleep(120, signal);
    await this.pressKey('cmd+v', signal);
    await sleep(280, signal);
    await this.pressKey('return', signal);
    await sleep(600, signal);
    await this.pressKey('return', signal);
    await sleep(700, signal);
  }

  /**
   * Select all 3 screenshots at once in an open OS file dialog via `_shots_only/`.
   */
  async selectAllShotsInOpenDialog(stagingDir, signal) {
    if (process.platform === 'win32') {
      const files = (await fsp.readdir(stagingDir)).filter((f) => /\.(jpg|jpeg|png)$/i.test(f)).sort();
      // Jump to stagingDir first, then type quoted multi-file string into File Name box
      await sleep(550, signal);
      await this.pressKey('alt+n', signal);
      await sleep(180, signal);
      await copyToClipboard(stagingDir);
      await this.pressKey('ctrl+a', signal);
      await this.pressKey('ctrl+v', signal);
      await this.pressKey('return', signal);
      await sleep(550, signal);
      const multiStr = files.map((f) => `"${f}"`).join(' ');
      await this.pressKey('alt+n', signal);
      await sleep(180, signal);
      await copyToClipboard(multiStr);
      await this.pressKey('ctrl+a', signal);
      await this.pressKey('ctrl+v', signal);
      await sleep(220, signal);
      await this.pressKey('return', signal);
      await sleep(800, signal);
      return;
    }
    await sleep(500, signal);
    await this.pressKey('cmd+shift+g', signal);
    await sleep(400, signal);
    await copyToClipboard(stagingDir);
    await sleep(120, signal);
    await this.pressKey('cmd+v', signal);
    await sleep(280, signal);
    await this.pressKey('return', signal);
    await sleep(600, signal);
    await this.pressKey('cmd+a', signal);
    await sleep(220, signal);
    await this.pressKey('return', signal);
    await sleep(800, signal);
  }
}

function resolveFieldText(textField, customText, violation, reporter) {
  if (!ALLOWED_TEXT_FIELDS.has(textField)) return '';
  switch (textField) {
    case 'plateNumber': return violation.plateNumber || '';
    case 'violationType': return violation.violationType || '';
    case 'violationTime': return violation.violationTime || '';
    case 'location': return violation.location || '';
    case 'description': return violation.description || '';
    case 'reporterName': return reporter?.name || '';
    case 'reporterPhone': return reporter?.phone || '';
    case 'custom': return String(customText || '');
    default: return '';
  }
}

function resolveEvidenceFilePath(fileKey, violation) {
  if (fileKey === 'video') return violation.clip?.filePath || null;
  if (fileKey === 'shot1') return violation.screenshots?.[0]?.filePath || null;
  if (fileKey === 'shot2') return violation.screenshots?.[1]?.filePath || null;
  if (fileKey === 'shot3') return violation.screenshots?.[2]?.filePath || null;
  return null;
}

function buildComputerUsePrompt({ violation, reporter, step, maxSteps, history, windowInfo }) {
  const historyLines = history.length > 0
    ? history.slice(-8).map((h) => `- 第${h.step}步: ${h.action} (${h.targetLabel || '-'}) -> ${h.note}`).join('\n')
    : '（尚无历史操作，这是第 1 步）';

  return `你是一个运行在 macOS 上的 Computer Use 桌面操作代理，目标是将一份特斯拉行车记录仪交通违法证据**半自动填报并上传**到深圳交警「随手拍 / 随手e拍」小程序（或网页表单）中。

当前窗口：${windowInfo?.appName || '桌面'} — ${windowInfo?.title || '主屏幕'}
当前进度：第 ${step}/${maxSteps} 步

需要填入与上传的完整材料：
- 违法类型 (violationType): ${violation.violationType || '其他交通违法行为'}
- 违法车牌号 (plateNumber): ${violation.plateNumber || '（空，若为空则留空由用户补充）'}
- 号牌颜色: ${violation.plateColor || '未知'}
- 违法时间 (violationTime): ${violation.violationTime || ''}
- 违法地点 (location): ${violation.location || ''}
- 违法经过 (description): ${violation.description || ''}
- 举报人姓名 (reporterName): ${reporter?.name || '（留空）'}
- 联系电话 (reporterPhone): ${reporter?.phone || '（留空）'}
- 原片视频 (file_key="video"): ${violation.clip?.fileName || 'clip_original.mp4'} (${violation.clip?.duration || 0}秒原片)
- 截图1 (file_key="shot1"): ${violation.screenshots?.[0]?.fileName || 'shot_1_context.jpg'}
- 截图2 (file_key="shot2"): ${violation.screenshots?.[1]?.fileName || 'shot_2_violation.jpg'}
- 截图3 (file_key="shot3"): ${violation.screenshots?.[2]?.fileName || 'shot_3_plate.jpg'}

最近操作记录：
${historyLines}

可用动作说明（严格输出 JSON Schema）：
1. click：点击画面中的归一化坐标 (x_norm, y_norm)，范围均为 0~1000（左上角 0,0，右下角 1000,1000）。用于点击按钮、选择违法分类、打开「上传视频/上传照片」按钮、关闭弹窗、选择下拉项。
2. click_and_paste：点击输入框 (x_norm, y_norm) 并通过剪贴板粘贴中文文本。务必优先使用 text_field 指定标准字段名（如 plateNumber / location / description / violationTime / reporterName / reporterPhone），仅在需要搜索词（如输入「随手e拍」或路段关键词）时用 text_field="custom" + custom_text。
3. select_file：当屏幕上**已经弹出 macOS 文件选择对话框**时，使用此动作并设置 file_key ("video" | "shot1" | "shot2" | "shot3")，系统会自动通过 Cmd+Shift+G 选中对应原文件并点「打开」。
4. select_all_shots：当屏幕上**已经弹出允许同时多选照片的 macOS 文件选择对话框**时，使用此动作一次性选中全部 3 张原图并点「打开」。
5. scroll：在 (x_norm, y_norm) 处滚轮滚动（scroll_dy 为负数向下滚、正数向上滚，如 -6）。
6. press_key：发送按键如 return、escape、tab。
7. wait：等待页面加载或视频上传转圈完成。
8. need_user_intervention：若遇到**微信扫码登录、手机号登录、人脸识别、短信/图形验证码、定位授权弹窗、或当前画面根本不是微信/随手拍**，必须立即返回此动作，并在 message 中清晰说明需要用户手动完成什么。严禁尝试绕过任何登录或验证码！
9. ready_for_user_submit：当**必填表单字段 + 原片视频 + 3 张截图**都已尽可能填写/上传完毕，页面上可以看到最后的「提交 / 立即举报」按钮时，**必须立即停止并返回 ready_for_user_submit**！

绝对铁律：
- **严禁点击最终「提交」「确认提交」「立即举报」按钮！** 必须停在提交前由人工最终核对确认。
- 每次只输出一个最准确、稳妥的动作，并填写清晰的 target_label 和 completed_items（列出当前已在界面上确认填好/上传好的项目）。`;
}

/**
 * Run a stateful, observable, cancellable Computer Use loop for uploading a violation to 随手e拍.
 */
async function runComputerUseSession(session, emitEvent) {
  const {
    provider,
    model,
    violation,
    reporter,
    targetWindow,
    maxSteps = 18,
    workDir,
    driver = new MacDesktopDriver(),
    visionInvoker = invokeVisionCli,
    signal
  } = session;

  await fsp.mkdir(workDir, { recursive: true });
  const { stagingDir } = await prepareThreeShotsStagingDir(violation);

  // Also put formatted summary in clipboard up front as convenience
  if (violation.bundleMeta?.reportText) {
    await copyToClipboard(violation.bundleMeta.reportText).catch(() => {});
  }

  emitEvent('step', {
    step: 0,
    phase: 'focus',
    message: `正在聚焦目标窗口（${targetWindow?.appName || '桌面'} / 驱动：${driver.getDriverName()}）...`
  });

  await driver.focusWindow(targetWindow, signal);
  await sleep(500, signal);

  let repeatSignature = '';
  let repeatCount = 0;

  for (let step = 1; step <= maxSteps; step++) {
    if (signal?.aborted) {
      throw new Error('Computer Use 已取消');
    }

    const stepShotName = `step_${String(step).padStart(2, '0')}.png`;
    const stepShotPath = path.join(workDir, stepShotName);

    // When previous action clicked an upload button or opened a file picker, capture full screen
    // because macOS NSOpenPanel sheet can extend outside or float over the Mini Program window.
    const prevAction = session.history[session.history.length - 1];
    const preferFullScreen = Boolean(
      prevAction &&
      prevAction.action === 'click' &&
      /上传|视频|照片|图片|添加|相册|文件|upload|photo|video|\+/i.test(prevAction.targetLabel || '')
    );

    const captureTarget = preferFullScreen ? { id: '__fullscreen__' } : targetWindow;
    const capture = await driver.captureScreenshot(captureTarget, stepShotPath, signal);

    emitEvent('screenshot', {
      step,
      imageName: stepShotName,
      bounds: capture.bounds,
      message: `第 ${step}/${maxSteps} 步：已截屏，正在交由本地 ${provider.toUpperCase()} CLI 分析界面并规划操作...`
    });

    const prompt = buildComputerUsePrompt({
      violation,
      reporter,
      step,
      maxSteps,
      history: session.history,
      windowInfo: captureTarget.id === '__fullscreen__'
        ? { appName: '主屏幕（含文件选择弹窗）', title: '全屏截图' }
        : targetWindow
    });

    const decision = await visionInvoker(provider, {
      prompt,
      imagePaths: [stepShotPath],
      schema: COMPUTER_USE_STEP_SCHEMA,
      workDir,
      model,
      timeoutMs: 180000,
      signal
    });

    // Hard guardrail: NEVER click final submit button!
    if (isDangerousSubmitAction(decision)) {
      const pauseRecord = {
        step,
        action: 'ready_for_user_submit',
        targetLabel: decision.target_label || '提交按钮',
        thought: decision.thought,
        completedItems: decision.completed_items || [],
        note: '安全拦截：已自动停在最终提交按钮前，请人工核对后手动点击提交！',
        imageName: stepShotName,
        xNorm: decision.x_norm,
        yNorm: decision.y_norm
      };
      session.history.push(pauseRecord);
      emitEvent('step', pauseRecord);
      return {
        status: 'ready_for_submit',
        stoppedBeforeSubmit: true,
        completedItems: decision.completed_items || [],
        message: '已完成表单填写与证据上传并停在最终「提交」按钮前，请你在小程序窗口中人工核对所有信息后点击提交！'
      };
    }

    // Loop protection
    const sig = `${decision.action}:${Math.round(decision.x_norm / 25)}:${Math.round(decision.y_norm / 25)}:${decision.text_field}:${decision.file_key}`;
    if (sig === repeatSignature && !['wait', 'scroll'].includes(decision.action)) {
      repeatCount += 1;
      if (repeatCount >= 3) {
        return {
          status: 'paused_need_user',
          stoppedBeforeSubmit: true,
          completedItems: decision.completed_items || [],
          message: `检测到连续 3 次重复操作（${decision.target_label || decision.action}）画面未推进，已自动暂停。请手动操作当前步骤后点击「继续」。`
        };
      }
    } else {
      repeatSignature = sig;
      repeatCount = 1;
    }

    // Terminal states reported by the vision model
    if (decision.action === 'ready_for_user_submit') {
      const doneRecord = {
        step,
        action: decision.action,
        targetLabel: decision.target_label,
        thought: decision.thought,
        completedItems: decision.completed_items || [],
        note: decision.message || '已准备好等待用户确认提交',
        imageName: stepShotName
      };
      session.history.push(doneRecord);
      emitEvent('step', doneRecord);
      return {
        status: 'ready_for_submit',
        stoppedBeforeSubmit: true,
        completedItems: decision.completed_items || [],
        message: decision.message || '表单与材料已填好并上传，已停在提交前等你人工核对确认！'
      };
    }

    if (decision.action === 'need_user_intervention') {
      const needRecord = {
        step,
        action: decision.action,
        targetLabel: decision.target_label,
        thought: decision.thought,
        completedItems: decision.completed_items || [],
        note: decision.message || '需要人工介入',
        imageName: stepShotName
      };
      session.history.push(needRecord);
      emitEvent('step', needRecord);
      return {
        status: 'paused_need_user',
        stoppedBeforeSubmit: true,
        completedItems: decision.completed_items || [],
        message: decision.message || '检测到登录/实名验证或需要人工操作的界面，请在目标窗口处理完成后点击「继续自动填表」。'
      };
    }

    if (decision.action === 'failed') {
      throw new Error(decision.message || decision.thought || 'Computer Use 无法继续当前界面操作');
    }

    // Execute physical action
    const absPt = normalizedToScreenPoint(capture.bounds, decision.x_norm, decision.y_norm);
    let execNote = decision.message || decision.thought || '';

    if (decision.action === 'click') {
      await driver.mouseClick(absPt.x, absPt.y, 1, signal);
      execNote = `点击「${decision.target_label || '目标位置'}」(${absPt.x}, ${absPt.y})`;
      await sleep(750, signal);
    } else if (decision.action === 'click_and_paste') {
      const textVal = resolveFieldText(decision.text_field, decision.custom_text, violation, reporter);
      if (!textVal) {
        execNote = `字段 ${decision.text_field} 为空，跳过粘贴`;
      } else {
        await driver.pasteTextAt(absPt.x, absPt.y, textVal, decision.clear_first !== false, signal);
        execNote = `向「${decision.target_label || decision.text_field}」填入：${textVal.slice(0, 32)}${textVal.length > 32 ? '…' : ''}`;
      }
      await sleep(450, signal);
    } else if (decision.action === 'scroll') {
      const dy = Number.isFinite(decision.scroll_dy) && decision.scroll_dy !== 0 ? decision.scroll_dy : -5;
      await driver.mouseScroll(absPt.x, absPt.y, dy, signal);
      execNote = `滚动画面 (dy=${dy})`;
      await sleep(550, signal);
    } else if (decision.action === 'press_key') {
      await driver.pressKey(decision.key_combo, signal);
      execNote = `发送按键 ${decision.key_combo}`;
      await sleep(450, signal);
    } else if (decision.action === 'select_file') {
      const targetFilePath = resolveEvidenceFilePath(decision.file_key, violation);
      if (!targetFilePath) {
        throw new Error(`找不到对应证据文件 (${decision.file_key})`);
      }
      await driver.selectSingleFileInOpenDialog(targetFilePath, signal);
      execNote = `已在 macOS 文件选择框自动选中上传：${path.basename(targetFilePath)}`;
    } else if (decision.action === 'select_all_shots') {
      await driver.selectAllShotsInOpenDialog(stagingDir, signal);
      execNote = '已在 macOS 文件选择框一次性选中全部 3 张原图上传';
    } else if (decision.action === 'wait') {
      execNote = decision.message || '等待页面加载 / 上传完成...';
      await sleep(2200, signal);
    }

    const stepRecord = {
      step,
      action: decision.action,
      targetLabel: decision.target_label || '',
      thought: decision.thought || '',
      completedItems: decision.completed_items || [],
      note: execNote,
      imageName: stepShotName,
      xNorm: decision.x_norm,
      yNorm: decision.y_norm,
      absPoint: absPt
    };
    session.history.push(stepRecord);
    emitEvent('step', stepRecord);
  }

  return {
    status: 'paused_need_user',
    stoppedBeforeSubmit: true,
    completedItems: session.history[session.history.length - 1]?.completedItems || [],
    message: `已执行满 ${maxSteps} 步并自动暂停。请检查目标窗口当前填写与上传状态，可点「继续」或手动补完后提交。`
  };
}

module.exports = {
  MacDesktopDriver,
  COMPUTER_USE_STEP_SCHEMA,
  normalizedToScreenPoint,
  isDangerousSubmitAction,
  prepareThreeShotsStagingDir,
  runComputerUseSession
};
