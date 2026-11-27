export type OsFlavor = 'win32' | 'posix';

export type ThemeMode = 'dark' | 'light' | 'midnight';

export type CliKind = 'codex' | 'claude' | 'agy';

export interface CliQuotaWindow {
  label: string;
  remainingPercent: number;
  resetsAt: number | null;
}

export interface CliTokenUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  contextPercent: number | null;
  kind: 'session' | 'context';
}

export interface CliQuotaResult {
  windows: CliQuotaWindow[];
  report: string | null;
}

export type AuthType = 'password' | 'privateKey';

export type TransferProtocol = 'sftp' | 'scp';

export type TransferDirection = 'upload' | 'download';

export type ConflictPolicy = 'overwrite' | 'skip' | 'rename';

export type TransferStatus =
  | 'queued'
  | 'transferring'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'skipped';

export interface ConnectionConfig {
  id?: string;
  name?: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  password?: string;
  privateKeyPath?: string;
  passphrase?: string;
  defaultRemotePath?: string;
  defaultLocalPath?: string;
  preferredProtocol?: TransferProtocol;
}

export interface SavedHost {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  hasSavedPassword: boolean;
  privateKeyPath?: string;
  hasSavedPassphrase: boolean;
  defaultRemotePath?: string;
  defaultLocalPath?: string;
  preferredProtocol: TransferProtocol;
  lastConnectedAt?: number;
}

export interface ConnectionStatus {
  connected: boolean;
  host?: string;
  port?: number;
  username?: string;
  remoteOs?: OsFlavor;
  remoteHome?: string;
  localOs: OsFlavor;
  localHome: string;
  hostFingerprint?: string;
  error?: string;
}

export interface FileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  isSymlink: boolean;
  size: number;
  modifiedAt: number;
  permissions?: string;
  hidden: boolean;
}

export interface DirectoryListing {
  path: string;
  parentPath: string | null;
  entries: FileEntry[];
}

export interface QuickLocation {
  label: string;
  path: string;
  kind: 'home' | 'desktop' | 'downloads' | 'documents' | 'drive' | 'root' | 'volumes';
}

export interface BookmarkItem {
  id: string;
  side: 'local' | 'remote';
  label: string;
  path: string;
  hostKey?: string;
}

export interface TransferItemInput {
  name: string;
  sourcePath: string;
  isDirectory: boolean;
  size: number;
}

export interface TransferEnqueueRequest {
  items: TransferItemInput[];
  direction: TransferDirection;
  targetDir: string;
  protocol: TransferProtocol;
  conflictPolicy: ConflictPolicy;
}

export interface TransferTask {
  id: string;
  name: string;
  sourcePath: string;
  targetDir: string;
  targetPath: string;
  isDirectory: boolean;
  direction: TransferDirection;
  protocol: TransferProtocol;
  conflictPolicy: ConflictPolicy;
  status: TransferStatus;
  totalBytes: number;
  transferredBytes: number;
  speedBytesPerSec: number;
  etaSeconds: number | null;
  currentFile?: string;
  error?: string;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
}

export interface RemoteTelemetry {
  hostname: string;
  osName: string;
  arch: string;
  kernel: string;
  shell: string;
  diskSummary: string;
  latencyMs: number;
  fingerprint?: string;
  checkedAt: number;
}

export interface AppSettings {
  defaultProtocol: TransferProtocol;
  defaultConflictPolicy: ConflictPolicy;
  maxConcurrentTransfers: number;
  showHiddenLocal: boolean;
  showHiddenRemote: boolean;
  theme: ThemeMode;
}

export interface ElectronApi {
  // System & local info
  getLocalInfo: () => Promise<{ os: OsFlavor; home: string; quickLocations: QuickLocation[] }>;
  listLocalDir: (dirPath: string, showHidden: boolean) => Promise<DirectoryListing>;
  createLocalDir: (dirPath: string) => Promise<void>;
  renameLocalPath: (oldPath: string, newPath: string) => Promise<void>;
  deleteLocalPaths: (paths: string[]) => Promise<void>;
  revealLocalPath: (targetPath: string) => Promise<void>;
  pickKeyFile: () => Promise<string | null>;
  pickLocalDirectory: () => Promise<string | null>;
  getPathForFile: (file: File) => string;

  // SSH / Remote connection
  connect: (config: ConnectionConfig, saveHost?: boolean) => Promise<ConnectionStatus>;
  disconnect: () => Promise<ConnectionStatus>;
  getConnectionStatus: () => Promise<ConnectionStatus>;

  // Remote file operations
  listRemoteDir: (dirPath: string, showHidden: boolean) => Promise<DirectoryListing>;
  createRemoteDir: (dirPath: string) => Promise<void>;
  renameRemotePath: (oldPath: string, newPath: string) => Promise<void>;
  deleteRemotePaths: (paths: string[]) => Promise<void>;
  getRemoteQuickLocations: () => Promise<QuickLocation[]>;

  // Interactive SSH Terminal
  createTerminal: (
    cols: number,
    rows: number,
    initialDir?: string,
    initialCommand?: string
  ) => Promise<string>;
  writeTerminal: (id: string, data: string) => void;
  resizeTerminal: (id: string, cols: number, rows: number) => void;
  cdTerminal: (id: string, remotePath: string) => Promise<void>;
  closeTerminal: (id: string) => Promise<void>;
  getRemoteTelemetry: () => Promise<RemoteTelemetry>;
  pingRemote: () => Promise<number>;
  getCliQuota: (id: string, cli: 'codex' | 'agy') => Promise<CliQuotaResult>;
  openNewWindow: () => Promise<void>;
  onTerminalData: (cb: (payload: { id: string; data: string }) => void) => () => void;
  onTerminalExit: (cb: (payload: { id: string }) => void) => () => void;

  // Transfers
  enqueueTransfer: (req: TransferEnqueueRequest) => Promise<TransferTask[]>;
  cancelTransfer: (taskId: string) => Promise<void>;
  retryTransfer: (taskId: string) => Promise<void>;
  clearFinishedTransfers: () => Promise<void>;
  getTransfers: () => Promise<TransferTask[]>;
  onTransfersUpdate: (cb: (tasks: TransferTask[]) => void) => () => void;
  onConnectionChange: (cb: (status: ConnectionStatus) => void) => () => void;

  // Saved hosts, bookmarks, settings
  getSavedHosts: () => Promise<SavedHost[]>;
  saveHostProfile: (config: ConnectionConfig) => Promise<SavedHost[]>;
  deleteSavedHost: (hostId: string) => Promise<SavedHost[]>;
  getHostSecretCredentials: (hostId: string) => Promise<{ password?: string; passphrase?: string }>;
  getBookmarks: () => Promise<BookmarkItem[]>;
  addBookmark: (bookmark: Omit<BookmarkItem, 'id'>) => Promise<BookmarkItem[]>;
  deleteBookmark: (bookmarkId: string) => Promise<BookmarkItem[]>;
  getSettings: () => Promise<AppSettings>;
  updateSettings: (partial: Partial<AppSettings>) => Promise<AppSettings>;
}
