/* AI Traffic Violation Detection & Shenzhen Suishoupai Report Assistant */

class ViolationReportAssistant {
    constructor(viewer) {
        this.viewer = viewer;
        this.apiBase = '';
        this.edition = 'direct'; // 'direct' | 'mas'
        this.editionInfo = null;
        this.tauriServerInfo = null;
        this.tauriServerError = null;
        this.lastFetchError = null;
        this.health = null;
        this.masAbortController = null;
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
            directProviderSection: document.getElementById('aiDirectProviderSection'),
            masApiSection: document.getElementById('aiMasApiSection'),
            masHttpFields: document.getElementById('aiMasHttpFields'),
            masApiBaseUrl: document.getElementById('masApiBaseUrl'),
            masApiKey: document.getElementById('masApiKey'),
            masApiModel: document.getElementById('masApiModel'),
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
            szUploadPanelTitle: document.getElementById('szUploadPanelTitle'),
            szMasExportDirBtn: document.getElementById('szMasExportDirBtn'),
            szDirectAutomationRow: document.getElementById('szDirectAutomationRow'),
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
        this.dom.szMasExportDirBtn?.addEventListener('click', () => this.exportMasBundleToSelectedFolder());
        this.dom.szCopyTextBtn?.addEventListener('click', () => this.copyCurrentReportText());

        document.querySelectorAll('input[name="masMode"]').forEach((r) => {
            r.addEventListener('change', () => {
                if (this.dom.masHttpFields) {
                    this.dom.masHttpFields.style.display = this.getSelectedMasMode() === 'http_api' ? 'block' : 'none';
                }
            });
        });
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

    getTauriInvoke() {
        return window.__TAURI__?.core?.invoke
            || window.__TAURI__?.invoke
            || window.__TAURI__?.tauri?.invoke
            || window.__TAURI_INTERNALS__?.invoke
            || null;
    }

    isTauriRuntime() {
        return Boolean(window.__TAURI__ || window.__TAURI_INTERNALS__);
    }

    toPreviewUrl(localPath) {
        if (!localPath) return '';
        const convert = window.__TAURI__?.core?.convertFileSrc || window.__TAURI__?.tauri?.convertFileSrc;
        return typeof convert === 'function' ? convert(localPath) : localPath;
    }

    getSelectedMasMode() {
        const checked = document.querySelector('input[name="masMode"]:checked');
        return checked ? checked.value : 'http_api';
    }

    getDefaultViolationTypes() {
        return [
            '实线变道/压实线行驶',
            '加塞/穿插等候车辆',
            '违反交通信号灯通行（闯红灯）',
            '不按导向车道行驶',
            '违法占用应急车道',
            '违法占用公交专用道',
            '逆向行驶',
            '违法停车',
            '违规掉头/转弯',
            '未礼让行人',
            '压导流线行驶',
            '车窗抛物',
            '其他交通违法行为'
        ];
    }

    applyEditionUI() {
        const isMas = this.edition === 'mas';
        if (this.dom.directProviderSection) this.dom.directProviderSection.style.display = isMas ? 'none' : 'block';
        if (this.dom.masApiSection) this.dom.masApiSection.style.display = isMas ? 'block' : 'none';
        if (this.dom.szDirectAutomationRow) this.dom.szDirectAutomationRow.style.display = isMas ? 'none' : 'flex';
        if (this.dom.szMasExportDirBtn) this.dom.szMasExportDirBtn.style.display = isMas ? 'inline-flex' : 'none';
        if (this.dom.szOpenFinderBtn) this.dom.szOpenFinderBtn.style.display = isMas ? 'none' : 'inline-flex';
        if (this.dom.szDownloadZipBtn && isMas) this.dom.szDownloadZipBtn.style.display = 'none';
        if (this.dom.szUploadPanelTitle) {
            this.dom.szUploadPanelTitle.textContent = isMas
                ? '📤 深圳随手拍取证材料导出（App Store 沙箱安全版）'
                : '📤 深圳随手拍材料包与半自动提交（提交前由你确认）';
        }
        if (isMas) {
            // Restore saved MAS HTTP API config
            try {
                const saved = JSON.parse(localStorage.getItem('tdashcam_mas_ai_cfg') || '{}');
                if (this.dom.masApiBaseUrl && !this.dom.masApiBaseUrl.value) {
                    this.dom.masApiBaseUrl.value = saved.baseUrl || 'https://api.openai.com/v1';
                }
                if (this.dom.masApiKey && !this.dom.masApiKey.value) {
                    this.dom.masApiKey.value = saved.apiKey || '';
                }
                if (this.dom.masApiModel && !this.dom.masApiModel.value) {
                    this.dom.masApiModel.value = saved.model || 'gpt-4o-mini';
                }
            } catch {}
            if (this.dom.szViolationType && this.dom.szViolationType.options.length === 0) {
                this.dom.szViolationType.innerHTML = this.getDefaultViolationTypes()
                    .map((t) => `<option value="${this.escapeHtml(t)}">${this.escapeHtml(t)}</option>`)
                    .join('');
            }
        }
    }

    async resolveApiBase() {
        const invoke = this.getTauriInvoke();
        if (typeof invoke === 'function') {
            try {
                const ed = await invoke('get_app_edition');
                if (ed && ed.edition) {
                    this.edition = ed.edition;
                    this.editionInfo = ed;
                }
            } catch {}

            this.applyEditionUI();
            if (this.edition === 'mas') {
                this.apiBase = '';
                this.tauriServerError = null;
                return '';
            }

            try {
                const info = await invoke('get_ai_server_info');
                this.tauriServerInfo = info || null;
                if (info?.url) {
                    this.apiBase = info.url.replace(/\/$/, '');
                    if (info.running === false) {
                        this.tauriServerError = info.error || info.log_tail || '内置 AI 伴生服务进程已退出';
                    } else {
                        this.tauriServerError = null;
                    }
                    return this.apiBase;
                }
                this.tauriServerError = info?.error || '桌面端内置 AI 服务未启动';
            } catch (e) {
                this.tauriServerError = e?.message || String(e);
            }
        }
        this.applyEditionUI();
        this.apiBase = '';
        return this.apiBase;
    }

    async checkHealth() {
        this.lastFetchError = null;
        await this.resolveApiBase();
        if (this.edition === 'mas') {
            this.serverOnline = Boolean(this.editionInfo?.bundled_ffmpeg);
            if (this.dom.serverStatusBar) {
                this.dom.serverStatusBar.className = `ai-server-status ${this.serverOnline ? 'online' : 'offline'}`;
                this.dom.serverStatusBar.textContent = this.serverOnline
                    ? 'Mac App Store 沙箱版 · 内置签名 FFmpeg 无损取证就绪（支持 HTTP 视觉 API 或离线直截）'
                    : 'Mac App Store 沙箱版 · 未检测到内置 FFmpeg';
            }
            if (this.dom.offlineNotice) {
                this.dom.offlineNotice.style.display = this.serverOnline ? 'none' : 'block';
                this.dom.offlineNotice.textContent = '应用包内未找到内置 FFmpeg 组件，请重新安装应用。';
            }
            if (this.dom.startAnalysisBtn) {
                this.dom.startAnalysisBtn.disabled = !this.serverOnline;
            }
            return;
        }

        const inTauri = this.isTauriRuntime();
        if (inTauri && !this.apiBase) {
            this.serverOnline = false;
            this.health = null;
            this.applyOfflineUI();
            return;
        }

        const maxAttempts = inTauri ? 8 : 1;
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
            try {
                const resp = await fetch(this.apiUrl('/api/health'), { cache: 'no-store' });
                if (!resp.ok) throw new Error('HTTP ' + resp.status);
                const data = await resp.json();
                this.health = data;
                this.serverOnline = true;
                this.tauriServerError = null;
                this.lastFetchError = null;
                this.applyHealthToUI(data);
                return;
            } catch (err) {
                this.lastFetchError = err?.message || String(err);
                if (attempt < maxAttempts - 1) {
                    await new Promise((r) => setTimeout(r, 500));
                }
            }
        }

        if (inTauri) {
            const invoke = this.getTauriInvoke();
            if (typeof invoke === 'function') {
                try {
                    const latestInfo = await invoke('get_ai_server_info');
                    if (latestInfo) {
                        this.tauriServerInfo = latestInfo;
                        if (latestInfo.error) {
                            this.tauriServerError = latestInfo.error;
                        } else if (!latestInfo.running) {
                            this.tauriServerError = latestInfo.log_tail
                                ? `伴生服务进程已退出：${latestInfo.log_tail}`
                                : '伴生服务进程启动后已退出';
                        } else if (this.lastFetchError) {
                            this.tauriServerError = `服务进程运行中，但界面请求 ${this.apiBase}/api/health 失败（${this.lastFetchError}）`;
                        }
                    }
                } catch {}
            }
        }

        this.serverOnline = false;
        this.health = null;
        this.applyOfflineUI();
    }

