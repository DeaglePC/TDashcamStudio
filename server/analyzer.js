'use strict';

const fsp = require('fs/promises');
const path = require('path');
const { SHENZHEN_VIOLATION_TYPES, CAMERA_LABELS } = require('./config');
const {
  probeMedia,
  concatSegmentsLossless,
  extractAnalysisFrames,
  cutLosslessClip,
  extractOriginalScreenshot
} = require('./media');
const { invokeVisionCli } = require('./cli-adapters');

// Strict JSON Schemas compatible with Codex (--output-schema), AGY (--json-schema), and Claude (--json-schema)
const COARSE_SCAN_SCHEMA = {
  type: 'object',
  properties: {
    candidates: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          start_sec: { type: 'number' },
          end_sec: { type: 'number' },
          violation_type: { type: 'string' },
          vehicle_hint: { type: 'string' },
          plate_hint: { type: 'string' },
          reason: { type: 'string' },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'] }
        },
        required: ['start_sec', 'end_sec', 'violation_type', 'vehicle_hint', 'plate_hint', 'reason', 'confidence'],
        additionalProperties: false
      }
    },
    batch_summary: { type: 'string' }
  },
  required: ['candidates', 'batch_summary'],
  additionalProperties: false
};

const FINE_INSPECT_SCHEMA = {
  type: 'object',
  properties: {
    confirmed: { type: 'boolean' },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    violation_type: { type: 'string' },
    plate_number: { type: 'string' },
    plate_color: { type: 'string', enum: ['蓝牌', '绿牌', '黄牌', '黑牌', '白牌', '未知'] },
    vehicle_description: { type: 'string' },
    clip_start_sec: { type: 'number' },
    clip_end_sec: { type: 'number' },
    screenshots: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          timestamp_sec: { type: 'number' },
          role: { type: 'string' },
          note: { type: 'string' }
        },
        required: ['timestamp_sec', 'role', 'note'],
        additionalProperties: false
      }
    },
    description: { type: 'string' },
    review_notes: { type: 'string' }
  },
  required: [
    'confirmed',
    'confidence',
    'violation_type',
    'plate_number',
    'plate_color',
    'vehicle_description',
    'clip_start_sec',
    'clip_end_sec',
    'screenshots',
    'description',
    'review_notes'
  ],
  additionalProperties: false
};

