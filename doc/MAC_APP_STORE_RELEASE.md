# TDashcam Studio 双渠道构建与 Mac App Store 上架指南

本项目采用「双渠道发行」架构，**每次推送 `v*` 标签（如 `v1.1.24`）都会自动并行触发两条 GitHub Actions 流水线**：

| 渠道 | 流水线文件 | 产出物 | 功能特性 |
| :--- | :--- | :--- | :--- |
| **直装完整版 (Direct Edition)** | `.github/workflows/build.yml` | macOS (ARM64/x64 `.dmg`)、Windows (`.exe`/`.msi`)、Linux (`.deb`/`.AppImage`)，自动发布到 GitHub Releases | 完整功能：本地 `codex`/`agy`/`claude` CLI 违章识别 + 10–15s 无损原片 & 3 张原图 + 深圳随手拍材料包 + **Computer Use 自动填表上传** |
| **Mac App Store 版 (MAS Sandbox)** | `.github/workflows/build-mas.yml` | macOS Universal（ARM64+x64）沙箱 `.pkg`（未配置签名证书时自动产出未签名 `.app.zip` 供验证） | 100% App Sandbox 合规：内置签名 FFmpeg 原生无损取证（10–15s 原片 + 3 图 + 文件夹导出）、支持 **HTTP 视觉 API（OpenAI 兼容 / 本地 Ollama）或离线直截**、零远程 CDN 脚本、无外部 CLI / 无跨 App Computer Use |

---

## 一、如何一键触发双渠道编译

只需在本地打 `v*` 标签并推送：

```bash
git tag v1.1.24
git push origin v1.1.24
```

也可以在 GitHub 仓库的 **Actions** 页面手动点击 `Run workflow`（`workflow_dispatch`）分别触发任一条流水线。

---

## 二、GitHub Secrets 配置清单

### 1. 直装版 macOS 签名与 Apple 公证（可选，消除「应用已损坏」弹窗）
在 GitHub 仓库 `Settings -> Secrets and variables -> Actions -> Secrets` 中添加：

| Secret 名称 | 说明 |
| :--- | :--- |
| `APPLE_CERTIFICATE` | `Developer ID Application` 证书导出的 `.p12` 文件的 Base64 字符串 |
| `APPLE_CERTIFICATE_PASSWORD` | 导出 `.p12` 时设置的密码 |
| `APPLE_SIGNING_IDENTITY` | 证书名称，如 `Developer ID Application: Your Name (TEAMID)` |
| `APPLE_ID` | Apple 开发者账号邮箱 |
| `APPLE_PASSWORD` | Apple ID App 专用密码（App-Specific Password） |
| `APPLE_TEAM_ID` | 10 位 Apple Team ID |

### 2. Mac App Store 版签名与自动上传 App Store Connect
在 GitHub Secrets 中添加以下字段后，`.github/workflows/build-mas.yml` 会自动生成可直接提交审核的签名 `.pkg`：

| Secret 名称 | 说明 |
| :--- | :--- |
| `MAS_APP_CERT_BASE64` | `Apple Distribution`（或 `3rd Party Mac Developer Application`）`.p12` 的 Base64 |
| `MAS_APP_CERT_PASSWORD` | 上述 `.p12` 的密码 |
| `MAS_INSTALLER_CERT_BASE64` | `3rd Party Mac Developer Installer` `.p12` 的 Base64 |
| `MAS_INSTALLER_CERT_PASSWORD` | 上述 `.p12` 的密码 |
| `MAS_PROVISION_PROFILE_BASE64` | Mac App Store Distribution `.provisionprofile` 的 Base64 |
| `MAS_APP_IDENTITY` | 应用签名身份名，如 `Apple Distribution: Your Name (TEAMID)` |
| `MAS_INSTALLER_IDENTITY` | 安装包签名身份名，如 `3rd Party Mac Developer Installer: Your Name (TEAMID)` |
| `MAS_UPLOAD_ENABLED` | 设为 `true` 时，自动调用 `xcrun altool` 上传到 App Store Connect（默认 `false`，仅产出 `.pkg` Artifact） |
| `MAS_ASC_KEY_ID` | App Store Connect API Key ID（自动上传用） |
| `MAS_ASC_ISSUER_ID` | App Store Connect Issuer ID（自动上传用） |
| `MAS_ASC_PRIVATE_KEY_BASE64` | `AuthKey_<KEY_ID>.p8` 的 Base64（自动上传用） |

> **关于 FFmpeg LGPL 合规替换（可选 Repository Variables）：**  
> 若需替换成不含 GPL `libx264` 的纯 LGPL 编译版静态 FFmpeg（推荐，原片裁剪走 `-c copy`、编码走 macOS `h264_videotoolbox`），只需在仓库 `Settings -> Variables` 中配置 `MAS_FFMPEG_ARM64_URL` 和 `MAS_FFMPEG_X64_URL` 指向对应 zip 下载地址即可，无需修改工作流文件。

---

## 三、App Store Connect 提审建议

1. **隐私标签**：MAS 构建流程已跳过远程统计脚本且所有前端库均本地打包在 `src/vendor/`；如仅本地处理可在隐私问卷中声明「不收集数据」。
2. **商标与命名**：主标题保持 **TDashcam Studio**，描述中写「兼容特斯拉行车记录仪录像」，并声明取证材料整理功能为纯本地工具、与任何政府/交警部门无关。
3. **审核备注（Review Notes）**：建议附一个小型公开的示例 `TeslaCam` 测试录像 `.zip` 下载链接，方便 Apple 审核员在没有特斯拉 U 盘的情况下完整测试播放、仪表盘元数据、剪辑和无损取证导出功能。
