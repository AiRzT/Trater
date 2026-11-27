import React, { useMemo } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  FolderKanban,
  Trash2,
} from 'lucide-react';
import type { TransferTask } from '../../shared/types';
import { formatSpeed } from '../utils/format';
import { TransferQueue } from './TransferQueue';

export type LowerTab = 'files' | 'queue';

interface FileTransferDockProps {
  activeTab: LowerTab;
  collapsed: boolean;
  tasks: TransferTask[];
  onChangeTab: (tab: LowerTab) => void;
  onToggleCollapse: () => void;
  onCancelTransfer: (taskId: string) => void;
  onRetryTransfer: (taskId: string) => void;
  onClearFinishedTransfers: () => void;
  children: React.ReactNode;
}

export const FileTransferDock: React.FC<FileTransferDockProps> = ({
  activeTab,
  collapsed,
  tasks,
  onChangeTab,
  onToggleCollapse,
  onCancelTransfer,
  onRetryTransfer,
  onClearFinishedTransfers,
  children,
}) => {
  const stats = useMemo(() => {
    let active = 0;
    let finished = 0;
    let totalSpeed = 0;
    for (const t of tasks) {
      if (t.status === 'queued' || t.status === 'transferring') {
        active += 1;
        totalSpeed += t.speedBytesPerSec;
      } else {
        finished += 1;
      }
    }
    return { active, finished, totalSpeed };
  }, [tasks]);

  return (
    <section className={`lower-dock ${collapsed ? 'collapsed' : ''}`}>
      <div className="dock-header">
        <div className="dock-tabs">
          <button
            className={`dock-tab ${activeTab === 'files' && !collapsed ? 'active' : ''}`}
            onClick={() => {
              onChangeTab('files');
              if (collapsed) onToggleCollapse();
            }}
          >
            <FolderKanban size={14} />
            <span>双栏文件互传 (SFTP / SCP)</span>
          </button>

          <button
            className={`dock-tab ${activeTab === 'queue' && !collapsed ? 'active' : ''}`}
            onClick={() => {
              onChangeTab('queue');
              if (collapsed) onToggleCollapse();
            }}
          >
            <Activity size={14} />
            <span>传输队列</span>
            <span className={`dock-count ${stats.active > 0 ? 'live' : ''}`}>
              {stats.active > 0 ? `${stats.active} 进行中` : tasks.length}
            </span>
          </button>

          {stats.active > 0 && (
            <span className="mono dock-speed">
              传输中 {formatSpeed(stats.totalSpeed)}
            </span>
          )}
        </div>

        <div className="dock-controls">
          {activeTab === 'queue' && !collapsed && (
            <button
              className="btn btn-sm btn-ghost"
              disabled={stats.finished === 0}
              onClick={onClearFinishedTransfers}
            >
              <Trash2 size={13} />
              清理已结束
            </button>
          )}
          <button
            className="btn btn-sm btn-ghost"
            title={collapsed ? '展开下方文件互传区' : '折叠下方文件互传区'}
            onClick={onToggleCollapse}
          >
            {collapsed ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            <span>{collapsed ? '展开文件区' : '折叠'}</span>
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="lower-dock-body">
          <div
            style={{
              display: activeTab === 'files' ? 'flex' : 'none',
              flex: 1,
              minHeight: 0,
              height: '100%',
            }}
          >
            {children}
          </div>
          <div
            style={{
              display: activeTab === 'queue' ? 'flex' : 'none',
              flexDirection: 'column',
              flex: 1,
              minHeight: 0,
              height: '100%',
            }}
          >
            <TransferQueue
              tasks={tasks}
              onCancel={onCancelTransfer}
              onRetry={onRetryTransfer}
            />
          </div>
        </div>
      )}
    </section>
  );
};