function formatWallClock(baseEpochMs, offsetSec) {
  if (!Number.isFinite(baseEpochMs)) return '';
  const d = new Date(baseEpochMs + offsetSec * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function chooseCoarseInterval(spanSec) {
  if (spanSec <= 30) return 1.0;
  if (spanSec <= 90) return 1.5;
  if (spanSec <= 180) return 2.0;
  return 3.0;
}

function buildFrameBatches(frames, batchSize = 14, overlap = 2) {
  if (frames.length <= batchSize) return [frames];
  const batches = [];
  let start = 0;
  while (start < frames.length) {
    const end = Math.min(frames.length, start + batchSize);
    batches.push(frames.slice(start, end));
    if (end >= frames.length) break;
    start = end - overlap;
  }
  return batches;
}

function mergeCandidates(candidates) {
  if (!candidates.length) return [];
  const sorted = [...candidates].sort((a, b) => a.start_sec - b.start_sec);
  const merged = [];
  for (const cand of sorted) {
    const prev = merged[merged.length - 1];
    if (prev && cand.start_sec <= prev.end_sec + 4.0) {
      prev.end_sec = Math.max(prev.end_sec, cand.end_sec);
      if (cand.confidence === 'high') prev.confidence = 'high';
      if (!prev.plate_hint && cand.plate_hint) prev.plate_hint = cand.plate_hint;
      if (cand.reason && !prev.reason.includes(cand.reason)) {
        prev.reason = `${prev.reason}；${cand.reason}`;
      }
    } else {
      merged.push({ ...cand });
    }
  }
  return merged;
}

function normalizeScreenshotTimestamps(aiShots, clipStart, clipEnd) {
  const span = Math.max(1, clipEnd - clipStart);
  const clamp = (t) => Number(Math.max(clipStart + 0.15, Math.min(clipEnd - 0.15, t)).toFixed(2));
  const defaults = [
    { timestamp_sec: clamp(clipStart + span * 0.2), role: '违法前/标线参照', note: '展示周边车道线与违法前状态' },
    { timestamp_sec: clamp(clipStart + span * 0.5), role: '违法瞬间', note: '展示清晰违法行为瞬间' },
    { timestamp_sec: clamp(clipStart + span * 0.8), role: '清晰车牌/位移', note: '展示清晰车牌及车辆位移' }
  ];

  const valid = [];
  if (Array.isArray(aiShots)) {
    for (const s of aiShots) {
      const ts = Number(s?.timestamp_sec);
      if (Number.isFinite(ts)) {
        const clamped = clamp(ts);
        if (!valid.some((v) => Math.abs(v.timestamp_sec - clamped) < 0.35)) {
          valid.push({
            timestamp_sec: clamped,
            role: String(s.role || '').trim() || '关键取证帧',
            note: String(s.note || '').trim()
          });
        }
      }
      if (valid.length === 3) break;
    }
  }

  for (const fallback of defaults) {
    if (valid.length >= 3) break;
    if (!valid.some((v) => Math.abs(v.timestamp_sec - fallback.timestamp_sec) < 0.35)) {
      valid.push(fallback);
    }
  }

  // Last-resort guarantee of exactly 3 timestamps
  let cursor = clipStart + 0.3;
  while (valid.length < 3) {
    valid.push({
      timestamp_sec: clamp(cursor),
      role: `关键截图 ${valid.length + 1}`,
      note: '自动补齐的关键取证帧'
    });
    cursor += span / 4;
  }

  return valid.slice(0, 3).sort((a, b) => a.timestamp_sec - b.timestamp_sec);
}

async function reverseGeocodeAddress(lat, lon, fallbackCity, fallbackStreet) {
  if (fallbackCity && fallbackStreet) {
    return `${fallbackCity} ${fallbackStreet}`;
  }
  const numLat = Number(lat);
  const numLon = Number(lon);
  if (!Number.isFinite(numLat) || !Number.isFinite(numLon) || (numLat === 0 && numLon === 0)) {
    return fallbackCity ? `广东省深圳市 ${fallbackCity}` : '';
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(numLat)}&lon=${encodeURIComponent(numLon)}&accept-language=zh-CN`;
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'TeslaCamPlayer-ShenzhenReport/1.1' },
      signal: controller.signal
    });
    clearTimeout(timer);
    if (resp.ok) {
      const data = await resp.json();
      const addr = data.address || {};
      const parts = [
        addr.city || addr.county || fallbackCity || '',
        addr.suburb || addr.district || addr.city_district || '',
        addr.road || addr.highway || '',
        addr.house_number || addr.neighbourhood || ''
      ].filter(Boolean);
      if (parts.length > 0) {
        return parts.join('');
      }
      if (data.display_name) return data.display_name;
    }
  } catch {
    // Offline or timeout: degrade gracefully
  }

  return fallbackCity
    ? `${fallbackCity} (${numLat.toFixed(5)}, ${numLon.toFixed(5)})`
    : `${numLat.toFixed(5)}, ${numLon.toFixed(5)}`;
}

function buildCoarseScanPrompt({ camera, frames, baseEpochMs, customPrompt }) {
  const cameraLabel = CAMERA_LABELS[camera] || camera;
  const frameIndexLines = frames.map((f, i) => {
    const clock = formatWallClock(baseEpochMs, f.timestampSec);
    return `图片#${i + 1}: ${f.fileName} | 视频秒数 t=${f.timestampSec.toFixed(2)}s${clock ? ` | 实际时间 ${clock}` : ''}`;
  }).join('\n');

  return `你是一名熟悉中国及深圳道路交通法规的交通违法取证分析专家。
下面是特斯拉行车记录仪【${cameraLabel}】按时间顺序截取的连续画面。

请逐帧观察画面中的其他机动车（不是本车），找出所有存在明确或高度疑似违反中国交通法规的行为片段，重点关注深圳交警「随手拍」可受理的违法类型：
${SHENZHEN_VIOLATION_TYPES.map((t) => `- ${t}`).join('\n')}

画面时间对照表：
${frameIndexLines}

判定原则（严格遵守）：
1. 必须有明确视觉证据（例如：车轮明显跨压白色/黄色实线变道、强行加塞穿插排队车流、红灯亮起后越过停止线闯红灯、违法占用应急车道或公交专用道、逆行、压导流线、违规掉头、明确违停等）。
2. 虚线正常变道、正常跟车、无明显违法的车辆不要误报。
3. start_sec 和 end_sec 请直接填写本批次中的视频秒数 t（范围在 ${frames[0].timestampSec.toFixed(2)} 到 ${frames[frames.length - 1].timestampSec.toFixed(2)} 之间）。
4. plate_hint 只填写清晰可见的部分，看不清填空字符串 ""，严禁编造车牌号。
5. 如果本批画面没有任何明显违法行为，candidates 请返回空数组 []。
${customPrompt ? `\n用户额外关注提示：${customPrompt}` : ''}`;
}

