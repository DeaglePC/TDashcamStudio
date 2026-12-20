'use strict';

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

function buildAugmentedPath() {
  const home = os.homedir();
  const extra = process.platform === 'win32'
    ? [
        process.env.NVM_SYMLINK || '',
        process.env.CONDA_PREFIX || '',
        process.env.CONDA_PREFIX ? path.join(process.env.CONDA_PREFIX, 'Library', 'bin') : '',
        process.env.CONDA_PREFIX ? path.join(process.env.CONDA_PREFIX, 'Scripts') : '',
        process.env.APPDATA ? path.join(process.env.APPDATA, 'npm') : '',
        process.env.APPDATA ? path.join(process.env.APPDATA, 'nvm') : '',
        process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'nodejs') : '',
        process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Volta', 'bin') : '',
        process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'fnm_multishells') : '',
        path.join(home, '.local', 'bin'),
        path.join(home, '.volta', 'bin'),
        path.join(home, 'scoop', 'shims'),
        path.join(home, 'miniconda3'),
        path.join(home, 'anaconda3'),
        'C:\\Program Files\\nodejs',
        'C:\\Program Files (x86)\\nodejs',
        'C:\\ProgramData\\chocolatey\\bin'
      ]
    : [
        '/opt/homebrew/bin',
        '/usr/local/bin',
        path.join(home, '.local', 'bin'),
        path.join(home, '.npm-global', 'bin'),
        path.join(home, '.volta', 'bin')
      ];
  const current = (process.env.PATH || '')
    .split(path.delimiter)
    .map((s) => s.trim().replace(/^"+|"+$/g, ''))
    .filter(Boolean);
  return [...new Set([...current, ...extra.filter(Boolean)])].join(path.delimiter);
}

function resolveExecutable(name) {
  const dirs = buildAugmentedPath().split(path.delimiter).filter(Boolean);
  const hasWinExt = /\.(exe|cmd|bat|com)$/i.test(name);
  const candidates = process.platform === 'win32'
    ? (hasWinExt ? [name] : [`${name}.exe`, `${name}.cmd`, `${name}.bat`, `${name}.com`])
    : [name];

  for (const dir of dirs) {
    const cleanDir = dir.trim().replace(/^"+|"+$/g, '');
    if (!cleanDir) continue;
    for (const cand of candidates) {
      const full = path.join(cleanDir, cand);
      try {
        if (process.platform === 'win32') {
          if (fs.existsSync(full) && fs.statSync(full).isFile()) return full;
        } else {
          fs.accessSync(full, fs.constants.X_OK);
          return full;
        }
      } catch {}
    }
  }
  return null;
}

/**
 * On Windows, npm global CLIs (codex.cmd / claude.cmd / agy.cmd) are tiny batch shims around a JS entrypoint.
 * Unwrapping them to run directly with `process.execPath` (node.exe) avoids cmd.exe quoting/newline limits
 * and Node v24+/v25 DEP0190 warnings.
 */
function unwrapWindowsNodeCmdShim(cmdPath) {
  if (process.platform !== 'win32' || !/\.(cmd|bat)$/i.test(cmdPath)) return null;
  try {
    const content = fs.readFileSync(cmdPath, 'utf8');
    const match = content.match(/"(?:%dp0%|%~dp0)\\?([^"\r\n]+\.(?:js|mjs|cjs))"/i);
    if (!match) return null;
    const relTarget = match[1].replace(/^\\+/, '');
    const jsPath = path.resolve(path.dirname(cmdPath), relTarget);
    if (fs.existsSync(jsPath) && fs.statSync(jsPath).isFile()) {
      return jsPath;
    }
  } catch {}
  return null;
}

