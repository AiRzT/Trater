import React from 'react';
import {
  HelpCircle,
  KeyRound,
  Moon,
  Plug,
  PlugZap,
  PlusSquare,
  Save,
  Server,
  Sparkles,
  Sun,
} from 'lucide-react';
import logoUrl from '../assets/logo.png';
import type {
  AuthType,
  ConflictPolicy,
  ConnectionConfig,
  ConnectionStatus,
  SavedHost,
  ThemeMode,
  TransferProtocol,
} from '../../shared/types';

interface ConnectionBarProps {
  status: ConnectionStatus;
  connecting: boolean;
  form: ConnectionConfig;
  saveOnConnect: boolean;
  savedHosts: SavedHost[];
  protocol: TransferProtocol;
  conflictPolicy: ConflictPolicy;
  theme: ThemeMode;
  onChangeForm: (next: ConnectionConfig) => void;
  onToggleSaveOnConnect: (v: boolean) => void;
  onSelectSavedHost: (hostId: string) => void;
  onConnect: (e: React.FormEvent) => void;
  onDisconnect: () => void;
  onChangeProtocol: (p: TransferProtocol) => void;
  onChangeConflictPolicy: (c: ConflictPolicy) => void;
  onCycleTheme: () => void;
  onOpenHostManager: () => void;
  onOpenSetupGuide: () => void;
  onOpenNewWindow: () => void;
}

const THEME_META: Record<ThemeMode, { label: string; icon: React.ReactNode }> = {
  dark: { label: '深灰', icon: <Moon size={14} /> },
  midnight: { label: '极夜', icon: <Sparkles size={14} /> },
  light: { label: '浅色', icon: <Sun size={14} /> },
};