function buildFineInspectPrompt({ camera, candidate, frames, baseEpochMs, sourceDuration, customPrompt }) {
  const cameraLabel = CAMERA_LABELS[camera] || camera;
  const frameIndexLines = frames.map((f, i) => {
    const clock = formatWallClock(baseEpochMs, f.timestampSec);
    return `图片#${i + 1}: ${f.fileName} | 视频秒数 t=${f.timestampSec.toFixed(2)}s${clock ? ` | 实际时间 ${clock}` : ''}`;
  }).join('\n');

  return `你是一名深圳交警「随手拍」交通违法取证审核专家。
下面是特斯拉行车记录仪【${cameraLabel}】在疑似违法时段提取的**原始全分辨率高清帧**。

初筛线索：
- 疑似时段：t=${candidate.start_sec.toFixed(2)}s ~ ${candidate.end_sec.toFixed(2)}s
- 初筛类型：${candidate.violation_type}
- 车辆线索：${candidate.vehicle_hint}（车牌线索：${candidate.plate_hint || '未识别'}）
- 初筛理由：${candidate.reason}

高清帧时间对照表（视频总时长 ${sourceDuration.toFixed(2)}s）：
${frameIndexLines}

请你完成以下核验与精准取证任务：
1. confirmed：逐帧核实是否确实存在交通违法行为；如果属于虚线合规变道或误判，将 confirmed 设为 false。
2. violation_type：优先从以下深圳随手拍标准分类中选择最贴切的一项：${SHENZHEN_VIOLATION_TYPES.join(' / ')}。
3. plate_number：仔细辨认全分辨率高清帧中的违法车辆车牌号（如 粤B12345、粤BD12345）。看清的字符准确写出，个别字符模糊可用 ? 占位，完全看不清则返回空字符串 ""，**绝对禁止凭空编造**。
4. clip_start_sec 与 clip_end_sec：确定最终截取原片的时间窗口，**时长必须严格控制在 10 到 15 秒之间（建议 12-13 秒）**，需完整覆盖违法发生前（2-4秒）、违法过程、违法完成后（2-4秒），且在 [0, ${sourceDuration.toFixed(2)}] 范围内。
5. screenshots：从上面的高清帧秒数中**精确挑选 3 个不同时间点**，满足深圳随手拍取证要求：
   - 第 1 张：违法前/刚进入违法状态，能清晰看到道路标线、信号灯或周围参照物；
   - 第 2 张：违法行为最核心、最清晰的瞬间（如压实线/加塞/闯红灯/占道）；
   - 第 3 张：违法车辆**车牌最清晰、像素最大**且能体现违法位移结果的画面。
6. description：用客观简洁的中文撰写可直接填入「深圳随手拍」的违法经过描述（包含车牌/车型、违法动作、车道标线/环境参照，1-2句话，不要出现“AI分析”“第几帧”等词）。
7. review_notes：提醒人工提交前需要注意的核对事项（例如车牌某一位是否建议人工放大复核、光线/反光情况等）。
${customPrompt ? `\n用户额外关注提示：${customPrompt}` : ''}`;
}