function quoteWinCmdArg(arg) {
  const s = String(arg).replace(/\r?\n/g, ' ');
  if (s === '') return '""';
  if (!/[\s"&|<>^()%!]/.test(s)) return s;
  return `"${s.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`;
}

function resolveFfmpegBin() {
  if (process.env.TESLACAM_FFMPEG_BIN && fs.existsSync(process.env.TESLACAM_FFMPEG_BIN)) {
    return process.env.TESLACAM_FFMPEG_BIN;
  }
  return resolveExecutable('ffmpeg');
}

function resolveFfprobeBin() {
  if (process.env.TESLACAM_FFPROBE_BIN && fs.existsSync(process.env.TESLACAM_FFPROBE_BIN)) {
    return process.env.TESLACAM_FFPROBE_BIN;
  }
  if (process.env.TESLACAM_FFMPEG_BIN) {
    const dir = path.dirname(process.env.TESLACAM_FFMPEG_BIN);
    const sib = path.join(dir, process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');
    if (fs.existsSync(sib)) return sib;
  }
  return resolveExecutable('ffprobe');
}

function runProcess(command, args, options = {}) {
  const { timeoutMs = 120000, cwd, stdinData, signal } = options;
  return new Promise((resolve, reject) => {
    const env = { ...process.env, PATH: buildAugmentedPath() };
    let spawnBin = command;
    let spawnArgs = args;
    let spawnOpts = {
      cwd,
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env
    };

    if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(command)) {
      const nodeEntry = unwrapWindowsNodeCmdShim(command);
      if (nodeEntry) {
        spawnBin = process.execPath;
        spawnArgs = [nodeEntry, ...args];
      } else {
        const comspec = process.env.ComSpec || 'cmd.exe';
        const cmdLine = [quoteWinCmdArg(command), ...args.map(quoteWinCmdArg)].join(' ');
        spawnBin = comspec;
        spawnArgs = ['/d', '/s', '/c', `"${cmdLine}"`];
        spawnOpts.windowsVerbatimArguments = true;
      }
    }

    const child = spawn(spawnBin, spawnArgs, spawnOpts);

    let stdout = '';
    let stderr = '';
    let settled = false;

    const finish = (err, result) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (signal && onAbort) signal.removeEventListener('abort', onAbort);
      if (err) reject(err);
      else resolve(result);
    };

    const onAbort = () => {
      try { child.kill('SIGTERM'); } catch {}
      setTimeout(() => { try { child.kill('SIGKILL'); } catch {} }, 2000);
      finish(new Error('操作已取消'));
    };

    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    const timer = timeoutMs > 0 ? setTimeout(() => {
      try { child.kill('SIGTERM'); } catch {}
      setTimeout(() => { try { child.kill('SIGKILL'); } catch {} }, 2000);
      finish(new Error(`${path.basename(command)} 执行超时 (${Math.round(timeoutMs / 1000)}s)`));
    }, timeoutMs) : null;

    child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });

    child.on('error', (err) => finish(err));
    child.on('close', (code) => {
      finish(null, { code, stdout, stderr });
    });

    if (stdinData !== undefined && stdinData !== null) {
      child.stdin.write(stdinData);
    }
    child.stdin.end();
  });
}

function parseFfmpegStderrInfo(stderrText, sizeBytes) {
  const durMatch = stderrText.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  const duration = durMatch
    ? (Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3]))
    : 0;
  const videoLineMatch = stderrText.match(/Stream\s+#\d+:\d+.*Video:\s*([a-zA-Z0-9_]+).*?,\s*(\d{2,5})x(\d{2,5})/);
  const fpsMatch = stderrText.match(/(\d+(?:\.\d+)?)\s*fps/);
  return {
    duration,
    startTime: 0,
    sizeBytes,
    codec: videoLineMatch ? videoLineMatch[1].toLowerCase() : 'unknown',
    width: videoLineMatch ? Number(videoLineMatch[2]) : 0,
    height: videoLineMatch ? Number(videoLineMatch[3]) : 0,
    frameRate: fpsMatch ? fpsMatch[1] : ''
  };
}

