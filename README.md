# Trater

Trater 是面向 macOS 和 Windows 的 SSH 终端与 SFTP/SCP 文件传输工具，使用 .NET 9、Photino.NET 和 SSH.NET。界面运行在系统的 WKWebView 或 WebView2 中。

从 [GitHub Releases](https://github.com/AiRzT/Trater/releases/latest) 下载 Apple 芯片或 Intel Mac DMG，以及 Windows x64 安装 EXE。安装包均内置 .NET 9 运行时，Windows 版使用系统 WebView2。

- **上方 SSH 交互终端工作台**：基于 Xterm.js + WebGL 硬件渲染，完美支持 `claude` / `codex` / `agy` / `vim` / `tmux` 等全屏 TUI 程序，支持多标签、自适应尺寸、字号缩放、实时 SFTP 协议包延迟（ms）与会话流量统计。
- **下方双栏 SFTP / SCP 双向互传**：左侧本机、右侧远程，支持 SFTP/SCP 自由切换、并发队列、覆盖/跳过/重命名策略、双栏拖拽互传、路径书签、独立多窗口（`Ctrl+Shift+N` / `Cmd+Shift+N`）。
- **独立传输连接隔离**：大文件上传/下载使用独立后端传输连接，不阻塞上方终端按键响应。
- **CLI 终端壁纸**：在直接打开的远程 Bash 或 zsh 会话中运行 `codex`、`agy` 或 `claude`，当前终端标签会分别显示 GPT、Gemini 或 Claude 壁纸，命令退出返回提示符后恢复原背景。
- **CLI 用量**：只在所选终端标签运行对应 CLI 时显示，分别呈现账户额度和会话 Token。Codex 读取远端 ChatGPT 订阅额度，并在支持标题 Token 字段的版本中显示当前会话输入和输出。AGY 1.1.11 起可查看官方额度报告。

## 配置 Claude Code 与 AGY 的用量

将 `scripts/trater-statusline.py` 复制到有 Python 3 的远端主机，并加入 CLI 的 `statusLine` 配置（Claude Code 为 `~/.claude/settings.json`，AGY 为 `~/.gemini/antigravity-cli/settings.json`）。

```json
{
  "statusLine": {
    "type": "command",
    "command": "python3 /absolute/path/trater-statusline.py claude"
  }
}
```

AGY 使用脚本参数 `agy`。已有状态栏时，在脚本参数后加 `-- /path/to/original-statusline`，把数据继续交给原命令。状态栏提供的 Token 是最近请求的输入、输出及上下文占用率。两类指标在 CLI 提供数据后更新。

常见 Bash 或 zsh 终端可直接运行 `codex`。如果使用别名或带参数启动，可在 Codex 内运行 `/title app-name total-input-tokens total-output-tokens` 来显示会话 Token。用 `/status` 查看 Codex 的原生状态，用 `/usage` 查看 Claude Code 或 AGY 的原生额度。

## Windows 安装包与运行

Windows x64 安装 EXE 内置 .NET 9 运行时，界面使用系统 WebView2。安装与卸载入口仅作用于当前 Windows 用户，快捷方式显示为 **Trater**。

```powershell
# 生成包含 .NET 运行时的 Windows .msi 安装包
.\scripts\build-msi.ps1

# 生成超轻量 .msi 安装包（约 2~3 MB，需本机已装 .NET 9）
.\scripts\build-msi.ps1 -FrameworkDependent
```

MSI 安装到 `%LocalAppData%\Programs\Trater`，并创建开始菜单与桌面快捷方式。可从 Windows「已安装的应用」卸载。

## macOS 安装包（.dmg）与运行

将项目拷到 Mac（需安装 .NET 9 SDK 与 Node.js，不需拷 `release` / `bin` / `obj` / `node_modules`）：

```bash
# Apple Silicon (M1/M2/M3/M4) — 自动生成 .app 与 .dmg 安装镜像
chmod +x scripts/build-mac.sh
./scripts/build-mac.sh osx-arm64

# Intel Mac
./scripts/build-mac.sh osx-x64
```

脚本按照项目版本生成 DMG，例如 `release/Trater-1.0.3-osx-arm64.dmg`。双击打开，将 Trater 拖入「应用程序」即可安装。
