'use strict';

const assert = require('assert');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');

// Isolate test report artifacts in temp dir so project repo stays clean
const testRoot = path.join(os.tmpdir(), `teslacam-e2e-${Date.now()}`);
process.env.TESLACAM_REPORTS_DIR = path.join(testRoot, 'reports');

const { createServer, jobs } = require('../server');
const { runProcess, probeMedia, concatSegmentsLossless, cutLosslessClip, extractOriginalScreenshot } = require('../server/media');
const { invokeVisionCli } = require('../server/cli-adapters');
const {
  normalizedToScreenPoint,
  isDangerousSubmitAction,
  prepareThreeShotsStagingDir,
  runComputerUseSession
} = require('../server/computer-use');

async function generateSyntheticSegment(outPath, durationSec = 10) {
  await fsp.mkdir(path.dirname(outPath), { recursive: true });
  const res = await runProcess('ffmpeg', [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi',
    '-i', `testsrc2=size=1280x960:rate=30:duration=${durationSec}`,
    '-c:v', 'libx264',
    '-g', '30',
    '-keyint_min', '30',
    '-pix_fmt', 'yuv420p',
    outPath
  ], { timeoutMs: 30000 });
  assert.strictEqual(res.code, 0, `ffmpeg synthetic segment failed: ${res.stderr}`);
}

