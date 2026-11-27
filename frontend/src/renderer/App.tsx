import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import type {
  AppSettings,
  BookmarkItem,
  ConflictPolicy,
  ConnectionConfig,
  ConnectionStatus,
  FileEntry,
  QuickLocation,
  SavedHost,
  ThemeMode,
  TransferProtocol,
  TransferTask,
} from '../shared/types';
import { basenamePath, joinPath } from '../shared/pathUtils';
import { ConnectionBar } from './components/ConnectionBar';
import { TerminalPanel } from './components/TerminalPanel';
import { FilePane, type DragTransferPayload } from './components/FilePane';
import { FileTransferDock, type LowerTab } from './components/FileTransferDock';
import { HostManagerModal } from './components/HostManagerModal';
import { SetupGuideModal } from './components/SetupGuideModal';
import { ConfirmDeleteModal, TextPromptModal } from './components/Dialogs';

const INITIAL_STATUS: ConnectionStatus = {
  connected: false,
  localOs: 'win32',
  localHome: '',
};

const INITIAL_SETTINGS: AppSettings = {
  defaultProtocol: 'sftp',
  defaultConflictPolicy: 'overwrite',
  maxConcurrentTransfers: 2,
  showHiddenLocal: false,
  showHiddenRemote: false,
  theme: 'dark',
};

const THEME_CYCLE: ThemeMode[] = ['dark', 'midnight', 'light'];

interface ToastItem {
  id: number;
  message: string;
}

