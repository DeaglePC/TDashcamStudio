'use strict';

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');
const { runProcess, resolveExecutable, resolveFfmpegBin, resolveFfprobeBin } = require('./media');

function resolveBinary(name) {
  return resolveExecutable(name);
}

async function getBinaryVersion(binPath, args = ['--version']) {
  if (!binPath) return null;
  try {
    const res = await runProcess(binPath, args, { timeoutMs: 8000 });
    const out = (res.stdout || res.stderr || '').trim().split('\n')[0] || '';
    return out.slice(0, 80);
  } catch {
    return null;
  }
}

function detectWeChatInstalled() {
  if (process.platform === 'darwin') {
    const home = os.homedir();
    return [
      '/Applications/WeChat.app',
      '/Applications/微信.app',
      path.join(home, 'Applications', 'WeChat.app'),
      path.join(home, 'Applications', '微信.app')
    ].some((p) => fs.existsSync(p));
  }
  if (process.platform === 'win32') {
    const pf = process.env['ProgramFiles'] || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    return [
      path.join(pf, 'Tencent', 'WeChat', 'WeChat.exe'),
      path.join(pf86, 'Tencent', 'WeChat', 'WeChat.exe'),
      path.join(pf, 'Tencent', 'Weixin', 'Weixin.exe')
    ].some((p) => fs.existsSync(p));
  }
  return false;
}