/**
 * Run full two-stage violation detection + lossless 10-15s clip & 3-screenshot extraction.
 */
async function runViolationAnalysisJob(job, emitProgress) {
  const {
    jobId,
    provider,
    model,
    cameras,
    rangeStartInMerged,
    rangeEndInMerged,
    mergedBaseEpochMs,
    eventMeta,
    customPrompt,
    workDir,
    reportDir,
    signal
  } = job;

  await fsp.mkdir(workDir, { recursive: true });
  await fsp.mkdir(reportDir, { recursive: true });

  emitProgress({
    stage: 'prepare',
    percent: 5,
    message: '正在无损拼接选定时间范围内的原始视频片段...'
  });

  // Step 1: Prepare lossless merged raw video per camera
  const mergedVideos = {};
  const videoMetas = {};
  for (const cam of cameras) {
    const segList = (job.cameraSegments[cam] || []).sort((a, b) => a.index - b.index);
    if (segList.length === 0) continue;
    const rawPaths = segList.map((s) => s.filePath);
    const mergedOut = path.join(workDir, `merged_${cam}.mp4`);
    const mergedPath = await concatSegmentsLossless(rawPaths, mergedOut, signal);
    mergedVideos[cam] = mergedPath;
    videoMetas[cam] = await probeMedia(mergedPath);
  }

  const activeCameras = Object.keys(mergedVideos);
  if (activeCameras.length === 0) {
    throw new Error('选定的摄像头在当前时间范围内没有可用视频文件');
  }

  // Resolve address in parallel with scanning
  const addressPromise = reverseGeocodeAddress(eventMeta?.lat, eventMeta?.lon, eventMeta?.city, eventMeta?.street);

  const allViolations = [];
  let violationCounter = 0;

  for (let camIdx = 0; camIdx < activeCameras.length; camIdx++) {
    const cam = activeCameras[camIdx];
    const camLabel = CAMERA_LABELS[cam] || cam;
    const sourceVideoPath = mergedVideos[cam];
    const sourceDuration = videoMetas[cam].duration || 0;

    const scanStart = Math.max(0, Math.min(rangeStartInMerged, Math.max(0, sourceDuration - 0.5)));
    const scanEnd = Math.max(scanStart + 0.5, Math.min(rangeEndInMerged, sourceDuration));
    const scanSpan = scanEnd - scanStart;
    const intervalSec = chooseCoarseInterval(scanSpan);

    const camBasePct = 10 + Math.floor((camIdx / activeCameras.length) * 75);
    const camSpanPct = Math.floor(75 / activeCameras.length);

    emitProgress({
      stage: 'extract_coarse',
      percent: camBasePct,
      message: `正在抽取【${camLabel}】初筛画面（每 ${intervalSec}s 一帧）...`
    });

    const coarseDir = path.join(workDir, `coarse_${cam}`);
    const coarseFrames = await extractAnalysisFrames(sourceVideoPath, scanStart, scanEnd, coarseDir, {
      intervalSec,
      maxWidth: 960,
      jpegQuality: 4,
      prefix: `coarse_${cam}`,
      signal
    });

    if (coarseFrames.length === 0) {
      continue;
    }

    const batches = buildFrameBatches(coarseFrames, 14, 2);
    const rawCandidates = [];

    for (let b = 0; b < batches.length; b++) {
      const batchFrames = batches[b];
      const batchPct = camBasePct + Math.floor(((b + 0.5) / (batches.length + 1)) * (camSpanPct * 0.5));
      emitProgress({
        stage: 'ai_coarse',
        percent: batchPct,
        message: `调用本地 ${provider.toUpperCase()} CLI 初筛【${camLabel}】第 ${b + 1}/${batches.length} 批画面（共 ${batchFrames.length} 帧）...`
      });

      const prompt = buildCoarseScanPrompt({
        camera: cam,
        frames: batchFrames,
        baseEpochMs: mergedBaseEpochMs,
        customPrompt
      });

      const scanResult = await invokeVisionCli(provider, {
        prompt,
        imagePaths: batchFrames.map((f) => f.filePath),
        schema: COARSE_SCAN_SCHEMA,
        workDir: coarseDir,
        model,
        timeoutMs: 240000,
        signal
      });

      if (Array.isArray(scanResult?.candidates)) {
        for (const c of scanResult.candidates) {
          if (Number.isFinite(c.start_sec) && Number.isFinite(c.end_sec)) {
            rawCandidates.push({
              ...c,
              start_sec: Math.max(scanStart, Math.min(scanEnd, c.start_sec)),
              end_sec: Math.max(scanStart, Math.min(scanEnd, Math.max(c.start_sec, c.end_sec)))
            });
          }
        }
      }
    }

    const mergedCandidates = mergeCandidates(rawCandidates);

    if (mergedCandidates.length === 0) {
      emitProgress({
        stage: 'camera_done',
        percent: camBasePct + camSpanPct,
        message: `【${camLabel}】初筛完成，未发现明显交通违法片段。`
      });
      continue;
    }

    // Stage 2: Fine inspection on full-res frames for each candidate
    for (let cIdx = 0; cIdx < mergedCandidates.length; cIdx++) {
      const cand = mergedCandidates[cIdx];
      const finePct = camBasePct + Math.floor(camSpanPct * 0.5 + ((cIdx + 0.3) / mergedCandidates.length) * (camSpanPct * 0.45));
      emitProgress({
        stage: 'ai_fine',
        percent: finePct,
        message: `发现疑似违法（${cand.violation_type}），正在抽取全分辨率帧并用 ${provider.toUpperCase()} 复核车牌与精选 3 张截图...`
      });

      const inspectStart = Math.max(0, cand.start_sec - 4.0);
      const inspectEnd = Math.min(sourceDuration, cand.end_sec + 4.0);
      const inspectSpan = Math.max(2, inspectEnd - inspectStart);
      const fineInterval = Math.max(0.5, Number((inspectSpan / 15).toFixed(2)));

      const fineDir = path.join(workDir, `fine_${cam}_${cIdx}`);
      const fineFrames = await extractAnalysisFrames(sourceVideoPath, inspectStart, inspectEnd, fineDir, {
        intervalSec: fineInterval,
        maxWidth: 0, // FULL ORIGINAL RESOLUTION for clear license plate reading!
        jpegQuality: 2,
        prefix: `fine_${cam}_${cIdx}`,
        signal
      });

      const finePrompt = buildFineInspectPrompt({
        camera: cam,
        candidate: cand,
        frames: fineFrames,
        baseEpochMs: mergedBaseEpochMs,
        sourceDuration,
        customPrompt
      });

      const fineResult = await invokeVisionCli(provider, {
        prompt: finePrompt,
        imagePaths: fineFrames.map((f) => f.filePath),
        schema: FINE_INSPECT_SCHEMA,
        workDir: fineDir,
        model,
        timeoutMs: 240000,
        signal
      });

      if (!fineResult?.confirmed) {
        continue;
      }

      violationCounter += 1;
      const violationId = `v${String(violationCounter).padStart(2, '0')}`;
      const vDir = path.join(reportDir, violationId);
      await fsp.mkdir(vDir, { recursive: true });

      emitProgress({
        stage: 'cut_evidence',
        percent: Math.min(95, finePct + 5),
        message: `正在无损截取第 ${violationCounter} 条违章原片（10-15秒，保持原片无处理）并导出 3 张高清截图...`
      });

      // Cut original untouched 10-15s MP4 (-c copy)
      const clipOutPath = path.join(vDir, 'clip_original.mp4');
      const clipResult = await cutLosslessClip(
        sourceVideoPath,
        fineResult.clip_start_sec,
        fineResult.clip_end_sec,
        clipOutPath,
        { minDuration: 10, maxDuration: 15, signal }
      );

      // Extract 3 untouched full-resolution screenshots
      const actualClipStart = clipResult.requestedStart;
      const actualClipEnd = Math.min(sourceDuration, actualClipStart + clipResult.actualDuration);
      const chosenShots = normalizeScreenshotTimestamps(fineResult.screenshots, actualClipStart, actualClipEnd);
      const shotFileNames = ['shot_1_context.jpg', 'shot_2_violation.jpg', 'shot_3_plate.jpg'];
      const screenshots = [];

      for (let sIdx = 0; sIdx < 3; sIdx++) {
        const shotSpec = chosenShots[sIdx];
        const shotFileName = shotFileNames[sIdx];
        const shotPath = path.join(vDir, shotFileName);
        const extracted = await extractOriginalScreenshot(sourceVideoPath, shotSpec.timestamp_sec, shotPath, signal);
        screenshots.push({
          index: sIdx + 1,
          fileName: shotFileName,
          filePath: shotPath,
          timestampSec: extracted.timestampSec,
          offsetInClipSec: Number(Math.max(0, extracted.timestampSec - actualClipStart).toFixed(2)),
          wallClock: formatWallClock(mergedBaseEpochMs, extracted.timestampSec),
          role: shotSpec.role,
          note: shotSpec.note,
          width: extracted.width,
          height: extracted.height,
          sizeBytes: extracted.sizeBytes
        });
      }

      const resolvedAddress = await addressPromise;
      const violationPeakSec = chosenShots[1]?.timestamp_sec ?? ((actualClipStart + actualClipEnd) / 2);
      const violationWallClock = formatWallClock(mergedBaseEpochMs, violationPeakSec);

      const violationRecord = {
        violationId,
        index: violationCounter,
        camera: cam,
        cameraLabel: camLabel,
        confidence: fineResult.confidence || 'medium',
        violationType: fineResult.violation_type || cand.violation_type || '其他交通违法行为',
        plateNumber: String(fineResult.plate_number || '').trim().toUpperCase(),
        plateColor: fineResult.plate_color || '未知',
        vehicleDescription: String(fineResult.vehicle_description || '').trim(),
        violationTime: violationWallClock,
        location: resolvedAddress || eventMeta?.city || '',
        lat: eventMeta?.lat || null,
        lon: eventMeta?.lon || null,
        description: String(fineResult.description || '').trim(),
        reviewNotes: String(fineResult.review_notes || '').trim(),
        clipStartSec: Number(actualClipStart.toFixed(2)),
        clipEndSec: Number(actualClipEnd.toFixed(2)),
        clip: {
          fileName: 'clip_original.mp4',
          filePath: clipOutPath,
          duration: clipResult.actualDuration,
          width: clipResult.width,
          height: clipResult.height,
          codec: clipResult.codec,
          sizeBytes: clipResult.sizeBytes,
          losslessOriginal: true
        },
        screenshots,
        bundleDir: vDir,
        sourceVideoPath,
        sourceDuration,
        mergedBaseEpochMs
      };

      allViolations.push(violationRecord);
    }
  }

  emitProgress({
    stage: 'finalizing',
    percent: 96,
    message: allViolations.length > 0
      ? `分析完成，共提取 ${allViolations.length} 条违章材料，正在生成深圳随手拍举报材料包...`
      : '分析完成，选定时间范围内未发现明显交通违法行为。'
  });

  return {
    jobId,
    provider,
    model: model || '',
    cameras: activeCameras,
    mergedVideos,
    videoMetas,
    resolvedAddress: await addressPromise,
    violations: allViolations
  };
}

