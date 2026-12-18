/* AI Traffic Violation Detection & Shenzhen Suishoupai Report Assistant */

class ViolationReportAssistant {
    constructor(viewer) {
        this.viewer = viewer;
        this.apiBase = '';
        this.tauriServerError = null;
        this.health = null;
        this.serverOnline = false;
        this.currentJob = null;
        this.selectedViolationId = null;
        this.eventSource = null;
        this.pollTimer = null;
        this.cuSessionId = null;
        this.cuEventSource = null;

        this.dom = {
            triggerBtn: document.getElementById('aiAnalyzeBtn'),
            openFromClipBtn: document.getElementById('openAiFromClipBtn'),
            modal: document.getElementById('aiViolationModal'),
            closeBtn: document.getElementById('closeAiModalBtn'),
            cancelConfigBtn: document.getElementById('aiCancelConfigBtn'),
            serverStatusBar: document.getElementById('aiServerStatusBar'),
            offlineNotice: document.getElementById('aiOfflineNotice'),

            // Views
            configView: document.getElementById('aiConfigView'),
            progressView: document.getElementById('aiProgressView'),
            resultsView: document.getElementById('aiResultsView'),

            // Config inputs
            pickRangeBtn: document.getElementById('aiPickRangeOnTimelineBtn'),
            rangeStartInput: document.getElementById('aiRangeStartInput'),
            rangeEndInput: document.getElementById('aiRangeEndInput'),
            rangeStartClock: document.getElementById('aiRangeStartClock'),
            rangeEndClock: document.getElementById('aiRangeEndClock'),
            rangeDurationDisplay: document.getElementById('aiRangeDurationDisplay'),
            providerCards: document.getElementById('aiProviderCards'),
            modelOverride: document.getElementById('aiModelOverride'),
            camFront: document.getElementById('aiCamFront'),
            camBack: document.getElementById('aiCamBack'),
            camLeft: document.getElementById('aiCamLeft'),
            camRight: document.getElementById('aiCamRight'),
            camLeftPillar: document.getElementById('aiCamLeftPillar'),
            camRightPillar: document.getElementById('aiCamRightPillar'),
            camLeftPillarWrap: document.getElementById('aiCamLeftPillarWrap'),
            camRightPillarWrap: document.getElementById('aiCamRightPillarWrap'),
            customPrompt: document.getElementById('aiCustomPrompt'),
            reporterName: document.getElementById('aiReporterName'),
            reporterPhone: document.getElementById('aiReporterPhone'),
            startAnalysisBtn: document.getElementById('aiStartAnalysisBtn'),

            // Progress
            progressTitle: document.getElementById('aiProgressTitle'),
            progressPercent: document.getElementById('aiProgressPercent'),
            progressBarFill: document.getElementById('aiProgressBarFill'),
            progressMessage: document.getElementById('aiProgressMessage'),
            progressLogs: document.getElementById('aiProgressLogs'),
            cancelJobBtn: document.getElementById('aiCancelJobBtn'),

            // Results
            violationTabs: document.getElementById('aiViolationTabs'),
            manualExtractBtn: document.getElementById('aiManualExtractBtn'),
            manualExtractEmptyBtn: document.getElementById('aiManualExtractEmptyBtn'),
            backToConfigBtn: document.getElementById('aiBackToConfigBtn'),
            noViolationsBox: document.getElementById('aiNoViolationsBox'),
            violationDetail: document.getElementById('aiViolationDetail'),
            clipSpecBadge: document.getElementById('aiClipSpecBadge'),
            clipPreviewVideo: document.getElementById('aiClipPreviewVideo'),
            recutStartInput: document.getElementById('aiRecutStartInput'),
            recutDurInput: document.getElementById('aiRecutDurInput'),
            recutBtn: document.getElementById('aiRecutBtn'),
            downloadClipLink: document.getElementById('aiDownloadClipLink'),
            screenshotsGrid: document.getElementById('aiScreenshotsGrid'),

            // Form & Upload
            reviewNotesBanner: document.getElementById('aiReviewNotesBanner'),
            szViolationType: document.getElementById('szViolationType'),
            szPlateNumber: document.getElementById('szPlateNumber'),
            szPlateColor: document.getElementById('szPlateColor'),
            szViolationTime: document.getElementById('szViolationTime'),
            szVehicleDesc: document.getElementById('szVehicleDesc'),
            szLocation: document.getElementById('szLocation'),
            szDescription: document.getElementById('szDescription'),
            szSaveFormBtn: document.getElementById('szSaveFormBtn'),
            szSaveStatus: document.getElementById('szSaveStatus'),
            szDownloadZipBtn: document.getElementById('szDownloadZipBtn'),
            szOpenFinderBtn: document.getElementById('szOpenFinderBtn'),
            szCopyTextBtn: document.getElementById('szCopyTextBtn'),
            szToggleCuBtn: document.getElementById('szToggleCuBtn'),
            szCuBox: document.getElementById('szCuBox'),
            szCuRefreshBtn: document.getElementById('szCuRefreshBtn'),
            szCuStatusLine: document.getElementById('szCuStatusLine'),
            szCuWindowSelect: document.getElementById('szCuWindowSelect'),
            szCuProviderSelect: document.getElementById('szCuProviderSelect'),
            szCuMaxSteps: document.getElementById('szCuMaxSteps'),
            szCuStartBtn: document.getElementById('szCuStartBtn'),
            szCuResumeBtn: document.getElementById('szCuResumeBtn'),
            szCuStopBtn: document.getElementById('szCuStopBtn'),
            szCuLiveStage: document.getElementById('szCuLiveStage'),
            szCuLiveImg: document.getElementById('szCuLiveImg'),
            szCuClickMarker: document.getElementById('szCuClickMarker'),
            szCuCompletedChips: document.getElementById('szCuCompletedChips'),
            szCuLiveStatusText: document.getElementById('szCuLiveStatusText'),
            szCuLogs: document.getElementById('szCuLogs'),
            szWeChatAssistBtn: document.getElementById('szWeChatAssistBtn'),
            szToggleWebAssistBtn: document.getElementById('szToggleWebAssistBtn'),
            szToggleQrBtn: document.getElementById('szToggleQrBtn'),
            szWebAssistBox: document.getElementById('szWebAssistBox'),
            szPortalUrlInput: document.getElementById('szPortalUrlInput'),
            szCdpPortInput: document.getElementById('szCdpPortInput'),
            szRunWebAssistBtn: document.getElementById('szRunWebAssistBtn'),
            szQrBox: document.getElementById('szQrBox'),
            szQrCanvas: document.getElementById('szQrCanvas'),
            szMobileUrlLink: document.getElementById('szMobileUrlLink'),
            szAssistFeedback: document.getElementById('szAssistFeedback'),

            // Lightbox
            lightbox: document.getElementById('aiImageLightbox'),
            lightboxImg: document.getElementById('aiLightboxImg'),
            lightboxCaption: document.getElementById('aiLightboxCaption'),
            closeLightboxBtn: document.getElementById('closeAiLightboxBtn')
        };

        this.bindEvents();
        this.checkHealth();
    }