export default function App() {
  const [status, setStatus] = useState<ConnectionStatus>(INITIAL_STATUS);
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [settings, setSettings] = useState<AppSettings>(INITIAL_SETTINGS);
  const [savedHosts, setSavedHosts] = useState<SavedHost[]>([]);
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [tasks, setTasks] = useState<TransferTask[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // Split layout state: Terminal on TOP (percentage height), Files & Queue BELOW
  const [terminalRatio, setTerminalRatio] = useState(0.54);
  const [terminalMaximized, setTerminalMaximized] = useState(false);
  const [lowerTab, setLowerTab] = useState<LowerTab>('files');
  const [lowerCollapsed, setLowerCollapsed] = useState(false);
  const [resizingSplit, setResizingSplit] = useState(false);
  const [terminalOpenPathReq, setTerminalOpenPathReq] = useState<{
    path: string;
    seq: number;
  } | null>(null);

  const mainStageRef = useRef<HTMLDivElement>(null);

  const [form, setForm] = useState<ConnectionConfig>({
    host: '',
    port: 22,
    username: '',
    authType: 'password',
    password: '',
    privateKeyPath: '',
  });
  const [saveOnConnect, setSaveOnConnect] = useState(true);

  // Local pane state
  const [localQuick, setLocalQuick] = useState<QuickLocation[]>([]);
  const [localPath, setLocalPath] = useState('');
  const [localParent, setLocalParent] = useState<string | null>(null);
  const [localEntries, setLocalEntries] = useState<FileEntry[]>([]);
  const [localLoading, setLocalLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localSelected, setLocalSelected] = useState<Set<string>>(new Set());

  // Remote pane state
  const [remoteQuick, setRemoteQuick] = useState<QuickLocation[]>([]);
  const [remotePath, setRemotePath] = useState('');
  const [remoteParent, setRemoteParent] = useState<string | null>(null);
  const [remoteEntries, setRemoteEntries] = useState<FileEntry[]>([]);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [remoteSelected, setRemoteSelected] = useState<Set<string>>(new Set());

  // Modals
  const [hostModalOpen, setHostModalOpen] = useState(false);
  const [guideModalOpen, setGuideModalOpen] = useState(false);
  const [folderPromptSide, setFolderPromptSide] = useState<'local' | 'remote' | null>(null);
  const [renamePrompt, setRenamePrompt] = useState<{
    side: 'local' | 'remote';
    entry: FileEntry;
  } | null>(null);
  const [deletePrompt, setDeletePrompt] = useState<{
    side: 'local' | 'remote';
    entries: FileEntry[];
  } | null>(null);

  const localPathRef = useRef(localPath);
  localPathRef.current = localPath;
  const remotePathRef = useRef(remotePath);
  remotePathRef.current = remotePath;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const completedIdsRef = useRef<Set<string>>(new Set());
  const toastSeqRef = useRef(0);

  const pushToast = useCallback((message: string) => {
    const id = ++toastSeqRef.current;
    setToasts((prev) => [...prev.slice(-3), { id, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2600);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme || 'dark');
  }, [settings.theme]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        window.electronApi.openNewWindow();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const loadLocalDir = useCallback(async (dirPath: string, showHidden: boolean) => {
    if (!dirPath) return;
    setLocalLoading(true);
    setLocalError(null);
    try {
      const listing = await window.electronApi.listLocalDir(dirPath, showHidden);
      setLocalPath(listing.path);
      setLocalParent(listing.parentPath);
      setLocalEntries(listing.entries);
      setLocalSelected(new Set());
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setLocalLoading(false);
    }
  }, []);

  const loadRemoteDir = useCallback(async (dirPath: string, showHidden: boolean) => {
    if (!dirPath) return;
    setRemoteLoading(true);
    setRemoteError(null);
    try {
      const listing = await window.electronApi.listRemoteDir(dirPath, showHidden);
      setRemotePath(listing.path);
      setRemoteParent(listing.parentPath);
      setRemoteEntries(listing.entries);
      setRemoteSelected(new Set());
    } catch (err) {
      setRemoteError(err instanceof Error ? err.message : String(err));
    } finally {
      setRemoteLoading(false);
    }
  }, []);

  useEffect(() => {
    let disposed = false;

    const init = async () => {
      const [localInfo, appSettings, hosts, bms, initialTasks, connStatus] = await Promise.all([
        window.electronApi.getLocalInfo(),
        window.electronApi.getSettings(),
        window.electronApi.getSavedHosts(),
        window.electronApi.getBookmarks(),
        window.electronApi.getTransfers(),
        window.electronApi.getConnectionStatus(),
      ]);
      if (disposed) return;

      setLocalQuick(localInfo.quickLocations);
      setSettings(appSettings);
      setSavedHosts(hosts);
      setBookmarks(bms);
      setTasks(initialTasks);
      setStatus(connStatus);

      await loadLocalDir(localInfo.home, appSettings.showHiddenLocal);
      if (connStatus.connected && connStatus.remoteHome) {
        const rQuick = await window.electronApi.getRemoteQuickLocations();
        if (!disposed) {
          setRemoteQuick(rQuick);
          await loadRemoteDir(connStatus.remoteHome, appSettings.showHiddenRemote);
        }
      }
    };

    init();

    const unsubTransfers = window.electronApi.onTransfersUpdate((nextTasks) => {
      setTasks(nextTasks);
      let shouldRefreshLocal = false;
      let shouldRefreshRemote = false;

      for (const task of nextTasks) {
        if (task.status === 'completed' && !completedIdsRef.current.has(task.id)) {
          completedIdsRef.current.add(task.id);
          if (task.direction === 'upload' && task.targetDir === remotePathRef.current) {
            shouldRefreshRemote = true;
          } else if (task.direction === 'download' && task.targetDir === localPathRef.current) {
            shouldRefreshLocal = true;
          }
        }
      }

      if (shouldRefreshLocal && localPathRef.current) {
        loadLocalDir(localPathRef.current, settingsRef.current.showHiddenLocal);
      }
      if (shouldRefreshRemote && remotePathRef.current) {
        loadRemoteDir(remotePathRef.current, settingsRef.current.showHiddenRemote);
      }
    });

    const unsubConn = window.electronApi.onConnectionChange((nextStatus) => {
      setStatus(nextStatus);
      if (!nextStatus.connected) {
        setRemotePath('');
        setRemoteParent(null);
        setRemoteEntries([]);
        setRemoteQuick([]);
        setRemoteSelected(new Set());
      }
    });

    return () => {
      disposed = true;
      unsubTransfers();
      unsubConn();
    };
  }, [loadLocalDir, loadRemoteDir]);

  const executeConnect = async (configToUse: ConnectionConfig, persistHost: boolean) => {
    setConnecting(true);
    setConnectError(null);
    try {
      const nextStatus = await window.electronApi.connect(configToUse, persistHost);
      setStatus(nextStatus);
      const hosts = await window.electronApi.getSavedHosts();
      setSavedHosts(hosts);

      if (configToUse.defaultLocalPath) {
        await loadLocalDir(configToUse.defaultLocalPath, settings.showHiddenLocal);
      }

      const rQuick = await window.electronApi.getRemoteQuickLocations();
      setRemoteQuick(rQuick);
      const targetRemote = configToUse.defaultRemotePath || nextStatus.remoteHome || '/';
      await loadRemoteDir(targetRemote, settings.showHiddenRemote);
      pushToast(`已连接到 ${nextStatus.username}@${nextStatus.host}`);
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : String(err));
    } finally {
      setConnecting(false);
    }
  };

  const handleFormConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.host.trim() || !form.username.trim()) return;
    await executeConnect({ ...form, preferredProtocol: settings.defaultProtocol }, saveOnConnect);
  };

  const handleSelectSavedHost = (hostId: string) => {
    if (!hostId) {
      setForm({
        host: '',
        port: 22,
        username: '',
        authType: 'password',
        password: '',
        privateKeyPath: '',
      });
      return;
    }
    const found = savedHosts.find((h) => h.id === hostId);
    if (!found) return;
    setForm({
      id: found.id,
      name: found.name,
      host: found.host,
      port: found.port,
      username: found.username,
      authType: found.authType,
      password: '',
      privateKeyPath: found.privateKeyPath ?? '',
      defaultRemotePath: found.defaultRemotePath,
      defaultLocalPath: found.defaultLocalPath,
      preferredProtocol: found.preferredProtocol,
    });
    if (found.preferredProtocol !== settings.defaultProtocol) {
      handleChangeProtocol(found.preferredProtocol);
    }
  };

  const handleConnectFromHost = (host: SavedHost) => {
    const cfg: ConnectionConfig = {
      id: host.id,
      name: host.name,
      host: host.host,
      port: host.port,
      username: host.username,
      authType: host.authType,
      privateKeyPath: host.privateKeyPath,
      defaultRemotePath: host.defaultRemotePath,
      defaultLocalPath: host.defaultLocalPath,
      preferredProtocol: host.preferredProtocol,
    };
    setForm(cfg);
    if (host.preferredProtocol !== settings.defaultProtocol) {
      handleChangeProtocol(host.preferredProtocol);
    }
    executeConnect(cfg, false);
  };

  const handleDisconnect = async () => {
    const nextStatus = await window.electronApi.disconnect();
    setStatus(nextStatus);
    pushToast('已断开远程连接');
  };

  const handleChangeProtocol = async (protocol: TransferProtocol) => {
    const next = await window.electronApi.updateSettings({ defaultProtocol: protocol });
    setSettings(next);
  };

  const handleChangeConflict = async (policy: ConflictPolicy) => {
    const next = await window.electronApi.updateSettings({ defaultConflictPolicy: policy });
    setSettings(next);
  };

  const handleCycleTheme = async () => {
    const idx = THEME_CYCLE.indexOf(settings.theme ?? 'dark');
    const nextTheme = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length];
    const next = await window.electronApi.updateSettings({ theme: nextTheme });
    setSettings(next);
  };

  const handleOpenTerminalAt = (targetDir?: string) => {
    if (targetDir) {
      setTerminalOpenPathReq((prev) => ({ path: targetDir, seq: (prev?.seq ?? 0) + 1 }));
    }
  };

  const handleStartSplitResize = (e: React.MouseEvent) => {
    if (terminalMaximized || lowerCollapsed || !mainStageRef.current) return;
    e.preventDefault();
    setResizingSplit(true);
    const rect = mainStageRef.current.getBoundingClientRect();

    const onMove = (ev: MouseEvent) => {
      const relativeY = ev.clientY - rect.top;
      const ratio = Math.max(0.24, Math.min(0.82, relativeY / rect.height));
      setTerminalRatio(ratio);
    };

    const onUp = () => {
      setResizingSplit(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const toggleHidden = async (side: 'local' | 'remote') => {
    if (side === 'local') {
      const nextVal = !settings.showHiddenLocal;
      const next = await window.electronApi.updateSettings({ showHiddenLocal: nextVal });
      setSettings(next);
      await loadLocalDir(localPath, nextVal);
    } else {
      const nextVal = !settings.showHiddenRemote;
      const next = await window.electronApi.updateSettings({ showHiddenRemote: nextVal });
      setSettings(next);
      if (status.connected) {
        await loadRemoteDir(remotePath, nextVal);
      }
    }
  };

  const selectedLocalEntries = useMemo(
    () => localEntries.filter((e) => localSelected.has(e.path)),
    [localEntries, localSelected]
  );

  const selectedRemoteEntries = useMemo(
    () => remoteEntries.filter((e) => remoteSelected.has(e.path)),
    [remoteEntries, remoteSelected]
  );

  const enqueueItems = async (
    direction: 'upload' | 'download',
    items: DragTransferPayload['items']
  ) => {
    if (!status.connected || items.length === 0) return;
    const targetDir = direction === 'upload' ? remotePath : localPath;
    if (!targetDir) return;
    setLowerCollapsed(false);
    setTerminalMaximized(false);
    await window.electronApi.enqueueTransfer({
      items,
      direction,
      targetDir,
      protocol: settings.defaultProtocol,
      conflictPolicy: settings.defaultConflictPolicy,
    });
    pushToast(
      `已加入 ${items.length} 项到 ${settings.defaultProtocol.toUpperCase()} ${direction === 'upload' ? '上传' : '下载'}队列`
    );
  };

  const handleUploadSelected = () => {
    enqueueItems(
      'upload',
      selectedLocalEntries.map((e) => ({
        name: e.name,
        sourcePath: e.path,
        isDirectory: e.isDirectory,
        size: e.size,
      }))
    );
  };

  const handleDownloadSelected = () => {
    enqueueItems(
      'download',
      selectedRemoteEntries.map((e) => ({
        name: e.name,
        sourcePath: e.path,
        isDirectory: e.isDirectory,
        size: e.size,
      }))
    );
  };

  const handleDropExternalToRemote = async (localPaths: string[]) => {
    if (!status.connected || !remotePath) return;
    const items = localPaths.map((p) => ({
      name: basenamePath(p, status.localOs),
      sourcePath: p,
      isDirectory: false,
      size: 0,
    }));
    await enqueueItems('upload', items);
  };

  const currentHostKey =
    status.connected && status.host ? `${status.username}@${status.host}:${status.port}` : undefined;
  const localBookmarks = useMemo(() => bookmarks.filter((b) => b.side === 'local'), [bookmarks]);
  const remoteBookmarks = useMemo(
    () =>
      bookmarks.filter(
        (b) => b.side === 'remote' && (!b.hostKey || b.hostKey === currentHostKey)
      ),
    [bookmarks, currentHostKey]
  );

  const handleAddBookmark = async (side: 'local' | 'remote') => {
    const p = side === 'local' ? localPath : remotePath;
    if (!p) return;
    const os = side === 'local' ? status.localOs : (status.remoteOs ?? 'posix');
    const label = basenamePath(p, os) || p;
    const updated = await window.electronApi.addBookmark({
      side,
      label,
      path: p,
      hostKey: side === 'remote' ? currentHostKey : undefined,
    });
    setBookmarks(updated);
    pushToast(`已收藏目录: ${label}`);
  };

  const handleCopyPath = (p: string) => {
    navigator.clipboard.writeText(p).catch(() => {});
    pushToast('已复制路径到剪贴板');
  };

  const handleConfirmNewFolder = async (folderName: string) => {
    const side = folderPromptSide;
    setFolderPromptSide(null);
    if (!side) return;
    try {
      if (side === 'local') {
        const target = joinPath(localPath, folderName, status.localOs, false);
        await window.electronApi.createLocalDir(target);
        await loadLocalDir(localPath, settings.showHiddenLocal);
      } else {
        const rOs = status.remoteOs ?? 'posix';
        const target = joinPath(remotePath, folderName, rOs, true);
        await window.electronApi.createRemoteDir(target);
        await loadRemoteDir(remotePath, settings.showHiddenRemote);
      }
      pushToast(`已创建文件夹: ${folderName}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (side === 'local') setLocalError(msg);
      else setRemoteError(msg);
    }
  };

  const handleConfirmRename = async (newName: string) => {
    const req = renamePrompt;
    setRenamePrompt(null);
    if (!req || newName === req.entry.name) return;
    try {
      if (req.side === 'local') {
        const newPath = joinPath(localPath, newName, status.localOs, false);
        await window.electronApi.renameLocalPath(req.entry.path, newPath);
        await loadLocalDir(localPath, settings.showHiddenLocal);
      } else {
        const rOs = status.remoteOs ?? 'posix';
        const newPath = joinPath(remotePath, newName, rOs, true);
        await window.electronApi.renameRemotePath(req.entry.path, newPath);
        await loadRemoteDir(remotePath, settings.showHiddenRemote);
      }
      pushToast(`已重命名为: ${newName}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (req.side === 'local') setLocalError(msg);
      else setRemoteError(msg);
    }
  };

  const handleConfirmDelete = async () => {
    const req = deletePrompt;
    setDeletePrompt(null);
    if (!req || req.entries.length === 0) return;
    const targets = req.entries.map((e) => e.path);
    try {
      if (req.side === 'local') {
        await window.electronApi.deleteLocalPaths(targets);
        await loadLocalDir(localPath, settings.showHiddenLocal);
      } else {
        await window.electronApi.deleteRemotePaths(targets);
        await loadRemoteDir(remotePath, settings.showHiddenRemote);
      }
      pushToast(`已删除 ${targets.length} 个项目`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (req.side === 'local') setLocalError(msg);
      else setRemoteError(msg);
    }
  };

  const topFlexStyle: React.CSSProperties =
    terminalMaximized || lowerCollapsed
      ? { flex: '1 1 0%', minHeight: 0 }
      : { height: `${Math.round(terminalRatio * 100)}%`, flexShrink: 0, minHeight: 190 };

  const layoutVersion = `${terminalMaximized}-${lowerCollapsed}-${Math.round(terminalRatio * 100)}`;

  return (
    <div className="app-shell">
      <ConnectionBar
        status={status}
        connecting={connecting}
        form={form}
        saveOnConnect={saveOnConnect}
        savedHosts={savedHosts}
        protocol={settings.defaultProtocol}
        conflictPolicy={settings.defaultConflictPolicy}
        theme={settings.theme ?? 'dark'}
        onChangeForm={setForm}
        onToggleSaveOnConnect={setSaveOnConnect}
        onSelectSavedHost={handleSelectSavedHost}
        onConnect={handleFormConnect}
        onDisconnect={handleDisconnect}
        onChangeProtocol={handleChangeProtocol}
        onChangeConflictPolicy={handleChangeConflict}
        onCycleTheme={handleCycleTheme}
        onOpenHostManager={() => setHostModalOpen(true)}
        onOpenSetupGuide={() => setGuideModalOpen(true)}
        onOpenNewWindow={() => window.electronApi.openNewWindow()}
      />

      {connectError && (
        <div className="error-banner">
          <span>连接失败：{connectError}</span>
          <button className="btn btn-icon btn-sm btn-ghost" onClick={() => setConnectError(null)}>
            <X size={13} />
          </button>
        </div>
      )}

      <div ref={mainStageRef} className={`main-stage ${resizingSplit ? 'is-resizing' : ''}`}>
        {/* TOP STAGE: Interactive SSH Terminal & AI CLI Control Center */}
        <div className="terminal-stage-wrap" style={topFlexStyle}>
          <TerminalPanel
            connected={status.connected}
            remoteHost={status.host}
            remotePort={status.port}
            remoteUsername={status.username}
            remoteOs={status.remoteOs}
            remotePath={remotePath}
            hostFingerprint={status.hostFingerprint}
            savedHosts={savedHosts}
            theme={settings.theme ?? 'dark'}
            maximized={terminalMaximized}
            layoutVersion={layoutVersion}
            openPathRequest={terminalOpenPathReq}
            onToggleMaximize={() => {
              setTerminalMaximized((v) => !v);
              if (lowerCollapsed) setLowerCollapsed(false);
            }}
            onQuickConnectHost={handleConnectFromHost}
            onNotify={pushToast}
          />
        </div>

        {/* DRAGGABLE HORIZONTAL SPLITTER */}
        {!terminalMaximized && !lowerCollapsed && (
          <div
            className="stage-resizer"
            onMouseDown={handleStartSplitResize}
            title="上下拖拽调整终端区与双栏文件区比例"
          >
            <span className="dock-resizer-pill" />
          </div>
        )}

        {/* LOWER STAGE: Dual-Pane SFTP/SCP File Browser & Transfer Queue */}
        {!terminalMaximized && (
          <FileTransferDock
            activeTab={lowerTab}
            collapsed={lowerCollapsed}
            tasks={tasks}
            onChangeTab={setLowerTab}
            onToggleCollapse={() => setLowerCollapsed((v) => !v)}
            onCancelTransfer={(id) => window.electronApi.cancelTransfer(id)}
            onRetryTransfer={(id) => window.electronApi.retryTransfer(id)}
            onClearFinishedTransfers={() => window.electronApi.clearFinishedTransfers()}
          >
            <main className="workspace">
              <FilePane
                side="local"
                title="本地目录"
                osFlavor={status.localOs}
                connected={true}
                currentPath={localPath}
                parentPath={localParent}
                entries={localEntries}
                loading={localLoading}
                error={localError}
                showHidden={settings.showHiddenLocal}
                quickLocations={localQuick}
                bookmarks={localBookmarks}
                selectedPaths={localSelected}
                protocol={settings.defaultProtocol}
                onNavigate={(p) => loadLocalDir(p, settings.showHiddenLocal)}
                onRefresh={() => loadLocalDir(localPath, settings.showHiddenLocal)}
                onToggleHidden={() => toggleHidden('local')}
                onSelectPaths={setLocalSelected}
                onTransferSelected={handleUploadSelected}
                onDropFromOtherPane={(items) => enqueueItems('download', items)}
                onRequestNewFolder={() => setFolderPromptSide('local')}
                onRequestRename={(entry) => setRenamePrompt({ side: 'local', entry })}
                onRequestDelete={(entries) => setDeletePrompt({ side: 'local', entries })}
                onAddBookmark={() => handleAddBookmark('local')}
                onDeleteBookmark={async (id) =>
                  setBookmarks(await window.electronApi.deleteBookmark(id))
                }
                onRevealLocal={(p) => window.electronApi.revealLocalPath(p)}
                onCopyPath={handleCopyPath}
                onDismissError={() => setLocalError(null)}
              />

              <div className="center-bridge">
                <span className={`protocol-pill ${settings.defaultProtocol}`}>
                  {settings.defaultProtocol.toUpperCase()}
                </span>
                <button
                  className="bridge-btn"
                  disabled={!status.connected || selectedLocalEntries.length === 0}
                  title={`通过 ${settings.defaultProtocol.toUpperCase()} 上传到远程目录`}
                  onClick={handleUploadSelected}
                >
                  {selectedLocalEntries.length > 0 && status.connected && (
                    <span className="bridge-count">{selectedLocalEntries.length}</span>
                  )}
                  <ArrowRight size={18} color="var(--accent-blue)" />
                  <span>上传</span>
                </button>
                <button
                  className="bridge-btn"
                  disabled={!status.connected || selectedRemoteEntries.length === 0}
                  title={`通过 ${settings.defaultProtocol.toUpperCase()} 下载到本地目录`}
                  onClick={handleDownloadSelected}
                >
                  {selectedRemoteEntries.length > 0 && status.connected && (
                    <span className="bridge-count dl">{selectedRemoteEntries.length}</span>
                  )}
                  <ArrowLeft size={18} color="var(--accent-green)" />
                  <span>下载</span>
                </button>
              </div>

              <FilePane
                side="remote"
                title={status.connected && status.host ? `远程 · ${status.host}` : '远程主机'}
                osFlavor={status.remoteOs ?? 'posix'}
                connected={status.connected}
                currentPath={remotePath}
                parentPath={remoteParent}
                entries={remoteEntries}
                loading={remoteLoading}
                error={remoteError}
                showHidden={settings.showHiddenRemote}
                quickLocations={remoteQuick}
                bookmarks={remoteBookmarks}
                savedHosts={savedHosts}
                selectedPaths={remoteSelected}
                protocol={settings.defaultProtocol}
                onNavigate={(p) => loadRemoteDir(p, settings.showHiddenRemote)}
                onRefresh={() => loadRemoteDir(remotePath, settings.showHiddenRemote)}
                onToggleHidden={() => toggleHidden('remote')}
                onSelectPaths={setRemoteSelected}
                onTransferSelected={handleDownloadSelected}
                onDropFromOtherPane={(items) => enqueueItems('upload', items)}
                onDropExternalFiles={handleDropExternalToRemote}
                onRequestNewFolder={() => setFolderPromptSide('remote')}
                onRequestRename={(entry) => setRenamePrompt({ side: 'remote', entry })}
                onRequestDelete={(entries) => setDeletePrompt({ side: 'remote', entries })}
                onAddBookmark={() => handleAddBookmark('remote')}
                onDeleteBookmark={async (id) =>
                  setBookmarks(await window.electronApi.deleteBookmark(id))
                }
                onOpenInTerminal={(dir) => handleOpenTerminalAt(dir)}
                onQuickConnectHost={handleConnectFromHost}
                onCopyPath={handleCopyPath}
                onDismissError={() => setRemoteError(null)}
                onOpenGuide={() => setGuideModalOpen(true)}
              />
            </main>
          </FileTransferDock>
        )}
      </div>

      {toasts.length > 0 && (
        <div className="toast-stack">
          {toasts.map((t) => (
            <div key={t.id} className="toast-item">
              {t.message}
            </div>
          ))}
        </div>
      )}

      <HostManagerModal
        open={hostModalOpen}
        hosts={savedHosts}
        onClose={() => setHostModalOpen(false)}
        onSaveHost={async (cfg) => {
          setSavedHosts(await window.electronApi.saveHostProfile(cfg));
          pushToast('主机配置已保存');
        }}
        onDeleteHost={async (id) => {
          setSavedHosts(await window.electronApi.deleteSavedHost(id));
          pushToast('已删除主机配置');
        }}
        onConnectHost={handleConnectFromHost}
      />

      <SetupGuideModal open={guideModalOpen} onClose={() => setGuideModalOpen(false)} />

      <TextPromptModal
        open={folderPromptSide !== null}
        title={folderPromptSide === 'local' ? '本地新建文件夹' : '远程新建文件夹'}
        label="文件夹名称"
        initialValue=""
        confirmLabel="创建"
        icon="folder"
        onCancel={() => setFolderPromptSide(null)}
        onConfirm={handleConfirmNewFolder}
      />

      <TextPromptModal
        open={renamePrompt !== null}
        title={renamePrompt?.side === 'local' ? '重命名本地项目' : '重命名远程项目'}
        label="新名称"
        initialValue={renamePrompt?.entry.name ?? ''}
        confirmLabel="保存"
        icon="rename"
        onCancel={() => setRenamePrompt(null)}
        onConfirm={handleConfirmRename}
      />

      <ConfirmDeleteModal
        open={deletePrompt !== null}
        sideLabel={deletePrompt?.side === 'local' ? '本地目录' : '远程主机'}
        names={deletePrompt?.entries.map((e) => e.name) ?? []}
        onCancel={() => setDeletePrompt(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