/**
 * Probe video/image metadata. Uses ffprobe if installed, otherwise falls back cleanly to `ffmpeg -i`
 * so packaged desktop builds with only bundled `ffmpeg` (e.g. Windows/macOS Tauri) work out of the box.
 */
async function probeMedia(filePath) {
  const statSize = fs.existsSync(filePath) ? fs.statSync(filePath).size : 0;
  const ffprobe = resolveFfprobeBin();

  if (ffprobe) {
    const res = await runProcess(ffprobe, [
      '-v', 'error',
      '-show_entries', 'format=duration,start_time,size,bit_rate',
      '-show_entries', 'stream=codec_type,codec_name,width,height,r_frame_rate',
      '-of', 'json',
      filePath
    ], { timeoutMs: 30000 });

    if (res.code === 0) {
      const info = JSON.parse(res.stdout || '{}');
      const videoStream = (info.streams || []).find((s) => s.codec_type === 'video') || info.streams?.[0] || {};
      return {
        duration: Number(info.format?.duration || 0),
        startTime: Number(info.format?.start_time || 0),
        sizeBytes: Number(info.format?.size || statSize),
        codec: videoStream.codec_name || 'unknown',
        width: Number(videoStream.width || 0),
        height: Number(videoStream.height || 0),
        frameRate: videoStream.r_frame_rate || ''
      };
    }
  }

  const ffmpeg = resolveFfmpegBin();
  if (!ffmpeg) {
    throw new Error('未找到 ffmpeg / ffprobe，无法探测视频信息');
  }
  const res = await runProcess(ffmpeg, ['-hide_banner', '-i', filePath], { timeoutMs: 20000 });
  return parseFfmpegStderrInfo(res.stderr || '', statSize);
}

/**
 * Losslessly concatenate TeslaCam segment mp4 files using stream copy (-c copy).
 * If only 1 file exists, returns that file path directly.
 */