/**
 * Manual fallback: cut a 10-15s lossless clip + 3 screenshots from a user-specified moment
 * in case AI didn't flag a subtle violation or the user wants to manually package a clip.
 */
async function createManualViolationEvidence(job, { camera, centerSec, clipStartSec, clipEndSec, violationType, plateNumber, location, description }) {
  const sourceVideoPath = job.mergedVideos?.[camera];
  if (!sourceVideoPath) {
    throw new Error(`摄像头 ${camera} 没有已加载的原始视频`);
  }
  const sourceDuration = job.videoMetas?.[camera]?.duration || (await probeMedia(sourceVideoPath)).duration;
  const nextIndex = (job.violations?.length || 0) + 1;
  const violationId = `v${String(nextIndex).padStart(2, '0')}`;
  const vDir = path.join(job.reportDir, violationId);
  await fsp.mkdir(vDir, { recursive: true });

  const start = Number.isFinite(clipStartSec) ? clipStartSec : Math.max(0, (centerSec || 6) - 6);
  const end = Number.isFinite(clipEndSec) ? clipEndSec : Math.min(sourceDuration, start + 12.5);

  const clipOutPath = path.join(vDir, 'clip_original.mp4');
  const clipResult = await cutLosslessClip(sourceVideoPath, start, end, clipOutPath, {
    minDuration: 10,
    maxDuration: 15
  });

  const actualStart = clipResult.requestedStart;
  const actualEnd = Math.min(sourceDuration, actualStart + clipResult.actualDuration);
  const chosenShots = normalizeScreenshotTimestamps([], actualStart, actualEnd);
  const shotFileNames = ['shot_1_context.jpg', 'shot_2_violation.jpg', 'shot_3_plate.jpg'];
  const screenshots = [];

  for (let sIdx = 0; sIdx < 3; sIdx++) {
    const shotSpec = chosenShots[sIdx];
    const shotPath = path.join(vDir, shotFileNames[sIdx]);
    const extracted = await extractOriginalScreenshot(sourceVideoPath, shotSpec.timestamp_sec, shotPath);
    screenshots.push({
      index: sIdx + 1,
      fileName: shotFileNames[sIdx],
      filePath: shotPath,
      timestampSec: extracted.timestampSec,
      offsetInClipSec: Number(Math.max(0, extracted.timestampSec - actualStart).toFixed(2)),
      wallClock: formatWallClock(job.mergedBaseEpochMs, extracted.timestampSec),
      role: shotSpec.role,
      note: shotSpec.note,
      width: extracted.width,
      height: extracted.height,
      sizeBytes: extracted.sizeBytes
    });
  }

  return {
    violationId,
    index: nextIndex,
    camera,
    cameraLabel: CAMERA_LABELS[camera] || camera,
    confidence: 'high',
    violationType: violationType || SHENZHEN_VIOLATION_TYPES[0],
    plateNumber: String(plateNumber || '').trim().toUpperCase(),
    plateColor: '蓝牌',
    vehicleDescription: '',
    violationTime: formatWallClock(job.mergedBaseEpochMs, chosenShots[1].timestamp_sec),
    location: location || job.resolvedAddress || job.eventMeta?.city || '',
    lat: job.eventMeta?.lat || null,
    lon: job.eventMeta?.lon || null,
    description: description || '行车记录仪拍摄到前方车辆存在交通违法行为，请核查处理。',
    reviewNotes: '手动截取的原片与截图，请在提交前核对车牌与违法地点。',
    clipStartSec: Number(actualStart.toFixed(2)),
    clipEndSec: Number(actualEnd.toFixed(2)),
    clip: {
      fileName: 'clip_original.mp4',
      filePath: clipOutPath,
      duration: clipResult.actualDuration,
      width: clipResult.width,
      height: clipResult.height,
      codec: clipResult.codec,
      sizeBytes: clipResult.sizeBytes,
      losslessOriginal: true
    },
    screenshots,
    bundleDir: vDir,
    sourceVideoPath,
    sourceDuration,
    mergedBaseEpochMs: job.mergedBaseEpochMs
  };
}

module.exports = {
  runViolationAnalysisJob,
  createManualViolationEvidence,
  reverseGeocodeAddress,
  formatWallClock
};