    async restartDesktopServer() {
        const btn = document.getElementById('aiRestartServerBtn');
        if (btn) {
            btn.disabled = true;
            btn.textContent = '正在重启并检测...';
        }
        try {
            const invoke = this.getTauriInvoke();
            if (typeof invoke === 'function') {
                const info = await invoke('restart_ai_server');
                this.tauriServerInfo = info || null;
                await new Promise((r) => setTimeout(r, 400));
            }
        } catch (e) {
            this.tauriServerError = e?.message || String(e);
        }
        await this.checkHealth();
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
            if (this.isTauriRuntime()) {
                const reason = this.tauriServerError
                    || (this.lastFetchError ? `连接本地伴生服务失败：${this.lastFetchError}` : '请确认本机已安装 Node.js 18+');
                const info = this.tauriServerInfo || {};
                const diagLines = [
                    info.url ? `服务地址: ${info.url}` : null,
                    info.running !== undefined ? `进程状态: ${info.running ? '运行中' : '未运行'}` : null,
                    info.node_path ? `Node 路径: ${info.node_path}` : null,
                    info.script_path ? `脚本路径: ${info.script_path}` : null,
                    info.log_path ? `日志文件: ${info.log_path}` : null,
                    this.lastFetchError ? `健康检查异常: ${this.lastFetchError}` : null,
                    info.log_tail ? `最近日志:\n${info.log_tail}` : null
                ].filter(Boolean);
                const diagHtml = diagLines.length > 0
                    ? `<details class="ai-diag-details"><summary>查看启动诊断信息</summary><pre class="ai-diag-pre">${this.escapeHtml(diagLines.join('\n'))}</pre></details>`
                    : '';
                this.dom.offlineNotice.innerHTML = `
                    <div class="ai-offline-row">
                        <div class="ai-offline-msg">桌面端内置 AI 服务未能就绪（${this.escapeHtml(reason)}）。</div>
                        <button type="button" id="aiRestartServerBtn" class="ai-retry-btn">🔄 重启服务并重新检测</button>
                    </div>
                    ${diagHtml}
                `;
                document.getElementById('aiRestartServerBtn')?.addEventListener('click', () => this.restartDesktopServer());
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
        if (this.edition === 'mas') {
            return this.startMasSandboxAnalysis();
        }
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
        if (this.edition === 'mas') {
            if (this.masAbortController) this.masAbortController.abort();
            this.showView('config');
            return;
        }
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

        if (this.edition === 'mas') {
            Object.assign(v, {
                violationType: payload.violationType,
                plateNumber: payload.plateNumber,
                plateColor: payload.plateColor,
                violationTime: payload.violationTime,
                vehicleDescription: payload.vehicleDescription,
                location: payload.location,
                description: payload.description
            });
            v.reportText = this.buildClientReportText(v, payload.reporterName, payload.reporterPhone);
            if (!silent) {
                this.dom.szSaveStatus.textContent = '✓ 已更新举报信息（点击下方按钮保存到文件夹）';
                this.renderResultsView();
            }
            return v;
        }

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
        if (this.edition === 'mas') {
            const v = this.getActiveViolation();
            const invoke = this.getTauriInvoke();
            const targetShot = v?.screenshots?.find((s) => s.index === shotIndex);
            if (!v || !targetShot || !invoke) return;
            try {
                const res = await invoke('mas_extract_original_screenshot', {
                    sourcePath: v.clip.localPath,
                    timestampSec: offsetInClipSec,
                    outputPath: targetShot.localPath
                });
                targetShot.offsetInClipSec = Number(offsetInClipSec.toFixed(2));
                targetShot.timestampSec = Number((v.clipStartSec + offsetInClipSec).toFixed(2));
                targetShot.width = res.width;
                targetShot.height = res.height;
                targetShot.url = `${this.toPreviewUrl(res.output_path)}?v=${Date.now()}`;
                this.renderViolationDetail(v);
                this.showAssistFeedback(`已用原片 ${offsetInClipSec.toFixed(2)}s 处的原始高清帧替换「图${shotIndex}」。`, 'info');
            } catch (err) {
                alert(`替换截图失败：${err}`);
            }
            return;
        }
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

        if (this.edition === 'mas') {
            try {
                const invoke = this.getTauriInvoke();
                const res = await invoke('mas_cut_lossless_clip', {
                    mergedPath: v.sourceMergedPath,
                    startSec: clipStartSec,
                    endSec: clipStartSec + durationSec,
                    outputPath: v.clip.localPath
                });
                v.clipStartSec = res.requested_start;
                v.clipEndSec = Number((res.requested_start + res.actual_duration).toFixed(2));
                v.clip.duration = res.actual_duration;
                v.clip.sizeBytes = res.size_bytes;
                v.clip.url = this.toPreviewUrl(res.output_path);
                this.renderViolationDetail(v);
                this.showAssistFeedback(`已重新无损截取原片（实际时长 ${res.actual_duration} 秒，保持原片无处理）。`, 'info');
            } catch (err) {
                alert(`重新截取失败：${err}`);
            } finally {
                this.dom.recutBtn.disabled = false;
                this.dom.recutBtn.textContent = '重新无损截取';
            }
            return;
        }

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

        if (this.edition === 'mas') {
            try {
                const v = await this.buildMasViolationRecord(cam, {
                    clip_start_sec: Math.max(0, centerSec - 6.25),
                    clip_end_sec: centerSec + 6.25,
                    violation_type: this.getDefaultViolationTypes()[0],
                    plate_number: '',
                    plate_color: '蓝牌',
                    vehicle_description: '',
                    description: '行车记录仪拍摄到前方车辆存在交通违法行为，请核查处理。',
                    review_notes: '手动无损截取的原片与 3 张全分辨率原图，请核对车牌与地点后导出。',
                    screenshots: []
                });
                this.replaceViolationInJob(v);
                this.selectedViolationId = v.violationId;
                this.renderResultsView();
            } catch (err) {
                alert(`手动截取失败：${err}`);
            }
            return;
        }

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

    buildClientReportText(v, reporterName = '', reporterPhone = '') {
        return [
            '========== 深圳随手拍（随手e拍）举报材料 ==========',
            `违法类型：${v.violationType || '其他交通违法行为'}`,
            `违法车牌：${v.plateNumber || '（请核对画面后填写）'}`,
            `号牌颜色：${v.plateColor || '未知'}`,
            `车辆特征：${v.vehicleDescription || ''}`,
            `违法时间：${v.violationTime || ''}`,
            `违法地点：${v.location || ''}`,
            `违法经过：${v.description || ''}`,
            reporterName ? `举报人姓名：${reporterName}` : null,
            reporterPhone ? `联系电话：${reporterPhone}` : null,
            `原片视频：clip_original.mp4 (${v.clip?.duration || 0}秒，原始无处理)`,
            '高清原图：shot_1_context.jpg, shot_2_violation.jpg, shot_3_plate.jpg',
            '===================================================='
        ].filter(Boolean).join('\n');
    }

    async buildMasViolationRecord(cam, spec) {
        const invoke = this.getTauriInvoke();
        const mergedInfo = this.currentJob.masMergedByCamera[cam];
        if (!mergedInfo) throw new Error(`摄像头 ${cam} 没有已拼接的原片`);

        const nextIndex = (this.currentJob.violations?.length || 0) + 1;
        const violationId = `v${String(nextIndex).padStart(2, '0')}`;
        const vDir = `${mergedInfo.work_dir}/${violationId}`;
        const clipRes = await invoke('mas_cut_lossless_clip', {
            mergedPath: mergedInfo.merged_path,
            startSec: Number(spec.clip_start_sec) || 0,
            endSec: Number(spec.clip_end_sec) || 12.5,
            outputPath: `${vDir}/clip_original.mp4`
        });

        const cStart = clipRes.requested_start;
        const cEnd = Math.min(mergedInfo.duration, cStart + clipRes.actual_duration);
        const span = Math.max(1, cEnd - cStart);
        const rawShots = Array.isArray(spec.screenshots) && spec.screenshots.length === 3
            ? spec.screenshots
            : [
                { timestamp_sec: cStart + span * 0.2, role: '违法前/标线参照', note: '' },
                { timestamp_sec: cStart + span * 0.5, role: '违法瞬间', note: '' },
                { timestamp_sec: cStart + span * 0.8, role: '清晰车牌/位移', note: '' }
            ];
        const shotFileNames = ['shot_1_context.jpg', 'shot_2_violation.jpg', 'shot_3_plate.jpg'];
        const screenshots = [];

        for (let i = 0; i < 3; i++) {
            const ts = Math.max(cStart + 0.1, Math.min(cEnd - 0.1, Number(rawShots[i]?.timestamp_sec) || (cStart + span * (0.2 + i * 0.3))));
            const shotRes = await invoke('mas_extract_original_screenshot', {
                sourcePath: mergedInfo.merged_path,
                timestampSec: ts,
                outputPath: `${vDir}/${shotFileNames[i]}`
            });
            const d = new Date(this.currentJob.mergedBaseEpochMs + shotRes.timestamp_sec * 1000);
            const pad = (n) => String(n).padStart(2, '0');
            const wallClock = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
            screenshots.push({
                index: i + 1,
                fileName: shotFileNames[i],
                localPath: shotRes.output_path,
                timestampSec: shotRes.timestamp_sec,
                offsetInClipSec: Number(Math.max(0, shotRes.timestamp_sec - cStart).toFixed(2)),
                wallClock,
                role: rawShots[i]?.role || `关键图 ${i + 1}`,
                note: rawShots[i]?.note || '',
                width: shotRes.width,
                height: shotRes.height,
                sizeBytes: shotRes.size_bytes,
                url: `${this.toPreviewUrl(shotRes.output_path)}?v=${Date.now()}`
            });
        }

        const event = this.viewer.currentEvent;
        const defaultLoc = [event?.city, event?.street].filter(Boolean).join(' ');
        const v = {
            violationId,
            index: nextIndex,
            camera: cam,
            cameraLabel: cam,
            confidence: spec.confidence || 'medium',
            violationType: spec.violation_type || this.getDefaultViolationTypes()[0],
            plateNumber: String(spec.plate_number || '').trim().toUpperCase(),
            plateColor: spec.plate_color || '蓝牌',
            vehicleDescription: String(spec.vehicle_description || '').trim(),
            violationTime: screenshots[1]?.wallClock || '',
            location: defaultLoc,
            description: String(spec.description || '').trim(),
            reviewNotes: String(spec.review_notes || '').trim(),
            clipStartSec: cStart,
            clipEndSec: cEnd,
            sourceMergedPath: mergedInfo.merged_path,
            clip: {
                fileName: 'clip_original.mp4',
                localPath: clipRes.output_path,
                duration: clipRes.actual_duration,
                width: clipRes.width,
                height: clipRes.height,
                codec: clipRes.codec,
                sizeBytes: clipRes.size_bytes,
                losslessOriginal: true,
                url: this.toPreviewUrl(clipRes.output_path)
            },
            screenshots,
            mobileUrl: ''
        };
        v.reportText = this.buildClientReportText(v, this.dom.reporterName?.value?.trim(), this.dom.reporterPhone?.value?.trim());
        return v;
    }

    async callMasHttpVisionApi(frames, baseUrl, apiKey, model, customPrompt, signal) {
        const endpoint = `${baseUrl.replace(/\/$/, '')}/chat/completions`;
        const frameMap = frames.map((f, i) => `图#${i + 1}: t=${f.timestamp_sec.toFixed(2)}s`).join(', ');
        const prompt = `你是深圳交通违法取证分析专家。按时间顺序给出特斯拉行车记录仪画面（${frameMap}）。
请识别画面中其他机动车是否存在明确交通违法（如实线变道、加塞、闯红灯、占应急/公交道、逆行、违停等）。
严格返回 JSON 对象（不要 markdown 代码块），格式：
{"violations":[{"violation_type":"...","plate_number":"清晰车牌或空串","plate_color":"蓝牌|绿牌|黄牌|黑牌|白牌|未知","vehicle_description":"...","clip_start_sec":0,"clip_end_sec":12.5,"screenshots":[{"timestamp_sec":2,"role":"违法前参照","note":""},{"timestamp_sec":6,"role":"违法瞬间","note":""},{"timestamp_sec":10,"role":"清晰车牌","note":""}],"description":"客观简明经过","review_notes":"复核提示"}]}
若无明显违法，返回 {"violations":[]}。clip_end_sec - clip_start_sec 必须在 10 到 15 秒之间。严禁编造车牌号。${customPrompt ? `\n补充提示：${customPrompt}` : ''}`;

        const content = [{ type: 'text', text: prompt }];
        for (const f of frames) {
            content.push({
                type: 'image_url',
                image_url: { url: `data:image/jpeg;base64,${f.base64_jpeg}` }
            });
        }

        const headers = { 'Content-Type': 'application/json' };
        if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

        const resp = await fetch(endpoint, {
            method: 'POST',
            headers,
            signal,
            body: JSON.stringify({
                model,
                temperature: 0.1,
                messages: [{ role: 'user', content }]
            })
        });
        if (!resp.ok) {
            const errText = await resp.text().catch(() => '');
            throw new Error(`HTTP 视觉 API 返回 ${resp.status}: ${errText.slice(0, 200)}`);
        }
        const data = await resp.json();
        const raw = data?.choices?.[0]?.message?.content || '';
        const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim();
        const parsed = JSON.parse(cleaned.slice(cleaned.indexOf('{'), cleaned.lastIndexOf('}') + 1));
        return Array.isArray(parsed?.violations) ? parsed.violations : [];
    }

    async startMasSandboxAnalysis() {
        const invoke = this.getTauriInvoke();
        const event = this.viewer.currentEvent;
        if (!invoke || !event) return;

        const cameras = this.getSelectedCameras();
        if (cameras.length === 0) {
            alert('请至少勾选一个摄像头');
            return;
        }

        const mode = this.getSelectedMasMode();
        const baseUrl = (this.dom.masApiBaseUrl?.value || '').trim();
        const apiKey = (this.dom.masApiKey?.value || '').trim();
        const model = (this.dom.masApiModel?.value || '').trim() || 'gpt-4o-mini';
        const customPrompt = (this.dom.customPrompt?.value || '').trim();

        if (mode === 'http_api') {
            if (!/^https?:\/\//i.test(baseUrl)) {
                alert('请先填写有效的 API Base URL（例如 https://api.openai.com/v1 或本地 Ollama 地址），或切换为「直接无损提取原片」。');
                return;
            }
            localStorage.setItem('tdashcam_mas_ai_cfg', JSON.stringify({ baseUrl, apiKey, model }));
        }

        const totalDuration = this.viewer.continuousPlayer.getTotalDuration() || 60;
        const rangeStart = Math.max(0, Math.min(totalDuration - 1, Number(this.dom.rangeStartInput.value) || 0));
        const rangeEnd = Math.max(rangeStart + 1, Math.min(totalDuration, Number(this.dom.rangeEndInput.value) || totalDuration));
        const padStart = Math.max(0, rangeStart - 15);
        const padEnd = Math.min(totalDuration, rangeEnd + 15);
        const segmentStarts = event.segmentStartTimes || [];
        const segmentDurs = event.segmentDurations || [];

        const selectedSegIndices = [];
        for (let i = 0; i < event.segments.length; i++) {
            const sStart = segmentStarts[i] ?? (i * 60);
            const sEnd = sStart + (segmentDurs[i] || 60);
            if (sEnd > padStart && sStart < padEnd) selectedSegIndices.push(i);
        }
        if (selectedSegIndices.length === 0) {
            alert('选定时间范围内没有视频片段');
            return;
        }

        const firstSegIdx = selectedSegIndices[0];
        const firstSegOffset = segmentStarts[firstSegIdx] ?? (firstSegIdx * 60);
        const mergedBaseEpochMs = this.parseExactSegmentEpochMs(event.segments[firstSegIdx]);
        const rangeStartInMerged = Math.max(0, rangeStart - firstSegOffset);
        const rangeEndInMerged = Math.max(rangeStartInMerged + 1, rangeEnd - firstSegOffset);

        this.masAbortController = new AbortController();
        this.showView('progress');
        this.resetProgressUI();
        this.currentJob = {
            jobId: `mas_${Date.now()}`,
            status: 'running',
            cameras,
            rangeStartInMerged,
            rangeEndInMerged,
            mergedBaseEpochMs,
            masMergedByCamera: {},
            violations: []
        };

        try {
            for (let cIdx = 0; cIdx < cameras.length; cIdx++) {
                const cam = cameras[cIdx];
                const paths = selectedSegIndices
                    .map((idx) => event.segments[idx]?.files?.[cam]?.path)
                    .filter(Boolean);
                if (paths.length === 0) continue;

                this.setProgress(10 + cIdx * 20, `正在使用内置签名 FFmpeg 无损拼接 ${cam} 摄像头原片...`);
                const merged = await invoke('mas_prepare_merged_video', { filePaths: paths });
                this.currentJob.masMergedByCamera[cam] = merged;

                if (mode === 'direct_cut') {
                    this.setProgress(65, `正在无损截取 10–15 秒原片（-c copy）与 3 张全分辨率原图...`);
                    const center = (rangeStartInMerged + rangeEndInMerged) / 2;
                    const v = await this.buildMasViolationRecord(cam, {
                        clip_start_sec: Math.max(0, center - 6.25),
                        clip_end_sec: Math.min(merged.duration, center + 6.25),
                        violation_type: this.getDefaultViolationTypes()[0],
                        plate_number: '',
                        description: '行车记录仪拍摄到前方车辆交通违法行为，请核查处理。',
                        review_notes: '已按选定时间区间无损提取原片与 3 张高清原图，请核对车牌号并按需替换更清晰的截图帧。',
                        screenshots: []
                    });
                    this.currentJob.violations.push(v);
                } else {
                    const span = Math.max(1, rangeEndInMerged - rangeStartInMerged);
                    const interval = Math.max(1.0, Number((span / 12).toFixed(2)));
                    this.setProgress(35, `正在提取 ${cam} 分析帧（每 ${interval}s 一帧）...`);
                    const frames = await invoke('mas_extract_frames', {
                        mergedPath: merged.merged_path,
                        startSec: rangeStartInMerged,
                        endSec: rangeEndInMerged,
                        intervalSec: interval,
                        maxWidth: 960
                    });
                    this.setProgress(60, `正在通过 HTTP API (${model}) 分析 ${frames.length} 帧画面...`);
                    const aiViolations = await this.callMasHttpVisionApi(
                        frames, baseUrl, apiKey, model, customPrompt, this.masAbortController.signal
                    );
                    for (const item of aiViolations) {
                        this.setProgress(82, `发现违章（${item.violation_type || '交通违法'}），正在无损截取 10–15s 原片与 3 张原图...`);
                        const v = await this.buildMasViolationRecord(cam, item);
                        this.currentJob.violations.push(v);
                    }
                }
            }

            this.setProgress(100, '处理完成！');
            this.currentJob.status = 'completed';
            this.onJobCompleted(this.currentJob);
        } catch (err) {
            if (err?.name !== 'AbortError') {
                alert(`处理失败：${err?.message || err}`);
            }
            this.showView('config');
        }
    }

    async exportMasBundleToSelectedFolder() {
        const v = await this.saveCurrentViolationForm(true).catch(() => this.getActiveViolation());
        const invoke = this.getTauriInvoke();
        const dialog = window.__TAURI__?.dialog;
        if (!v || !invoke || !dialog?.open) {
            alert('当前环境不支持原生文件夹选择框');
            return;
        }
        try {
            const selectedDir = await dialog.open({
                directory: true,
                multiple: false,
                title: '选择保存深圳随手拍举报材料的文件夹'
            });
            if (!selectedDir) return;
            const folderName = `深圳随手拍_${v.violationId}_${(v.plateNumber || '未识别车牌').replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, '')}`;
            const destDir = `${selectedDir}/${folderName}`;
            const reportJson = JSON.stringify({
                platform: '深圳交警随手拍（随手e拍）',
                violationType: v.violationType,
                plateNumber: v.plateNumber,
                plateColor: v.plateColor,
                vehicleDescription: v.vehicleDescription,
                violationTime: v.violationTime,
                location: v.location,
                description: v.description
            }, null, 2);
            const savedPath = await invoke('mas_export_bundle_to_dir', {
                clipPath: v.clip.localPath,
                shotPaths: (v.screenshots || []).map((s) => s.localPath),
                reportText: v.reportText || '',
                reportJson,
                destDir
            });
            this.showAssistFeedback(`已将 10–15 秒无损原片、3 张全分辨率原图与填写文案保存到：${savedPath}`, 'success');
        } catch (err) {
            this.showAssistFeedback(`保存失败：${err?.message || err}`, 'warning');
        }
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
