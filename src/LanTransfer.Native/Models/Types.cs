using System.Text.Json.Serialization;

namespace LanTransfer.Native.Models;

public sealed record CliQuotaWindow(string Label, double RemainingPercent, long? ResetsAt);

public sealed record CliQuotaResult(IReadOnlyList<CliQuotaWindow> Windows, string? Report = null);

public sealed class ConnectionConfig
{
    public string? Id { get; set; }
    public string? Name { get; set; }
    public string Host { get; set; } = string.Empty;
    public int Port { get; set; } = 22;
    public string Username { get; set; } = string.Empty;
    public string AuthType { get; set; } = "password"; // "password" | "privateKey"
    public string? Password { get; set; }
    public string? PrivateKeyPath { get; set; }
    public string? Passphrase { get; set; }
    public string? DefaultRemotePath { get; set; }
    public string? DefaultLocalPath { get; set; }
    public string? PreferredProtocol { get; set; }
}

public sealed class SavedHost
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Host { get; set; } = string.Empty;
    public int Port { get; set; } = 22;
    public string Username { get; set; } = string.Empty;
    public string AuthType { get; set; } = "password";
    public bool HasSavedPassword { get; set; }
    public string? PrivateKeyPath { get; set; }
    public bool HasSavedPassphrase { get; set; }
    public string? DefaultRemotePath { get; set; }
    public string? DefaultLocalPath { get; set; }
    public string PreferredProtocol { get; set; } = "sftp";
    public long? LastConnectedAt { get; set; }
}

public sealed class ConnectionStatus
{
    public bool Connected { get; set; }
    public string? Host { get; set; }
    public int? Port { get; set; }
    public string? Username { get; set; }
    public string? RemoteOs { get; set; } // "win32" | "posix"
    public string? RemoteHome { get; set; }
    public string LocalOs { get; set; } = "win32";
    public string LocalHome { get; set; } = string.Empty;
    public string? HostFingerprint { get; set; }
    public string? Error { get; set; }
}

public sealed class FileEntry
{
    public string Name { get; set; } = string.Empty;
    public string Path { get; set; } = string.Empty;
    public bool IsDirectory { get; set; }
    public bool IsSymlink { get; set; }
    public long Size { get; set; }
    public long ModifiedAt { get; set; }
    public string? Permissions { get; set; }
    public bool Hidden { get; set; }
}

public sealed class DirectoryListing
{
    public string Path { get; set; } = string.Empty;
    public string? ParentPath { get; set; }
    public List<FileEntry> Entries { get; set; } = [];
}

public sealed class QuickLocation
{
    public string Label { get; set; } = string.Empty;
    public string Path { get; set; } = string.Empty;
    public string Kind { get; set; } = "home";
}

public sealed class LocalInfo
{
    public string Os { get; set; } = "win32";
    public string Home { get; set; } = string.Empty;
    public List<QuickLocation> QuickLocations { get; set; } = [];
}

public sealed class BookmarkItem
{
    public string Id { get; set; } = string.Empty;
    public string Side { get; set; } = "local"; // "local" | "remote"
    public string Label { get; set; } = string.Empty;
    public string Path { get; set; } = string.Empty;
    public string? HostKey { get; set; }
}

public sealed class TransferItemInput
{
    public string Name { get; set; } = string.Empty;
    public string SourcePath { get; set; } = string.Empty;
    public bool IsDirectory { get; set; }
    public long Size { get; set; }
}

public sealed class TransferEnqueueRequest
{
    public List<TransferItemInput> Items { get; set; } = [];
    public string Direction { get; set; } = "upload"; // "upload" | "download"
    public string TargetDir { get; set; } = string.Empty;
    public string Protocol { get; set; } = "sftp"; // "sftp" | "scp"
    public string ConflictPolicy { get; set; } = "overwrite"; // "overwrite" | "skip" | "rename"
}

public sealed class TransferTask
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string SourcePath { get; set; } = string.Empty;
    public string TargetDir { get; set; } = string.Empty;
    public string TargetPath { get; set; } = string.Empty;
    public bool IsDirectory { get; set; }
    public string Direction { get; set; } = "upload";
    public string Protocol { get; set; } = "sftp";
    public string ConflictPolicy { get; set; } = "overwrite";
    public string Status { get; set; } = "queued";
    public long TotalBytes { get; set; }
    public long TransferredBytes { get; set; }
    public double SpeedBytesPerSec { get; set; }
    public long? EtaSeconds { get; set; }
    public string? CurrentFile { get; set; }
    public string? Error { get; set; }
    public long CreatedAt { get; set; }
    public long? StartedAt { get; set; }
    public long? FinishedAt { get; set; }

    public TransferTask Clone() => (TransferTask)MemberwiseClone();
}

public sealed class RemoteTelemetry
{
    public string Hostname { get; set; } = string.Empty;
    public string OsName { get; set; } = string.Empty;
    public string Arch { get; set; } = string.Empty;
    public string Kernel { get; set; } = "—";
    public string Shell { get; set; } = "—";
    public string DiskSummary { get; set; } = "—";
    public long LatencyMs { get; set; }
    public string? Fingerprint { get; set; }
    public long CheckedAt { get; set; }
}

public sealed class AppSettings
{
    public string DefaultProtocol { get; set; } = "sftp";
    public string DefaultConflictPolicy { get; set; } = "overwrite";
    public int MaxConcurrentTransfers { get; set; } = 2;
    public bool ShowHiddenLocal { get; set; }
    public bool ShowHiddenRemote { get; set; }
    public string Theme { get; set; } = "dark";
}

public sealed class AppSettingsPatch
{
    public string? DefaultProtocol { get; set; }
    public string? DefaultConflictPolicy { get; set; }
    public int? MaxConcurrentTransfers { get; set; }
    public bool? ShowHiddenLocal { get; set; }
    public bool? ShowHiddenRemote { get; set; }
    public string? Theme { get; set; }
}

public sealed class HostCredentials
{
    public string? Password { get; set; }
    public string? Passphrase { get; set; }
}
