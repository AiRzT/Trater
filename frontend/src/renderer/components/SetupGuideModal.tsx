import React from 'react';
import { HelpCircle, Laptop, Terminal, X } from 'lucide-react';

interface SetupGuideModalProps {
  open: boolean;
  onClose: () => void;
}

export const SetupGuideModal: React.FC<SetupGuideModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 660 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
            <HelpCircle size={17} />
            <span>局域网 Windows ⇄ macOS SFTP/SCP 连接指南</span>
          </div>
          <button className="btn btn-icon btn-sm" onClick={onClose}>
            <X size={14} />
          </button>
        </div>
        <div className="modal-body" style={{ lineHeight: 1.65 }}>
          <div
            style={{
              padding: 12,
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, marginBottom: 6, color: 'var(--accent-green)' }}>
              <Laptop size={16} />
              <span>场景一：Windows 连接 Mac（Mac 开启自带远程登录）</span>
            </div>
            <ol style={{ margin: 0, paddingLeft: 18, color: 'var(--text-secondary)' }}>
              <li>
                在 Mac 上打开 <strong style={{ color: 'var(--text-primary)' }}>系统设置 → 通用 → 共享</strong>。
              </li>
              <li>
                打开 <strong style={{ color: 'var(--text-primary)' }}>远程登录 (Remote Login)</strong>，点击右侧 <code>i</code> 图标确认允许当前用户访问（如果希望传输外接硬盘或桌面全部文件，建议在 <strong style={{ color: 'var(--text-primary)' }}>隐私与安全性 → 完全磁盘访问权限</strong> 中授权 <code>sshd-keygen-wrapper</code> 或使用“允许远程用户完全磁盘访问”开关）。
              </li>
              <li>
                在 Mac 设置中查看局域网 IP（如 <code>192.168.1.25</code>）或本地主机名（如 <code>MacBook-Pro.local</code>），用户名即 Mac 登录短用户名（终端执行 <code>whoami</code> 可查）。
              </li>
              <li>
                在本软件顶部填入主机、端口 <code>22</code>、用户名与密码/私钥，点击 <strong style={{ color: 'var(--text-primary)' }}>连接</strong> 即可双栏互传！
              </li>
            </ol>
          </div>

          <div
            style={{
              padding: 12,
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, marginBottom: 6, color: 'var(--accent-blue)' }}>
              <Terminal size={16} />
              <span>场景二：后续在 Mac 上运行本软件连接 Windows</span>
            </div>
            <ol style={{ margin: 0, paddingLeft: 18, color: 'var(--text-secondary)' }}>
              <li>
                在 Windows 打开 <strong style={{ color: 'var(--text-primary)' }}>设置 → 系统 → 可选功能</strong>，安装并启用 <strong style={{ color: 'var(--text-primary)' }}>OpenSSH 服务器</strong>。
              </li>
              <li>
                以管理员身份运行 PowerShell 启动并设为开机自启：
                <div className="mono" style={{ marginTop: 4, padding: '6px 8px', background: 'var(--bg-root)', borderRadius: 6, color: 'var(--text-primary)' }}>
                  Start-Service sshd; Set-Service -Name sshd -StartupType Automatic
                </div>
              </li>
              <li>本软件会自动识别 Windows 远程路径格式（如 <code>/C:/Users/...</code>），同样支持 SFTP 与 SCP 双向传输。</li>
            </ol>
          </div>

          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            <strong>SFTP 与 SCP 选择建议：</strong>
            <span style={{ marginLeft: 4 }}>
              <strong>SFTP</strong> 基于单一 SSH 子系统通道，适合大量小文件、目录操作与稳定传输；
              <strong>SCP</strong> 使用流式拷贝通道（<code>scp -t / -f</code>），局域网大文件传输延迟更低，可在顶部随时切换。
            </span>
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn btn-primary" onClick={onClose}>
            知道了
          </button>
        </div>
      </div>
    </div>
  );
};
