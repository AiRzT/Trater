import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  Bookmark,
  BookmarkPlus,
  ChevronRight,
  Compass,
  Copy,
  Eye,
  EyeOff,
  File,
  FileArchive,
  FileCode2,
  FileImage,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Laptop,
  Pencil,
  PlugZap,
  RefreshCw,
  Search,
  Send,
  Terminal,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import type {
  BookmarkItem,
  FileEntry,
  OsFlavor,
  QuickLocation,
  SavedHost,
  TransferProtocol,
} from '../../shared/types';
import { splitBreadcrumbs } from '../../shared/pathUtils';
import { formatBytes, formatTimestamp } from '../utils/format';

export interface DragTransferPayload {
  fromSide: 'local' | 'remote';
  items: Array<{ name: string; sourcePath: string; isDirectory: boolean; size: number }>;
}

interface FilePaneProps {
  side: 'local' | 'remote';
  title: string;
  osFlavor: OsFlavor;
  connected: boolean;
  currentPath: string;
  parentPath: string | null;
  entries: FileEntry[];
  loading: boolean;
  error: string | null;
  showHidden: boolean;
  quickLocations: QuickLocation[];
  bookmarks: BookmarkItem[];
  savedHosts?: SavedHost[];
  selectedPaths: Set<string>;
  protocol: TransferProtocol;
  onNavigate: (path: string) => void;
  onRefresh: () => void;
  onToggleHidden: () => void;
  onSelectPaths: (paths: Set<string>) => void;
  onTransferSelected: () => void;
  onDropFromOtherPane: (items: DragTransferPayload['items']) => void;
  onDropExternalFiles?: (localPaths: string[]) => void;
  onRequestNewFolder: () => void;
  onRequestRename: (entry: FileEntry) => void;
  onRequestDelete: (entries: FileEntry[]) => void;
  onAddBookmark: () => void;
  onDeleteBookmark: (id: string) => void;
  onRevealLocal?: (path: string) => void;
  onOpenInTerminal?: (remoteDir: string) => void;
  onQuickConnectHost?: (host: SavedHost) => void;
  onCopyPath?: (path: string) => void;
  onDismissError: () => void;
  onOpenGuide?: () => void;
}

type SortKey = 'name' | 'size' | 'modifiedAt';

function pickFileIcon(entry: FileEntry) {
  if (entry.isDirectory) {
    return <Folder size={15} color="#eab308" fill="rgba(234, 179, 8, 0.22)" />;
  }
  const lower = entry.name.toLowerCase();
  if (/\.(png|jpg|jpeg|gif|webp|svg|bmp|heic|ico)$/.test(lower)) {
    return <FileImage size={15} color="#60a5fa" />;
  }
  if (/\.(zip|tar|gz|tgz|7z|rar|dmg|pkg|iso)$/.test(lower)) {
    return <FileArchive size={15} color="#f59e0b" />;
  }
  if (/\.(ts|tsx|js|jsx|py|json|md|html|css|sh|ps1|yaml|yml|rs|go|swift)$/.test(lower)) {
    return <FileCode2 size={15} color="#a78bfa" />;
  }
  return <File size={15} color="var(--text-muted)" />;
}

