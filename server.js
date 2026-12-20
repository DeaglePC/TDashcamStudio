'use strict';

const http = require('http');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');

const {
  STATIC_DIR,
  REPORTS_DIR,
  WORK_TMP_DIR,
  SETTINGS_FILE,
  DEFAULT_PORT,
  DEFAULT_HOST,
  SHENZHEN_VIOLATION_TYPES,
  VALID_CAMERAS,
  VALID_PROVIDERS
} = require('./server/config');
const { cutLosslessClip, extractOriginalScreenshot } = require('./server/media');
const { detectEnvironment } = require('./server/cli-adapters');
const { runViolationAnalysisJob, createManualViolationEvidence, formatWallClock } = require('./server/analyzer');
const {
  getLocalLanIp,
  writeViolationBundle,
  openInFinder,
  copyToClipboard,
  assistWebPortalFill,
  assistWeChatMiniProgramFill,
  renderMobileTransferHtml
} = require('./server/sz-suishoupai');
const {
  MacDesktopDriver,
  runComputerUseSession
} = require('./server/computer-use');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.zip': 'application/zip',
  '.txt': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon'
};

// In-memory job store (backed by disk artifacts under reports/<jobId>)
const jobs = new Map();
const computerUseSessions = new Map();
const desktopDriver = new MacDesktopDriver();

function isLoopbackRequest(req) {
  const ip = req.socket?.remoteAddress || '';
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

function isSafeId(val) {
  return typeof val === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(val);
}

function isSafeFileName(name) {
  return typeof name === 'string' && name.length > 0 && name.length < 180 &&
    !name.includes('/') && !name.includes('\\') && !name.includes('..');
}

function isAllowedCorsOrigin(origin, req) {
  if (!origin) return false;
  if (origin === 'null' && req && isLoopbackRequest(req)) return true;
  return /^(tauri:\/\/localhost|https?:\/\/tauri\.localhost|https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/i.test(origin);
}

function applyCorsHeaders(req, res) {
  const origin = req.headers.origin;
  if (isAllowedCorsOrigin(origin, req)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range, Cache-Control');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    res.setHeader('Vary', 'Origin');
  } else if (req.headers['access-control-request-private-network'] === 'true' && isLoopbackRequest(req)) {
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
  }
}

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

async function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('无效的 JSON 请求体'));
      }
    });
    req.on('error', reject);
  });
}

async function streamBodyToFile(req, destPath, maxBytes = 600 * 1024 * 1024) {
  await fsp.mkdir(path.dirname(destPath), { recursive: true });
  return new Promise((resolve, reject) => {
    let bytes = 0;
    const ws = fs.createWriteStream(destPath);
    req.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > maxBytes) {
        ws.destroy();
        reject(new Error('单个视频片段超过大小限制'));
        req.destroy();
      }
    });
    req.pipe(ws);
    ws.on('finish', () => resolve(bytes));
    ws.on('error', reject);
    req.on('error', reject);
  });
}

async function loadSettings() {
  try {
    const raw = await fsp.readFile(SETTINGS_FILE, 'utf8');
    return JSON.parse(raw);
  } catch {
    return {
      defaultProvider: 'codex',
      defaultModel: '',
      reporterName: '',
      reporterPhone: '',
      portalUrl: 'https://szjj.sz.gov.cn',
      cdpPort: 9222
    };
  }
}

