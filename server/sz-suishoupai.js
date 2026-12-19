'use strict';

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');
const { runProcess } = require('./media');
const { resolveBinary } = require('./cli-adapters');

function getLocalLanIp() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return '127.0.0.1';
}

function formatShenzhenReportText(violation, reporter = {}) {
  const lines = [
    '========== 深圳随手拍（随手e拍）举报材料 ==========',
    `违法类型：${violation.violationType || '其他交通违法行为'}`,
    `违法车牌：${violation.plateNumber || '（请核对画面后填写）'}`,
    `号牌颜色：${violation.plateColor || '未知'}`,
    `车辆特征：${violation.vehicleDescription || '（可选）'}`,
    `违法时间：${violation.violationTime || '（请填写）'}`,
    `违法地点：${violation.location || '（请填写具体道路及方向）'}`,
    violation.lat && violation.lon ? `参考坐标：${violation.lat}, ${violation.lon}` : null,
    `违法经过：${violation.description || ''}`,
    '',
    '--- 举报人信息（可选，用于实名/有奖举报）---',
    `举报人姓名：${reporter.name || ''}`,
    `联系电话：${reporter.phone || ''}`,
    '',
    '--- 附件材料（均保持原始分辨率与原片画质，无后期处理）---',
    `1. 违法原片视频 (${violation.clip?.duration || 0}秒): ${violation.clip?.fileName || 'clip_original.mp4'}`,
    ...(violation.screenshots || []).map(
      (s, idx) => `${idx + 2}. 高清截图 ${idx + 1} (${s.role || '关键帧'}, ${s.wallClock || `t=${s.timestampSec}s`}): ${s.fileName}`
    ),
    '',
    violation.reviewNotes ? `人工复核提醒：${violation.reviewNotes}` : null,
    '===================================================='
  ].filter((line) => line !== null);

  return lines.join('\n') + '\n';
}

function sanitizeFilePart(str) {
  return String(str || 'UNKNOWN')
    .replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, '')
    .slice(0, 24) || 'UNKNOWN';
}

/**
 * Write report_form.json, 深圳随手拍填写信息.txt, and downloadable ZIP archive inside violation.bundleDir.
 */
async function writeViolationBundle(violation, reporter = {}) {
  const dir = violation.bundleDir;
  await fsp.mkdir(dir, { recursive: true });

  const formPayload = {
    platform: '深圳交警随手拍（随手e拍）',
    violationId: violation.violationId,
    violationType: violation.violationType || '',
    plateNumber: violation.plateNumber || '',
    plateColor: violation.plateColor || '未知',
    vehicleDescription: violation.vehicleDescription || '',
    violationTime: violation.violationTime || '',
    location: violation.location || '',
    lat: violation.lat ?? null,
    lon: violation.lon ?? null,
    description: violation.description || '',
    reviewNotes: violation.reviewNotes || '',
    reporter: {
      name: reporter.name || '',
      phone: reporter.phone || ''
    },
    evidence: {
      video: {
        fileName: violation.clip?.fileName || 'clip_original.mp4',
        durationSec: violation.clip?.duration || 0,
        losslessOriginal: true
      },
      screenshots: (violation.screenshots || []).map((s) => ({
        index: s.index,
        fileName: s.fileName,
        timestampSec: s.timestampSec,
        wallClock: s.wallClock,
        role: s.role,
        note: s.note
      }))
    },
    updatedAt: new Date().toISOString()
  };

  const formJsonPath = path.join(dir, 'report_form.json');
  const txtPath = path.join(dir, '深圳随手拍填写信息.txt');
  const reportText = formatShenzhenReportText(violation, reporter);

  await fsp.writeFile(formJsonPath, JSON.stringify(formPayload, null, 2), 'utf8');
  await fsp.writeFile(txtPath, reportText, 'utf8');

  // Remove stale zip files before creating fresh one
  const existing = await fsp.readdir(dir);
  for (const f of existing) {
    if (f.endsWith('.zip')) {
      await fsp.unlink(path.join(dir, f)).catch(() => {});
    }
  }

  const platePart = sanitizeFilePart(violation.plateNumber || '未识别车牌');
  const zipName = `深圳随手拍_${violation.violationId}_${platePart}.zip`;
  const zipPath = path.join(dir, zipName);
  const zipBin = resolveBinary('zip');

  const filesToZip = [
    violation.clip?.filePath,
    ...(violation.screenshots || []).map((s) => s.filePath),
    txtPath,
    formJsonPath
  ].filter((p) => p && fs.existsSync(p));

  let zipReady = false;
  if (zipBin && filesToZip.length > 0) {
    const res = await runProcess(zipBin, ['-q', '-j', zipPath, ...filesToZip], { timeoutMs: 30000 });
    zipReady = res.code === 0 && fs.existsSync(zipPath);
  } else if (process.platform === 'win32' && filesToZip.length > 0) {
    const quoted = filesToZip.map((p) => `'${p.replace(/'/g, "''")}'`).join(',');
    const psCmd = `Compress-Archive -LiteralPath @(${quoted}) -DestinationPath '${zipPath.replace(/'/g, "''")}' -Force`;
    const res = await runProcess('powershell', ['-NoProfile', '-Command', psCmd], { timeoutMs: 30000 }).catch(() => null);
    zipReady = Boolean(res && res.code === 0 && fs.existsSync(zipPath));
  }

  violation.bundleMeta = {
    formJsonPath,
    txtPath,
    zipName: zipReady ? zipName : null,
    zipPath: zipReady ? zipPath : null,
    reportText
  };
  return violation.bundleMeta;
}