    bindEvents() {
        this.dom.triggerBtn?.addEventListener('click', () => this.openModal());
        this.dom.openFromClipBtn?.addEventListener('click', () => {
            this.viewer.hideClipModal();
            setTimeout(() => this.openModal(), 150);
        });
        this.dom.closeBtn?.addEventListener('click', () => this.closeModal());
        this.dom.cancelConfigBtn?.addEventListener('click', () => this.closeModal());
        this.dom.modal?.addEventListener('click', (e) => {
            if (e.target === this.dom.modal) this.closeModal();
        });

        this.dom.pickRangeBtn?.addEventListener('click', () => {
            this.closeModal();
            if (!this.viewer.videoControls.clipModeActive) {
                this.viewer.videoControls.toggleClipMode();
            }
            this.viewer.videoControls.showControls();
        });

        this.dom.rangeStartInput?.addEventListener('input', () => this.syncRangePreviewFromInputs());
        this.dom.rangeEndInput?.addEventListener('input', () => this.syncRangePreviewFromInputs());

        this.dom.startAnalysisBtn?.addEventListener('click', () => this.startAnalysis());
        this.dom.cancelJobBtn?.addEventListener('click', () => this.cancelRunningJob());
        this.dom.backToConfigBtn?.addEventListener('click', () => this.showView('config'));

        this.dom.manualExtractBtn?.addEventListener('click', () => this.extractManualViolation());
        this.dom.manualExtractEmptyBtn?.addEventListener('click', () => this.extractManualViolation());
        this.dom.recutBtn?.addEventListener('click', () => this.recutCurrentViolation());
        this.dom.szSaveFormBtn?.addEventListener('click', () => this.saveCurrentViolationForm());

        this.dom.szOpenFinderBtn?.addEventListener('click', () => this.openCurrentFolder());
        this.dom.szCopyTextBtn?.addEventListener('click', () => this.copyCurrentReportText());
        this.dom.szToggleCuBtn?.addEventListener('click', () => this.toggleComputerUsePanel());
        this.dom.szCuRefreshBtn?.addEventListener('click', () => this.refreshComputerUseStatus());
        this.dom.szCuStartBtn?.addEventListener('click', () => this.startComputerUse(false));
        this.dom.szCuResumeBtn?.addEventListener('click', () => this.startComputerUse(true));
        this.dom.szCuStopBtn?.addEventListener('click', () => this.stopComputerUse());
        this.dom.szWeChatAssistBtn?.addEventListener('click', () => this.triggerUploadAssist('wechat'));
        this.dom.szToggleWebAssistBtn?.addEventListener('click', () => {
            const visible = this.dom.szWebAssistBox.style.display !== 'none';
            this.dom.szWebAssistBox.style.display = visible ? 'none' : 'block';
        });
        this.dom.szRunWebAssistBtn?.addEventListener('click', () => this.triggerUploadAssist('web'));
        this.dom.szToggleQrBtn?.addEventListener('click', () => this.toggleQrPanel());

        // Lightbox
        this.dom.closeLightboxBtn?.addEventListener('click', () => this.closeLightbox());
        this.dom.lightbox?.addEventListener('click', (e) => {
            if (e.target === this.dom.lightbox) this.closeLightbox();
        });
    }

    updateButtonState() {
        if (this.dom.triggerBtn) {
            this.dom.triggerBtn.disabled = !this.viewer.currentEvent;
        }
    }

    apiUrl(relPath) {
        if (!relPath) return relPath;
        if (/^https?:\/\//i.test(relPath)) return relPath;
        return `${this.apiBase}${relPath}`;
    }

    async resolveApiBase() {
        const invoke = window.__TAURI__?.core?.invoke || window.__TAURI__?.tauri?.invoke;
        if (typeof invoke === 'function') {
            try {
                const info = await invoke('get_ai_server_info');
                if (info?.url) {
                    this.apiBase = info.url.replace(/\/$/, '');
                    this.tauriServerError = null;
                    return this.apiBase;
                }
                this.tauriServerError = info?.error || '桌面端内置 AI 服务未启动';
            } catch (e) {
                this.tauriServerError = e?.message || String(e);
            }
        }
        this.apiBase = '';
        return this.apiBase;
    }

    async checkHealth() {
        await this.resolveApiBase();
        const maxAttempts = window.__TAURI__ ? 4 : 1;
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
            try {
                const resp = await fetch(this.apiUrl('/api/health'), { cache: 'no-store' });
                if (!resp.ok) throw new Error('HTTP ' + resp.status);
                const data = await resp.json();
                this.health = data;
                this.serverOnline = true;
                this.applyHealthToUI(data);
                return;
            } catch {
                if (attempt < maxAttempts - 1) {
                    await new Promise((r) => setTimeout(r, 450));
                }
            }
        }
        this.serverOnline = false;
        this.health = null;
        this.applyOfflineUI();
    }

    applyHealthToUI(data) {
        const providers = data.providers || {};
        const availableNames = Object.values(providers)
            .filter((p) => p.available)
            .map((p) => p.label);

        if (this.dom.serverStatusBar) {
            this.dom.serverStatusBar.className = 'ai-server-status online';
            this.dom.serverStatusBar.textContent =
                `本地服务已连接 · 可用 CLI：${availableNames.join(' / ') || '无'} · FFmpeg ${data.tools?.ffmpeg?.available ? '就绪' : '未安装'}`;
        }
        if (this.dom.offlineNotice) {
            if (!data.tools?.ffmpeg?.available) {
                this.dom.offlineNotice.style.display = 'block';
                this.dom.offlineNotice.textContent = '未检测到本地 ffmpeg / ffprobe，请先安装 FFmpeg（如 brew install ffmpeg）。';
            } else if (availableNames.length === 0) {
                this.dom.offlineNotice.style.display = 'block';
                this.dom.offlineNotice.textContent = '未检测到 codex、agy 或 claude CLI，请确认至少安装其中一个并在终端可用。';
            } else {
                this.dom.offlineNotice.style.display = 'none';
            }
        }

        // Update provider status badges
        ['codex', 'agy', 'claude'].forEach((key) => {
            const info = providers[key];
            const card = this.dom.providerCards?.querySelector(`.ai-provider-card[data-provider="${key}"]`);
            const statusEl = this.dom.providerCards?.querySelector(`[data-status-for="${key}"]`);
            const radio = card?.querySelector('input[type="radio"]');
            if (!card || !statusEl || !radio) return;

            if (info?.available) {
                card.classList.remove('disabled');
                radio.disabled = false;
                statusEl.className = 'ai-provider-status ok';
                statusEl.textContent = `已就绪 (${info.version || 'OK'})`;
            } else {
                card.classList.add('disabled');
                radio.disabled = true;
                statusEl.className = 'ai-provider-status missing';
                statusEl.textContent = '未检测到此 CLI';
            }
        });

        // Preselect default available provider
        const savedProvider = data.settings?.defaultProvider;
        const preferred = (savedProvider && providers[savedProvider]?.available)
            ? savedProvider
            : (['codex', 'agy', 'claude'].find((k) => providers[k]?.available) || 'codex');
        const targetRadio = this.dom.providerCards?.querySelector(`input[name="aiProvider"][value="${preferred}"]`);
        if (targetRadio && !targetRadio.disabled) targetRadio.checked = true;

        // Populate saved settings
        if (data.settings) {
            if (this.dom.modelOverride && !this.dom.modelOverride.value) {
                this.dom.modelOverride.value = data.settings.defaultModel || '';
            }
            if (this.dom.reporterName && !this.dom.reporterName.value) {
                this.dom.reporterName.value = data.settings.reporterName || '';
            }
            if (this.dom.reporterPhone && !this.dom.reporterPhone.value) {
                this.dom.reporterPhone.value = data.settings.reporterPhone || '';
            }
            if (this.dom.szPortalUrlInput && !this.dom.szPortalUrlInput.value) {
                this.dom.szPortalUrlInput.value = data.settings.portalUrl || 'https://szjj.sz.gov.cn';
            }
            if (this.dom.szCdpPortInput && data.settings.cdpPort) {
                this.dom.szCdpPortInput.value = String(data.settings.cdpPort);
            }
        }

        // Populate Shenzhen violation type dropdown
        if (this.dom.szViolationType && Array.isArray(data.violationTypes)) {
            this.dom.szViolationType.innerHTML = data.violationTypes
                .map((t) => `<option value="${this.escapeHtml(t)}">${this.escapeHtml(t)}</option>`)
                .join('');
        }

        if (this.dom.startAnalysisBtn) {
            this.dom.startAnalysisBtn.disabled = !(data.tools?.ffmpeg?.available && availableNames.length > 0);
        }
    }