async function saveSettings(patch) {
  const current = await loadSettings();
  const next = {
    ...current,
    defaultProvider: VALID_PROVIDERS.has(patch.defaultProvider) ? patch.defaultProvider : current.defaultProvider,
    defaultModel: typeof patch.defaultModel === 'string' ? patch.defaultModel.trim() : current.defaultModel,
    reporterName: typeof patch.reporterName === 'string' ? patch.reporterName.trim() : current.reporterName,
    reporterPhone: typeof patch.reporterPhone === 'string' ? patch.reporterPhone.trim() : current.reporterPhone,
    portalUrl: typeof patch.portalUrl === 'string' ? patch.portalUrl.trim() : current.portalUrl,
    cdpPort: Number.isFinite(Number(patch.cdpPort)) && Number(patch.cdpPort) > 0 ? Number(patch.cdpPort) : current.cdpPort
  };
  await fsp.mkdir(path.dirname(SETTINGS_FILE), { recursive: true });
  await fsp.writeFile(SETTINGS_FILE, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

function serializeViolationForClient(job, v, port) {
  const lanIp = getLocalLanIp();
  const baseFilePrefix = `/api/jobs/${encodeURIComponent(job.jobId)}/violations/${encodeURIComponent(v.violationId)}/file`;
  return {
    violationId: v.violationId,
    index: v.index,
    camera: v.camera,
    cameraLabel: v.cameraLabel,
    confidence: v.confidence,
    violationType: v.violationType,
    plateNumber: v.plateNumber,
    plateColor: v.plateColor,
    vehicleDescription: v.vehicleDescription,
    violationTime: v.violationTime,
    location: v.location,
    lat: v.lat,
    lon: v.lon,
    description: v.description,
    reviewNotes: v.reviewNotes,
    clipStartSec: v.clipStartSec,
    clipEndSec: v.clipEndSec,
    sourceDuration: v.sourceDuration,
    bundleDir: v.bundleDir,
    clip: {
      fileName: v.clip.fileName,
      duration: v.clip.duration,
      width: v.clip.width,
      height: v.clip.height,
      codec: v.clip.codec,
      sizeBytes: v.clip.sizeBytes,
      losslessOriginal: true,
      url: `${baseFilePrefix}/${encodeURIComponent(v.clip.fileName)}`
    },
    screenshots: (v.screenshots || []).map((s) => ({
      index: s.index,
      fileName: s.fileName,
      timestampSec: s.timestampSec,
      offsetInClipSec: s.offsetInClipSec,
      wallClock: s.wallClock,
      role: s.role,
      note: s.note,
      width: s.width,
      height: s.height,
      sizeBytes: s.sizeBytes,
      url: `${baseFilePrefix}/${encodeURIComponent(s.fileName)}?v=${encodeURIComponent(v.updatedNonce || '1')}`
    })),
    zipName: v.bundleMeta?.zipName || null,
    zipUrl: v.bundleMeta?.zipName
      ? `${baseFilePrefix}/${encodeURIComponent(v.bundleMeta.zipName)}?download=1`
      : null,
    reportText: v.bundleMeta?.reportText || '',
    mobileUrl: `http://${lanIp}:${port}/mobile/${encodeURIComponent(job.jobId)}/${encodeURIComponent(v.violationId)}?token=${encodeURIComponent(job.mobileToken)}`
  };
}

function serializeJob(job, port) {
  return {
    jobId: job.jobId,
    status: job.status,
    provider: job.provider,
    model: job.model,
    cameras: job.cameras,
    rangeStartInMerged: job.rangeStartInMerged,
    rangeEndInMerged: job.rangeEndInMerged,
    progress: job.progress,
    logs: job.logs.slice(-50),
    error: job.error || null,
    reportDir: job.reportDir,
    resolvedAddress: job.resolvedAddress || '',
    createdAt: job.createdAt,
    violations: (job.violations || []).map((v) => serializeViolationForClient(job, v, port))
  };
}

function broadcastJobEvent(job, eventName, payload) {
  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const clientRes of job.sseClients) {
    try {
      clientRes.write(data);
    } catch {
      job.sseClients.delete(clientRes);
    }
  }
}

function serializeComputerUseSession(session) {
  const imgPrefix = `/api/computer-use/${encodeURIComponent(session.sessionId)}/image`;
  const lastStep = session.history[session.history.length - 1];
  const latestImg = session.latestImageName || lastStep?.imageName || null;
  return {
    sessionId: session.sessionId,
    jobId: session.jobId,
    violationId: session.violationId,
    provider: session.provider,
    model: session.model,
    status: session.status,
    targetWindow: session.targetWindow,
    maxSteps: session.maxSteps,
    completedItems: session.completedItems || [],
    message: session.message || '',
    error: session.error || null,
    latestImageUrl: latestImg ? `${imgPrefix}/${encodeURIComponent(latestImg)}?t=${Date.now()}` : null,
    history: session.history.map((h) => ({
      ...h,
      imageUrl: h.imageName ? `${imgPrefix}/${encodeURIComponent(h.imageName)}` : null
    }))
  };
}

function broadcastComputerUseEvent(session, eventName, payload) {
  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const clientRes of session.sseClients) {
    try {
      clientRes.write(data);
    } catch {
      session.sseClients.delete(clientRes);
    }
  }
}

