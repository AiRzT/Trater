import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Terminal as XTerm, type ITheme } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebglAddon } from '@xterm/addon-webgl';
import '@xterm/xterm/css/xterm.css';
import {
  Clock,
  Cpu,
  FolderSync,
  HardDrive,
  Info,
  Maximize2,
  Minimize2,
  Minus,
  PlugZap,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Terminal as TerminalIcon,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import type {
  CliKind,
  CliQuotaResult,
  OsFlavor,
  RemoteTelemetry,
  SavedHost,
  ThemeMode,
} from '../../shared/types';
import { formatBytes } from '../utils/format';
import {
  CLI_QUOTA_OSC,
  CliQuotaRow,
  readCliQuotaSnapshot,
  readCodexTitleTokens,
  type CliQuotaSnapshot,
  type CodexTitleTokens,
} from './CliQuotaRow';

type TabKind = 'shell' | CliKind | 'tmux';
const CLI_WALLPAPER_OSC = 6973;

interface TerminalTab {
  id: string;
  label: string;
  kind: TabKind;
  runningCli?: CliKind;
  cliRun: number;
  cliQuota?: CliQuotaSnapshot;
  codexTitleTokens?: CodexTitleTokens;
  alive: boolean;
  createdAt: number;
  cols: number;
  rows: number;
  cwdHint?: string;
}

const textEncoder = new TextEncoder();

interface TerminalPanelProps {
  connected: boolean;
  remoteHost?: string;
  remotePort?: number;
  remoteUsername?: string;
  remoteOs?: OsFlavor;
  remotePath: string;
  hostFingerprint?: string;
  savedHosts: SavedHost[];
  theme: ThemeMode;
  maximized: boolean;
  layoutVersion: string;
  openPathRequest: { path: string; seq: number } | null;
  onToggleMaximize: () => void;
  onQuickConnectHost: (host: SavedHost) => void;
  onNotify: (msg: string) => void;
}

const XTERM_THEMES: Record<ThemeMode, ITheme> = {
  dark: {
    background: '#16181f',
    foreground: '#e5e7eb',
    cursor: '#60a5fa',
    cursorAccent: '#16181f',
    selectionBackground: 'rgba(96, 165, 250, 0.28)',
    black: '#272a34',
    red: '#f87171',
    green: '#4ade80',
    yellow: '#fbbf24',
    blue: '#60a5fa',
    magenta: '#c084fc',
    cyan: '#38bdf8',
    white: '#e5e7eb',
    brightBlack: '#6b7280',
    brightRed: '#fca5a5',
    brightGreen: '#86efac',
    brightYellow: '#fde047',
    brightBlue: '#93c5fd',
    brightMagenta: '#d8b4fe',
    brightCyan: '#7dd3fc',
    brightWhite: '#f9fafb',
  },
  midnight: {
    background: '#0f1117',
    foreground: '#e2e8f0',
    cursor: '#818cf8',
    cursorAccent: '#0f1117',
    selectionBackground: 'rgba(129, 140, 248, 0.28)',
    black: '#1e2230',
    red: '#fb7185',
    green: '#34d399',
    yellow: '#fbbf24',
    blue: '#60a5fa',
    magenta: '#c084fc',
    cyan: '#38bdf8',
    white: '#e2e8f0',
    brightBlack: '#64748b',
    brightRed: '#fda4af',
    brightGreen: '#6ee7b7',
    brightYellow: '#fde047',
    brightBlue: '#93c5fd',
    brightMagenta: '#d8b4fe',
    brightCyan: '#7dd3fc',
    brightWhite: '#ffffff',
  },
  light: {
    background: '#fafafa',
    foreground: '#18181b',
    cursor: '#2563eb',
    cursorAccent: '#fafafa',
    selectionBackground: 'rgba(37, 99, 235, 0.18)',
    black: '#27272a',
    red: '#dc2626',
    green: '#16a34a',
    yellow: '#ca8a04',
    blue: '#2563eb',
    magenta: '#9333ea',
    cyan: '#0891b2',
    white: '#d4d4d8',
    brightBlack: '#71717a',
    brightRed: '#ef4444',
    brightGreen: '#22c55e',
    brightYellow: '#eab308',
    brightBlue: '#3b82f6',
    brightMagenta: '#a855f7',
    brightCyan: '#06b6d4',
    brightWhite: '#09090b',
  },
};

interface XtermInstanceRecord {
  term: XTerm;
  fit: FitAddon;
  container: HTMLDivElement;
}

function formatDuration(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const TerminalPanel: React.FC<TerminalPanelProps> = ({
  connected,
  remoteHost,
  remotePort,
  remoteUsername,
  remoteOs = 'posix',
  remotePath,
  hostFingerprint,
  savedHosts,
  theme,
  maximized,
  layoutVersion,
  openPathRequest,
  onToggleMaximize,
  onQuickConnectHost,
  onNotify,
}) => {
  const [tabs, setTabs] = useState<TerminalTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [spawning, setSpawning] = useState(false);
  const [fontSize, setFontSize] = useState(13);
  const [showDetails, setShowDetails] = useState(true);
  const [telemetry, setTelemetry] = useState<RemoteTelemetry | null>(null);
  const [liveLatencyMs, setLiveLatencyMs] = useState<number | null>(null);
  const [probing, setProbing] = useState(false);
  const [nowTick, setNowTick] = useState(Date.now());

  const stageRef = useRef<HTMLDivElement>(null);
  const instancesRef = useRef<Map<string, XtermInstanceRecord>>(new Map());
  const quotaRequestRef = useRef<Promise<CliQuotaResult> | null>(null);
  const trafficRef = useRef<Map<string, { sent: number; recv: number }>>(new Map());
  const tabCounterRef = useRef(0);
  const activeTabIdRef = useRef<string | null>(null);
  activeTabIdRef.current = activeTabId;
  const lastHandledSeqRef = useRef<number>(0);

  // Live uptime ticker
  useEffect(() => {
    if (!connected || tabs.length === 0) return;
    const timer = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [connected, tabs.length]);

  const refreshTelemetry = useCallback(async () => {
    if (!connected) return;
    setProbing(true);
    try {
      const info = await window.electronApi.getRemoteTelemetry();
      setTelemetry(info);
      setLiveLatencyMs(info.latencyMs);
    } catch {
      // Keep previous snapshot on transient failure
    } finally {
      setProbing(false);
    }
  }, [connected]);

  // Initial telemetry + lightweight SSH transport ping every 5s
  useEffect(() => {
    if (!connected) {
      setTelemetry(null);
      setLiveLatencyMs(null);
      return;
    }
    refreshTelemetry();
    const timer = setInterval(async () => {
      try {
        const ms = await window.electronApi.pingRemote();
        setLiveLatencyMs(ms);
      } catch {
        // Ignore transient ping miss
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [connected, refreshTelemetry]);

  const fitActiveTerminal = useCallback(() => {
    const id = activeTabIdRef.current;
    if (!id) return;
    const rec = instancesRef.current.get(id);
    if (!rec) return;
    const rect = rec.container.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 30) return;
    try {
      rec.fit.fit();
      const cols = rec.term.cols;
      const rows = rec.term.rows;
      window.electronApi.resizeTerminal(id, cols, rows);
      setTabs((prev) =>
        prev.map((t) =>
          t.id === id && (t.cols !== cols || t.rows !== rows) ? { ...t, cols, rows } : t
        )
      );
    } catch {
      // Ignore transient fit race
    }
  }, []);

  const disposeTabInstance = useCallback((id: string) => {
    const rec = instancesRef.current.get(id);
    if (rec) {
      rec.term.dispose();
      rec.container.remove();
      instancesRef.current.delete(id);
    }
    trafficRef.current.delete(id);
  }, []);

  const spawnTerminal = useCallback(
    async (opts?: {
      kind?: TabKind;
      label?: string;
      initialDir?: string;
      initialCommand?: string;
    }) => {
      if (!connected || !stageRef.current || spawning) return null;
      setSpawning(true);
      try {
        const container = document.createElement('div');
        container.className = 'xterm-slot';
        stageRef.current.appendChild(container);

        const term = new XTerm({
          cursorBlink: true,
          cursorStyle: 'bar',
          fontSize,
          lineHeight: 1.38,
          fontFamily: "'JetBrains Mono', 'Cascadia Code', 'SF Mono', Consolas, monospace",
          theme: XTERM_THEMES[theme],
          allowTransparency: true,
          scrollback: 5000,
          allowProposedApi: false,
        });
        const fit = new FitAddon();
        term.loadAddon(fit);
        term.open(container);
        try {
          const webgl = new WebglAddon();
          webgl.onContextLoss(() => {
            webgl.dispose();
          });
          term.loadAddon(webgl);
        } catch {
          // Graceful fallback to default renderer if WebGL is unavailable
        }

        let cols = 120;
        let rows = 24;
        try {
          fit.fit();
          cols = term.cols || 120;
          rows = term.rows || 24;
        } catch {
          // Defaults
        }

        const dir = opts?.initialDir ?? (remotePath || undefined);
        const id = await window.electronApi.createTerminal(
          cols,
          rows,
          dir,
          opts?.initialCommand
        );
        term.parser.registerOscHandler(CLI_WALLPAPER_OSC, (data) => {
          if (data !== 'shell' && data !== 'claude' && data !== 'codex' && data !== 'agy') {
            return false;
          }
          const runningCli = data === 'shell' ? undefined : data;
          setTabs((prev) =>
            prev.map((tab) => tab.id === id && tab.alive && tab.runningCli !== runningCli
              ? { ...tab, runningCli, cliRun: tab.cliRun + 1, cliQuota: undefined, codexTitleTokens: undefined }
              : tab)
          );
          return true;
        });
        term.parser.registerOscHandler(CLI_QUOTA_OSC, (data) => {
          const cliQuota = readCliQuotaSnapshot(data);
          if (cliQuota) {
            setTabs((prev) => prev.map((tab) => tab.id === id && tab.alive && tab.runningCli === cliQuota.cli
              ? { ...tab, cliQuota: { ...tab.cliQuota, ...cliQuota } }
              : tab));
          }
          return true;
        });
        term.onTitleChange((title) => {
          const codexTitleTokens = readCodexTitleTokens(title);
          if (codexTitleTokens) {
            setTabs((prev) => prev.map((tab) => tab.id === id && tab.alive && tab.runningCli === 'codex'
              ? { ...tab, codexTitleTokens }
              : tab));
          }
        });
        instancesRef.current.set(id, { term, fit, container });
        trafficRef.current.set(id, { sent: 0, recv: 0 });

        term.onData((data) => {
          window.electronApi.writeTerminal(id, data);
          const stat = trafficRef.current.get(id);
          if (stat) stat.sent += textEncoder.encode(data).length;
        });

        term.attachCustomKeyEventHandler((ev) => {
          if (ev.type === 'keydown' && (ev.ctrlKey || ev.metaKey) && ev.shiftKey) {
            if (ev.key.toLowerCase() === 'c' && term.hasSelection()) {
              navigator.clipboard.writeText(term.getSelection()).catch(() => {});
              return false;
            }
            if (ev.key.toLowerCase() === 'v') {
              navigator.clipboard
                .readText()
                .then((text) => {
                  if (text) window.electronApi.writeTerminal(id, text);
                })
                .catch(() => {});
              return false;
            }
          }
          return true;
        });

        tabCounterRef.current += 1;
        const kind = opts?.kind ?? 'shell';
        const label = opts?.label ?? `Shell ${tabCounterRef.current}`;
        setTabs((prev) => [
          ...prev,
          {
            id,
            label,
            kind,
            cliRun: 0,
            alive: true,
            createdAt: Date.now(),
            cols,
            rows,
            cwdHint: dir,
          },
        ]);
        setActiveTabId(id);

        requestAnimationFrame(() => {
          fitActiveTerminal();
          term.focus();
        });
        return id;
      } catch (err) {
        onNotify(`无法打开终端: ${err instanceof Error ? err.message : String(err)}`);
        return null;
      } finally {
        setSpawning(false);
      }
    },
    [connected, fitActiveTerminal, fontSize, onNotify, remotePath, spawning, theme]
  );

  // Sync tab visibility when activeTabId changes
  useEffect(() => {
    for (const [id, rec] of instancesRef.current.entries()) {
      rec.container.style.display = id === activeTabId ? 'block' : 'none';
    }
    if (activeTabId) {
      requestAnimationFrame(() => {
        fitActiveTerminal();
        instancesRef.current.get(activeTabId)?.term.focus();
      });
    }
  }, [activeTabId, fitActiveTerminal]);

  useEffect(() => {
    for (const rec of instancesRef.current.values()) {
      rec.term.options.fontSize = fontSize;
    }
    requestAnimationFrame(() => fitActiveTerminal());
  }, [fontSize, fitActiveTerminal]);

  useEffect(() => {
    const nextTheme = XTERM_THEMES[theme];
    for (const tab of tabs) {
      const rec = instancesRef.current.get(tab.id);
      const background = tab.runningCli ? `${nextTheme.background}00` : nextTheme.background;
      if (rec && rec.term.options.theme?.background !== background) {
        rec.term.options.theme = { ...nextTheme, background };
      }
    }
  }, [theme, tabs]);

  // Subscribe to SSH terminal stream data & exit events (zero React re-renders per chunk)
  useEffect(() => {
    const unsubData = window.electronApi.onTerminalData(({ id, data }) => {
      instancesRef.current.get(id)?.term.write(data);
      const stat = trafficRef.current.get(id);
      if (stat) stat.recv += textEncoder.encode(data).length;
    });
    const unsubExit = window.electronApi.onTerminalExit(({ id }) => {
      const rec = instancesRef.current.get(id);
      if (rec) {
        rec.term.writeln('\r\n\x1b[33m[终端会话已结束]\x1b[0m');
      }
      setTabs((prev) =>
        prev.map((t) => t.id === id
          ? { ...t, alive: false, runningCli: undefined, cliQuota: undefined, codexTitleTokens: undefined }
          : t)
      );
    });
    return () => {
      unsubData();
      unsubExit();
    };
  }, []);

  // Re-attach ResizeObserver whenever `connected` becomes true so stageRef.current is always observed!
  useEffect(() => {
    if (!connected) return;
    const el = stageRef.current;
    if (!el) return;

    let rafId = 0;
    const scheduleFit = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        fitActiveTerminal();
      });
    };

    const observer = new ResizeObserver(scheduleFit);
    observer.observe(el);
    window.addEventListener('resize', scheduleFit);
    scheduleFit();

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
      window.removeEventListener('resize', scheduleFit);
    };
  }, [connected, fitActiveTerminal]);

  // Explicitly re-fit whenever layout changes (lower dock collapse/expand, maximize, details bar toggle)
  useEffect(() => {
    if (!connected) return;
    const rafId = requestAnimationFrame(() => fitActiveTerminal());
    const timer = setTimeout(() => fitActiveTerminal(), 65);
    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(timer);
    };
  }, [connected, layoutVersion, showDetails, fitActiveTerminal]);

  // Clean up on disconnect
  useEffect(() => {
    if (!connected) {
      for (const id of Array.from(instancesRef.current.keys())) {
        disposeTabInstance(id);
      }
      setTabs([]);
      setActiveTabId(null);
      tabCounterRef.current = 0;
    }
  }, [connected, disposeTabInstance]);

  // Auto-open initial shell when connected
  useEffect(() => {
    if (connected && tabs.length === 0 && !spawning && !openPathRequest) {
      spawnTerminal({ kind: 'shell', initialDir: remotePath || undefined });
    }
  }, [connected, tabs.length, spawning, remotePath, openPathRequest, spawnTerminal]);

  // Handle "Open directory in terminal" from lower FilePane
  useEffect(() => {
    if (!connected || !openPathRequest) return;
    if (openPathRequest.seq === lastHandledSeqRef.current) return;
    lastHandledSeqRef.current = openPathRequest.seq;

    const aliveTab =
      tabs.find((t) => t.id === activeTabId && t.alive) ?? tabs.find((t) => t.alive);
    if (aliveTab) {
      setActiveTabId(aliveTab.id);
      window.electronApi.cdTerminal(aliveTab.id, openPathRequest.path);
      setTabs((prev) =>
        prev.map((t) => (t.id === aliveTab.id ? { ...t, cwdHint: openPathRequest.path } : t))
      );
      onNotify(`终端已切换至 ${openPathRequest.path}`);
      requestAnimationFrame(() => instancesRef.current.get(aliveTab.id)?.term.focus());
    } else {
      spawnTerminal({ kind: 'shell', initialDir: openPathRequest.path }).then((id) => {
        if (id) onNotify(`已在新终端中打开 ${openPathRequest.path}`);
      });
    }
  }, [connected, openPathRequest, tabs, activeTabId, spawnTerminal, onNotify]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      for (const id of Array.from(instancesRef.current.keys())) {
        window.electronApi.closeTerminal(id);
        disposeTabInstance(id);
      }
    };
  }, [disposeTabInstance]);

  const handleCloseTab = (id: string) => {
    window.electronApi.closeTerminal(id);
    disposeTabInstance(id);
    setTabs((prev) => {
      const next = prev.filter((t) => t.id !== id);
      if (activeTabId === id) {
        setActiveTabId(next.length > 0 ? next[next.length - 1].id : null);
      }
      return next;
    });
  };

  const handleSyncCwd = () => {
    if (!activeTabId || !remotePath) return;
    window.electronApi.cdTerminal(activeTabId, remotePath);
    setTabs((prev) =>
      prev.map((t) => (t.id === activeTabId ? { ...t, cwdHint: remotePath } : t))
    );
    instancesRef.current.get(activeTabId)?.term.focus();
    onNotify(`已同步至 ${remotePath}`);
  };

  const sendRawToActive = (data: string) => {
    if (!activeTabId) return;
    window.electronApi.writeTerminal(activeTabId, data);
    instancesRef.current.get(activeTabId)?.term.focus();
  };

  const handleClearScreen = () => {
    if (!activeTabId) return;
    instancesRef.current.get(activeTabId)?.term.clear();
    sendRawToActive(remoteOs === 'win32' ? 'cls\r' : 'clear\r');
  };

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? null,
    [tabs, activeTabId]
  );

  const latencyLevel =
    liveLatencyMs === null ? '' : liveLatencyMs < 30 ? 'good' : liveLatencyMs < 100 ? 'warn' : 'slow';

  return (
    <section className="terminal-hero">
      <div className="terminal-topbar">
        <div className="terminal-tabs-group">
          <div className="terminal-tabs">
            {connected ? (
              <>
                {tabs.map((tab) => (
                  <div
                    key={tab.id}
                    className={`term-tab kind-${tab.runningCli ?? tab.kind} ${tab.id === activeTabId ? 'active' : ''}`}
                    onClick={() => setActiveTabId(tab.id)}
                  >
                    <TerminalIcon size={12} style={{ opacity: 0.7 }} />
                    <span>{tab.label}</span>
                    <button
                      className="term-tab-close"
                      title="关闭标签"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCloseTab(tab.id);
                      }}
                    >
                      <X size={11} />
                    </button>
                  </div>
                ))}
                <button
                  className="btn btn-icon btn-sm btn-ghost"
                  onClick={() =>
                    spawnTerminal({ kind: 'shell', initialDir: remotePath || undefined })
                  }
                  disabled={spawning}
                  title="新建 Shell 标签"
                >
                  <Plus size={14} />
                </button>
              </>
            ) : (
              <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)', paddingLeft: 4 }}>
                SSH 终端
              </span>
            )}
          </div>
        </div>

        <div className="terminal-cli-launcher">
          <button
            className="btn btn-sm btn-ghost"
            disabled={!connected || !activeTab?.alive || !remotePath}
            onClick={handleSyncCwd}
            title={`切换终端目录至 ${remotePath || '远程目录'}`}
          >
            <FolderSync size={13} />
            同步目录
          </button>

          <button
            className="btn btn-sm btn-ghost mono"
            style={{ padding: '0 7px' }}
            disabled={!connected || !activeTab?.alive}
            onClick={() => sendRawToActive('\x03')}
            title="发送 Ctrl+C 中断"
          >
            ^C
          </button>

          <div className="font-zoom-group" title="字号">
            <button
              className="btn btn-icon btn-sm btn-ghost"
              onClick={() => setFontSize((s) => Math.max(11, s - 1))}
              disabled={fontSize <= 11}
            >
              <Minus size={12} />
            </button>
            <span className="mono" style={{ fontSize: 11, minWidth: 24, textAlign: 'center', color: 'var(--text-secondary)' }}>
              {fontSize}
            </span>
            <button
              className="btn btn-icon btn-sm btn-ghost"
              onClick={() => setFontSize((s) => Math.min(20, s + 1))}
              disabled={fontSize >= 20}
            >
              <Plus size={12} />
            </button>
          </div>

          <button
            className="btn btn-icon btn-sm btn-ghost"
            disabled={!connected || !activeTab?.alive}
            onClick={handleClearScreen}
            title="清屏"
          >
            <Trash2 size={13} />
          </button>

          <button
            className="btn btn-icon btn-sm btn-ghost"
            style={showDetails ? { color: 'var(--accent-blue)' } : undefined}
            onClick={() => setShowDetails((v) => !v)}
            title="显示 / 隐藏状态详情栏"
          >
            <Info size={14} />
          </button>

          <button
            className="btn btn-icon btn-sm btn-ghost"
            onClick={onToggleMaximize}
            title={maximized ? '还原分屏' : '全屏终端'}
          >
            {maximized ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
        </div>
      </div>

      {connected && showDetails && (
        <div className="terminal-telemetry">
          <div className="telemetry-row">
            <span
              className="telemetry-item mono"
              title={`主机指纹: ${telemetry?.fingerprint || hostFingerprint || '—'}`}
            >
              {remoteUsername}@{telemetry?.hostname || remoteHost}:{remotePort ?? 22}
            </span>

            <span className="telemetry-sep">·</span>

            <span className="telemetry-item" title={`内核: ${telemetry?.kernel ?? '—'}`}>
              <Cpu size={11} />
              <span>{telemetry ? `${telemetry.osName} (${telemetry.arch})` : '读取中...'}</span>
            </span>

            <span className="telemetry-sep">·</span>

            <span className="telemetry-item mono">
              <Sparkles size={11} />
              <span>{telemetry?.shell ?? '—'}</span>
            </span>

            <span className="telemetry-sep">·</span>

            <span className="telemetry-item mono" title="SSH 传输层实时往返延迟 (Ping RTT)">
              <Wifi size={11} />
              <span className={`latency-${latencyLevel}`}>
                {liveLatencyMs !== null ? `${liveLatencyMs} ms` : '—'}
              </span>
            </span>

            <span className="telemetry-sep">·</span>

            <span className="telemetry-item mono" title="当前终端行列尺寸">
              {activeTab ? `${activeTab.cols}×${activeTab.rows}` : '—'}
            </span>

            <span className="telemetry-sep">·</span>

            <span className="telemetry-item mono" title="会话时长">
              <Clock size={11} />
              <span>{activeTab ? formatDuration(nowTick - activeTab.createdAt) : '00:00:00'}</span>
            </span>

            <span className="telemetry-sep">·</span>

            <span className="telemetry-item mono" title="会话收发字节数">
              ↑{formatBytes(activeTab ? (trafficRef.current.get(activeTab.id)?.sent ?? 0) : 0)} ↓
              {formatBytes(activeTab ? (trafficRef.current.get(activeTab.id)?.recv ?? 0) : 0)}
            </span>

            {telemetry?.diskSummary && telemetry.diskSummary !== '—' && (
              <>
                <span className="telemetry-sep">·</span>
                <span className="telemetry-item mono" title="远端主目录可用磁盘">
                  <HardDrive size={11} />
                  <span>{telemetry.diskSummary}</span>
                </span>
              </>
            )}

            <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6 }}>
              {activeTab && !activeTab.alive && (
                <button
                  className="btn btn-sm btn-primary"
                  style={{ height: 22, padding: '0 8px', fontSize: 11 }}
                  onClick={() => {
                    const prevKind = activeTab.kind;
                    const prevLabel = activeTab.label;
                    const prevDir = activeTab.cwdHint;
                    handleCloseTab(activeTab.id);
                    spawnTerminal({ kind: prevKind, label: prevLabel, initialDir: prevDir });
                  }}
                >
                  <RotateCcw size={11} />
                  重开
                </button>
              )}
              <button
                className="btn btn-icon btn-sm btn-ghost"
                style={{ width: 22, height: 22 }}
                onClick={refreshTelemetry}
                disabled={probing}
                title="刷新主机信息与延迟"
              >
                <RefreshCw size={11} className={probing ? 'spin' : ''} />
              </button>
            </div>
          </div>
        </div>
      )}

      {connected && activeTab?.alive && activeTab.runningCli && (
        <CliQuotaRow
          key={`${activeTab.id}:${activeTab.cliRun}`}
          id={activeTab.id}
          cli={activeTab.runningCli}
          snapshot={activeTab.cliQuota}
          codexTitleTokens={activeTab.codexTitleTokens}
          now={nowTick}
          pendingRequest={quotaRequestRef}
        />
      )}

      {!connected ? (
        <div className="terminal-empty-stage">
          <div className="terminal-hero-empty">
            <div className="hero-icon-ring">
              <TerminalIcon size={24} color="var(--accent-blue)" />
            </div>
            <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)' }}>
              连接主机后开启远程终端
            </div>
            <div
              style={{
                maxWidth: 460,
                lineHeight: 1.6,
                color: 'var(--text-secondary)',
                fontSize: 12.5,
              }}
            >
              在上方输入局域网 Mac / 远程电脑地址并连接，即可多标签操控 Claude、Codex、AGY 等 CLI，并在下方直接互传文件。
            </div>

            {savedHosts.length > 0 && (
              <div className="quick-host-grid" style={{ maxWidth: 520 }}>
                {savedHosts.slice(0, 4).map((host) => (
                  <button
                    key={host.id}
                    className="quick-host-card"
                    onClick={() => onQuickConnectHost(host)}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontWeight: 600,
                          fontSize: 13,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {host.name}
                      </div>
                      <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {host.username}@{host.host}
                      </div>
                    </div>
                    <PlugZap size={14} color="var(--accent-blue)" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div
          ref={stageRef}
          className="terminal-stage"
          data-wallpaper={activeTab?.runningCli}
          onContextMenu={(e) => {
            e.preventDefault();
            if (!activeTabId) return;
            const rec = instancesRef.current.get(activeTabId);
            if (rec?.term.hasSelection()) {
              navigator.clipboard.writeText(rec.term.getSelection()).catch(() => {});
              rec.term.clearSelection();
              onNotify('已复制选中内容');
            } else {
              navigator.clipboard
                .readText()
                .then((text) => {
                  if (text) window.electronApi.writeTerminal(activeTabId, text);
                })
                .catch(() => {});
            }
          }}
        />
      )}
    </section>
  );
};