    applyOfflineUI() {
        if (this.dom.serverStatusBar) {
            this.dom.serverStatusBar.className = 'ai-server-status offline';
            this.dom.serverStatusBar.textContent = '当前为纯静态模式（未连接本地后端服务）';
        }
        if (this.dom.offlineNotice) {
            this.dom.offlineNotice.style.display = 'block';
            if (window.__TAURI__) {
                this.dom.offlineNotice.innerHTML =
                    `桌面端内置 AI 服务未能启动（${this.escapeHtml(this.tauriServerError || '请确认本机已安装 Node.js 18+')}）。安装 Node.js 后重启 TDashcam Studio 即可直接使用本地 Codex / AGY / Claude CLI 违章识别。`;
            } else {
                this.dom.offlineNotice.innerHTML =
                    '调用本地 <strong>Codex / AGY / Claude CLI</strong> 与无损 FFmpeg 剪辑需要通过桌面端或本地服务启动。请在项目目录终端运行：<code>npm start</code>，然后访问 <code>http://localhost:8188</code>。';
            }
        }
        if (this.dom.startAnalysisBtn) {
            this.dom.startAnalysisBtn.disabled = true;
        }
    }

    async openModal() {
        const event = this.viewer.currentEvent;
        if (!event) {
            alert('请先在左侧选择并加载一段行车记录视频');
            return;
        }

        // Pause playback so user can focus
        if (this.viewer.multiCameraPlayer.isPlaying) {
            this.viewer.multiCameraPlayer.pauseAll();
        }

        // Ensure clip range is initialized cleanly
        const totalDuration = Math.max(1, Math.floor(this.viewer.continuousPlayer.getTotalDuration() || 60));
        let startSec = this.viewer.videoControls.clipStartTime;
        let endSec = this.viewer.videoControls.clipEndTime;

        if (!this.viewer.videoControls.clipModeActive || startSec === null || endSec === null) {
            const cur = this.viewer.continuousPlayer.getCurrentTime() || 0;
            startSec = Math.max(0, Math.floor(cur - 20));
            endSec = Math.min(totalDuration, Math.max(startSec + 15, Math.ceil(cur + 40)));
            // Sync back to visual timeline handles so user sees the exact range
            this.viewer.videoControls.clipModeActive = true;
            this.viewer.videoControls.clipStartTime = startSec;
            this.viewer.videoControls.clipEndTime = endSec;
            this.viewer.videoControls.updateClipSelection();
            this.viewer.videoControls.clipSelection?.classList.add('active');
            this.viewer.videoControls.clipStartHandle?.classList.add('active');
            this.viewer.videoControls.clipEndHandle?.classList.add('active');
            if (this.viewer.videoControls.confirmClipBtn) {
                this.viewer.videoControls.confirmClipBtn.style.display = 'block';
            }
        }

        this.dom.rangeStartInput.max = String(totalDuration);
        this.dom.rangeEndInput.max = String(totalDuration);
        this.dom.rangeStartInput.value = String(Math.floor(startSec));
        this.dom.rangeEndInput.value = String(Math.ceil(endSec));
        this.syncRangePreviewFromInputs();

        // Keep front camera checked by default; show HW4 pillar checkboxes if present in this event
        this.dom.camFront.checked = true;
        const hasPillars = event.segments?.some((seg) => seg.files?.left_pillar || seg.files?.right_pillar);
        if (this.dom.camLeftPillarWrap) this.dom.camLeftPillarWrap.style.display = hasPillars ? '' : 'none';
        if (this.dom.camRightPillarWrap) this.dom.camRightPillarWrap.style.display = hasPillars ? '' : 'none';
        if (!hasPillars) {
            if (this.dom.camLeftPillar) this.dom.camLeftPillar.checked = false;
            if (this.dom.camRightPillar) this.dom.camRightPillar.checked = false;
        }

        await this.checkHealth();
        this.showView('config');
        this.dom.modal.style.display = 'flex';
        setTimeout(() => this.dom.modal.classList.add('show'), 10);
    }

    closeModal() {
        this.stopComputerUseStream();
        this.dom.modal.classList.remove('show');
        if (this.dom.clipPreviewVideo) {
            this.dom.clipPreviewVideo.pause();
        }
        setTimeout(() => {
            this.dom.modal.style.display = 'none';
        }, 250);
    }

    showView(viewName) {
        this.dom.configView.style.display = viewName === 'config' ? 'block' : 'none';
        this.dom.progressView.style.display = viewName === 'progress' ? 'block' : 'none';
        this.dom.resultsView.style.display = viewName === 'results' ? 'block' : 'none';
    }