function detectChromeInstalled() {
  if (process.platform === 'darwin') {
    return fs.existsSync('/Applications/Google Chrome.app') || fs.existsSync('/Applications/Microsoft Edge.app');
  }
  if (process.platform === 'win32') {
    const pf = process.env['ProgramFiles'] || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    return fs.existsSync(path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe')) ||
      fs.existsSync(path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe')) ||
      fs.existsSync(path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
  }
  return Boolean(resolveBinary('google-chrome') || resolveBinary('chromium'));
}

async function detectEnvironment() {
  const [codexBin, agyBin, claudeBin, ffmpegBin, ffprobeBin, agentDesktopBin, zipBin] = [
    resolveBinary('codex'),
    resolveBinary('agy'),
    resolveBinary('claude'),
    resolveFfmpegBin(),
    resolveFfprobeBin(),
    resolveBinary('agent-desktop'),
    resolveBinary('zip')
  ];

  const [codexVer, agyVer, claudeVer, ffmpegVer] = await Promise.all([
    getBinaryVersion(codexBin),
    getBinaryVersion(agyBin),
    getBinaryVersion(claudeBin),
    getBinaryVersion(ffmpegBin, ['-version'])
  ]);

  return {
    providers: {
      codex: { available: Boolean(codexBin), path: codexBin, version: codexVer, label: 'Codex CLI' },
      agy: { available: Boolean(agyBin), path: agyBin, version: agyVer, label: 'AGY CLI' },
      claude: { available: Boolean(claudeBin), path: claudeBin, version: claudeVer, label: 'Claude Code CLI' }
    },
    tools: {
      ffmpeg: { available: Boolean(ffmpegBin), path: ffmpegBin, version: ffmpegVer },
      ffprobe: { available: Boolean(ffprobeBin), path: ffprobeBin },
      zip: { available: Boolean(zipBin) || process.platform === 'win32', path: zipBin },
      agentDesktop: { available: Boolean(agentDesktopBin), path: agentDesktopBin },
      wechatInstalled: detectWeChatInstalled(),
      chromeInstalled: detectChromeInstalled()
    },
    platform: process.platform
  };
}

function extractJsonObject(rawText) {
  if (!rawText) throw new Error('模型未返回任何内容');
  const trimmed = String(rawText).trim();
  try {
    return JSON.parse(trimmed);
  } catch {}

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    try {
      return JSON.parse(fenceMatch[1].trim());
    } catch {}
  }

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    try {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    } catch {}
  }

  throw new Error(`无法解析模型返回的 JSON: ${trimmed.slice(0, 240)}`);
}

function formatFriendlyCliError(provider, rawMessage) {
  const msg = String(rawMessage || '').trim();
  if (/oauth|authenticate|login|unauthorized|401|expired/i.test(msg)) {
    const cmdMap = {
      claude: 'claude auth login',
      codex: 'codex login',
      agy: 'agy login'
    };
    return `${provider.toUpperCase()} CLI 登录状态失效或未认证，请先在终端运行 \`${cmdMap[provider] || provider}\` 后重试。原始信息: ${msg.slice(0, 200)}`;
  }
  if (/quota|rate limit|429|capacity/i.test(msg)) {
    return `${provider.toUpperCase()} CLI 当前配额不足或触发限流，请稍后重试或切换其他本地 CLI。原始信息: ${msg.slice(0, 200)}`;
  }
  return `${provider.toUpperCase()} CLI 调用失败: ${msg.slice(0, 320)}`;
}

async function invokeCodex({ prompt, imagePaths, schema, workDir, model, timeoutMs = 240000, signal }) {
  const bin = resolveBinary('codex');
  if (!bin) throw new Error('未检测到本地 codex CLI，请确认已安装并在 PATH 中');

  const schemaPath = path.join(workDir, `codex_schema_${Date.now()}.json`);
  const outPath = path.join(workDir, `codex_out_${Date.now()}.json`);
  await fsp.writeFile(schemaPath, JSON.stringify(schema, null, 2), 'utf8');

  const args = [
    'exec',
    '--skip-git-repo-check',
    '--ephemeral',
    '-s', 'read-only',
    '-C', workDir
  ];
  if (model && model.trim()) {
    args.push('-m', model.trim());
  }
  for (const img of imagePaths) {
    args.push('-i', img);
  }
  args.push('--output-schema', schemaPath, '-o', outPath, '-');

  const res = await runProcess(bin, args, {
    cwd: workDir,
    stdinData: prompt,
    timeoutMs,
    signal
  });

  if (res.code !== 0) {
    throw new Error(formatFriendlyCliError('codex', res.stderr || res.stdout || `exit code ${res.code}`));
  }

  const rawOut = fs.existsSync(outPath) ? await fsp.readFile(outPath, 'utf8') : res.stdout;
  return extractJsonObject(rawOut);
}

async function invokeAgy({ prompt, imagePaths, schema, workDir, model, timeoutMs = 240000, signal }) {
  const bin = resolveBinary('agy');
  if (!bin) throw new Error('未检测到本地 agy CLI，请确认已安装并在 PATH 中');

  const schemaPath = path.join(workDir, `agy_schema_${Date.now()}.json`);
  await fsp.writeFile(schemaPath, JSON.stringify(schema, null, 2), 'utf8');

  const fileListBlock = imagePaths.map((p, idx) => `${idx + 1}. ${p}`).join('\n');
  const fullPrompt = `${prompt}\n\n请务必使用文件读取工具依次查看以下所有本地图片文件（它们是按时间顺序提取的画面）：\n${fileListBlock}\n\n查看全部图片后，严格按照要求的 JSON Schema 输出最终 JSON 结果，不要输出多余说明。`;

  const args = [
    '--disable-slash-commands',
    '--dangerously-skip-permissions',
    '--add-dir', workDir,
    '--output-format', 'json',
    '--json-schema', schemaPath
  ];
  if (model && model.trim()) {
    args.push('--model', model.trim());
  }
  args.push('-p', fullPrompt);

  const res = await runProcess(bin, args, {
    cwd: workDir,
    timeoutMs,
    signal
  });

  if (res.code !== 0) {
    const detail = res.stderr || res.stdout || `exit code ${res.code}`;
    throw new Error(formatFriendlyCliError('agy', detail));
  }

  const envelope = extractJsonObject(res.stdout);
  if (envelope && envelope.status && envelope.status !== 'SUCCESS' && !envelope.structured_output) {
    throw new Error(formatFriendlyCliError('agy', envelope.error || envelope.response || envelope.status));
  }
  if (envelope && envelope.structured_output && typeof envelope.structured_output === 'object') {
    return envelope.structured_output;
  }
  return extractJsonObject(envelope.response || res.stdout);
}

async function invokeClaude({ prompt, imagePaths, schema, workDir, model, timeoutMs = 240000, signal }) {
  const bin = resolveBinary('claude');
  if (!bin) throw new Error('未检测到本地 claude CLI，请确认已安装 Claude Code');

  const fileListBlock = imagePaths.map((p, idx) => `${idx + 1}. ${p}`).join('\n');
  const fullPrompt = `${prompt}\n\n请使用 Read 工具查看以下所有按时间顺序排列的本地图片文件：\n${fileListBlock}\n\n检查全部图片后，严格按照 JSON Schema 输出分析结果。`;

  const args = [
    '-p',
    '--no-session-persistence',
    '--tools', 'Read',
    '--allowedTools', 'Read',
    '--add-dir', workDir,
    '--output-format', 'json',
    '--json-schema', JSON.stringify(schema)
  ];
  if (model && model.trim()) {
    args.push('--model', model.trim());
  }
  args.push(fullPrompt);

  const res = await runProcess(bin, args, {
    cwd: workDir,
    timeoutMs,
    signal
  });

  let envelope = null;
  try {
    envelope = extractJsonObject(res.stdout);
  } catch {}

  if (envelope && envelope.is_error) {
    throw new Error(formatFriendlyCliError('claude', envelope.result || res.stderr || `exit code ${res.code}`));
  }

  if (res.code !== 0) {
    throw new Error(formatFriendlyCliError('claude', envelope?.result || res.stderr || res.stdout || `exit code ${res.code}`));
  }

  if (envelope && envelope.structured_output && typeof envelope.structured_output === 'object') {
    return envelope.structured_output;
  }
  if (envelope && typeof envelope.result === 'string') {
    return extractJsonObject(envelope.result);
  }
  return extractJsonObject(res.stdout);
}

async function invokeVisionCli(provider, params) {
  switch (provider) {
    case 'codex':
      return invokeCodex(params);
    case 'agy':
      return invokeAgy(params);
    case 'claude':
      return invokeClaude(params);
    default:
      throw new Error(`不支持的本地 AI CLI 类型: ${provider}`);
  }
}

module.exports = {
  resolveBinary,
  detectWeChatInstalled,
  detectEnvironment,
  invokeVisionCli,
  extractJsonObject
};