function serveFileWithRange(req, res, filePath, forceDownloadName = null) {
  if (!fs.existsSync(filePath)) {
    res.writeHead(404);
    res.end('File Not Found');
    return;
  }

  const stat = fs.statSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const headers = {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-cache'
  };
  if (forceDownloadName) {
    headers['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(forceDownloadName)}`;
  }

  const range = req.headers.range;
  if (range) {
    const match = range.match(/bytes=(\d*)-(\d*)/);
    if (match) {
      const start = match[1] ? parseInt(match[1], 10) : 0;
      const end = match[2] ? parseInt(match[2], 10) : stat.size - 1;
      if (start >= stat.size || end >= stat.size || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        ...headers,
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Content-Length': end - start + 1
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }
  }

  res.writeHead(200, { ...headers, 'Content-Length': stat.size });
  fs.createReadStream(filePath).pipe(res);
}

function createServer(options = {}) {
  let boundPort = options.port ?? DEFAULT_PORT;

  const server = http.createServer(async (req, res) => {
    try {
      const actualPort = server.address()?.port || boundPort;
      const parsedUrl = new URL(req.url, `http://${req.headers.host || `127.0.0.1:${actualPort}`}`);
      const pathname = decodeURIComponent(parsedUrl.pathname);
      applyCorsHeaders(req, res);

      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      // --- 1. Public LAN-accessible token-protected mobile transfer routes ---
      const mobilePageMatch = pathname.match(/^\/mobile\/([^/]+)\/([^/]+)$/);
      if (mobilePageMatch && req.method === 'GET') {
        const [, jobId, vid] = mobilePageMatch;
        const token = parsedUrl.searchParams.get('token');
        const job = isSafeId(jobId) ? jobs.get(jobId) : null;
        if (!job || !token || token !== job.mobileToken) {
          res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('无效或过期的访问令牌，请在电脑端重新扫描二维码。');
          return;
        }
        const violation = (job.violations || []).find((v) => v.violationId === vid);
        if (!violation) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('未找到对应的违章记录。');
          return;
        }
        const settings = await loadSettings();
        const html = renderMobileTransferHtml({
          jobId,
          violation,
          token,
          reporter: { name: settings.reporterName, phone: settings.reporterPhone }
        });
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }

      const mobileFileMatch = pathname.match(/^\/api\/mobile-file\/([^/]+)\/([^/]+)\/([^/]+)$/);
      if (mobileFileMatch && req.method === 'GET') {
        const [, jobId, vid, fileName] = mobileFileMatch;
        const token = parsedUrl.searchParams.get('token');
        const job = isSafeId(jobId) ? jobs.get(jobId) : null;
        if (!job || !token || token !== job.mobileToken || !isSafeFileName(fileName)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        const violation = (job.violations || []).find((v) => v.violationId === vid);
        if (!violation) {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }
        const targetFile = path.join(violation.bundleDir, fileName);
        if (!path.resolve(targetFile).startsWith(path.resolve(violation.bundleDir) + path.sep)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        const download = parsedUrl.searchParams.get('download') === '1' ? fileName : null;
        serveFileWithRange(req, res, targetFile, download);
        return;
      }

      // --- 2. All local API routes require loopback access for security ---
      if (pathname.startsWith('/api/')) {
        if (!isLoopbackRequest(req)) {
          return sendJson(res, 403, { error: '本地 AI 与文件操作 API 仅允许本机 (localhost) 访问' });
        }

        // GET /api/health
        if (pathname === '/api/health' && req.method === 'GET') {
          const [env, settings, cuStatus] = await Promise.all([
            detectEnvironment(),
            loadSettings(),
            desktopDriver.checkStatus()
          ]);
          return sendJson(res, 200, {
            ok: true,
            mode: 'local-companion',
            lanIp: getLocalLanIp(),
            port: actualPort,
            reportsDir: REPORTS_DIR,
            violationTypes: SHENZHEN_VIOLATION_TYPES,
            settings,
            computerUse: cuStatus,
            ...env
          });
        }

        // GET /api/computer-use/status — driver permissions + candidate windows
        if (pathname === '/api/computer-use/status' && req.method === 'GET') {
          const [status, windows] = await Promise.all([
            desktopDriver.checkStatus(),
            desktopDriver.listWindows()
          ]);
          return sendJson(res, 200, { ok: true, status, windows });
        }

        // POST /api/jobs/:jobId/violations/:vid/computer-use/start
        const cuStartMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/violations\/([^/]+)\/computer-use\/start$/);
        if (cuStartMatch && req.method === 'POST') {
          const [, jobId, vid] = cuStartMatch;
          const job = isSafeId(jobId) ? jobs.get(jobId) : null;
          const v = job?.violations?.find((item) => item.violationId === vid);
          if (!v) return sendJson(res, 404, { error: '未找到违章记录' });

          const body = await readJsonBody(req);
          const settings = await loadSettings();
          const provider = VALID_PROVIDERS.has(body.provider)
            ? body.provider
            : (VALID_PROVIDERS.has(job.provider) ? job.provider : settings.defaultProvider || 'codex');
          const model = typeof body.model === 'string' ? body.model.trim() : (job.model || settings.defaultModel || '');
          const maxSteps = Math.max(4, Math.min(30, Number(body.maxSteps) || 18));
          const reporter = {
            name: typeof body.reporterName === 'string' ? body.reporterName.trim() : settings.reporterName,
            phone: typeof body.reporterPhone === 'string' ? body.reporterPhone.trim() : settings.reporterPhone
          };

          await writeViolationBundle(v, reporter);

          // Resolve target window
          const windows = await desktopDriver.listWindows();
          let targetWindow = null;
          if (body.windowId) {
            targetWindow = windows.find((w) => w.id === body.windowId) || null;
          }
          if (!targetWindow) {
            targetWindow = windows[0] || { id: '__fullscreen__', appName: '主屏幕全屏', title: '主屏幕', bounds: await desktopDriver.getPrimaryScreenBounds() };
          }

          const sessionId = `cu_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
          const workDir = path.join(WORK_TMP_DIR, 'computer-use', sessionId);
          await fsp.mkdir(workDir, { recursive: true });

          // Optional resume carries forward previous step summary so agent knows what's already filled
          const prevSession = isSafeId(body.resumeFromSessionId) ? computerUseSessions.get(body.resumeFromSessionId) : null;
          const initialHistory = prevSession?.history ? prevSession.history.slice(-6) : [];

          const session = {
            sessionId,
            jobId,
            violationId: vid,
            provider,
            model,
            violation: v,
            reporter,
            targetWindow,
            maxSteps,
            workDir,
            status: 'running',
            history: initialHistory,
            completedItems: prevSession?.completedItems ? [...prevSession.completedItems] : [],
            latestImageName: null,
            message: `正在启动 Computer Use（${provider.toUpperCase()} -> ${targetWindow.appName}）...`,
            error: null,
            abortController: new AbortController(),
            sseClients: new Set()
          };
          computerUseSessions.set(sessionId, session);

          const emitEvent = (eventName, payload) => {
            if (eventName === 'screenshot' && payload.imageName) {
              session.latestImageName = payload.imageName;
            }
            if (payload.message) session.message = payload.message;
            if (Array.isArray(payload.completedItems)) session.completedItems = payload.completedItems;
            broadcastComputerUseEvent(session, eventName, {
              ...payload,
              session: serializeComputerUseSession(session)
            });
          };

          // Run Computer Use loop asynchronously
          (async () => {
            try {
              const result = await runComputerUseSession(
                {
                  ...session,
                  driver: desktopDriver,
                  signal: session.abortController.signal
                },
                emitEvent
              );
              session.status = result.status || 'ready_for_submit';
              session.completedItems = result.completedItems || session.completedItems;
              session.message = result.message || 'Computer Use 执行结束';
              broadcastComputerUseEvent(session, 'done', serializeComputerUseSession(session));
            } catch (err) {
              session.status = session.abortController.signal.aborted ? 'cancelled' : 'failed';
              session.error = err?.message || String(err);
              session.message = session.error;
              broadcastComputerUseEvent(session, 'failed', serializeComputerUseSession(session));
            }
          })();

          return sendJson(res, 200, { ok: true, sessionId, session: serializeComputerUseSession(session) });
        }

        // GET /api/computer-use/:sessionId/events — SSE stream
        const cuSseMatch = pathname.match(/^\/api\/computer-use\/([^/]+)\/events$/);
        if (cuSseMatch && req.method === 'GET') {
          const session = isSafeId(cuSseMatch[1]) ? computerUseSessions.get(cuSseMatch[1]) : null;
          if (!session) return sendJson(res, 404, { error: 'Computer Use 会话不存在' });
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            'Connection': 'keep-alive'
          });
          res.write(`event: snapshot\ndata: ${JSON.stringify(serializeComputerUseSession(session))}\n\n`);
          session.sseClients.add(res);
          req.on('close', () => session.sseClients.delete(res));
          return;
        }

        // POST /api/computer-use/:sessionId/cancel
        const cuCancelMatch = pathname.match(/^\/api\/computer-use\/([^/]+)\/cancel$/);
        if (cuCancelMatch && req.method === 'POST') {
          const session = isSafeId(cuCancelMatch[1]) ? computerUseSessions.get(cuCancelMatch[1]) : null;
          if (!session) return sendJson(res, 404, { error: 'Computer Use 会话不存在' });
          session.abortController.abort();
          session.status = 'cancelled';
          session.message = '用户已手动停止 Computer Use';
          return sendJson(res, 200, { ok: true });
        }

        // GET /api/computer-use/:sessionId/image/:fileName
        const cuImgMatch = pathname.match(/^\/api\/computer-use\/([^/]+)\/image\/([^/]+)$/);
        if (cuImgMatch && req.method === 'GET') {
          const [, sessionId, fileName] = cuImgMatch;
          const session = isSafeId(sessionId) ? computerUseSessions.get(sessionId) : null;
          if (!session || !isSafeFileName(fileName)) {
            res.writeHead(404);
            res.end('Not Found');
            return;
          }
          const targetPath = path.join(session.workDir, fileName);
          if (!path.resolve(targetPath).startsWith(path.resolve(session.workDir) + path.sep)) {
            res.writeHead(403);
            res.end('Forbidden');
            return;
          }
          serveFileWithRange(req, res, targetPath);
          return;
        }

        // GET /api/computer-use/:sessionId
        const cuGetMatch = pathname.match(/^\/api\/computer-use\/([^/]+)$/);
        if (cuGetMatch && req.method === 'GET') {
          const session = isSafeId(cuGetMatch[1]) ? computerUseSessions.get(cuGetMatch[1]) : null;
          if (!session) return sendJson(res, 404, { error: 'Computer Use 会话不存在' });
          return sendJson(res, 200, serializeComputerUseSession(session));
        }

        // GET/POST /api/settings
        if (pathname === '/api/settings' && req.method === 'GET') {
          return sendJson(res, 200, { settings: await loadSettings() });
        }
        if (pathname === '/api/settings' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const updated = await saveSettings(body);
          return sendJson(res, 200, { ok: true, settings: updated });
        }

        // POST /api/jobs — create an analysis job before uploading selected segments
        if (pathname === '/api/jobs' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const provider = VALID_PROVIDERS.has(body.provider) ? body.provider : 'codex';
          const cameras = Array.isArray(body.cameras)
            ? body.cameras.filter((c) => VALID_CAMERAS.has(c))
            : ['front'];
          if (cameras.length === 0) cameras.push('front');

          const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
          const rand = crypto.randomBytes(3).toString('hex');
          const jobId = `job_${stamp}_${rand}`;
          const mobileToken = crypto.randomBytes(16).toString('hex');
          const workDir = path.join(WORK_TMP_DIR, jobId);
          const reportDir = path.join(REPORTS_DIR, jobId);

          await fsp.mkdir(workDir, { recursive: true });
          await fsp.mkdir(reportDir, { recursive: true });

          const job = {
            jobId,
            mobileToken,
            status: 'created',
            provider,
            model: typeof body.model === 'string' ? body.model.trim() : '',
            cameras,
            rangeStartInMerged: Number(body.rangeStartInMerged) || 0,
            rangeEndInMerged: Number(body.rangeEndInMerged) || 30,
            mergedBaseEpochMs: Number(body.mergedBaseEpochMs) || Date.now(),
            eventMeta: body.eventMeta || {},
            customPrompt: typeof body.customPrompt === 'string' ? body.customPrompt.trim() : '',
            cameraSegments: {},
            mergedVideos: {},
            videoMetas: {},
            violations: [],
            resolvedAddress: '',
            progress: { stage: 'created', percent: 0, message: '任务已创建，等待接收视频片段...' },
            logs: [],
            error: null,
            workDir,
            reportDir,
            createdAt: new Date().toISOString(),
            abortController: new AbortController(),
            sseClients: new Set()
          };
          jobs.set(jobId, job);

          return sendJson(res, 200, { ok: true, jobId });
        }

        // POST /api/jobs/:jobId/attach-local — zero-copy direct file paths from Tauri Desktop
        const attachLocalMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/attach-local$/);
        if (attachLocalMatch && req.method === 'POST') {
          const jobId = attachLocalMatch[1];
          const job = isSafeId(jobId) ? jobs.get(jobId) : null;
          if (!job) return sendJson(res, 404, { error: '任务不存在' });

          const body = await readJsonBody(req);
          const segments = Array.isArray(body.segments) ? body.segments : [];
          let attached = 0;
          for (const seg of segments) {
            if (!VALID_CAMERAS.has(seg.camera)) continue;
            const resolved = path.resolve(String(seg.filePath || ''));
            if (!resolved.toLowerCase().endsWith('.mp4') || !fs.existsSync(resolved)) continue;
            if (!job.cameraSegments[seg.camera]) job.cameraSegments[seg.camera] = [];
            job.cameraSegments[seg.camera].push({
              index: Number(seg.index) || 0,
              timestamp: String(seg.timestamp || `seg_${seg.index || 0}`),
              filePath: resolved,
              bytes: fs.statSync(resolved).size
            });
            attached += 1;
          }
          if (attached === 0) {
            return sendJson(res, 400, { error: '未找到有效的本地 MP4 视频路径' });
          }
          return sendJson(res, 200, { ok: true, attached });
        }

        // POST /api/jobs/:jobId/upload — stream one original .mp4 segment to disk
        const uploadMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/upload$/);
        if (uploadMatch && req.method === 'POST') {
          const jobId = uploadMatch[1];
          const job = isSafeId(jobId) ? jobs.get(jobId) : null;
          if (!job) return sendJson(res, 404, { error: '任务不存在' });

          const camera = parsedUrl.searchParams.get('camera') || 'front';
          if (!VALID_CAMERAS.has(camera)) return sendJson(res, 400, { error: '无效摄像头参数' });

          const index = Number(parsedUrl.searchParams.get('index') || 0);
          const timestamp = parsedUrl.searchParams.get('timestamp') || `seg_${index}`;
          const segDir = path.join(job.workDir, 'raw', camera);
          const filePath = path.join(segDir, `seg_${String(index).padStart(3, '0')}.mp4`);

          const bytes = await streamBodyToFile(req, filePath);
          if (!job.cameraSegments[camera]) job.cameraSegments[camera] = [];
          job.cameraSegments[camera].push({ index, timestamp, filePath, bytes });

          return sendJson(res, 200, { ok: true, camera, index, bytes });
        }

        // POST /api/jobs/:jobId/start — launch background two-stage AI analysis
        const startMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/start$/);
        if (startMatch && req.method === 'POST') {
          const jobId = startMatch[1];
          const job = isSafeId(jobId) ? jobs.get(jobId) : null;
          if (!job) return sendJson(res, 404, { error: '任务不存在' });
          if (job.status === 'running') {
            return sendJson(res, 200, { ok: true, status: 'running' });
          }

          job.status = 'running';
          job.error = null;
          const emitProgress = (prog) => {
            job.progress = prog;
            job.logs.push({ time: new Date().toLocaleTimeString('zh-CN', { hour12: false }), ...prog });
            broadcastJobEvent(job, 'progress', { status: job.status, progress: prog });
          };

          // Run asynchronously so HTTP returns immediately and UI streams live progress
          (async () => {
            try {
              const result = await runViolationAnalysisJob(job, emitProgress);
              job.mergedVideos = result.mergedVideos;
              job.videoMetas = result.videoMetas;
              job.resolvedAddress = result.resolvedAddress;
              job.violations = result.violations;

              const settings = await loadSettings();
              const reporter = { name: settings.reporterName, phone: settings.reporterPhone };
              for (const v of job.violations) {
                v.updatedNonce = String(Date.now());
                await writeViolationBundle(v, reporter);
              }

              job.status = 'completed';
              job.progress = {
                stage: 'done',
                percent: 100,
                message: job.violations.length > 0
                  ? `已完成！共识别并打包 ${job.violations.length} 条交通违法举报材料。`
                  : '分析完成：选定时间范围内未检测到明显交通违法行为。'
              };
              broadcastJobEvent(job, 'complete', serializeJob(job, actualPort));
            } catch (err) {
              job.status = job.abortController.signal.aborted ? 'cancelled' : 'failed';
              job.error = err?.message || String(err);
              job.progress = { stage: 'error', percent: job.progress?.percent || 0, message: job.error };
              broadcastJobEvent(job, 'failed', { status: job.status, error: job.error });
            }
          })();

          return sendJson(res, 200, { ok: true, jobId, status: 'running' });
        }

        // POST /api/jobs/:jobId/cancel
        const cancelMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/cancel$/);
        if (cancelMatch && req.method === 'POST') {
          const job = isSafeId(cancelMatch[1]) ? jobs.get(cancelMatch[1]) : null;
          if (!job) return sendJson(res, 404, { error: '任务不存在' });
          job.abortController.abort();
          job.status = 'cancelled';
          return sendJson(res, 200, { ok: true });
        }

        // GET /api/jobs/:jobId/events — SSE stream
        const sseMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/events$/);
        if (sseMatch && req.method === 'GET') {
          const job = isSafeId(sseMatch[1]) ? jobs.get(sseMatch[1]) : null;
          if (!job) return sendJson(res, 404, { error: '任务不存在' });

          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            'Connection': 'keep-alive'
          });
          res.write(`event: snapshot\ndata: ${JSON.stringify(serializeJob(job, actualPort))}\n\n`);
          job.sseClients.add(res);
          req.on('close', () => job.sseClients.delete(res));
          return;
        }

        // GET /api/jobs/:jobId
        const jobMatch = pathname.match(/^\/api\/jobs\/([^/]+)$/);
        if (jobMatch && req.method === 'GET') {
          const job = isSafeId(jobMatch[1]) ? jobs.get(jobMatch[1]) : null;
          if (!job) return sendJson(res, 404, { error: '任务不存在' });
          return sendJson(res, 200, serializeJob(job, actualPort));
        }

        // POST /api/jobs/:jobId/manual-violation — manually extract 10-15s original clip + 3 shots
        const manualMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/manual-violation$/);
        if (manualMatch && req.method === 'POST') {
          const job = isSafeId(manualMatch[1]) ? jobs.get(manualMatch[1]) : null;
          if (!job) return sendJson(res, 404, { error: '任务不存在' });
          const body = await readJsonBody(req);
          const cam = VALID_CAMERAS.has(body.camera) ? body.camera : (job.cameras[0] || 'front');
          const v = await createManualViolationEvidence(job, {
            camera: cam,
            centerSec: Number(body.centerSec),
            clipStartSec: body.clipStartSec !== undefined ? Number(body.clipStartSec) : undefined,
            clipEndSec: body.clipEndSec !== undefined ? Number(body.clipEndSec) : undefined,
            violationType: body.violationType,
            plateNumber: body.plateNumber,
            location: body.location,
            description: body.description
          });
          v.updatedNonce = String(Date.now());
          const settings = await loadSettings();
          await writeViolationBundle(v, { name: settings.reporterName, phone: settings.reporterPhone });
          job.violations.push(v);
          return sendJson(res, 200, { ok: true, violation: serializeViolationForClient(job, v, actualPort) });
        }

        // PATCH /api/jobs/:jobId/violations/:vid — update editable Shenzhen report form fields
        const patchViolationMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/violations\/([^/]+)$/);
        if (patchViolationMatch && req.method === 'PATCH') {
          const [, jobId, vid] = patchViolationMatch;
          const job = isSafeId(jobId) ? jobs.get(jobId) : null;
          const v = job?.violations?.find((item) => item.violationId === vid);
          if (!v) return sendJson(res, 404, { error: '未找到违章记录' });

          const body = await readJsonBody(req);
          if (typeof body.violationType === 'string') v.violationType = body.violationType.trim();
          if (typeof body.plateNumber === 'string') v.plateNumber = body.plateNumber.trim().toUpperCase();
          if (typeof body.plateColor === 'string') v.plateColor = body.plateColor.trim();
          if (typeof body.vehicleDescription === 'string') v.vehicleDescription = body.vehicleDescription.trim();
          if (typeof body.violationTime === 'string') v.violationTime = body.violationTime.trim();
          if (typeof body.location === 'string') v.location = body.location.trim();
          if (typeof body.description === 'string') v.description = body.description.trim();

          const settings = await loadSettings();
          const reporter = {
            name: typeof body.reporterName === 'string' ? body.reporterName.trim() : settings.reporterName,
            phone: typeof body.reporterPhone === 'string' ? body.reporterPhone.trim() : settings.reporterPhone
          };
          if (typeof body.reporterName === 'string' || typeof body.reporterPhone === 'string') {
            await saveSettings({ reporterName: reporter.name, reporterPhone: reporter.phone });
          }

          v.updatedNonce = String(Date.now());
          await writeViolationBundle(v, reporter);
          return sendJson(res, 200, { ok: true, violation: serializeViolationForClient(job, v, actualPort) });
        }

        // POST /api/jobs/:jobId/violations/:vid/recapture — re-extract one of the 3 screenshots from exact clip offset
        const recaptureMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/violations\/([^/]+)\/recapture$/);
        if (recaptureMatch && req.method === 'POST') {
          const [, jobId, vid] = recaptureMatch;
          const job = isSafeId(jobId) ? jobs.get(jobId) : null;
          const v = job?.violations?.find((item) => item.violationId === vid);
          if (!v) return sendJson(res, 404, { error: '未找到违章记录' });

          const body = await readJsonBody(req);
          const shotIndex = Number(body.shotIndex); // 1, 2, or 3
          const offsetInClipSec = Math.max(0, Number(body.offsetInClipSec) || 0);
          const targetShot = (v.screenshots || []).find((s) => s.index === shotIndex);
          if (!targetShot) return sendJson(res, 400, { error: 'shotIndex 必须为 1、2 或 3' });

          // Extract directly from clip_original.mp4 at exact playhead offset so user gets the EXACT frame they see!
          const extracted = await extractOriginalScreenshot(v.clip.filePath, offsetInClipSec, targetShot.filePath);
          const absoluteSec = Number((v.clipStartSec + offsetInClipSec).toFixed(2));
          targetShot.timestampSec = absoluteSec;
          targetShot.offsetInClipSec = Number(offsetInClipSec.toFixed(2));
          targetShot.wallClock = formatWallClock(v.mergedBaseEpochMs, absoluteSec);
          targetShot.width = extracted.width;
          targetShot.height = extracted.height;
          targetShot.sizeBytes = extracted.sizeBytes;

          v.updatedNonce = String(Date.now());
          const settings = await loadSettings();
          await writeViolationBundle(v, { name: settings.reporterName, phone: settings.reporterPhone });
          return sendJson(res, 200, { ok: true, violation: serializeViolationForClient(job, v, actualPort) });
        }

        // POST /api/jobs/:jobId/violations/:vid/recut — adjust 10-15s lossless clip start/duration
        const recutMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/violations\/([^/]+)\/recut$/);
        if (recutMatch && req.method === 'POST') {
          const [, jobId, vid] = recutMatch;
          const job = isSafeId(jobId) ? jobs.get(jobId) : null;
          const v = job?.violations?.find((item) => item.violationId === vid);
          if (!v) return sendJson(res, 404, { error: '未找到违章记录' });

          const body = await readJsonBody(req);
          const newStart = Math.max(0, Number(body.clipStartSec ?? v.clipStartSec));
          const newDuration = Math.min(15, Math.max(10, Number(body.durationSec ?? 12.5)));
          const clipResult = await cutLosslessClip(v.sourceVideoPath, newStart, newStart + newDuration, v.clip.filePath, {
            minDuration: 10,
            maxDuration: 15
          });

          v.clipStartSec = Number(clipResult.requestedStart.toFixed(2));
          v.clipEndSec = Number((clipResult.requestedStart + clipResult.actualDuration).toFixed(2));
          v.clip.duration = clipResult.actualDuration;
          v.clip.sizeBytes = clipResult.sizeBytes;
          v.updatedNonce = String(Date.now());

          const settings = await loadSettings();
          await writeViolationBundle(v, { name: settings.reporterName, phone: settings.reporterPhone });
          return sendJson(res, 200, { ok: true, violation: serializeViolationForClient(job, v, actualPort) });
        }

        // POST /api/jobs/:jobId/violations/:vid/open-folder
        const openFolderMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/violations\/([^/]+)\/open-folder$/);
        if (openFolderMatch && req.method === 'POST') {
          const [, jobId, vid] = openFolderMatch;
          const job = isSafeId(jobId) ? jobs.get(jobId) : null;
          const v = job?.violations?.find((item) => item.violationId === vid);
          if (!v) return sendJson(res, 404, { error: '未找到违章记录' });

          const opened = await openInFinder(v.bundleDir);
          return sendJson(res, 200, { ok: opened, bundleDir: v.bundleDir });
        }

        // POST /api/jobs/:jobId/violations/:vid/upload-assist
        const assistMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/violations\/([^/]+)\/upload-assist$/);
        if (assistMatch && req.method === 'POST') {
          const [, jobId, vid] = assistMatch;
          const job = isSafeId(jobId) ? jobs.get(jobId) : null;
          const v = job?.violations?.find((item) => item.violationId === vid);
          if (!v) return sendJson(res, 404, { error: '未找到违章记录' });

          const body = await readJsonBody(req);
          const settings = await loadSettings();
          const reporter = {
            name: typeof body.reporterName === 'string' ? body.reporterName.trim() : settings.reporterName,
            phone: typeof body.reporterPhone === 'string' ? body.reporterPhone.trim() : settings.reporterPhone
          };

          await writeViolationBundle(v, reporter);

          if (body.mode === 'wechat') {
            const result = await assistWeChatMiniProgramFill({ violation: v, reporter });
            return sendJson(res, 200, result);
          }

          if (body.mode === 'web') {
            const portalUrl = body.portalUrl || settings.portalUrl;
            const cdpPort = Number(body.cdpPort || settings.cdpPort || 9222);
            if (body.portalUrl) await saveSettings({ portalUrl, cdpPort });
            const result = await assistWebPortalFill({ violation: v, reporter, portalUrl, cdpPort });
            return sendJson(res, 200, result);
          }

          // Default: copy text + open Finder
          await copyToClipboard(v.bundleMeta?.reportText || '');
          await openInFinder(v.bundleDir);
          return sendJson(res, 200, {
            ok: true,
            mode: 'bundle_ready',
            stoppedBeforeSubmit: true,
            message: '已在 Finder 打开证据材料目录，并复制举报信息到剪贴板。'
          });
        }

        // GET /api/jobs/:jobId/violations/:vid/file/:fileName
        const fileMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/violations\/([^/]+)\/file\/([^/]+)$/);
        if (fileMatch && req.method === 'GET') {
          const [, jobId, vid, fileName] = fileMatch;
          const job = isSafeId(jobId) ? jobs.get(jobId) : null;
          const v = job?.violations?.find((item) => item.violationId === vid);
          if (!v || !isSafeFileName(fileName)) {
            res.writeHead(404);
            res.end('Not Found');
            return;
          }
          const targetFile = path.join(v.bundleDir, fileName);
          if (!path.resolve(targetFile).startsWith(path.resolve(v.bundleDir) + path.sep)) {
            res.writeHead(403);
            res.end('Forbidden');
            return;
          }
          const download = parsedUrl.searchParams.get('download') === '1' ? fileName : null;
          serveFileWithRange(req, res, targetFile, download);
          return;
        }

        return sendJson(res, 404, { error: `未知接口: ${req.method} ${pathname}` });
      }

      // --- 3. Static asset serving for TDashcam Studio frontend (src/) ---
      let relPath = pathname === '/' ? '/index.html' : pathname;
      const fullPath = path.resolve(STATIC_DIR, '.' + relPath);
      if (!fullPath.startsWith(STATIC_DIR + path.sep) && fullPath !== STATIC_DIR) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        serveFileWithRange(req, res, fullPath);
      } else {
        res.writeHead(404);
        res.end('Not Found');
      }
    } catch (err) {
      console.error('[TeslaCamServer Error]', err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: err?.message || '服务器内部错误' });
      }
    }
  });

  return server;
}

if (require.main === module) {
  const requestedPort = process.env.PORT !== undefined ? Number(process.env.PORT) : DEFAULT_PORT;
  const server = createServer({ port: requestedPort });
  let retriedLoopback = false;

  server.on('error', (err) => {
    const canFallback = !retriedLoopback && DEFAULT_HOST !== '127.0.0.1' &&
      (err?.code === 'EACCES' || err?.code === 'EADDRNOTAVAIL' || err?.code === 'EADDRINUSE' || err?.code === 'EAFNOSUPPORT');
    if (canFallback) {
      retriedLoopback = true;
      console.warn(`[TeslaCamServer] 绑定 ${DEFAULT_HOST}:${requestedPort} 失败 (${err.code})，自动回退至 127.0.0.1:${requestedPort}`);
      server.listen(requestedPort, '127.0.0.1');
      return;
    }
    console.error(`[TeslaCamServer] 启动监听失败 (${DEFAULT_HOST}:${requestedPort}):`, err?.message || err);
    process.exit(1);
  });

  server.on('listening', () => {
    const activePort = server.address()?.port || requestedPort;
    const activeHost = server.address()?.address || DEFAULT_HOST;
    const lanIp = getLocalLanIp();
    console.log(`TESLACAM_AI_SERVER_READY host=${activeHost} port=${activePort}`);
    console.log('');
    console.log('======================================================');
    console.log('  TDashcam Studio 本地服务已启动（含 AI 违章分析与随手拍）');
    console.log(`  本机访问:   http://localhost:${activePort}`);
    console.log(`  手机同网段: http://${lanIp}:${activePort} (用于扫码下载证据)`);
    console.log(`  材料输出目录: ${REPORTS_DIR}`);
    console.log('======================================================');
    console.log('');
  });

  server.listen(requestedPort, DEFAULT_HOST);

  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

module.exports = { createServer, jobs, computerUseSessions };