    parseExactSegmentEpochMs(segment) {
        const repFile = segment?.files?.front || segment?.files?.back || segment?.files?.left || segment?.files?.right;
        if (repFile && repFile.name) {
            const m = repFile.name.match(/(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})-(\d{2})/);
            if (m) {
                return new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}`).getTime();
            }
        }
        if (segment?.timestamp) {
            const [d, t] = segment.timestamp.split('_');
            const parts = (t || '00-00').split('-');
            const hh = parts[0] || '00';
            const mm = parts[1] || '00';
            const ss = parts[2] || '00';
            return new Date(`${d}T${hh}:${mm}:${ss}`).getTime();
        }
        return Date.now();
    }

    formatClockFromEventOffset(offsetSec) {
        const event = this.viewer.currentEvent;
        if (!event || !event.segments?.length) return '--:--:--';
        const starts = event.segmentStartTimes || [];
        let segIdx = 0;
        for (let i = 0; i < starts.length; i++) {
            if (offsetSec >= starts[i]) segIdx = i;
            else break;
        }
        const segBaseMs = this.parseExactSegmentEpochMs(event.segments[segIdx]);
        const delta = Math.max(0, offsetSec - (starts[segIdx] || 0));
        const d = new Date(segBaseMs + delta * 1000);
        const pad = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    }

    syncRangePreviewFromInputs() {
        const total = Math.max(1, this.viewer.continuousPlayer.getTotalDuration() || 60);
        let start = Math.max(0, Math.min(total - 1, Number(this.dom.rangeStartInput.value) || 0));
        let end = Math.max(start + 1, Math.min(total, Number(this.dom.rangeEndInput.value) || total));

        // Mirror back onto timeline selection handles
        if (this.viewer.videoControls.clipModeActive) {
            this.viewer.videoControls.clipStartTime = start;
            this.viewer.videoControls.clipEndTime = end;
            this.viewer.videoControls.updateClipSelection();
        }

        const dur = Math.max(0, end - start);
        this.dom.rangeDurationDisplay.textContent = this.viewer.videoControls.formatTime(dur);
        this.dom.rangeStartClock.textContent = this.formatClockFromEventOffset(start);
        this.dom.rangeEndClock.textContent = this.formatClockFromEventOffset(end);
    }

    getSelectedCameras() {
        const cams = [];
        if (this.dom.camFront.checked) cams.push('front');
        if (this.dom.camBack.checked) cams.push('back');
        if (this.dom.camLeft.checked) cams.push('left');
        if (this.dom.camRight.checked) cams.push('right');
        if (this.dom.camLeftPillar?.checked) cams.push('left_pillar');
        if (this.dom.camRightPillar?.checked) cams.push('right_pillar');
        return cams;
    }

    getSelectedProvider() {
        const checked = this.dom.providerCards?.querySelector('input[name="aiProvider"]:checked');
        return checked ? checked.value : 'codex';
    }

    async startAnalysis() {
        if (!this.serverOnline) {
            alert('本地服务未启动，请先在项目目录运行 node server.js');
            return;
        }
        const event = this.viewer.currentEvent;
        if (!event) return;

        const cameras = this.getSelectedCameras();
        if (cameras.length === 0) {
            alert('请至少勾选一个需要分析的摄像头（默认推荐前摄像头）');
            return;
        }

        const provider = this.getSelectedProvider();
        const model = (this.dom.modelOverride.value || '').trim();
        const customPrompt = (this.dom.customPrompt.value || '').trim();
        const reporterName = (this.dom.reporterName.value || '').trim();
        const reporterPhone = (this.dom.reporterPhone.value || '').trim();

        const totalDuration = this.viewer.continuousPlayer.getTotalDuration() || 60;
        const rangeStart = Math.max(0, Math.min(totalDuration - 1, Number(this.dom.rangeStartInput.value) || 0));
        const rangeEnd = Math.max(rangeStart + 1, Math.min(totalDuration, Number(this.dom.rangeEndInput.value) || totalDuration));

        // Persist user defaults locally
        fetch(this.apiUrl('/api/settings'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                defaultProvider: provider,
                defaultModel: model,
                reporterName,
                reporterPhone
            })
        }).catch(() => {});

        // Determine overlapping segments with ±15s padding so 10-15s original clipping never runs short at boundaries
        const padStart = Math.max(0, rangeStart - 15);
        const padEnd = Math.min(totalDuration, rangeEnd + 15);
        const segmentStarts = event.segmentStartTimes || [];
        const segmentDurs = event.segmentDurations || [];

        const selectedSegIndices = [];
        for (let i = 0; i < event.segments.length; i++) {
            const sStart = segmentStarts[i] ?? (i * 60);
            const sEnd = sStart + (segmentDurs[i] || 60);
            if (sEnd > padStart && sStart < padEnd) {
                selectedSegIndices.push(i);
            }
        }
        if (selectedSegIndices.length === 0) {
            alert('选定时间范围内没有找到对应的视频片段');
            return;
        }

        const firstSegIdx = selectedSegIndices[0];
        const firstSegOffset = segmentStarts[firstSegIdx] ?? (firstSegIdx * 60);
        const mergedBaseEpochMs = this.parseExactSegmentEpochMs(event.segments[firstSegIdx]);
        const rangeStartInMerged = Math.max(0, rangeStart - firstSegOffset);
        const rangeEndInMerged = Math.max(rangeStartInMerged + 1, rangeEnd - firstSegOffset);

        this.showView('progress');
        this.resetProgressUI();
        this.setProgress(2, '正在创建本地分析任务...');

        try {
            // 1. Create job
            const createResp = await fetch(this.apiUrl('/api/jobs'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    provider,
                    model,
                    cameras,
                    rangeStartInMerged,
                    rangeEndInMerged,
                    mergedBaseEpochMs,
                    customPrompt,
                    eventMeta: {
                        eventId: event.eventId,
                        eventType: event.eventType,
                        city: event.city || '',
                        street: event.street || '',
                        lat: event.lat ?? null,
                        lon: event.lon ?? null
                    }
                })
            });
            const createData = await createResp.json();
            if (!createResp.ok || !createData.jobId) {
                throw new Error(createData.error || '创建分析任务失败');
            }
            const jobId = createData.jobId;
            this.currentJob = { jobId, status: 'uploading', violations: [] };

            // 2. Attach original MP4 segments (zero-copy direct disk path in Tauri Desktop, or stream upload in Browser)
            const uploadQueue = [];
            for (const cam of cameras) {
                selectedSegIndices.forEach((segIdx, orderIdx) => {
                    const seg = event.segments[segIdx];
                    const file = seg?.files?.[cam];
                    if (file) {
                        uploadQueue.push({ cam, orderIdx, timestamp: seg.timestamp, file });
                    }
                });
            }

            if (uploadQueue.length === 0) {
                throw new Error('所选摄像头在当前时间范围内没有可用视频文件');
            }

            const allHaveLocalPaths = uploadQueue.every((item) => Boolean(item.file?.path));
            if (allHaveLocalPaths) {
                this.setProgress(8, `桌面端直连本地原片（共 ${uploadQueue.length} 个片段，零拷贝）...`);
                const attachResp = await fetch(this.apiUrl(`/api/jobs/${encodeURIComponent(jobId)}/attach-local`), {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        segments: uploadQueue.map((item) => ({
                            camera: item.cam,
                            index: item.orderIdx,
                            timestamp: item.timestamp,
                            filePath: item.file.path
                        }))
                    })
                });
                if (!attachResp.ok) {
                    const errJson = await attachResp.json().catch(() => ({}));
                    throw new Error(errJson.error || '直连本地原片失败');
                }
            } else {
                for (let i = 0; i < uploadQueue.length; i++) {
                    const item = uploadQueue[i];
                    const pct = 3 + Math.floor(((i + 1) / uploadQueue.length) * 6);
                    this.setProgress(pct, `正在传输原始录像片段 (${i + 1}/${uploadQueue.length}): ${item.file.name}...`);
                    const qs = new URLSearchParams({
                        camera: item.cam,
                        index: String(item.orderIdx),
                        timestamp: item.timestamp
                    });
                    const upResp = await fetch(this.apiUrl(`/api/jobs/${encodeURIComponent(jobId)}/upload?${qs}`), {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/octet-stream' },
                        body: item.file
                    });
                    if (!upResp.ok) {
                        const errJson = await upResp.json().catch(() => ({}));
                        throw new Error(errJson.error || `传输片段 ${item.file.name} 失败`);
                    }
                }
            }

            // 3. Subscribe to live progress SSE before starting
            this.subscribeJobProgress(jobId);

            // 4. Start analysis job
            const startResp = await fetch(this.apiUrl(`/api/jobs/${encodeURIComponent(jobId)}/start`), { method: 'POST' });
            if (!startResp.ok) {
                const errJson = await startResp.json().catch(() => ({}));
                throw new Error(errJson.error || '启动分析失败');
            }
        } catch (err) {
            this.stopJobSubscriptions();
            this.appendLog(`错误：${err.message}`);
            alert(`AI 分析启动失败：${err.message}`);
            this.showView('config');
        }
    }

    resetProgressUI() {
        this.dom.progressTitle.textContent = 'AI 违章分析进行中';
        this.dom.progressPercent.textContent = '0%';
        this.dom.progressBarFill.style.width = '0%';
        this.dom.progressMessage.textContent = '准备中...';
        this.dom.progressLogs.innerHTML = '';
        this.dom.cancelJobBtn.disabled = false;
    }

    setProgress(percent, message) {
        const clamped = Math.max(0, Math.min(100, Math.round(percent || 0)));
        this.dom.progressPercent.textContent = `${clamped}%`;
        this.dom.progressBarFill.style.width = `${clamped}%`;
        if (message) {
            this.dom.progressMessage.textContent = message;
            this.appendLog(message);
        }
    }

    appendLog(text) {
        const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
        const line = document.createElement('div');
        line.className = 'ai-log-line';
        line.textContent = `[${time}] ${text}`;
        this.dom.progressLogs.appendChild(line);
        this.dom.progressLogs.scrollTop = this.dom.progressLogs.scrollHeight;
    }

    stopJobSubscriptions() {
        if (this.eventSource) {
            this.eventSource.close();
            this.eventSource = null;
        }
        if (this.pollTimer) {
            clearInterval(this.pollTimer);
            this.pollTimer = null;
        }
    }

    subscribeJobProgress(jobId) {
        this.stopJobSubscriptions();
        const es = new EventSource(this.apiUrl(`/api/jobs/${encodeURIComponent(jobId)}/events`));
        this.eventSource = es;

        es.addEventListener('progress', (e) => {
            try {
                const data = JSON.parse(e.data);
                if (data.progress) {
                    this.setProgress(data.progress.percent, data.progress.message);
                }
            } catch {}
        });

        es.addEventListener('complete', (e) => {
            try {
                const jobData = JSON.parse(e.data);
                this.stopJobSubscriptions();
                this.onJobCompleted(jobData);
            } catch {}
        });

        es.addEventListener('failed', (e) => {
            try {
                const data = JSON.parse(e.data);
                this.stopJobSubscriptions();
                this.appendLog(`分析失败：${data.error}`);
                alert(`AI 分析失败：\n${data.error}`);
                this.showView('config');
            } catch {}
        });

        // Safety fallback poll in case SSE drops
        this.pollTimer = setInterval(async () => {
            try {
                const resp = await fetch(this.apiUrl(`/api/jobs/${encodeURIComponent(jobId)}`));
                if (!resp.ok) return;
                const jobData = await resp.json();
                if (jobData.status === 'completed') {
                    this.stopJobSubscriptions();
                    this.onJobCompleted(jobData);
                } else if (jobData.status === 'failed' || jobData.status === 'cancelled') {
                    this.stopJobSubscriptions();
                    if (jobData.status === 'failed') {
                        alert(`AI 分析失败：\n${jobData.error || '未知错误'}`);
                    }
                    this.showView('config');
                }
            } catch {}
        }, 4000);
    }

    async cancelRunningJob() {
        if (!this.currentJob?.jobId) return;
        this.dom.cancelJobBtn.disabled = true;
        this.appendLog('正在请求取消任务...');
        try {
            await fetch(this.apiUrl(`/api/jobs/${encodeURIComponent(this.currentJob.jobId)}/cancel`), { method: 'POST' });
        } catch {}
        this.stopJobSubscriptions();
        this.showView('config');
    }

    onJobCompleted(jobData) {
        this.currentJob = jobData;
        this.showView('results');
        this.renderResultsView();
    }

    renderResultsView() {
        const violations = this.currentJob?.violations || [];
        this.dom.violationTabs.innerHTML = '';

        if (violations.length === 0) {
            this.dom.noViolationsBox.style.display = 'block';
            this.dom.violationDetail.style.display = 'none';
            this.selectedViolationId = null;
            return;
        }

        this.dom.noViolationsBox.style.display = 'none';
        this.dom.violationDetail.style.display = 'grid';

        if (!this.selectedViolationId || !violations.some((v) => v.violationId === this.selectedViolationId)) {
            this.selectedViolationId = violations[0].violationId;
        }

        violations.forEach((v) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `ai-vtab ${v.violationId === this.selectedViolationId ? 'active' : ''}`;
            const plateTag = v.plateNumber ? v.plateNumber : '车牌待核对';
            btn.textContent = `#${v.index} · ${plateTag} · ${v.violationType.slice(0, 10)}`;
            btn.addEventListener('click', () => {
                this.selectedViolationId = v.violationId;
                this.renderResultsView();
            });
            this.dom.violationTabs.appendChild(btn);
        });

        const active = violations.find((v) => v.violationId === this.selectedViolationId);
        if (active) {
            this.renderViolationDetail(active);
        }
    }

    getActiveViolation() {
        return (this.currentJob?.violations || []).find((v) => v.violationId === this.selectedViolationId) || null;
    }

    renderViolationDetail(v) {
        // Video preview
        const cacheBust = `t=${Date.now()}`;
        const clipFullUrl = this.apiUrl(v.clip.url);
        this.dom.clipPreviewVideo.src = `${clipFullUrl}?${cacheBust}`;
        const mb = (v.clip.sizeBytes / (1024 * 1024)).toFixed(2);
        this.dom.clipSpecBadge.textContent =
            `原片无处理 · ${v.clip.duration}s · ${v.clip.width}×${v.clip.height} · ${v.clip.codec.toUpperCase()} · ${mb}MB`;

        this.dom.recutStartInput.value = String(v.clipStartSec);
        this.dom.recutDurInput.value = String(Math.min(15, Math.max(10, Number(v.clip.duration) || 12.5)));
        this.dom.downloadClipLink.href = `${clipFullUrl}?download=1`;
        this.dom.downloadClipLink.download = `深圳随手拍_${v.plateNumber || v.violationId}_原片.mp4`;

        // 3 Screenshots
        this.dom.screenshotsGrid.innerHTML = '';
        (v.screenshots || []).forEach((s) => {
            const shotFullUrl = this.apiUrl(s.url);
            const card = document.createElement('div');
            card.className = 'ai-shot-card';
            card.innerHTML = `
                <div class="ai-shot-meta">
                    <span class="ai-shot-role">图${s.index} · ${this.escapeHtml(s.role || '关键帧')}</span>
                    <span class="ai-shot-time">${this.escapeHtml(s.wallClock || `t=${s.timestampSec}s`)}</span>
                </div>
                <div class="ai-shot-img-wrap" title="点击放大查看车牌清晰度">
                    <img src="${shotFullUrl}" alt="截图${s.index}" />
                </div>
                <div class="ai-shot-actions">
                    <button type="button" class="ai-mini-btn js-recapture">用当前视频帧替换</button>
                    <a class="ai-mini-btn" href="${shotFullUrl.split('?')[0]}?download=1" download="${this.escapeHtml(s.fileName)}">下载原图</a>
                </div>
            `;
            card.querySelector('.ai-shot-img-wrap').addEventListener('click', () => {
                this.openLightbox(shotFullUrl, `图${s.index} · ${s.role || ''} · ${s.wallClock || ''} (${s.width}×${s.height})`);
            });
            card.querySelector('.js-recapture').addEventListener('click', () => {
                this.recaptureScreenshotFromPreview(v.violationId, s.index);
            });
            this.dom.screenshotsGrid.appendChild(card);
        });

        // Review notes
        if (v.reviewNotes) {
            this.dom.reviewNotesBanner.style.display = 'block';
            this.dom.reviewNotesBanner.textContent = `复核提示（${v.cameraLabel} · 置信度 ${v.confidence}）：${v.reviewNotes}`;
        } else {
            this.dom.reviewNotesBanner.style.display = 'none';
        }

        // Editable Shenzhen report form
        this.ensureOptionExists(this.dom.szViolationType, v.violationType);
        this.dom.szViolationType.value = v.violationType || '';
        this.dom.szPlateNumber.value = v.plateNumber || '';
        this.dom.szPlateNumber.classList.toggle('needs-check', !v.plateNumber || v.plateNumber.includes('?'));
        this.dom.szPlateColor.value = v.plateColor || '未知';
        this.dom.szViolationTime.value = v.violationTime || '';
        this.dom.szVehicleDesc.value = v.vehicleDescription || '';
        this.dom.szLocation.value = v.location || '';
        this.dom.szDescription.value = v.description || '';
        this.dom.szSaveStatus.textContent = '';

        // Download ZIP link
        if (v.zipUrl) {
            this.dom.szDownloadZipBtn.href = this.apiUrl(v.zipUrl);
            this.dom.szDownloadZipBtn.download = v.zipName || `深圳随手拍_${v.violationId}.zip`;
            this.dom.szDownloadZipBtn.style.display = 'inline-flex';
        } else {
            this.dom.szDownloadZipBtn.style.display = 'none';
        }

        // Mobile QR link
        this.dom.szMobileUrlLink.href = v.mobileUrl;
        this.dom.szMobileUrlLink.textContent = v.mobileUrl;
        if (this.dom.szQrBox.style.display !== 'none') {
            this.renderQrCode(v.mobileUrl);
        }

        this.dom.szAssistFeedback.style.display = 'none';
        if (this.dom.szCuProviderSelect && this.currentJob?.provider) {
            this.dom.szCuProviderSelect.value = this.currentJob.provider;
        }
    }

    ensureOptionExists(selectEl, value) {
        if (!selectEl || !value) return;
        const exists = Array.from(selectEl.options).some((o) => o.value === value);
        if (!exists) {
            const opt = document.createElement('option');
            opt.value = value;
            opt.textContent = value;
            selectEl.insertBefore(opt, selectEl.firstChild);
        }
    }

    async saveCurrentViolationForm(silent = false) {
        const v = this.getActiveViolation();
        if (!v || !this.currentJob) return null;

        const payload = {
            violationType: this.dom.szViolationType.value,
            plateNumber: this.dom.szPlateNumber.value.trim().toUpperCase(),
            plateColor: this.dom.szPlateColor.value,
            violationTime: this.dom.szViolationTime.value.trim(),
            vehicleDescription: this.dom.szVehicleDesc.value.trim(),
            location: this.dom.szLocation.value.trim(),
            description: this.dom.szDescription.value.trim(),
            reporterName: this.dom.reporterName.value.trim(),
            reporterPhone: this.dom.reporterPhone.value.trim()
        };

        const resp = await fetch(
            this.apiUrl(`/api/jobs/${encodeURIComponent(this.currentJob.jobId)}/violations/${encodeURIComponent(v.violationId)}`),
            {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            }
        );
        const data = await resp.json();
        if (!resp.ok || !data.violation) {
            throw new Error(data.error || '保存失败');
        }
        this.replaceViolationInJob(data.violation);
        if (!silent) {
            this.dom.szSaveStatus.textContent = '✓ 已保存并同步更新 ZIP 材料包';
            this.renderResultsView();
        }
        return data.violation;
    }

    replaceViolationInJob(updated) {
        if (!this.currentJob?.violations) return;
        const idx = this.currentJob.violations.findIndex((item) => item.violationId === updated.violationId);
        if (idx >= 0) this.currentJob.violations[idx] = updated;
        else this.currentJob.violations.push(updated);
    }

    async recaptureScreenshotFromPreview(violationId, shotIndex) {
        if (!this.currentJob) return;
        const offsetInClipSec = Number(this.dom.clipPreviewVideo?.currentTime || 0);
        try {
            const resp = await fetch(
                this.apiUrl(`/api/jobs/${encodeURIComponent(this.currentJob.jobId)}/violations/${encodeURIComponent(violationId)}/recapture`),
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ shotIndex, offsetInClipSec })
                }
            );
            const data = await resp.json();
            if (!resp.ok || !data.violation) throw new Error(data.error || '替换截图失败');
            this.replaceViolationInJob(data.violation);
            this.renderViolationDetail(data.violation);
            this.showAssistFeedback(`已用原片 ${offsetInClipSec.toFixed(2)}s 处的原始高清帧替换「图${shotIndex}」，并更新了材料包。`, 'info');
        } catch (err) {
            alert(`替换截图失败：${err.message}`);
        }
    }

    async recutCurrentViolation() {
        const v = this.getActiveViolation();
        if (!v || !this.currentJob) return;

        const clipStartSec = Math.max(0, Number(this.dom.recutStartInput.value) || 0);
        const durationSec = Math.min(15, Math.max(10, Number(this.dom.recutDurInput.value) || 12.5));
        this.dom.recutBtn.disabled = true;
        this.dom.recutBtn.textContent = '截取中...';

        try {
            const resp = await fetch(
                this.apiUrl(`/api/jobs/${encodeURIComponent(this.currentJob.jobId)}/violations/${encodeURIComponent(v.violationId)}/recut`),
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ clipStartSec, durationSec })
                }
            );
            const data = await resp.json();
            if (!resp.ok || !data.violation) throw new Error(data.error || '重新截取失败');
            this.replaceViolationInJob(data.violation);
            this.renderViolationDetail(data.violation);
            this.showAssistFeedback(`已重新无损截取原片（实际时长 ${data.violation.clip.duration} 秒，无后期处理）。`, 'info');
        } catch (err) {
            alert(`重新截取失败：${err.message}`);
        } finally {
            this.dom.recutBtn.disabled = false;
            this.dom.recutBtn.textContent = '重新无损截取';
        }
    }

    async extractManualViolation() {
        if (!this.currentJob) return;
        const cam = this.currentJob.cameras?.[0] || 'front';
        const rStart = Number(this.currentJob.rangeStartInMerged || 0);
        const rEnd = Number(this.currentJob.rangeEndInMerged || (rStart + 15));
        const defaultCenter = Number(((rStart + rEnd) / 2).toFixed(1));
        const input = prompt(
            `请输入已拼接原片中的违章中心秒数（可选区间约 ${rStart.toFixed(1)}s ~ ${rEnd.toFixed(1)}s，将在前后无损截取 10-15 秒原片及 3 张高清原图）：`,
            String(defaultCenter)
        );
        if (input === null) return;
        const centerSec = Math.max(0, Number(input) || defaultCenter);

        try {
            const resp = await fetch(this.apiUrl(`/api/jobs/${encodeURIComponent(this.currentJob.jobId)}/manual-violation`), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ camera: cam, centerSec })
            });
            const data = await resp.json();
            if (!resp.ok || !data.violation) throw new Error(data.error || '手动截取失败');
            this.replaceViolationInJob(data.violation);
            this.selectedViolationId = data.violation.violationId;
            this.renderResultsView();
        } catch (err) {
            alert(`手动截取失败：${err.message}`);
        }
    }

    async openCurrentFolder() {
        const v = this.getActiveViolation();
        if (!v || !this.currentJob) return;
        await this.saveCurrentViolationForm(true).catch(() => {});
        const resp = await fetch(
            this.apiUrl(`/api/jobs/${encodeURIComponent(this.currentJob.jobId)}/violations/${encodeURIComponent(v.violationId)}/open-folder`),
            { method: 'POST' }
        );
        const data = await resp.json();
        this.showAssistFeedback(
            data.ok ? `已在 Finder 打开证据目录：${data.bundleDir}` : `目录路径：${data.bundleDir}`,
            'info'
        );
    }

    async copyCurrentReportText() {
        const v = await this.saveCurrentViolationForm(true).catch(() => this.getActiveViolation());
        if (!v) return;
        try {
            await navigator.clipboard.writeText(v.reportText || '');
            this.showAssistFeedback('已将最新深圳随手拍举报信息复制到剪贴板，可直接粘贴到「随手e拍」。', 'success');
        } catch {
            this.showAssistFeedback('浏览器剪贴板受限，请点击「微信随手e拍半自动填表」由本地服务写入系统剪贴板。', 'warning');
        }
    }

    async triggerUploadAssist(mode) {
        const v = this.getActiveViolation();
        if (!v || !this.currentJob) return;

        try {
            await this.saveCurrentViolationForm(true);
            this.showAssistFeedback(
                mode === 'wechat' ? '正在唤起 Mac 微信并定位「随手e拍」窗口与材料目录...' : '正在连接网页并执行半自动填表与附件挂载...',
                'info'
            );

            const body = {
                mode,
                reporterName: this.dom.reporterName.value.trim(),
                reporterPhone: this.dom.reporterPhone.value.trim()
            };
            if (mode === 'web') {
                body.portalUrl = this.dom.szPortalUrlInput.value.trim();
                body.cdpPort = Number(this.dom.szCdpPortInput.value || 9222);
            }

            const resp = await fetch(
                this.apiUrl(`/api/jobs/${encodeURIComponent(this.currentJob.jobId)}/violations/${encodeURIComponent(v.violationId)}/upload-assist`),
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(body)
                }
            );
            const data = await resp.json();
            if (!resp.ok) throw new Error(data.error || '操作失败');

            const tone = (data.mode === 'wechat_not_installed' || data.mode === 'web_auth_required') ? 'warning' : 'success';
            this.showAssistFeedback(data.message || '已完成半自动填表准备，请核对后手动点击提交。', tone);
        } catch (err) {
            this.showAssistFeedback(`半自动对接提示：${err.message}`, 'warning');
        }
    }

    toggleQrPanel() {
        const v = this.getActiveViolation();
        if (!v) return;
        const visible = this.dom.szQrBox.style.display !== 'none';
        if (visible) {
            this.dom.szQrBox.style.display = 'none';
            return;
        }
        this.dom.szQrBox.style.display = 'flex';
        this.renderQrCode(v.mobileUrl);
    }

    async toggleComputerUsePanel() {
        const visible = this.dom.szCuBox.style.display !== 'none';
        if (visible) {
            this.dom.szCuBox.style.display = 'none';
            return;
        }
        this.dom.szCuBox.style.display = 'block';
        await this.refreshComputerUseStatus();
    }

    async refreshComputerUseStatus() {
        if (!this.dom.szCuStatusLine) return;
        this.dom.szCuStatusLine.textContent = '正在扫描当前桌面窗口与 macOS 权限...';
        try {
            const resp = await fetch(this.apiUrl('/api/computer-use/status'), { cache: 'no-store' });
            const data = await resp.json();
            if (!resp.ok || !data.ok) throw new Error(data.error || '查询失败');

            const st = data.status || {};
            const perms = st.permissions || {};
            const permText = st.driver === 'agent-desktop'
                ? `驱动: agent-desktop | 辅助功能: ${perms.accessibility || '未知'} | 录屏: ${perms.screenRecording || '未知'}`
                : `驱动: macOS 原生兜底（请确保终端已授予辅助功能与录屏权限）`;
            const wechatNote = st.wechatInstalled
                ? '✅ 已检测到桌面微信'
                : '⚠️ 当前电脑未装 Mac 微信（可在装有微信的电脑上运行，或选择 iPhone 镜像/浏览器窗口）';
            this.dom.szCuStatusLine.textContent = `${permText} · ${wechatNote}`;

            const windows = Array.isArray(data.windows) ? data.windows : [];
            const prevVal = this.dom.szCuWindowSelect.value;
            this.dom.szCuWindowSelect.innerHTML = windows.map((w) => {
                const label = `${w.appName}${w.title && w.title !== w.appName ? ` — ${w.title}` : ''} (${w.bounds.width}×${w.bounds.height})`;
                return `<option value="${this.escapeHtml(w.id)}">${this.escapeHtml(label)}</option>`;
            }).join('');
            if (prevVal && windows.some((w) => w.id === prevVal)) {
                this.dom.szCuWindowSelect.value = prevVal;
            }
        } catch (err) {
            this.dom.szCuStatusLine.textContent = `检测桌面状态失败：${err.message}`;
        }
    }

    stopComputerUseStream() {
        if (this.cuEventSource) {
            this.cuEventSource.close();
            this.cuEventSource = null;
        }
    }

    async startComputerUse(isResume = false) {
        const v = this.getActiveViolation();
        if (!v || !this.currentJob) return;

        try {
            await this.saveCurrentViolationForm(true);
        } catch {}

        const provider = this.dom.szCuProviderSelect?.value || this.currentJob.provider || 'codex';
        const windowId = this.dom.szCuWindowSelect?.value || '';
        const maxSteps = Math.max(4, Math.min(30, Number(this.dom.szCuMaxSteps?.value || 18)));

        this.dom.szCuLiveStage.style.display = 'grid';
        this.dom.szCuStartBtn.disabled = true;
        this.dom.szCuResumeBtn.style.display = 'none';
        this.dom.szCuStopBtn.style.display = 'inline-flex';
        this.dom.szCuStopBtn.disabled = false;
        if (!isResume) {
            this.dom.szCuLogs.innerHTML = '';
            this.dom.szCuCompletedChips.innerHTML = '';
            this.dom.szCuClickMarker.style.display = 'none';
        }
        this.dom.szCuLiveStatusText.textContent = '正在启动 Computer Use 自动填表并上传...';

        try {
            const resp = await fetch(
                this.apiUrl(`/api/jobs/${encodeURIComponent(this.currentJob.jobId)}/violations/${encodeURIComponent(v.violationId)}/computer-use/start`),
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        provider,
                        model: (this.dom.modelOverride?.value || '').trim(),
                        windowId,
                        maxSteps,
                        reporterName: this.dom.reporterName?.value?.trim() || '',
                        reporterPhone: this.dom.reporterPhone?.value?.trim() || '',
                        resumeFromSessionId: isResume ? this.cuSessionId : undefined
                    })
                }
            );
            const data = await resp.json();
            if (!resp.ok || !data.sessionId) {
                throw new Error(data.error || '启动 Computer Use 失败');
            }
            this.cuSessionId = data.sessionId;
            this.subscribeComputerUseEvents(data.sessionId);
        } catch (err) {
            this.dom.szCuStartBtn.disabled = false;
            this.dom.szCuStopBtn.style.display = 'none';
            this.showAssistFeedback(`Computer Use 启动失败：${err.message}`, 'warning');
        }
    }

    subscribeComputerUseEvents(sessionId) {
        this.stopComputerUseStream();
        const es = new EventSource(this.apiUrl(`/api/computer-use/${encodeURIComponent(sessionId)}/events`));
        this.cuEventSource = es;

        const appendCuLog = (msg) => {
            if (!msg) return;
            const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
            const line = document.createElement('div');
            line.className = 'ai-log-line';
            line.textContent = `[${time}] ${msg}`;
            this.dom.szCuLogs.appendChild(line);
            this.dom.szCuLogs.scrollTop = this.dom.szCuLogs.scrollHeight;
        };

        const renderCompletedChips = (items) => {
            if (!Array.isArray(items) || items.length === 0) return;
            this.dom.szCuCompletedChips.innerHTML = items
                .map((item) => `<span class="ai-cu-chip">✓ ${this.escapeHtml(item)}</span>`)
                .join('');
        };

        es.addEventListener('screenshot', (e) => {
            try {
                const payload = JSON.parse(e.data);
                if (payload.session?.latestImageUrl) {
                    this.dom.szCuLiveImg.src = this.apiUrl(payload.session.latestImageUrl);
                    this.dom.szCuClickMarker.style.display = 'none';
                }
                if (payload.message) {
                    this.dom.szCuLiveStatusText.textContent = payload.message;
                    appendCuLog(payload.message);
                }
            } catch {}
        });

        es.addEventListener('step', (e) => {
            try {
                const payload = JSON.parse(e.data);
                if (payload.session?.latestImageUrl) {
                    this.dom.szCuLiveImg.src = this.apiUrl(payload.session.latestImageUrl);
                }
                if (Number.isFinite(payload.xNorm) && Number.isFinite(payload.yNorm) &&
                    ['click', 'click_and_paste', 'scroll'].includes(payload.action)) {
                    this.dom.szCuClickMarker.style.display = 'block';
                    this.dom.szCuClickMarker.style.left = `${(payload.xNorm / 10).toFixed(1)}%`;
                    this.dom.szCuClickMarker.style.top = `${(payload.yNorm / 10).toFixed(1)}%`;
                }
                const summary = payload.note || payload.message || payload.thought;
                if (summary) {
                    this.dom.szCuLiveStatusText.textContent = summary;
                    appendCuLog(summary);
                }
                renderCompletedChips(payload.completedItems);
            } catch {}
        });

        es.addEventListener('done', (e) => {
            try {
                const sess = JSON.parse(e.data);
                this.stopComputerUseStream();
                this.dom.szCuStartBtn.disabled = false;
                this.dom.szCuStopBtn.style.display = 'none';
                this.dom.szCuResumeBtn.style.display = sess.status === 'paused_need_user' ? 'inline-flex' : 'none';
                if (sess.latestImageUrl) this.dom.szCuLiveImg.src = this.apiUrl(sess.latestImageUrl);
                renderCompletedChips(sess.completedItems);
                this.dom.szCuLiveStatusText.textContent = sess.message || '执行完成';
                appendCuLog(sess.message || '执行完成');
                const tone = sess.status === 'ready_for_submit' ? 'success' : 'warning';
                this.showAssistFeedback(sess.message || 'Computer Use 执行结束，请在目标窗口核对并提交。', tone);
            } catch {}
        });

        es.addEventListener('failed', (e) => {
            try {
                const sess = JSON.parse(e.data);
                this.stopComputerUseStream();
                this.dom.szCuStartBtn.disabled = false;
                this.dom.szCuStopBtn.style.display = 'none';
                this.dom.szCuResumeBtn.style.display = 'inline-flex';
                const errText = sess.error || sess.message || 'Computer Use 中断';
                this.dom.szCuLiveStatusText.textContent = errText;
                appendCuLog(`异常：${errText}`);
                this.showAssistFeedback(`Computer Use 已停止：${errText}`, 'warning');
            } catch {}
        });
    }

    async stopComputerUse() {
        if (!this.cuSessionId) return;
        this.dom.szCuStopBtn.disabled = true;
        try {
            await fetch(this.apiUrl(`/api/computer-use/${encodeURIComponent(this.cuSessionId)}/cancel`), { method: 'POST' });
        } catch {}
        this.stopComputerUseStream();
        this.dom.szCuStartBtn.disabled = false;
        this.dom.szCuStopBtn.style.display = 'none';
        this.dom.szCuResumeBtn.style.display = 'inline-flex';
        this.dom.szCuLiveStatusText.textContent = '已手动停止 Computer Use';
    }

    renderQrCode(url) {
        this.dom.szQrCanvas.innerHTML = '';
        if (typeof window.qrcode === 'function') {
            try {
                const qr = window.qrcode(0, 'M');
                qr.addData(url);
                qr.make();
                this.dom.szQrCanvas.innerHTML = qr.createSvgTag(4, 2);
                return;
            } catch {}
        }
        this.dom.szQrCanvas.innerHTML = '<div class="ai-qr-fallback">离线模式<br>请复制右侧链接</div>';
    }

    showAssistFeedback(message, tone = 'info') {
        this.dom.szAssistFeedback.style.display = 'block';
        this.dom.szAssistFeedback.className = `ai-alert ${tone}`;
        this.dom.szAssistFeedback.textContent = message;
    }

    openLightbox(src, caption) {
        this.dom.lightboxImg.src = src;
        this.dom.lightboxCaption.textContent = caption || '';
        this.dom.lightbox.style.display = 'flex';
        setTimeout(() => this.dom.lightbox.classList.add('show'), 10);
    }

    closeLightbox() {
        this.dom.lightbox.classList.remove('show');
        setTimeout(() => {
            this.dom.lightbox.style.display = 'none';
            this.dom.lightboxImg.src = '';
        }, 200);
    }

    escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }
}

window.ViolationReportAssistant = ViolationReportAssistant;
