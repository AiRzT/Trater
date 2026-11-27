# Trater

Trater 是面向 macOS 和 Windows 的 SSH 终端与 SFTP/SCP 文件传输工具，使用 .NET 9、Photino.NET 和 SSH.NET。界面运行在系统的 WKWebView 或 WebView2 中。

从 [GitHub Releases](https://github.com/AiRzT/Trater/releases/latest) 下载 Apple 芯片 DMG 或 Windows x64 安装 EXE。两份安装包均内置 .NET 9 运行时，Windows 版使用系统 WebView2。

- **上方 SSH 交互终端工作台**：基于 Xterm.js + WebGL 硬件渲染，完美支持 `claude` / `codex` / `agy` / `vim` / `tmux` 等全屏 TUI 程序，支持多标签、自适应尺寸、字号缩放、实时 SFTP 协议包延迟（ms）与会话流量统计。
- **下方双栏 SFTP / SCP 双向互传**：左侧本机、右侧远程，支持 SFTP/SCP 自由切换、并发队列、覆盖/跳过/重命名策略、双栏拖拽互传、路径书签、独立多窗口（`Ctrl+Shift+N` / `Cmd+Shift+N`）。
- **独立传输连接隔离**：大文件上传/下载使用独立后端传输连接，不阻塞上方终端按键响应。
- **CLI 终端壁纸**：在直接打开的远程 Bash 或 zsh 会话中运行 `codex`、`agy` 或 `claude`，当前终端标签会分别显示 GPT、Gemini 或 Claude 壁纸，命令退出返回提示符后恢复原背景。

## Windows 安装包与运行

`Trater-1.0.1-win-x64-setup.exe` 内置 .NET 9 运行时，界面使用系统 WebView2。安装与卸载入口仅作用于当前 Windows 用户。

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

脚本按照项目版本生成 DMG，例如 `release/Trater-1.0.1-osx-arm64.dmg`。双击打开，将 Trater 拖入「应用程序」即可安装。
