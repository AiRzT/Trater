import React, { useState } from 'react';
import { KeyRound, Laptop, Plus, Server, Trash2, X } from 'lucide-react';
import type { ConnectionConfig, SavedHost, TransferProtocol } from '../../shared/types';

interface HostManagerModalProps {
  open: boolean;
  hosts: SavedHost[];
  onClose: () => void;
  onSaveHost: (config: ConnectionConfig) => Promise<void>;
  onDeleteHost: (hostId: string) => Promise<void>;
  onConnectHost: (host: SavedHost) => void;
}

export const HostManagerModal: React.FC<HostManagerModalProps> = ({
  open,
  hosts,
  onClose,
  onSaveHost,
  onDeleteHost,
  onConnectHost,
}) => {
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  const [host, setHost] = useState('');
  const [port, setPort] = useState(22);
  const [username, setUsername] = useState('');
  const [authType, setAuthType] = useState<'password' | 'privateKey'>('password');
  const [password, setPassword] = useState('');
  const [privateKeyPath, setPrivateKeyPath] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [defaultRemotePath, setDefaultRemotePath] = useState('');
  const [preferredProtocol, setPreferredProtocol] = useState<TransferProtocol>('sftp');
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const resetForm = () => {
    setEditingId(undefined);
    setName('');
    setHost('');
    setPort(22);
    setUsername('');
    setAuthType('password');
    setPassword('');
    setPrivateKeyPath('');
    setPassphrase('');
    setDefaultRemotePath('');
    setPreferredProtocol('sftp');
  };

  const loadForEdit = (item: SavedHost) => {
    setEditingId(item.id);
    setName(item.name);
    setHost(item.host);
    setPort(item.port);
    setUsername(item.username);
    setAuthType(item.authType);
    setPassword('');
    setPrivateKeyPath(item.privateKeyPath ?? '');
    setPassphrase('');
    setDefaultRemotePath(item.defaultRemotePath ?? '');
    setPreferredProtocol(item.preferredProtocol);
  };

  const handlePickKey = async () => {
    const picked = await window.electronApi.pickKeyFile();
    if (picked) setPrivateKeyPath(picked);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!host.trim() || !username.trim()) return;
    setSaving(true);
    try {
      await onSaveHost({
        id: editingId,
        name: name.trim() || `${username.trim()}@${host.trim()}`,
        host: host.trim(),
        port: port || 22,
        username: username.trim(),
        authType,
        password: password ? password : undefined,
        privateKeyPath: authType === 'privateKey' ? privateKeyPath.trim() : undefined,
        passphrase: authType === 'privateKey' && passphrase ? passphrase : undefined,
        defaultRemotePath: defaultRemotePath.trim() || undefined,
        preferredProtocol,
      });
      resetForm();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth: 760 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
            <Server size={17} />
            <span>已保存主机管理 (Windows / macOS)</span>
          </div>
          <button className="btn btn-icon btn-sm" onClick={onClose}>
            <X size={14} />
          </button>
        </div>
        <div className="modal-body" style={{ display: 'grid', gridTemplateColumns: '1fr 1.15fr', gap: 16 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="field-label" style={{ margin: 0 }}>
                主机列表 ({hosts.length})
              </span>
              <button className="btn btn-sm" onClick={resetForm}>
                <Plus size={13} />
                新建
              </button>
            </div>
            <div
              style={{
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-root)',
                minHeight: 280,
                maxHeight: 360,
                overflow: 'auto',
              }}
            >
              {hosts.length === 0 ? (
                <div className="empty-state" style={{ padding: 24 }}>
                  <Laptop size={24} opacity={0.5} />
                  <span>暂无保存的局域网主机</span>
                </div>
              ) : (
                hosts.map((item) => (
                  <div
                    key={item.id}
                    style={{
                      padding: '9px 10px',
                      borderBottom: '1px solid var(--border-subtle)',
                      background: editingId === item.id ? 'var(--bg-selected)' : 'transparent',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <div
                      style={{ minWidth: 0, flex: 1, cursor: 'pointer' }}
                      onClick={() => loadForEdit(item)}
                    >
                      <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {item.name}
                      </div>
                      <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                        {item.username}@{item.host}:{item.port} · {item.preferredProtocol.toUpperCase()}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        className="btn btn-sm btn-primary"
                        onClick={() => {
                          onConnectHost(item);
                          onClose();
                        }}
                      >
                        连接
                      </button>
                      <button
                        className="btn btn-icon btn-sm btn-danger"
                        title="删除配置"
                        onClick={() => onDeleteHost(item.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <span className="field-label" style={{ margin: 0 }}>
              {editingId ? '编辑主机配置' : '添加局域网主机'}
            </span>
            <div>
              <label className="field-label">备注名称</label>
              <input
                className="input"
                style={{ width: '100%' }}
                placeholder="例如：MacBook Pro / 公司 iMac"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="form-grid">
              <div>
                <label className="field-label">主机 IP 或 .local 主机名 *</label>
                <input
                  className="input"
                  style={{ width: '100%' }}
                  placeholder="192.168.1.50 或 MacBook.local"
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="field-label">SSH 端口</label>
                <input
                  className="input"
                  type="number"
                  style={{ width: '100%' }}
                  value={port}
                  onChange={(e) => setPort(Number(e.target.value) || 22)}
                />
              </div>
            </div>
            <div className="form-grid">
              <div>
                <label className="field-label">用户名 *</label>
                <input
                  className="input"
                  style={{ width: '100%' }}
                  placeholder="macOS 用户名"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="field-label">默认传输协议</label>
                <select
                  className="select"
                  style={{ width: '100%' }}
                  value={preferredProtocol}
                  onChange={(e) => setPreferredProtocol(e.target.value as TransferProtocol)}
                >
                  <option value="sftp">SFTP (推荐，稳定性高)</option>
                  <option value="scp">SCP (高吞吐快速拷贝)</option>
                </select>
              </div>
            </div>

            <div className="form-grid">
              <div>
                <label className="field-label">认证方式</label>
                <select
                  className="select"
                  style={{ width: '100%' }}
                  value={authType}
                  onChange={(e) => setAuthType(e.target.value as 'password' | 'privateKey')}
                >
                  <option value="password">账号密码</option>
                  <option value="privateKey">SSH 私钥文件</option>
                </select>
              </div>
              <div>
                <label className="field-label">默认远程目录 (可选)</label>
                <input
                  className="input"
                  style={{ width: '100%' }}
                  placeholder="/Users/alice/Desktop"
                  value={defaultRemotePath}
                  onChange={(e) => setDefaultRemotePath(e.target.value)}
                />
              </div>
            </div>

            {authType === 'password' ? (
              <div>
                <label className="field-label">密码 (本地加密存储，留空则沿用已存密码或连接时输入)</label>
                <input
                  className="input"
                  type="password"
                  style={{ width: '100%' }}
                  placeholder={editingId ? '留空保持原有密码不变' : '输入密码'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            ) : (
              <>
                <div>
                  <label className="field-label">SSH 私钥路径</label>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      className="input mono"
                      style={{ flex: 1 }}
                      placeholder="C:\Users\...\.ssh\id_ed25519"
                      value={privateKeyPath}
                      onChange={(e) => setPrivateKeyPath(e.target.value)}
                    />
                    <button type="button" className="btn" onClick={handlePickKey}>
                      <KeyRound size={14} />
                      选择
                    </button>
                  </div>
                </div>
                <div>
                  <label className="field-label">私钥口令 (Passphrase，无则留空)</label>
                  <input
                    className="input"
                    type="password"
                    style={{ width: '100%' }}
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                  />
                </div>
              </>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
              {editingId && (
                <button type="button" className="btn" onClick={resetForm}>
                  取消编辑
                </button>
              )}
              <button
                type="submit"
                className="btn btn-primary"
                disabled={saving || !host.trim() || !username.trim()}
              >
                {editingId ? '更新主机' : '保存主机'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