export const ConnectionBar: React.FC<ConnectionBarProps> = ({
  status,
  connecting,
  form,
  saveOnConnect,
  savedHosts,
  protocol,
  conflictPolicy,
  theme,
  onChangeForm,
  onToggleSaveOnConnect,
  onSelectSavedHost,
  onConnect,
  onDisconnect,
  onChangeProtocol,
  onChangeConflictPolicy,
  onCycleTheme,
  onOpenHostManager,
  onOpenSetupGuide,
  onOpenNewWindow,
}) => {
  const selectedSaved = savedHosts.find((h) => h.id === form.id);

  const pickKey = async () => {
    const picked = await window.electronApi.pickKeyFile();
    if (picked) {
      onChangeForm({ ...form, authType: 'privateKey', privateKeyPath: picked });
    }
  };

  const themeInfo = THEME_META[theme];

  return (
    <header className="header-wrap">
      <div className="topbar">
        <div className="topbar-left">
          <div className="brand-chip">
            <img src={logoUrl} alt="Trater" className="brand-logo-img" />
            <span className="brand-title">Trater</span>
          </div>

          {status.connected ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
              <div
                className="session-pill connected"
                title={`SSH 指纹: ${status.hostFingerprint ?? '未知'}`}
              >
                <span className="status-dot online" />
                <span className="mono" style={{ fontSize: 12 }}>
                  {status.username}@{status.host}
                </span>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                style={{ color: 'var(--text-secondary)' }}
                onClick={onDisconnect}
              >
                <Plug size={13} />
                断开
              </button>
            </div>
          ) : (
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>未连接</span>
          )}
        </div>

        <div className="topbar-right">
          <div className="segmented" title="选择文件传输协议">
            <button
              type="button"
              className={`segmented-btn ${protocol === 'sftp' ? 'active-sftp' : ''}`}
              onClick={() => onChangeProtocol('sftp')}
            >
              SFTP
            </button>
            <button
              type="button"
              className={`segmented-btn ${protocol === 'scp' ? 'active-scp' : ''}`}
              onClick={() => onChangeProtocol('scp')}
            >
              SCP
            </button>
          </div>

          <select
            className="select select-soft"
            style={{ width: 112 }}
            value={conflictPolicy}
            onChange={(e) => onChangeConflictPolicy(e.target.value as ConflictPolicy)}
            title="同名文件冲突策略"
          >
            <option value="overwrite">覆盖同名</option>
            <option value="skip">跳过同名</option>
            <option value="rename">自动重命名</option>
          </select>

          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={onCycleTheme}
            title="切换外观主题（深灰 / 极夜 / 浅色）"
          >
            {themeInfo.icon}
            <span>{themeInfo.label}</span>
          </button>

          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={onOpenNewWindow}
            title="新建独立窗口，可同时连接其他 SSH 主机 (Ctrl+Shift+N)"
          >
            <PlusSquare size={13} />
            新窗口
          </button>

          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={onOpenHostManager}
            title="管理已保存的主机"
          >
            <Server size={13} />
            主机
          </button>

          <button
            type="button"
            className="btn btn-icon btn-sm btn-ghost"
            onClick={onOpenSetupGuide}
            title="连接配置指南"
          >
            <HelpCircle size={15} />
          </button>
        </div>
      </div>

      {!status.connected && (
        <form className="connect-strip" onSubmit={onConnect}>
          <select
            className="select"
            style={{ width: 152 }}
            value={form.id ?? ''}
            onChange={(e) => onSelectSavedHost(e.target.value)}
          >
            <option value="">选择常用主机...</option>
            {savedHosts.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name} ({h.host})
              </option>
            ))}
          </select>

          <input
            className="input mono"
            style={{ width: 175 }}
            placeholder="IP 或 MacBook.local"
            value={form.host}
            onChange={(e) => onChangeForm({ ...form, id: undefined, host: e.target.value })}
          />

          <input
            className="input mono"
            style={{ width: 60 }}
            type="number"
            placeholder="22"
            value={form.port}
            onChange={(e) => onChangeForm({ ...form, port: Number(e.target.value) || 22 })}
            title="SSH 端口"
          />

          <input
            className="input"
            style={{ width: 115 }}
            placeholder="用户名"
            value={form.username}
            onChange={(e) => onChangeForm({ ...form, id: undefined, username: e.target.value })}
          />

          <select
            className="select"
            style={{ width: 80 }}
            value={form.authType}
            onChange={(e) => onChangeForm({ ...form, authType: e.target.value as AuthType })}
          >
            <option value="password">密码</option>
            <option value="privateKey">私钥</option>
          </select>

          {form.authType === 'password' ? (
            <input
              className="input"
              style={{ width: 145 }}
              type="password"
              placeholder={selectedSaved?.hasSavedPassword ? '••••• (已保存)' : '密码'}
              value={form.password ?? ''}
              onChange={(e) => onChangeForm({ ...form, password: e.target.value })}
            />
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <input
                className="input mono"
                style={{ width: 170 }}
                placeholder="SSH 私钥路径"
                value={form.privateKeyPath ?? ''}
                onChange={(e) => onChangeForm({ ...form, privateKeyPath: e.target.value })}
              />
              <button type="button" className="btn btn-icon" title="选择私钥" onClick={pickKey}>
                <KeyRound size={14} />
              </button>
            </div>
          )}

          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 12,
              color: 'var(--text-secondary)',
              cursor: 'pointer',
              marginLeft: 2,
            }}
          >
            <input
              type="checkbox"
              className="soft-check"
              checked={saveOnConnect}
              onChange={(e) => onToggleSaveOnConnect(e.target.checked)}
            />
            <Save size={12} />
            <span>记住</span>
          </label>

          <button
            type="submit"
            className="btn btn-primary"
            style={{ marginLeft: 'auto' }}
            disabled={connecting || !form.host.trim() || !form.username.trim()}
          >
            <PlugZap size={14} />
            {connecting ? '连接中...' : '连接'}
          </button>
        </form>
      )}
    </header>
  );
};
