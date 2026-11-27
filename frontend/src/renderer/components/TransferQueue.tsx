import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  File,
  Folder,
  RotateCcw,
  X,
} from 'lucide-react';
import type { TransferTask } from '../../shared/types';
import { formatBytes, formatEta, formatSpeed } from '../utils/format';

interface TransferQueueProps {
  tasks: TransferTask[];
  onCancel: (taskId: string) => void;
  onRetry: (taskId: string) => void;
}

type FilterTab = 'all' | 'active' | 'completed' | 'failed';

const STATUS_LABELS: Record<TransferTask['status'], string> = {
  queued: '排队中',
  transferring: '传输中',
  completed: '已完成',
  failed: '失败',
  cancelled: '已取消',
  skipped: '已跳过',
};

export const TransferQueue: React.FC<TransferQueueProps> = ({
  tasks,
  onCancel,
  onRetry,
}) => {
  const [tab, setTab] = useState<FilterTab>('all');

  const stats = useMemo(() => {
    let active = 0;
    let completed = 0;
    let failed = 0;
    for (const t of tasks) {
      if (t.status === 'queued' || t.status === 'transferring') {
        active += 1;
      } else if (t.status === 'completed' || t.status === 'skipped') {
        completed += 1;
      } else {
        failed += 1;
      }
    }
    return { active, completed, failed };
  }, [tasks]);

  const filtered = useMemo(() => {
    return tasks.filter((t) => {
      if (tab === 'active') return t.status === 'queued' || t.status === 'transferring';
      if (tab === 'completed') return t.status === 'completed' || t.status === 'skipped';
      if (tab === 'failed') return t.status === 'failed' || t.status === 'cancelled';
      return true;
    });
  }, [tasks, tab]);

  return (
    <div className="queue-inner">
      <div className="queue-subbar">
        <div className="segmented">
          <button
            className={`segmented-btn ${tab === 'all' ? 'active-sftp' : ''}`}
            onClick={() => setTab('all')}
          >
            全部 ({tasks.length})
          </button>
          <button
            className={`segmented-btn ${tab === 'active' ? 'active-sftp' : ''}`}
            onClick={() => setTab('active')}
          >
            进行中 ({stats.active})
          </button>
          <button
            className={`segmented-btn ${tab === 'completed' ? 'active-sftp' : ''}`}
            onClick={() => setTab('completed')}
          >
            已完成 ({stats.completed})
          </button>
          <button
            className={`segmented-btn ${tab === 'failed' ? 'active-scp' : ''}`}
            onClick={() => setTab('failed')}
          >
            失败/取消 ({stats.failed})
          </button>
        </div>
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          拖拽双栏文件或点击中间箭头即可加入队列
        </span>
      </div>

      <div className="queue-list">
        {filtered.length === 0 ? (
          <div className="empty-state" style={{ padding: 24 }}>
            <CheckCircle2 size={24} opacity={0.4} />
            <span>暂无传输任务</span>
          </div>
        ) : (
          filtered.map((task) => {
            const pct =
              task.status === 'completed'
                ? 100
                : task.totalBytes > 0
                  ? Math.min(100, Math.round((task.transferredBytes / task.totalBytes) * 100))
                  : task.status === 'transferring'
                    ? 12
                    : 0;

            return (
              <div key={task.id} className="queue-item">
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {task.direction === 'upload' ? (
                    <ArrowUpRight size={15} color="var(--accent-blue)" />
                  ) : (
                    <ArrowDownLeft size={15} color="var(--accent-green)" />
                  )}
                  <span className={`protocol-pill ${task.protocol}`}>
                    {task.protocol.toUpperCase()}
                  </span>
                </div>

                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {task.isDirectory ? (
                      <Folder size={14} color="#f59e0b" />
                    ) : (
                      <File size={14} color="var(--text-muted)" />
                    )}
                    <span
                      style={{
                        fontWeight: 600,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {task.name}
                    </span>
                    {task.status === 'transferring' &&
                      task.currentFile &&
                      task.currentFile !== task.name && (
                        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          ({task.currentFile})
                        </span>
                      )}
                  </div>
                  <div
                    className="mono"
                    style={{
                      fontSize: 11,
                      color: task.error ? 'var(--accent-red)' : 'var(--text-muted)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                    title={task.error || `${task.sourcePath} → ${task.targetPath}`}
                  >
                    {task.error ? `错误: ${task.error}` : `${task.sourcePath} → ${task.targetPath}`}
                  </div>
                </div>

                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: 11,
                      marginBottom: 4,
                    }}
                  >
                    <span className="mono">
                      {formatBytes(task.transferredBytes)}
                      {task.totalBytes > 0 ? ` / ${formatBytes(task.totalBytes)}` : ''}
                    </span>
                    <span className="mono">{pct}%</span>
                  </div>
                  <div className="progress-track">
                    <div
                      className={`progress-fill ${task.protocol} ${task.status === 'failed' ? 'failed' : ''}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                  <div>
                    {task.status === 'transferring' ? formatSpeed(task.speedBytesPerSec) : '—'}
                  </div>
                  <div style={{ color: 'var(--text-muted)' }}>
                    {task.status === 'transferring' ? `剩余 ${formatEta(task.etaSeconds)}` : ''}
                  </div>
                </div>

                <div>
                  <span className={`status-badge status-${task.status}`}>
                    {STATUS_LABELS[task.status]}
                  </span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 4 }}>
                  {(task.status === 'queued' || task.status === 'transferring') && (
                    <button
                      className="btn btn-icon btn-sm btn-danger"
                      title="取消传输"
                      onClick={() => onCancel(task.id)}
                    >
                      <X size={13} />
                    </button>
                  )}
                  {(task.status === 'failed' || task.status === 'cancelled') && (
                    <button
                      className="btn btn-icon btn-sm"
                      title="重试"
                      onClick={() => onRetry(task.id)}
                    >
                      <RotateCcw size={13} />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
