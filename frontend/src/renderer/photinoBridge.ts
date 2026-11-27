import type {
  AppSettings,
  BookmarkItem,
  ConnectionConfig,
  ConnectionStatus,
  ElectronApi,
  TransferEnqueueRequest,
  TransferTask,
} from '../shared/types';

declare global {
  interface External {
    sendMessage?: (message: string) => void;
    receiveMessage?: (callback: (message: string) => void) => void;
  }
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}

type EventHandler = (payload: unknown) => void;

export function installPhotinoBridge(): void {
  if (window.electronApi) return;

  const pending = new Map<number, PendingRequest>();
  const listeners = new Map<string, Set<EventHandler>>();
  let nextId = 1;

  const dispatchMessage = (raw: string) => {
    let msg: { id?: number; result?: unknown; error?: string; event?: string; payload?: unknown };
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    if (typeof msg.id === 'number') {
      const req = pending.get(msg.id);
      if (!req) return;
      pending.delete(msg.id);
      if (msg.error) {
        req.reject(new Error(msg.error));
      } else {
        req.resolve(msg.result);
      }
      return;
    }

    if (msg.event) {
      const set = listeners.get(msg.event);
      if (!set) return;
      for (const fn of set) {
        try {
          fn(msg.payload);
        } catch {
          // Keep dispatching to remaining listeners
        }
      }
    }
  };

  if (typeof window.external?.receiveMessage === 'function') {
    window.external.receiveMessage(dispatchMessage);
  }

  const sendRaw = (obj: unknown) => {
    if (typeof window.external?.sendMessage === 'function') {
      window.external.sendMessage(JSON.stringify(obj));
    }
  };

  const invoke = <T = unknown>(method: string, ...args: unknown[]): Promise<T> => {
    const id = nextId++;
    return new Promise<T>((resolve, reject) => {
      pending.set(id, {
        resolve: (v) => resolve(v as T),
        reject,
      });
      sendRaw({ id, method, args });
    });
  };

  const notify = (method: string, ...args: unknown[]): void => {
    sendRaw({ method, args });
  };

  const subscribe = <T>(eventName: string, cb: (payload: T) => void): (() => void) => {
    let set = listeners.get(eventName);
    if (!set) {
      set = new Set();
      listeners.set(eventName, set);
    }
    const wrapped: EventHandler = (payload) => cb(payload as T);
    set.add(wrapped);
    return () => {
      set?.delete(wrapped);
    };
  };

  const api: ElectronApi = {
    getLocalInfo: () => invoke('local:info'),
    listLocalDir: (dirPath, showHidden) => invoke('local:list', dirPath, showHidden),
    createLocalDir: (dirPath) => invoke('local:mkdir', dirPath),
    renameLocalPath: (oldPath, newPath) => invoke('local:rename', oldPath, newPath),
    deleteLocalPaths: (paths) => invoke('local:delete', paths),
    revealLocalPath: (targetPath) => invoke('local:reveal', targetPath),
    pickKeyFile: () => invoke('dialog:pickKeyFile'),
    pickLocalDirectory: () => invoke('dialog:pickLocalDir'),
    getPathForFile: () => '',

    connect: (config: ConnectionConfig, saveHost?: boolean) =>
      invoke('ssh:connect', config, Boolean(saveHost)),
    disconnect: () => invoke('ssh:disconnect'),
    getConnectionStatus: () => invoke('ssh:status'),

    listRemoteDir: (dirPath, showHidden) => invoke('remote:list', dirPath, showHidden),
    createRemoteDir: (dirPath) => invoke('remote:mkdir', dirPath),
    renameRemotePath: (oldPath, newPath) => invoke('remote:rename', oldPath, newPath),
    deleteRemotePaths: (paths) => invoke('remote:delete', paths),
    getRemoteQuickLocations: () => invoke('remote:quickLocations'),

    createTerminal: (cols, rows, initialDir, initialCommand) =>
      invoke('terminal:create', cols, rows, initialDir ?? null, initialCommand ?? null),
    writeTerminal: (id, data) => notify('terminal:write', id, data),
    resizeTerminal: (id, cols, rows) => notify('terminal:resize', id, cols, rows),
    cdTerminal: (id, remotePath) => invoke('terminal:cd', id, remotePath),
    closeTerminal: (id) => invoke('terminal:close', id),
    getRemoteTelemetry: () => invoke('terminal:telemetry'),
    pingRemote: () => invoke('terminal:ping'),
    getCliQuota: (id, cli) => invoke('terminal:quota', id, cli),
    openNewWindow: () => invoke('window:new'),

    onTerminalData: (cb) => subscribe<{ id: string; data: string }>('terminal:data', cb),
    onTerminalExit: (cb) => subscribe<{ id: string }>('terminal:exit', cb),

    enqueueTransfer: (req: TransferEnqueueRequest) => invoke('transfer:enqueue', req),
    cancelTransfer: (taskId) => invoke('transfer:cancel', taskId),
    retryTransfer: (taskId) => invoke('transfer:retry', taskId),
    clearFinishedTransfers: () => invoke('transfer:clearFinished'),
    getTransfers: () => invoke('transfer:list'),
    onTransfersUpdate: (cb) => subscribe<TransferTask[]>('transfer:update', cb),
    onConnectionChange: (cb) => subscribe<ConnectionStatus>('ssh:statusChange', cb),

    getSavedHosts: () => invoke('hosts:list'),
    saveHostProfile: (config) => invoke('hosts:save', config),
    deleteSavedHost: (hostId) => invoke('hosts:delete', hostId),
    getHostSecretCredentials: (hostId) => invoke('hosts:getSecrets', hostId),
    getBookmarks: () => invoke('bookmarks:list'),
    addBookmark: (bookmark: Omit<BookmarkItem, 'id'>) => invoke('bookmarks:add', bookmark),
    deleteBookmark: (bookmarkId) => invoke('bookmarks:delete', bookmarkId),
    getSettings: () => invoke('settings:get'),
    updateSettings: (partial: Partial<AppSettings>) => invoke('settings:update', partial),
  };

  window.electronApi = api;
}