async function runTests() {
  console.log('=== TeslaCamPlayer AI 违章识别 & 深圳随手拍 E2E 测试 ===');
  await fsp.mkdir(testRoot, { recursive: true });

  const seg1Path = path.join(testRoot, '2026-12-18_10-00-00-front.mp4');
  const seg2Path = path.join(testRoot, '2026-12-18_10-01-00-front.mp4');
  console.log('[1/8] 生成两段合成 TeslaCam H.264 原片 (1280x960, 各10秒)...');
  await generateSyntheticSegment(seg1Path, 10);
  await generateSyntheticSegment(seg2Path, 10);

  // Start real server on random port
  const server = createServer({ port: 0 });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`[2/8] 本地服务已启动于 ${baseUrl}`);

  try {
    // Static UI & script check
    const htmlResp = await fetch(`${baseUrl}/`);
    assert.strictEqual(htmlResp.status, 200);
    const html = await htmlResp.text();
    assert(html.includes('id="aiAnalyzeBtn"'), 'index.html should include #aiAnalyzeBtn');
    assert(html.includes('id="aiViolationModal"'), 'index.html should include #aiViolationModal');
    assert(html.includes('violation-report.js'), 'index.html should load violation-report.js');

    const jsResp = await fetch(`${baseUrl}/violation-report.js`);
    assert.strictEqual(jsResp.status, 200);

    // Health check + Tauri CORS & Private Network Access (Windows WebView2) check
    console.log('[3/8] 验证 /api/health 本地 CLI、FFmpeg 检测与 macOS/Windows Tauri CORS + PNA 跨域头...');
    const pnaPreflight = await fetch(`${baseUrl}/api/health`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://tauri.localhost',
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Private-Network': 'true'
      }
    });
    assert.strictEqual(pnaPreflight.status, 204);
    assert.strictEqual(pnaPreflight.headers.get('access-control-allow-origin'), 'http://tauri.localhost', 'must allow Windows WebView2 origin');
    assert.strictEqual(pnaPreflight.headers.get('access-control-allow-private-network'), 'true', 'must allow PNA preflight on Windows WebView2');

    const healthResp = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'tauri://localhost' }
    });
    assert.strictEqual(healthResp.status, 200);
    assert.strictEqual(healthResp.headers.get('access-control-allow-origin'), 'tauri://localhost', 'must allow Tauri WebView origin');
    assert.strictEqual(healthResp.headers.get('access-control-allow-private-network'), 'true', 'must include PNA header on GET');
    const health = await healthResp.json();
    assert.strictEqual(health.ok, true);
    assert.strictEqual(health.tools.ffmpeg.available, true, 'ffmpeg must be available');
    assert(Array.isArray(health.violationTypes) && health.violationTypes.length >= 10);
    console.log('      检测到的 CLI:', Object.entries(health.providers).map(([k, v]) => `${k}=${v.available}`).join(', '));

    // Zero-copy Tauri attach-local endpoint check
    const localJobResp = await fetch(`${baseUrl}/api/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'codex', cameras: ['front'], rangeStartInMerged: 0, rangeEndInMerged: 15 })
    });
    const { jobId: localJobId } = await localJobResp.json();
    const attachResp = await fetch(`${baseUrl}/api/jobs/${localJobId}/attach-local`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        segments: [
          { camera: 'front', index: 0, timestamp: 'seg_0', filePath: seg1Path },
          { camera: 'front', index: 1, timestamp: 'seg_1', filePath: seg2Path }
        ]
      })
    });
    assert.strictEqual(attachResp.status, 200);
    const attachData = await attachResp.json();
    assert.strictEqual(attachData.attached, 2, 'zero-copy attach-local must accept both MP4 paths');

    // Direct media lossless concat + 10-15s clip + screenshot check
    console.log('[4/8] 验证无损拼接、10-15秒无损原片截取与全分辨率截图...');
    const mergedDirect = await concatSegmentsLossless([seg1Path, seg2Path], path.join(testRoot, 'direct_merged.mp4'));
    const cutRes = await cutLosslessClip(mergedDirect, 4.5, 16.5, path.join(testRoot, 'direct_clip.mp4'), {
      minDuration: 10,
      maxDuration: 15
    });
    assert(cutRes.actualDuration >= 9.85 && cutRes.actualDuration <= 15.15, `expected 10-15s clip, got ${cutRes.actualDuration}s`);
    assert.strictEqual(cutRes.codec, 'h264');
    assert.strictEqual(cutRes.width, 1280);
    assert.strictEqual(cutRes.height, 960);

    const shotRes = await extractOriginalScreenshot(mergedDirect, 10.5, path.join(testRoot, 'direct_shot.jpg'));
    assert.strictEqual(shotRes.width, 1280);
    assert.strictEqual(shotRes.height, 960);
    console.log(`      无损原片: ${cutRes.actualDuration}s (${cutRes.codec} ${cutRes.width}x${cutRes.height}), 截图: ${shotRes.width}x${shotRes.height}`);

    // Full API job workflow (create -> upload segments -> manual violation -> edit -> recapture -> recut -> mobile transfer -> upload-assist)
    console.log('[5/8] 验证任务创建、原片上传与材料包自动生成 API...');
    const createResp = await fetch(`${baseUrl}/api/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: 'codex',
        cameras: ['front'],
        rangeStartInMerged: 2,
        rangeEndInMerged: 18,
        mergedBaseEpochMs: new Date('2026-12-18T10:00:00+08:00').getTime(),
        eventMeta: { city: '深圳市南山区', lat: 22.5333, lon: 113.9304 }
      })
    });
    assert.strictEqual(createResp.status, 200);
    const { jobId } = await createResp.json();
    assert(jobId);

    for (const [idx, segPath] of [[0, seg1Path], [1, seg2Path]]) {
      const buf = await fsp.readFile(segPath);
      const upResp = await fetch(`${baseUrl}/api/jobs/${jobId}/upload?camera=front&index=${idx}&timestamp=seg_${idx}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: buf
      });
      assert.strictEqual(upResp.status, 200);
    }

    // Prepare merged video on job (as startAnalysis would) and invoke manual-violation endpoint
    const jobObj = jobs.get(jobId);
    const mergedJobVideo = await concatSegmentsLossless(
      jobObj.cameraSegments.front.map((s) => s.filePath),
      path.join(jobObj.workDir, 'merged_front.mp4')
    );
    jobObj.mergedVideos = { front: mergedJobVideo };
    jobObj.videoMetas = { front: await probeMedia(mergedJobVideo) };
    jobObj.resolvedAddress = '深圳市南山区深南大道';

    const manualResp = await fetch(`${baseUrl}/api/jobs/${jobId}/manual-violation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        camera: 'front',
        centerSec: 10,
        violationType: '实线变道/压实线行驶',
        plateNumber: '粤BD88888',
        location: '深圳市南山区深南大道西往东',
        description: '测试违法车辆压白色实线强行变道。'
      })
    });
    assert.strictEqual(manualResp.status, 200);
    const manualData = await manualResp.json();
    const v = manualData.violation;
    assert(v && v.violationId === 'v01');
    assert(v.clip.duration >= 9.85 && v.clip.duration <= 15.15, `expected 10-15s clip, got ${v.clip.duration}`);
    assert.strictEqual(v.screenshots.length, 3, 'must produce exactly 3 screenshots');
    assert(v.zipName && v.zipUrl, 'must package ZIP bundle');
    assert(fs.existsSync(path.join(v.bundleDir, 'clip_original.mp4')));
    assert(fs.existsSync(path.join(v.bundleDir, '深圳随手拍填写信息.txt')));
    assert(fs.existsSync(path.join(v.bundleDir, 'report_form.json')));
    assert(fs.existsSync(path.join(v.bundleDir, v.zipName)));
    console.log(`      已生成材料包: ${v.zipName}, 原片 ${v.clip.duration}s, 3张原图就绪`);

    // Test PATCH form update + recapture + recut
    console.log('[6/8] 验证表单编辑、单张截图即时替换与重新无损截取...');
    const patchResp = await fetch(`${baseUrl}/api/jobs/${jobId}/violations/${v.violationId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        plateNumber: '粤B66666',
        location: '深圳市福田区滨河大道东往西',
        description: '前方黑色轿车压白色实线强行加塞变道。'
      })
    });
    assert.strictEqual(patchResp.status, 200);
    const patched = (await patchResp.json()).violation;
    assert.strictEqual(patched.plateNumber, '粤B66666');
    assert(patched.reportText.includes('粤B66666'));
    assert(patched.reportText.includes('滨河大道'));

    const recapResp = await fetch(`${baseUrl}/api/jobs/${jobId}/violations/${v.violationId}/recapture`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shotIndex: 3, offsetInClipSec: 5.5 })
    });
    assert.strictEqual(recapResp.status, 200);
    const recapped = (await recapResp.json()).violation;
    assert.strictEqual(recapped.screenshots[2].offsetInClipSec, 5.5);

    const recutResp = await fetch(`${baseUrl}/api/jobs/${jobId}/violations/${v.violationId}/recut`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clipStartSec: 2, durationSec: 13 })
    });
    assert.strictEqual(recutResp.status, 200);
    const recutV = (await recutResp.json()).violation;
    assert(recutV.clip.duration >= 9.85 && recutV.clip.duration <= 15.15);

    // Test Mobile Transfer token protection & Range request
    console.log('[7/8] 验证手机扫码中转页令牌隔离与视频 Range 流播放...');
    const mobilePathOnly = new URL(recutV.mobileUrl).pathname + new URL(recutV.mobileUrl).search;
    const forbiddenResp = await fetch(`${baseUrl}${new URL(recutV.mobileUrl).pathname}?token=wrong`);
    assert.strictEqual(forbiddenResp.status, 403, 'wrong mobile token must return 403');

    const okMobileResp = await fetch(`${baseUrl}${mobilePathOnly}`);
    assert.strictEqual(okMobileResp.status, 200);
    const mobileHtml = await okMobileResp.text();
    assert(mobileHtml.includes('粤B66666'), 'mobile transfer page should contain updated plate');

    const rangeResp = await fetch(`${baseUrl}${recutV.clip.url}`, {
      headers: { Range: 'bytes=0-1023' }
    });
    assert.strictEqual(rangeResp.status, 206, 'video file endpoint must support HTTP 206 Range requests');

    // Test Computer Use status endpoint + coordinate math + submit guardrail + multi-step loop
    console.log('[7.5/8] 验证 Computer Use 状态接口、坐标映射、防误提交护栏与多步上传循环...');
    const cuStatusResp = await fetch(`${baseUrl}/api/computer-use/status`);
    assert.strictEqual(cuStatusResp.status, 200);
    const cuStatus = await cuStatusResp.json();
    assert.strictEqual(cuStatus.ok, true);
    assert(Array.isArray(cuStatus.windows) && cuStatus.windows.some((w) => w.id === '__fullscreen__'));

    const mapped = normalizedToScreenPoint({ x: 100, y: 200, width: 400, height: 800 }, 500, 250);
    assert.deepStrictEqual(mapped, { x: 300, y: 400 });
    assert.strictEqual(isDangerousSubmitAction({ action: 'click', target_label: '确认提交', thought: '点击提交' }), true);
    assert.strictEqual(isDangerousSubmitAction({ action: 'click', target_label: '上传视频', thought: '点击上传视频' }), false);

    const violationObj = jobs.get(jobId).violations[0];
    const staged = await prepareThreeShotsStagingDir(violationObj);
    assert.strictEqual(staged.files.length, 3, 'staging dir must contain exactly 3 original shots');

    const cuEvents = [];
    const executedOps = [];
    const mockDriver = {
      getDriverName: () => 'mock-driver',
      focusWindow: async () => { executedOps.push({ op: 'focus' }); },
      captureScreenshot: async (target, outPath) => {
        executedOps.push({ op: 'screenshot', fullScreen: target?.id === '__fullscreen__' });
        await fsp.writeFile(outPath, Buffer.from('PNG'));
        return { filePath: outPath, bounds: { x: 100, y: 50, width: 400, height: 800 }, isFullScreen: target?.id === '__fullscreen__' };
      },
      mouseClick: async (x, y) => { executedOps.push({ op: 'click', x, y }); },
      pasteTextAt: async (x, y, text) => { executedOps.push({ op: 'paste', x, y, text }); },
      mouseScroll: async () => {},
      pressKey: async () => {},
      selectSingleFileInOpenDialog: async (filePath) => { executedOps.push({ op: 'select_file', file: path.basename(filePath) }); },
      selectAllShotsInOpenDialog: async (dir) => { executedOps.push({ op: 'select_all_shots', count: (await fsp.readdir(dir)).length }); }
    };

    const scriptedDecisions = [
      { thought: '输入车牌号', action: 'click_and_paste', x_norm: 500, y_norm: 200, text_field: 'plateNumber', custom_text: '', clear_first: true, scroll_dy: 0, key_combo: '', file_key: 'none', target_label: '车牌号输入框', completed_items: ['车牌号'], message: '' },
      { thought: '点击上传视频按钮', action: 'click', x_norm: 250, y_norm: 500, text_field: 'none', custom_text: '', clear_first: false, scroll_dy: 0, key_combo: '', file_key: 'none', target_label: '上传视频按钮', completed_items: ['车牌号'], message: '' },
      { thought: '在文件选择框选择原片视频', action: 'select_file', x_norm: 0, y_norm: 0, text_field: 'none', custom_text: '', clear_first: false, scroll_dy: 0, key_combo: '', file_key: 'video', target_label: '文件选择框', completed_items: ['车牌号', '原片视频'], message: '' },
      { thought: '一次性选择3张高清原图', action: 'select_all_shots', x_norm: 0, y_norm: 0, text_field: 'none', custom_text: '', clear_first: false, scroll_dy: 0, key_combo: '', file_key: 'none', target_label: '图片文件选择框', completed_items: ['车牌号', '原片视频', '3张截图'], message: '' },
      { thought: '点击确认提交', action: 'click', x_norm: 500, y_norm: 920, text_field: 'none', custom_text: '', clear_first: false, scroll_dy: 0, key_combo: '', file_key: 'none', target_label: '确认提交', completed_items: ['车牌号', '原片视频', '3张截图'], message: '' }
    ];
    let stepCursor = 0;
    const cuRes = await runComputerUseSession(
      {
        provider: 'codex',
        model: '',
        violation: violationObj,
        reporter: { name: '测试', phone: '13800138000' },
        targetWindow: { id: 'w-mock', appName: 'WeChat', title: '随手e拍', bounds: { x: 100, y: 50, width: 400, height: 800 } },
        maxSteps: 10,
        workDir: path.join(testRoot, 'cu_work'),
        history: [],
        driver: mockDriver,
        visionInvoker: async () => scriptedDecisions[stepCursor++]
      },
      (evt, payload) => cuEvents.push({ evt, payload })
    );
    assert.strictEqual(cuRes.status, 'ready_for_submit', 'dangerous submit click must be intercepted and paused');
    assert.strictEqual(cuRes.stoppedBeforeSubmit, true);
    assert(executedOps.some((o) => o.op === 'paste' && o.text === '粤B66666' && o.x === 300 && o.y === 210));
    assert(executedOps.some((o) => o.op === 'screenshot' && o.fullScreen === true), 'must capture full screen right after clicking upload button');
    assert(executedOps.some((o) => o.op === 'select_file' && o.file === 'clip_original.mp4'));
    assert(executedOps.some((o) => o.op === 'select_all_shots' && o.count === 3));
    assert(!executedOps.some((o) => o.op === 'click' && o.y === 786), 'must NEVER physically click the final submit button');
    console.log('      Computer Use 多步填表、选原片、选3图与防误提交拦截全部通过!');

    // Test live Codex CLI adapter if requested (or when LIVE_CLI_TEST=1)
    if (process.env.LIVE_CLI_TEST === '1' && health.providers.codex.available) {
      console.log('[8/8] 运行真实本地 Codex CLI 视觉结构化分析联调测试...');
      const testSchema = {
        type: 'object',
        properties: {
          confirmed: { type: 'boolean' },
          summary: { type: 'string' }
        },
        required: ['confirmed', 'summary'],
        additionalProperties: false
      };
      const cliRes = await invokeVisionCli('codex', {
        prompt: 'This is a synthetic SMPTE color bar test frame (not a real road). Set confirmed to false and briefly describe what you see in summary.',
        imagePaths: [path.join(testRoot, 'direct_shot.jpg')],
        schema: testSchema,
        workDir: testRoot,
        timeoutMs: 90000
      });
      assert.strictEqual(cliRes.confirmed, false, 'synthetic test card must not be falsely flagged as a traffic violation');
      assert(typeof cliRes.summary === 'string' && cliRes.summary.length > 0);
      console.log('      Codex CLI 真实返回:', JSON.stringify(cliRes));
    } else {
      console.log('[8/8] 跳过耗时真实 CLI 联调（传 LIVE_CLI_TEST=1 可触发真实 Codex/AGY 视觉联调）');
    }

    console.log('\n✅ ALL E2E TESTS PASSED!');
  } finally {
    server.close();
    await fsp.rm(testRoot, { recursive: true, force: true }).catch(() => {});
  }
}

runTests().catch((err) => {
  console.error('\n❌ E2E TEST FAILED:', err);
  process.exit(1);
});