export const FilePane: React.FC<FilePaneProps> = ({
  side,
  title,
  osFlavor,
  connected,
  currentPath,
  parentPath,
  entries,
  loading,
  error,
  showHidden,
  quickLocations,
  bookmarks,
  savedHosts = [],
  selectedPaths,
  protocol,
  onNavigate,
  onRefresh,
  onToggleHidden,
  onSelectPaths,
  onTransferSelected,
  onDropFromOtherPane,
  onDropExternalFiles,
  onRequestNewFolder,
  onRequestRename,
  onRequestDelete,
  onAddBookmark,
  onDeleteBookmark,
  onRevealLocal,
  onOpenInTerminal,
  onQuickConnectHost,
  onCopyPath,
  onDismissError,
  onOpenGuide,
}) => {
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [editingPath, setEditingPath] = useState(false);
  const [pathDraft, setPathDraft] = useState(currentPath);
  const [filterText, setFilterText] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortAsc, setSortAsc] = useState(true);
  const [openMenu, setOpenMenu] = useState<'quick' | 'bookmarks' | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const [lastClickedIdx, setLastClickedIdx] = useState<number | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    entry: FileEntry | null;
  } | null>(null);

  const paneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPathDraft(currentPath);
    if (!currentPath) return;
    setHistory((prev) => {
      if (prev[historyIdx] === currentPath) return prev;
      const sliced = prev.slice(0, historyIdx + 1);
      if (sliced[sliced.length - 1] === currentPath) return sliced;
      const next = [...sliced, currentPath];
      setHistoryIdx(next.length - 1);
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPath]);

  useEffect(() => {
    const closeMenus = () => {
      setContextMenu(null);
      setOpenMenu(null);
    };
    window.addEventListener('click', closeMenus);
    return () => window.removeEventListener('click', closeMenus);
  }, []);

  const visibleEntries = useMemo(() => {
    const needle = filterText.trim().toLowerCase();
    const list = needle
      ? entries.filter((e) => e.name.toLowerCase().includes(needle))
      : [...entries];

    list.sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      let cmp = 0;
      if (sortKey === 'name') {
        cmp = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      } else if (sortKey === 'size') {
        cmp = a.size - b.size;
      } else {
        cmp = a.modifiedAt - b.modifiedAt;
      }
      return sortAsc ? cmp : -cmp;
    });
    return list;
  }, [entries, filterText, sortKey, sortAsc]);

  const maxFileSize = useMemo(() => {
    let max = 0;
    for (const e of visibleEntries) {
      if (!e.isDirectory && e.size > max) max = e.size;
    }
    return max;
  }, [visibleEntries]);

  const selectedEntries = useMemo(
    () => visibleEntries.filter((e) => selectedPaths.has(e.path)),
    [visibleEntries, selectedPaths]
  );

  const breadcrumbs = useMemo(
    () => (currentPath ? splitBreadcrumbs(currentPath, osFlavor, side === 'remote') : []),
    [currentPath, osFlavor, side]
  );

  const goBack = () => {
    if (historyIdx > 0) {
      const targetIdx = historyIdx - 1;
      const target = history[targetIdx];
      setHistoryIdx(targetIdx);
      onNavigate(target);
    }
  };

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((v) => !v);
    else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  const handleRowClick = (e: React.MouseEvent, entry: FileEntry, idx: number) => {
    if (e.shiftKey && lastClickedIdx !== null) {
      const start = Math.min(lastClickedIdx, idx);
      const end = Math.max(lastClickedIdx, idx);
      const next = new Set(e.ctrlKey || e.metaKey ? selectedPaths : []);
      for (let i = start; i <= end; i++) {
        next.add(visibleEntries[i].path);
      }
      onSelectPaths(next);
      return;
    }

    if (e.ctrlKey || e.metaKey) {
      const next = new Set(selectedPaths);
      if (next.has(entry.path)) next.delete(entry.path);
      else next.add(entry.path);
      onSelectPaths(next);
      setLastClickedIdx(idx);
      return;
    }

    onSelectPaths(new Set([entry.path]));
    setLastClickedIdx(idx);
  };

  const toggleCheckbox = (entry: FileEntry, idx: number) => {
    const next = new Set(selectedPaths);
    if (next.has(entry.path)) next.delete(entry.path);
    else next.add(entry.path);
    onSelectPaths(next);
    setLastClickedIdx(idx);
  };

  const toggleSelectAll = () => {
    if (selectedEntries.length === visibleEntries.length && visibleEntries.length > 0) {
      onSelectPaths(new Set());
    } else {
      onSelectPaths(new Set(visibleEntries.map((e) => e.path)));
    }
  };

  const handleDragStart = (e: React.DragEvent, entry: FileEntry) => {
    const itemsToDrag = selectedPaths.has(entry.path) ? selectedEntries : [entry];
    if (!selectedPaths.has(entry.path)) {
      onSelectPaths(new Set([entry.path]));
    }
    const payload: DragTransferPayload = {
      fromSide: side,
      items: itemsToDrag.map((it) => ({
        name: it.name,
        sourcePath: it.path,
        isDirectory: it.isDirectory,
        size: it.size,
      })),
    };
    e.dataTransfer.setData('application/x-lan-transfer', JSON.stringify(payload));
    e.dataTransfer.effectAllowed = 'copy';
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!connected) return;
    const hasInternal = e.dataTransfer.types.includes('application/x-lan-transfer');
    const hasExternal = side === 'remote' && e.dataTransfer.types.includes('Files');
    if (hasInternal || hasExternal) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      if (!dropActive) setDropActive(true);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDropActive(false);
    if (!connected) return;

    const raw = e.dataTransfer.getData('application/x-lan-transfer');
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as DragTransferPayload;
        if (parsed.fromSide !== side && parsed.items.length > 0) {
          onDropFromOtherPane(parsed.items);
        }
      } catch {
        // Ignore malformed payload
      }
      return;
    }

    if (side === 'remote' && e.dataTransfer.files.length > 0 && onDropExternalFiles) {
      const paths: string[] = [];
      for (const file of Array.from(e.dataTransfer.files)) {
        const p = window.electronApi.getPathForFile(file);
        if (p) paths.push(p);
      }
      if (paths.length > 0) {
        onDropExternalFiles(paths);
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!connected || editingPath) return;
    if (e.key === 'F5') {
      e.preventDefault();
      onRefresh();
    } else if (e.key === 'F2' && selectedEntries.length === 1) {
      e.preventDefault();
      onRequestRename(selectedEntries[0]);
    } else if (e.key === 'Delete' && selectedEntries.length > 0) {
      e.preventDefault();
      onRequestDelete(selectedEntries);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      onSelectPaths(new Set(visibleEntries.map((x) => x.path)));
    }
  };

  const submitPathDraft = (e: React.FormEvent) => {
    e.preventDefault();
    setEditingPath(false);
    const trimmed = pathDraft.trim();
    if (trimmed && trimmed !== currentPath) {
      onNavigate(trimmed);
    }
  };

  const handleContextMenu = (e: React.MouseEvent, entry: FileEntry | null) => {
    e.preventDefault();
    e.stopPropagation();
    if (!connected) return;
    if (entry && !selectedPaths.has(entry.path)) {
      onSelectPaths(new Set([entry.path]));
    }
    const clampedX = Math.min(e.clientX, window.innerWidth - 220);
    const clampedY = Math.min(e.clientY, window.innerHeight - 280);
    setContextMenu({ x: clampedX, y: clampedY, entry });
  };

  const osLabel = osFlavor === 'win32' ? 'Windows' : 'macOS';
  const transferVerb = side === 'local' ? '上传到远程' : '下载到本地';

  return (
    <section
      ref={paneRef}
      tabIndex={0}
      className={`pane-card ${dropActive ? 'drop-active' : ''}`}
      onKeyDown={handleKeyDown}
      onDragOver={handleDragOver}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDropActive(false);
        }
      }}
      onDrop={handleDrop}
    >
      {dropActive && (
        <div className="drop-overlay">
          <UploadCloud size={30} />
          <div>
            松开以 {protocol.toUpperCase()} {side === 'remote' ? '上传至' : '下载至'}
          </div>
          <div className="mono" style={{ fontSize: 11.5, opacity: 0.85 }}>
            {currentPath}
          </div>
        </div>
      )}

      <div className="pane-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
          {side === 'local' ? (
            <HardDrive size={14} color="var(--accent-blue)" />
          ) : (
            <Laptop size={14} color={connected ? 'var(--accent-green)' : 'var(--text-muted)'} />
          )}
          <span style={{ fontWeight: 600, fontSize: 12.5 }}>{title}</span>
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            {connected ? osLabel : '未连接'}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          {side === 'remote' && connected && onOpenInTerminal && (
            <button
              className="btn btn-sm btn-ghost"
              title="在终端中打开当前目录"
              onClick={() => onOpenInTerminal(currentPath)}
            >
              <Terminal size={13} />
              终端
            </button>
          )}

          <div className="dropdown-wrap" onClick={(e) => e.stopPropagation()}>
            <button
              className="btn btn-sm btn-ghost"
              disabled={!connected || quickLocations.length === 0}
              onClick={() => setOpenMenu((m) => (m === 'quick' ? null : 'quick'))}
            >
              <Compass size={13} />
              快捷
            </button>
            {openMenu === 'quick' && (
              <div className="dropdown-menu right">
                {quickLocations.map((loc) => (
                  <button
                    key={loc.path}
                    className="context-item"
                    onClick={() => {
                      setOpenMenu(null);
                      onNavigate(loc.path);
                    }}
                  >
                    <FolderOpen size={14} color="var(--accent-blue)" />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div>{loc.label}</div>
                      <div
                        className="mono"
                        style={{
                          fontSize: 10,
                          color: 'var(--text-muted)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {loc.path}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="dropdown-wrap" onClick={(e) => e.stopPropagation()}>
            <button
              className="btn btn-sm btn-ghost"
              disabled={!connected}
              onClick={() => setOpenMenu((m) => (m === 'bookmarks' ? null : 'bookmarks'))}
            >
              <Bookmark size={13} />
              {bookmarks.length > 0 ? bookmarks.length : '书签'}
            </button>
            {openMenu === 'bookmarks' && (
              <div className="dropdown-menu right">
                {bookmarks.length === 0 ? (
                  <div style={{ padding: '10px 12px', fontSize: 12, color: 'var(--text-muted)' }}>
                    暂无收藏目录
                  </div>
                ) : (
                  bookmarks.map((bm) => (
                    <div key={bm.id} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <button
                        className="context-item"
                        style={{ flex: 1 }}
                        onClick={() => {
                          setOpenMenu(null);
                          onNavigate(bm.path);
                        }}
                      >
                        <Bookmark size={13} color="#eab308" />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div>{bm.label}</div>
                          <div
                            className="mono"
                            style={{
                              fontSize: 10,
                              color: 'var(--text-muted)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {bm.path}
                          </div>
                        </div>
                      </button>
                      <button
                        className="btn btn-icon btn-sm btn-ghost"
                        title="移除书签"
                        onClick={() => onDeleteBookmark(bm.id)}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          <button
            className="btn btn-icon btn-sm btn-ghost"
            disabled={!connected || !currentPath}
            title="收藏当前目录"
            onClick={onAddBookmark}
          >
            <BookmarkPlus size={13} />
          </button>
        </div>
      </div>

      <div className="pane-toolbar">
        <button
          className="btn btn-icon btn-sm btn-ghost"
          disabled={!connected || historyIdx <= 0}
          title="后退"
          onClick={goBack}
        >
          <ArrowLeft size={13} />
        </button>
        <button
          className="btn btn-icon btn-sm btn-ghost"
          disabled={!connected || !parentPath}
          title="上级目录"
          onClick={() => parentPath && onNavigate(parentPath)}
        >
          <ArrowUp size={13} />
        </button>
        <button
          className="btn btn-icon btn-sm btn-ghost"
          disabled={!connected || loading}
          title="刷新 (F5)"
          onClick={onRefresh}
        >
          <RefreshCw size={13} className={loading ? 'spin' : ''} />
        </button>
        <button
          className="btn btn-icon btn-sm btn-ghost"
          disabled={!connected}
          title={showHidden ? '隐藏 .* 文件' : '显示 .* 隐藏文件'}
          onClick={onToggleHidden}
          style={showHidden ? { color: 'var(--accent-blue)' } : undefined}
        >
          {showHidden ? <Eye size={13} /> : <EyeOff size={13} />}
        </button>

        <div className="toolbar-sep" />

        <button
          className="btn btn-icon btn-sm btn-ghost"
          disabled={!connected}
          onClick={onRequestNewFolder}
          title="新建文件夹"
        >
          <FolderPlus size={14} />
        </button>
        <button
          className="btn btn-icon btn-sm btn-ghost"
          disabled={!connected || selectedEntries.length !== 1}
          onClick={() => selectedEntries[0] && onRequestRename(selectedEntries[0])}
          title="重命名 (F2)"
        >
          <Pencil size={13} />
        </button>
        <button
          className="btn btn-icon btn-sm btn-ghost"
          style={selectedEntries.length > 0 ? { color: 'var(--accent-red)' } : undefined}
          disabled={!connected || selectedEntries.length === 0}
          onClick={() => onRequestDelete(selectedEntries)}
          title="删除选中项 (Delete)"
        >
          <Trash2 size={13} />
        </button>

        <div className="path-inline" onDoubleClick={() => {
          if (connected) {
            setPathDraft(currentPath);
            setEditingPath(true);
          }
        }}>
          {editingPath ? (
            <form onSubmit={submitPathDraft} style={{ display: 'flex', flex: 1, gap: 4 }}>
              <input
                className="input input-sm mono"
                style={{ flex: 1, height: 24 }}
                autoFocus
                value={pathDraft}
                onChange={(e) => setPathDraft(e.target.value)}
                onBlur={() => setEditingPath(false)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setEditingPath(false);
                    setPathDraft(currentPath);
                  }
                }}
              />
            </form>
          ) : (
            <>
              <div className="breadcrumbs">
                {breadcrumbs.map((seg, i) => (
                  <React.Fragment key={seg.path}>
                    {i > 0 && <ChevronRight size={11} className="crumb-sep" />}
                    <button
                      className={`crumb-btn ${i === breadcrumbs.length - 1 ? 'current' : ''}`}
                      onClick={() => onNavigate(seg.path)}
                    >
                      {seg.label}
                    </button>
                  </React.Fragment>
                ))}
              </div>
              {connected && onCopyPath && currentPath && (
                <button
                  className="btn btn-icon btn-sm btn-ghost"
                  style={{ width: 22, height: 22 }}
                  title="复制路径"
                  onClick={() => onCopyPath(currentPath)}
                >
                  <Copy size={11} />
                </button>
              )}
            </>
          )}
        </div>

        <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
          <Search
            size={12}
            style={{
              position: 'absolute',
              left: 8,
              color: 'var(--text-muted)',
              pointerEvents: 'none',
            }}
          />
          <input
            className="input input-sm search-pill"
            style={{ width: 122, paddingLeft: 24, paddingRight: filterText ? 20 : 8 }}
            placeholder="搜索..."
            disabled={!connected}
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
          />
          {filterText && (
            <button
              type="button"
              style={{
                position: 'absolute',
                right: 4,
                border: 'none',
                background: 'transparent',
                color: 'var(--text-muted)',
                cursor: 'pointer',
              }}
              onClick={() => setFilterText('')}
            >
              <X size={11} />
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="error-banner">
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{error}</span>
          <button className="btn btn-icon btn-sm btn-ghost" onClick={onDismissError}>
            <X size={12} />
          </button>
        </div>
      )}

      <div className="file-table-wrap" onContextMenu={(e) => handleContextMenu(e, null)}>
        {!connected ? (
          <div className="empty-state">
            <Laptop size={32} opacity={0.35} />
            <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)' }}>
              尚未连接远程主机
            </div>

            {savedHosts.length > 0 && onQuickConnectHost && (
              <div className="quick-host-grid">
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
                          fontSize: 12.5,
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

            {onOpenGuide && (
              <button className="btn btn-sm btn-ghost" onClick={onOpenGuide}>
                查看开启远程登录教程
              </button>
            )}
          </div>
        ) : (
          <table className="file-table">
            <thead>
              <tr>
                <th style={{ width: 32, textAlign: 'center', cursor: 'default' }}>
                  <input
                    type="checkbox"
                    className="soft-check"
                    checked={
                      visibleEntries.length > 0 && selectedEntries.length === visibleEntries.length
                    }
                    onChange={toggleSelectAll}
                  />
                </th>
                <th onClick={() => toggleSort('name')}>
                  名称 {sortKey === 'name' ? (sortAsc ? '↑' : '↓') : ''}
                </th>
                <th style={{ width: 92 }} onClick={() => toggleSort('size')}>
                  大小 {sortKey === 'size' ? (sortAsc ? '↑' : '↓') : ''}
                </th>
                <th style={{ width: 132 }} onClick={() => toggleSort('modifiedAt')}>
                  修改时间 {sortKey === 'modifiedAt' ? (sortAsc ? '↑' : '↓') : ''}
                </th>
              </tr>
            </thead>
            <tbody>
              {visibleEntries.length === 0 ? (
                <tr>
                  <td
                    colSpan={4}
                    style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)' }}
                  >
                    {loading
                      ? '正在读取目录...'
                      : filterText
                        ? '没有匹配的文件'
                        : '此目录为空'}
                  </td>
                </tr>
              ) : (
                visibleEntries.map((entry, idx) => {
                  const selected = selectedPaths.has(entry.path);
                  const barRatio =
                    !entry.isDirectory && maxFileSize > 0
                      ? Math.max(5, Math.round((entry.size / maxFileSize) * 84))
                      : 0;

                  return (
                    <tr
                      key={entry.path}
                      className={`file-row ${selected ? 'selected' : ''} ${entry.hidden ? 'hidden-entry' : ''}`}
                      title={`${entry.name}${entry.permissions ? ` (${entry.permissions})` : ''}`}
                      draggable
                      onDragStart={(e) => handleDragStart(e, entry)}
                      onClick={(e) => handleRowClick(e, entry, idx)}
                      onDoubleClick={() => {
                        if (entry.isDirectory) {
                          onNavigate(entry.path);
                        }
                      }}
                      onContextMenu={(e) => handleContextMenu(e, entry)}
                    >
                      <td
                        style={{ textAlign: 'center' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleCheckbox(entry, idx);
                        }}
                      >
                        <input
                          type="checkbox"
                          className="soft-check row-check"
                          checked={selected}
                          onChange={() => {}}
                        />
                      </td>
                      <td>
                        <div className="file-name-cell">
                          {pickFileIcon(entry)}
                          <span className="file-name-text">{entry.name}</span>
                          {entry.isSymlink && (
                            <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>↪</span>
                          )}
                        </div>
                      </td>
                      <td className="mono size-cell" style={{ color: 'var(--text-secondary)' }}>
                        {!entry.isDirectory && barRatio > 0 && (
                          <span className="size-bar" style={{ width: `${barRatio}%` }} />
                        )}
                        <span className="size-text">
                          {entry.isDirectory ? '—' : formatBytes(entry.size)}
                        </span>
                      </td>
                      <td className="mono" style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                        {formatTimestamp(entry.modifiedAt)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        )}
      </div>

      <div className="pane-footer">
        <span>
          {visibleEntries.length} 项
          {selectedEntries.length > 0 &&
            ` · 已选 ${selectedEntries.length} 项 (${formatBytes(
              selectedEntries.reduce((acc, cur) => acc + (cur.isDirectory ? 0 : cur.size), 0)
            )})`}
        </span>
        {side === 'remote' && connected && (
          <span style={{ color: 'var(--text-muted)' }}>支持直接拖入文件上传</span>
        )}
      </div>

      {contextMenu && (
        <div
          className="context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          {contextMenu.entry && (
            <>
              <button
                className="context-item"
                onClick={() => {
                  setContextMenu(null);
                  onTransferSelected();
                }}
              >
                <Send size={13} color="var(--accent-blue)" />
                <span>
                  {transferVerb} ({protocol.toUpperCase()})
                </span>
              </button>
              {contextMenu.entry.isDirectory && (
                <button
                  className="context-item"
                  onClick={() => {
                    const target = contextMenu.entry!.path;
                    setContextMenu(null);
                    onNavigate(target);
                  }}
                >
                  <FolderOpen size={13} color="#eab308" />
                  <span>打开目录</span>
                </button>
              )}
              {side === 'remote' && contextMenu.entry.isDirectory && onOpenInTerminal && (
                <button
                  className="context-item"
                  onClick={() => {
                    const target = contextMenu.entry!.path;
                    setContextMenu(null);
                    onOpenInTerminal(target);
                  }}
                >
                  <Terminal size={13} color="var(--accent-green)" />
                  <span>在终端中打开</span>
                </button>
              )}
              <div className="context-sep" />
              {selectedEntries.length === 1 && (
                <button
                  className="context-item"
                  onClick={() => {
                    const target = selectedEntries[0];
                    setContextMenu(null);
                    onRequestRename(target);
                  }}
                >
                  <Pencil size={13} />
                  <span>重命名</span>
                </button>
              )}
              <button
                className="context-item danger"
                onClick={() => {
                  const targets =
                    selectedEntries.length > 0 ? selectedEntries : [contextMenu.entry!];
                  setContextMenu(null);
                  onRequestDelete(targets);
                }}
              >
                <Trash2 size={13} />
                <span>删除 ({selectedEntries.length || 1})</span>
              </button>
              {side === 'local' && onRevealLocal && (
                <button
                  className="context-item"
                  onClick={() => {
                    const target = contextMenu.entry!.path;
                    setContextMenu(null);
                    onRevealLocal(target);
                  }}
                >
                  <FolderOpen size={13} />
                  <span>在系统中显示</span>
                </button>
              )}
              <div className="context-sep" />
            </>
          )}
          <button
            className="context-item"
            onClick={() => {
              setContextMenu(null);
              onRequestNewFolder();
            }}
          >
            <FolderPlus size={13} />
            <span>新建文件夹</span>
          </button>
          {side === 'remote' && onOpenInTerminal && (
            <button
              className="context-item"
              onClick={() => {
                setContextMenu(null);
                onOpenInTerminal(currentPath);
              }}
            >
              <Terminal size={13} color="var(--accent-green)" />
              <span>在此目录打开终端</span>
            </button>
          )}
          <button
            className="context-item"
            onClick={() => {
              setContextMenu(null);
              onAddBookmark();
            }}
          >
            <BookmarkPlus size={13} />
            <span>收藏当前目录</span>
          </button>
        </div>
      )}
    </section>
  );
};