async function copyToClipboard(text) {
  const str = String(text || '');
  if (process.platform === 'darwin') {
    const pbcopy = resolveBinary('pbcopy');
    if (pbcopy) {
      await runProcess(pbcopy, [], { stdinData: str, timeoutMs: 5000 }).catch(() => {});
      return true;
    }
  } else if (process.platform === 'win32') {
    const b64 = Buffer.from(str, 'utf8').toString('base64');
    const psCmd = `$t=[System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${b64}')); Set-Clipboard -Value $t`;
    const res = await runProcess('powershell', ['-NoProfile', '-Command', psCmd], { timeoutMs: 6000 }).catch(() => null);
    return Boolean(res && res.code === 0);
  } else {
    const xclip = resolveBinary('xclip') || resolveBinary('wl-copy');
    if (xclip) {
      const args = xclip.endsWith('xclip') ? ['-selection', 'clipboard'] : [];
      await runProcess(xclip, args, { stdinData: str, timeoutMs: 5000 }).catch(() => {});
      return true;
    }
  }
  return false;
}

async function openInFinder(targetPath) {
  if (process.platform === 'darwin') {
    const openBin = resolveBinary('open') || '/usr/bin/open';
    const res = await runProcess(openBin, [targetPath], { timeoutMs: 10000 });
    return res.code === 0;
  }
  if (process.platform === 'win32') {
    const res = await runProcess('explorer', [targetPath], { timeoutMs: 10000 }).catch(() => null);
    return Boolean(res);
  }
  const xdg = resolveBinary('xdg-open');
  if (xdg) {
    const res = await runProcess(xdg, [targetPath], { timeoutMs: 10000 }).catch(() => null);
    return Boolean(res && res.code === 0);
  }
  return false;
}

/**
 * Lightweight Chrome DevTools Protocol client built purely on Node's native fetch + WebSocket.
 */
class SimpleCdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
  }

  async connect(timeoutMs = 8000) {
    if (typeof WebSocket === 'undefined') {
      throw new Error('当前 Node.js 版本不支持内置 WebSocket');
    }
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      const timer = setTimeout(() => {
        try { ws.close(); } catch {}
        reject(new Error('连接 Chrome CDP 超时'));
      }, timeoutMs);

      ws.addEventListener('open', () => {
        clearTimeout(timer);
        this.ws = ws;
        resolve();
      });
      ws.addEventListener('error', (err) => {
        clearTimeout(timer);
        reject(new Error(`Chrome CDP 连接失败: ${err?.message || 'error'}`));
      });
      ws.addEventListener('message', (event) => {
        try {
          const msg = JSON.parse(String(event.data));
          if (msg.id && this.pending.has(msg.id)) {
            const { resolve: res, reject: rej, timer: t } = this.pending.get(msg.id);
            clearTimeout(t);
            this.pending.delete(msg.id);
            if (msg.error) rej(new Error(msg.error.message || JSON.stringify(msg.error)));
            else res(msg.result);
          }
        } catch {}
      });
    });
  }

  send(method, params = {}, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      if (!this.ws) return reject(new Error('CDP 未连接'));
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP 调用 ${method} 超时`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    if (this.ws) {
      try { this.ws.close(); } catch {}
      this.ws = null;
    }
  }
}

/**
 * Mode 1: Semi-automated web portal filling via Chrome CDP (always stops before final Submit).
 * Never bypasses login, SMS, face auth, or CAPTCHA gates.
 */
async function assistWebPortalFill({ violation, reporter = {}, portalUrl, cdpPort = 9222 }) {
  const reportText = formatShenzhenReportText(violation, reporter);
  await copyToClipboard(reportText);

  const safeUrl = String(portalUrl || '').trim();
  if (!safeUrl || !/^https?:\/\//i.test(safeUrl)) {
    throw new Error('请先输入有效的 http:// 或 https:// 深圳随手拍网页/H5 地址');
  }

  // Try connecting to an existing Chrome remote debugging port
  let targets = null;
  try {
    const resp = await fetch(`http://127.0.0.1:${cdpPort}/json/list`, { signal: AbortSignal.timeout(2500) });
    if (resp.ok) targets = await resp.json();
  } catch {}

  if (!Array.isArray(targets)) {
    // Graceful fallback: open URL in browser + open folder + clipboard ready
    if (process.platform === 'darwin') {
      await runProcess('/usr/bin/open', [safeUrl], { timeoutMs: 8000 }).catch(() => {});
    } else if (process.platform === 'win32') {
      await runProcess('cmd', ['/c', 'start', '', safeUrl], { timeoutMs: 8000 }).catch(() => {});
    }
    await openInFinder(violation.bundleDir);
    return {
      ok: true,
      mode: 'web_manual_fallback',
      stoppedBeforeSubmit: true,
      filledFields: [],
      uploadedFiles: [],
      message: `已打开目标网址并在 Finder 定位材料目录，举报文案已复制到剪贴板。如需网页自动填表与自动挂载附件，请先用 --remote-debugging-port=${cdpPort} 启动 Chrome 后再次点击。`
    };
  }

  // Find an existing matching tab or open a new tab via CDP
  let target = targets.find((t) => t.type === 'page' && t.url && t.url.startsWith(safeUrl.split('#')[0].split('?')[0]));
  if (!target) {
    try {
      const created = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(safeUrl)}`, {
        method: 'PUT',
        signal: AbortSignal.timeout(5000)
      });
      if (created.ok) target = await created.json();
    } catch {}
    if (!target) {
      const createdGet = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(safeUrl)}`, {
        signal: AbortSignal.timeout(5000)
      });
      if (createdGet.ok) target = await createdGet.json();
    }
  }

  if (!target?.webSocketDebuggerUrl) {
    throw new Error('未能获取 Chrome 标签页调试句柄');
  }

  const cdp = new SimpleCdpClient(target.webSocketDebuggerUrl);
  await cdp.connect();

  try {
    await cdp.send('Page.enable');
    await cdp.send('DOM.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Page.bringToFront').catch(() => {});

    // Give page a brief moment to settle
    await new Promise((r) => setTimeout(r, 1500));

    const payload = {
      plateNumber: violation.plateNumber || '',
      violationType: violation.violationType || '',
      violationTime: violation.violationTime || '',
      location: violation.location || '',
      description: violation.description || '',
      reporterName: reporter.name || '',
      reporterPhone: reporter.phone || ''
    };

    // Inspect page for auth / CAPTCHA / WeChat-only gates first, then fill matching inputs
    const evalRes = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const bodyText = (document.body?.innerText || '').slice(0, 4000);
        const blockedSignals = [];
        if (/请在微信客户端打开|微信扫码|wechat/i.test(bodyText) && !document.querySelector('input, textarea, select')) {
          blockedSignals.push('页面需要在微信内打开或需要微信扫码登录');
        }
        if (/验证码|图形校验|滑块验证|人脸识别|请先登录|手机号登录/.test(bodyText) && !document.querySelector('input[type="file"]')) {
          blockedSignals.push('页面存在登录/实名验证或验证码门槛，请先人工完成登录验证后再点击自动填表');
        }
        if (blockedSignals.length > 0) {
          return { gated: true, gateReason: blockedSignals.join('；'), filled: [], fileSlots: [] };
        }

        const data = ${JSON.stringify(payload)};
        const filled = [];

        function getFieldHint(el) {
          const parts = [
            el.getAttribute('placeholder'),
            el.getAttribute('name'),
            el.getAttribute('id'),
            el.getAttribute('aria-label')
          ];
          if (el.id) {
            const lbl = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
            if (lbl) parts.push(lbl.innerText);
          }
          const parentLbl = el.closest('label, .form-item, .el-form-item, .van-field, .weui-cell, tr, div');
          if (parentLbl) parts.push((parentLbl.innerText || '').slice(0, 80));
          return parts.filter(Boolean).join(' ').toLowerCase();
        }

        function setNativeValue(el, val) {
          if (!val) return false;
          const proto = el.tagName === 'TEXTAREA'
            ? HTMLTextAreaElement.prototype
            : (el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype);
          const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
          if (setter) setter.call(el, val);
          else el.value = val;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          return true;
        }

        const rules = [
          { key: 'plateNumber', label: '车牌号', re: /车牌|号牌|plate/i },
          { key: 'violationTime', label: '违法时间', re: /违法时间|事发时间|发生时间|时间|time/i },
          { key: 'location', label: '违法地点', re: /违法地点|事发地点|发生地点|详细地址|路段|地点|地址|location|address/i },
          { key: 'description', label: '违法经过', re: /描述|经过|情况|详情|备注|说明|desc|remark/i },
          { key: 'reporterPhone', label: '联系电话', re: /手机|电话|联系方式|phone|mobile/i },
          { key: 'reporterName', label: '举报人姓名', re: /举报人|姓名|联系人|name/i }
        ];

        const usedKeys = new Set();
        const inputs = Array.from(document.querySelectorAll('input:not([type="hidden"]):not([type="file"]):not([type="submit"]):not([type="button"]):not([type="checkbox"]):not([type="radio"]), textarea'));
        for (const el of inputs) {
          if (el.disabled || el.readOnly) continue;
          const hint = getFieldHint(el);
          for (const rule of rules) {
            if (usedKeys.has(rule.key)) continue;
            if (rule.re.test(hint) && data[rule.key]) {
              setNativeValue(el, data[rule.key]);
              usedKeys.add(rule.key);
              filled.push(rule.label);
              break;
            }
          }
        }

        const selects = Array.from(document.querySelectorAll('select'));
        for (const sel of selects) {
          const hint = getFieldHint(sel);
          if (/违法|类型|行为|类别|type/i.test(hint) && data.violationType) {
            const matchOpt = Array.from(sel.options).find((o) =>
              o.text.includes(data.violationType.slice(0, 4)) || data.violationType.includes(o.text.trim())
            );
            if (matchOpt) {
              setNativeValue(sel, matchOpt.value);
              filled.push('违法类型');
            }
          }
        }

        // Tag file inputs so CDP can attach original video & 3 screenshots cleanly
        const fileInputs = Array.from(document.querySelectorAll('input[type="file"]'));
        const fileSlots = fileInputs.map((el, idx) => {
          const marker = 'teslacam_file_' + idx;
          el.setAttribute('data-teslacam-file', marker);
          const accept = (el.getAttribute('accept') || '').toLowerCase();
          const hint = getFieldHint(el);
          let kind = 'any';
          if (accept.includes('video') || /视频|录像|mp4/i.test(hint)) kind = 'video';
          else if (accept.includes('image') || /图片|照片|截图|photo|img/i.test(hint)) kind = 'image';
          return { marker, kind, multiple: Boolean(el.multiple) };
        });

        return { gated: false, gateReason: '', filled, fileSlots };
      })()`
    });

    const pageInfo = evalRes?.result?.value || {};
    if (pageInfo.gated) {
      return {
        ok: true,
        mode: 'web_auth_required',
        stoppedBeforeSubmit: true,
        filledFields: [],
        uploadedFiles: [],
        message: `${pageInfo.gateReason}。已为你打开页面并将举报文本复制到剪贴板，请人工完成登录后再点一次「自动填表」。`
      };
    }

    const uploadedFiles = [];
    const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
    const videoFile = violation.clip?.filePath && fs.existsSync(violation.clip.filePath)
      ? [violation.clip.filePath]
      : [];
    const imageFiles = (violation.screenshots || [])
      .map((s) => s.filePath)
      .filter((p) => p && fs.existsSync(p));

    let attachedVideo = false;
    let attachedImages = false;

    for (const slot of pageInfo.fileSlots || []) {
      const q = await cdp.send('DOM.querySelector', {
        nodeId: root.nodeId,
        selector: `input[data-teslacam-file="${slot.marker}"]`
      });
      if (!q?.nodeId) continue;

      if ((slot.kind === 'video' || (!attachedVideo && slot.kind === 'any')) && videoFile.length > 0) {
        await cdp.send('DOM.setFileInputFiles', { nodeId: q.nodeId, files: videoFile });
        attachedVideo = true;
        uploadedFiles.push(path.basename(videoFile[0]));
      } else if ((slot.kind === 'image' || (!attachedImages && slot.kind === 'any')) && imageFiles.length > 0) {
        const filesToSet = slot.multiple ? imageFiles : [imageFiles[0]];
        await cdp.send('DOM.setFileInputFiles', { nodeId: q.nodeId, files: filesToSet });
        attachedImages = true;
        uploadedFiles.push(...filesToSet.map((p) => path.basename(p)));
      }
    }

    return {
      ok: true,
      mode: 'web_cdp_filled',
      stoppedBeforeSubmit: true,
      filledFields: pageInfo.filled || [],
      uploadedFiles,
      message: `已完成网页半自动填表（已停在提交前，未自动点击提交）。已填充字段：${(pageInfo.filled || []).join('、') || '未匹配到输入框'}；已挂载附件：${uploadedFiles.join('、') || '未检测到文件上传控件'}。请核对页面内容后手动点击提交！`
    };
  } finally {
    cdp.close();
  }
}

/**
 * Mode 2: Semi-automated macOS Desktop WeChat 「随手e拍」 Mini Program assistant.
 * Uses agent-desktop accessibility inspection + clipboard + Finder staging.
 * Always stops before clicking final Submit.
 */
async function assistWeChatMiniProgramFill({ violation, reporter = {} }) {
  const reportText = formatShenzhenReportText(violation, reporter);
  await copyToClipboard(reportText);
  await openInFinder(violation.bundleDir);

  const isMac = process.platform === 'darwin';
  const isWin = process.platform === 'win32';
  if (!isMac && !isWin) {
    return {
      ok: true,
      mode: 'wechat_unsupported_os',
      stoppedBeforeSubmit: true,
      filledFields: [],
      message: '当前系统暂不支持桌面微信自动化；已为你打开材料目录并复制举报文案。'
    };
  }

  let wechatApp = null;
  if (isMac) {
    const candidates = [
      '/Applications/WeChat.app',
      '/Applications/微信.app',
      path.join(os.homedir(), 'Applications', 'WeChat.app'),
      path.join(os.homedir(), 'Applications', '微信.app')
    ];
    wechatApp = candidates.find((p) => fs.existsSync(p)) || null;
  } else if (isWin) {
    const pf = process.env['ProgramFiles'] || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const candidates = [
      path.join(pf, 'Tencent', 'WeChat', 'WeChat.exe'),
      path.join(pf86, 'Tencent', 'WeChat', 'WeChat.exe'),
      path.join(pf, 'Tencent', 'Weixin', 'Weixin.exe')
    ];
    wechatApp = candidates.find((p) => fs.existsSync(p)) || null;
  }

  if (!wechatApp) {
    return {
      ok: true,
      mode: 'wechat_not_installed',
      stoppedBeforeSubmit: true,
      filledFields: [],
      message: '未检测到桌面版微信。已打开完整证据目录并复制举报文案；你可以直接使用下方「手机扫码极速传图」或在装有微信的电脑上使用「Computer Use 自动填表并上传」。'
    };
  }

  // Bring WeChat to foreground cleanly
  if (isMac) {
    await runProcess('/usr/bin/open', ['-a', wechatApp], { timeoutMs: 8000 }).catch(() => {});
  } else if (isWin) {
    await runProcess('cmd', ['/c', 'start', '', wechatApp], { timeoutMs: 8000 }).catch(() => {});
  }

  const agentDesktop = resolveBinary('agent-desktop');
  if (!agentDesktop) {
    return {
      ok: true,
      mode: 'wechat_opened_manual',
      stoppedBeforeSubmit: true,
      filledFields: [],
      message: '已打开 Mac 微信与证据文件夹，并复制了完整举报文案。请在微信中打开「随手e拍」小程序粘贴信息并拖入视频和 3 张截图。'
    };
  }

  // Inspect WeChat windows via agent-desktop accessibility tree
  const winRes = await runProcess(agentDesktop, ['list-windows', '--app', 'WeChat'], { timeoutMs: 10000 }).catch(() => null);
  let windows = [];
  try {
    const parsed = JSON.parse(winRes?.stdout || '{}');
    windows = parsed?.data?.windows || parsed?.data || [];
  } catch {}

  const miniWindow = Array.isArray(windows)
    ? windows.find((w) => /随手|交警|举报|小程序/.test(String(w.title || w.name || '')))
    : null;

  if (!miniWindow) {
    return {
      ok: true,
      mode: 'wechat_waiting_miniprogram',
      stoppedBeforeSubmit: true,
      filledFields: [],
      message: '已唤起 Mac 微信并在 Finder 打开证据文件夹（举报文案已复制）。当前未检测到已打开的「随手e拍」小程序窗口；请先在微信中打开「随手e拍」进入违法填报页，然后再次点击本按钮尝试自动填表，或直接从 Finder 拖入文件提交。'
    };
  }

  // Snapshot the Mini Program form controls and try semantic field filling
  const snapRes = await runProcess(agentDesktop, ['snapshot', '--app', 'WeChat', '-i', '--compact'], { timeoutMs: 12000 }).catch(() => null);
  let nodes = [];
  try {
    const parsed = JSON.parse(snapRes?.stdout || '{}');
    const collect = (node) => {
      if (!node || typeof node !== 'object') return;
      nodes.push(node);
      if (Array.isArray(node.children)) node.children.forEach(collect);
    };
    collect(parsed?.data?.tree || parsed?.data);
  } catch {}

  const fieldTargets = [
    { label: '车牌号', value: violation.plateNumber, re: /车牌|号牌/ },
    { label: '违法地点', value: violation.location, re: /地点|位置|路段|地址/ },
    { label: '违法时间', value: violation.violationTime, re: /时间/ },
    { label: '违法经过', value: violation.description, re: /描述|经过|说明|备注/ },
    { label: '联系电话', value: reporter.phone, re: /手机|电话/ }
  ];

  const filledFields = [];
  for (const target of fieldTargets) {
    if (!target.value) continue;
    const matchNode = nodes.find((n) => {
      const role = String(n.role || '').toLowerCase();
      const text = `${n.name || ''} ${n.title || ''} ${n.description || ''} ${n.placeholder || ''}`;
      return (role.includes('text') || role.includes('field') || role.includes('input')) && target.re.test(text) && n.ref;
    });
    if (matchNode?.ref) {
      const setRes = await runProcess(agentDesktop, ['set-value', matchNode.ref, target.value], { timeoutMs: 6000 }).catch(() => null);
      if (setRes && setRes.code === 0) {
        filledFields.push(target.label);
      }
    }
  }

  return {
    ok: true,
    mode: 'wechat_miniprogram_assisted',
    stoppedBeforeSubmit: true,
    filledFields,
    message: filledFields.length > 0
      ? `已向「随手e拍」窗口半自动填入：${filledFields.join('、')}（已停在提交前）。请在小程序中从已打开的 Finder 文件夹选择 clip_original.mp4 与 3 张截图，核对无误后手动点击提交！`
      : '已定位到「随手e拍」窗口，但小程序底层 WebView 未向系统暴露可写输入框。举报文案已复制到剪贴板且 Finder 已打开证据文件夹，请直接粘贴文字并拖入原片与 3 张截图后提交。'
  };
}

function renderMobileTransferHtml({ jobId, violation, token, reporter }) {
  const esc = (s) => String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  const fileUrl = (name) => `/api/mobile-file/${encodeURIComponent(jobId)}/${encodeURIComponent(violation.violationId)}/${encodeURIComponent(name)}?token=${encodeURIComponent(token)}`;
  const fullText = formatShenzhenReportText(violation, reporter);

  const shotCards = (violation.screenshots || []).map((s, idx) => `
    <div class="shot-card">
      <div class="shot-head">
        <span>截图 ${idx + 1} · ${esc(s.role || '关键帧')}</span>
        <span class="muted">${esc(s.wallClock || `t=${s.timestampSec}s`)}</span>
      </div>
      <img src="${fileUrl(s.fileName)}" alt="截图 ${idx + 1}" />
      <a class="btn secondary" href="${fileUrl(s.fileName)}&download=1" download="${esc(s.fileName)}">保存原图 ${idx + 1} 到相册</a>
    </div>
  `).join('');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0" />
  <title>深圳随手拍举报材料 · ${esc(violation.plateNumber || violation.violationId)}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; background: #0f172a; color: #f8fafc; padding: 16px; }
    .wrap { max-width: 640px; margin: 0 auto; }
    .card { background: #1e293b; border: 1px solid #334155; border-radius: 14px; padding: 16px; margin-bottom: 14px; }
    h1 { font-size: 18px; margin: 0 0 6px; }
    .badge { display: inline-block; background: #2563eb; color: #fff; font-size: 12px; padding: 3px 8px; border-radius: 999px; margin-right: 6px; }
    .muted { color: #94a3b8; font-size: 12px; }
    .field { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 10px 0; border-bottom: 1px solid #334155; }
    .field:last-child { border-bottom: none; }
    .field-label { color: #94a3b8; font-size: 12px; }
    .field-val { font-size: 15px; font-weight: 600; word-break: break-all; margin-top: 2px; }
    .btn { display: inline-block; text-align: center; text-decoration: none; border: none; border-radius: 10px; padding: 10px 14px; font-size: 14px; font-weight: 600; cursor: pointer; background: #3b82f6; color: #fff; }
    .btn.secondary { background: #334155; color: #f8fafc; width: 100%; margin-top: 8px; }
    .btn.copy { padding: 6px 10px; font-size: 12px; flex-shrink: 0; }
    video { width: 100%; border-radius: 10px; background: #000; margin-bottom: 10px; }
    .shot-card { margin-top: 12px; padding-top: 12px; border-top: 1px solid #334155; }
    .shot-head { display: flex; justify-content: space-between; font-size: 13px; margin-bottom: 8px; }
    .shot-card img { width: 100%; border-radius: 8px; display: block; }
    .steps { font-size: 13px; line-height: 1.7; color: #cbd5e1; padding-left: 18px; margin: 8px 0 0; }
    .toast { position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%); background: #10b981; color: #fff; padding: 8px 16px; border-radius: 999px; font-size: 13px; display: none; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <div><span class="badge">深圳随手拍材料</span><span class="badge" style="background:#059669">原片无后期</span></div>
      <h1 style="margin-top:8px">${esc(violation.violationType)} · ${esc(violation.plateNumber || '请核对车牌')}</h1>
      <div class="muted">原片时长 ${esc(violation.clip?.duration)} 秒 · 3 张全分辨率原图</div>
    </div>

    <div class="card">
      <div class="field"><div><div class="field-label">车牌号码</div><div class="field-val">${esc(violation.plateNumber || '未识别')}</div></div><button class="btn copy" onclick="copyVal(${JSON.stringify(violation.plateNumber || '')})">复制</button></div>
      <div class="field"><div><div class="field-label">违法类型</div><div class="field-val">${esc(violation.violationType)}</div></div><button class="btn copy" onclick="copyVal(${JSON.stringify(violation.violationType || '')})">复制</button></div>
      <div class="field"><div><div class="field-label">违法时间</div><div class="field-val">${esc(violation.violationTime)}</div></div><button class="btn copy" onclick="copyVal(${JSON.stringify(violation.violationTime || '')})">复制</button></div>
      <div class="field"><div><div class="field-label">违法地点</div><div class="field-val">${esc(violation.location || '请补充路段')}</div></div><button class="btn copy" onclick="copyVal(${JSON.stringify(violation.location || '')})">复制</button></div>
      <div class="field"><div><div class="field-label">违法经过</div><div class="field-val" style="font-weight:400;font-size:14px">${esc(violation.description)}</div></div><button class="btn copy" onclick="copyVal(${JSON.stringify(violation.description || '')})">复制</button></div>
      <button class="btn" style="width:100%;margin-top:12px" onclick="copyVal(${JSON.stringify(fullText)})">一键复制全部举报文案</button>
    </div>

    <div class="card">
      <h1 style="font-size:16px">1. 原始违章视频（${esc(violation.clip?.duration)}秒原片）</h1>
      <video controls playsinline src="${fileUrl(violation.clip?.fileName || 'clip_original.mp4')}"></video>
      <a class="btn" style="width:100%" href="${fileUrl(violation.clip?.fileName || 'clip_original.mp4')}&download=1" download="${esc(violation.clip?.fileName || 'clip_original.mp4')}">下载原片 MP4（保持原始画质）</a>
    </div>

    <div class="card">
      <h1 style="font-size:16px">2. 三张高清证据原图（长按或点击保存）</h1>
      ${shotCards}
    </div>

    <div class="card">
      <h1 style="font-size:16px">3. 提交到深圳「随手e拍」步骤</h1>
      <ol class="steps">
        <li>将上方原片 MP4 和 3 张高清原图保存到手机相册。</li>
        <li>打开微信搜索并进入 <strong>「随手e拍」</strong> 小程序（或关注「深圳交警」公众号进入随手拍）。</li>
        <li>选择对应违法类型，上传原片视频和 3 张截图，粘贴上方车牌/时间/地点/经过。</li>
        <li>核对无误后点击提交即可。</li>
      </ol>
    </div>
  </div>
  <div id="toast" class="toast">已复制到剪贴板</div>
  <script>
    function copyVal(text) {
      if (navigator.clipboard) {
        navigator.clipboard.writeText(text).then(showToast).catch(() => fallbackCopy(text));
      } else { fallbackCopy(text); }
    }
    function fallbackCopy(text) {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast();
    }
    function showToast() {
      const el = document.getElementById('toast');
      el.style.display = 'block';
      clearTimeout(window._tt);
      window._tt = setTimeout(() => el.style.display = 'none', 1800);
    }
  </script>
</body>
</html>`;
}

module.exports = {
  getLocalLanIp,
  formatShenzhenReportText,
  writeViolationBundle,
  copyToClipboard,
  openInFinder,
  assistWebPortalFill,
  assistWeChatMiniProgramFill,
  renderMobileTransferHtml
};
