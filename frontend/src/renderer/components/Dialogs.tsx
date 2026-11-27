import React, { useEffect, useState } from 'react';
import { FolderPlus, Pencil, Trash2, X } from 'lucide-react';

interface TextPromptModalProps {
  open: boolean;
  title: string;
  label: string;
  initialValue?: string;
  confirmLabel: string;
  icon: 'folder' | 'rename';
  onCancel: () => void;
  onConfirm: (value: string) => void;
}

export const TextPromptModal: React.FC<TextPromptModalProps> = ({
  open,
  title,
  label,
  initialValue = '',
  confirmLabel,
  icon,
  onCancel,
  onConfirm,
}) => {
  const [value, setValue] = useState(initialValue);

  useEffect(() => {
    if (open) setValue(initialValue);
  }, [open, initialValue]);

  if (!open) return null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) return;
    onConfirm(trimmed);
  };

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal-card" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
            {icon === 'folder' ? <FolderPlus size={17} /> : <Pencil size={17} />}
            <span>{title}</span>
          </div>
          <button className="btn btn-icon btn-sm" onClick={onCancel}>
            <X size={14} />
          </button>
        </div>
        <form onSubmit={submit}>
          <div className="modal-body">
            <div>
              <label className="field-label">{label}</label>
              <input
                className="input"
                style={{ width: '100%' }}
                autoFocus
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn" onClick={onCancel}>
              取消
            </button>
            <button type="submit" className="btn btn-primary" disabled={!value.trim()}>
              {confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface ConfirmDeleteModalProps {
  open: boolean;
  sideLabel: string;
  names: string[];
  onCancel: () => void;
  onConfirm: () => void;
}

export const ConfirmDeleteModal: React.FC<ConfirmDeleteModalProps> = ({
  open,
  sideLabel,
  names,
  onCancel,
  onConfirm,
}) => {
  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal-card" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, color: '#fda4af' }}>
            <Trash2 size={17} />
            <span>确认删除 ({sideLabel})</span>
          </div>
          <button className="btn btn-icon btn-sm" onClick={onCancel}>
            <X size={14} />
          </button>
        </div>
        <div className="modal-body">
          <p style={{ margin: 0, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
            确定要永久删除以下 <strong style={{ color: 'var(--text-primary)' }}>{names.length}</strong> 个项目吗？如果是文件夹，其内部所有文件都会被删除且不可恢复。
          </p>
          <div
            className="mono"
            style={{
              maxHeight: 150,
              overflow: 'auto',
              background: 'var(--bg-root)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-sm)',
              padding: 10,
              fontSize: 12,
            }}
          >
            {names.map((name) => (
              <div key={name} style={{ padding: '2px 0' }}>
                • {name}
              </div>
            ))}
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onCancel}>
            取消
          </button>
          <button className="btn btn-danger" onClick={onConfirm}>
            确认删除
          </button>
        </div>
      </div>
    </div>
  );
};