async function concatSegmentsLossless(segmentFiles, outputPath, signal) {
  if (!segmentFiles || segmentFiles.length === 0) {
    throw new Error('没有可合并的视频片段');
  }
  if (segmentFiles.length === 1) {
    return segmentFiles[0];
  }

  const ffmpeg = resolveFfmpegBin();
  if (!ffmpeg) throw new Error('未找到本地 ffmpeg');

  await fsp.mkdir(path.dirname(outputPath), { recursive: true });
  const listPath = `${outputPath}.concat.txt`;
  const listContent = segmentFiles
    .map((p) => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`)
    .join('\n') + '\n';
  await fsp.writeFile(listPath, listContent, 'utf8');

  const res = await runProcess(ffmpeg, [
    '-y',
    '-hide_banner',
    '-loglevel', 'error',
    '-f', 'concat',
    '-safe', '0',
    '-i', listPath,
    '-c', 'copy',
    '-movflags', '+faststart',
    outputPath
  ], { timeoutMs: 120000, signal });

  if (res.code !== 0 || !fs.existsSync(outputPath)) {
    throw new Error(`无损合并片段失败: ${res.stderr.trim() || `exit ${res.code}`}`);
  }
  return outputPath;
}

/**
 * Cut a 10-15 second lossless original clip (-c copy, NO video filter, NO re-encode).
 */
async function cutLosslessClip(sourceVideoPath, startSec, endSec, outputPath, options = {}) {
  const { minDuration = 10, maxDuration = 15, signal } = options;
  const ffmpeg = resolveFfmpegBin();
  if (!ffmpeg) throw new Error('未找到本地 ffmpeg');

  await fsp.mkdir(path.dirname(outputPath), { recursive: true });

  const meta = await probeMedia(sourceVideoPath);
  const totalDuration = meta.duration || 0;
  if (totalDuration <= 0.5) {
    throw new Error('源视频时长无效，无法截取原片');
  }

  let requestedDur = Number(endSec) - Number(startSec);
  if (!Number.isFinite(requestedDur) || requestedDur <= 0) requestedDur = 12.5;

  let targetDur = Math.min(maxDuration, Math.max(minDuration, requestedDur));
  if (totalDuration < targetDur) {
    targetDur = totalDuration;
  }

  const requestedCenter = (Number(startSec) + Number(endSec)) / 2;
  let cutStart = Number.isFinite(requestedCenter)
    ? requestedCenter - targetDur / 2
    : Math.max(0, Number(startSec) || 0);

  cutStart = Math.max(0, Math.min(cutStart, Math.max(0, totalDuration - targetDur)));

  const doCut = async (ss, dur) => {
    const res = await runProcess(ffmpeg, [
      '-y',
      '-hide_banner',
      '-loglevel', 'error',
      '-ss', ss.toFixed(3),
      '-i', sourceVideoPath,
      '-t', dur.toFixed(3),
      '-c', 'copy',
      '-avoid_negative_ts', 'make_zero',
      '-movflags', '+faststart',
      outputPath
    ], { timeoutMs: 60000, signal });

    if (res.code !== 0 || !fs.existsSync(outputPath)) {
      throw new Error(`无损截取原片失败: ${res.stderr.trim() || `exit ${res.code}`}`);
    }
    return probeMedia(outputPath);
  };

  let outMeta = await doCut(cutStart, targetDur);

  if (totalDuration >= minDuration && outMeta.duration > maxDuration + 0.15) {
    const overshoot = outMeta.duration - (maxDuration - 0.4);
    const adjustedDur = Math.max(minDuration - 0.5, targetDur - overshoot);
    outMeta = await doCut(cutStart, adjustedDur);
  }

  if (totalDuration >= minDuration && outMeta.duration < minDuration - 0.15) {
    const deficit = (minDuration + 0.8) - outMeta.duration;
    const newStart = Math.max(0, cutStart - deficit / 2);
    const newDur = Math.min(maxDuration - 0.3, targetDur + deficit);
    outMeta = await doCut(newStart, newDur);
    cutStart = newStart;
  }

  return {
    outputPath,
    requestedStart: cutStart,
    requestedDuration: targetDur,
    actualDuration: Number(outMeta.duration.toFixed(2)),
    width: outMeta.width,
    height: outMeta.height,
    codec: outMeta.codec,
    sizeBytes: outMeta.sizeBytes
  };
}

/**
 * Extract an untouched full-resolution original frame from the raw video (NO filters/watermark).
 */
async function extractOriginalScreenshot(sourceVideoPath, timestampSec, outputPath, signal) {
  const ffmpeg = resolveFfmpegBin();
  if (!ffmpeg) throw new Error('未找到本地 ffmpeg');

  await fsp.mkdir(path.dirname(outputPath), { recursive: true });
  const safeTs = Math.max(0, Number(timestampSec) || 0);

  const res = await runProcess(ffmpeg, [
    '-y',
    '-hide_banner',
    '-loglevel', 'error',
    '-ss', safeTs.toFixed(3),
    '-i', sourceVideoPath,
    '-frames:v', '1',
    '-q:v', '2',
    outputPath
  ], { timeoutMs: 30000, signal });

  if (res.code !== 0 || !fs.existsSync(outputPath)) {
    throw new Error(`原始截图提取失败 (t=${safeTs.toFixed(2)}s): ${res.stderr.trim() || `exit ${res.code}`}`);
  }
  const stat = await fsp.stat(outputPath);
  const meta = await probeMedia(outputPath).catch(() => ({ width: 0, height: 0 }));
  return {
    outputPath,
    timestampSec: Number(safeTs.toFixed(2)),
    width: meta.width,
    height: meta.height,
    sizeBytes: stat.size
  };
}

/**
 * Extract analysis frames for AI vision scanning.
 */
async function extractAnalysisFrames(sourceVideoPath, rangeStartSec, rangeEndSec, outDir, options = {}) {
  const {
    intervalSec = 1.5,
    maxWidth = 960,
    jpegQuality = 4,
    prefix = 'frame',
    signal
  } = options;

  const ffmpeg = resolveFfmpegBin();
  if (!ffmpeg) throw new Error('未找到本地 ffmpeg');

  await fsp.mkdir(outDir, { recursive: true });
  const meta = await probeMedia(sourceVideoPath);
  const safeStart = Math.max(0, Math.min(Number(rangeStartSec) || 0, Math.max(0, meta.duration - 0.1)));
  const safeEnd = Math.max(safeStart + 0.2, Math.min(Number(rangeEndSec) || meta.duration, meta.duration));
  const span = safeEnd - safeStart;

  const timestamps = [];
  for (let t = safeStart; t <= safeEnd + 0.001; t += intervalSec) {
    timestamps.push(Number(Math.min(t, Math.max(0, meta.duration - 0.05)).toFixed(2)));
  }
  if (timestamps.length === 0 || safeEnd - timestamps[timestamps.length - 1] > intervalSec * 0.45) {
    timestamps.push(Number(Math.max(0, meta.duration - 0.05 < safeEnd ? meta.duration - 0.05 : safeEnd).toFixed(2)));
  }

  const frames = [];
  if (timestamps.length <= 24) {
    for (let i = 0; i < timestamps.length; i++) {
      const ts = timestamps[i];
      const fname = `${prefix}_${String(i).padStart(3, '0')}_t${ts.toFixed(2)}s.jpg`;
      const fpath = path.join(outDir, fname);
      const args = [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-ss', ts.toFixed(3),
        '-i', sourceVideoPath,
        '-frames:v', '1'
      ];
      if (maxWidth && maxWidth > 0) {
        args.push('-vf', `scale='min(${maxWidth},iw)':-2`);
      }
      args.push('-q:v', String(jpegQuality), fpath);
      const res = await runProcess(ffmpeg, args, { timeoutMs: 25000, signal });
      if (res.code === 0 && fs.existsSync(fpath)) {
        frames.push({ index: i, timestampSec: ts, filePath: fpath, fileName: fname });
      }
    }
  } else {
    const fps = (1 / intervalSec).toFixed(4);
    const vf = maxWidth && maxWidth > 0
      ? `fps=${fps},scale='min(${maxWidth},iw)':-2`
      : `fps=${fps}`;
    const pattern = path.join(outDir, `${prefix}_%04d.jpg`);
    const res = await runProcess(ffmpeg, [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-ss', safeStart.toFixed(3),
      '-t', span.toFixed(3),
      '-i', sourceVideoPath,
      '-vf', vf,
      '-q:v', String(jpegQuality),
      pattern
    ], { timeoutMs: 90000, signal });

    if (res.code !== 0) {
      throw new Error(`抽帧失败: ${res.stderr.trim() || `exit ${res.code}`}`);
    }

    const files = (await fsp.readdir(outDir))
      .filter((f) => f.startsWith(`${prefix}_`) && f.endsWith('.jpg'))
      .sort();

    for (let i = 0; i < files.length; i++) {
      const ts = Number(Math.min(safeEnd, safeStart + i * intervalSec).toFixed(2));
      const oldPath = path.join(outDir, files[i]);
      const newName = `${prefix}_${String(i).padStart(3, '0')}_t${ts.toFixed(2)}s.jpg`;
      const newPath = path.join(outDir, newName);
      await fsp.rename(oldPath, newPath);
      frames.push({ index: i, timestampSec: ts, filePath: newPath, fileName: newName });
    }
  }

  return frames;
}

module.exports = {
  buildAugmentedPath,
  resolveExecutable,
  resolveFfmpegBin,
  resolveFfprobeBin,
  runProcess,
  probeMedia,
  concatSegmentsLossless,
  cutLosslessClip,
  extractOriginalScreenshot,
  extractAnalysisFrames
};
