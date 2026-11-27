using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using LanTransfer.Native.Models;

namespace LanTransfer.Native.Services;

public sealed class AppStore
{
    private sealed class StoredHostRecord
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
        public string? EncryptedPassword { get; set; }
        public string? EncryptedPassphrase { get; set; }
    }

    private sealed class PersistedData
    {
        public List<StoredHostRecord> Hosts { get; set; } = [];
        public List<BookmarkItem> Bookmarks { get; set; } = [];
        public AppSettings Settings { get; set; } = new();
    }

    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        WriteIndented = true,
    };

    private readonly string _filePath;
    private readonly object _lock = new();
    private PersistedData _data;

    public AppStore(string? configDir = null)
    {
        var dir = configDir ?? Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            "lan-transfer-native");
        _filePath = Path.Combine(dir, "lan-transfer-config.json");
        _data = LoadFromDisk();
    }

    private PersistedData LoadFromDisk()
    {
        try
        {
            if (File.Exists(_filePath))
            {
                var raw = File.ReadAllText(_filePath, Encoding.UTF8);
                var parsed = JsonSerializer.Deserialize<PersistedData>(raw, JsonOpts);
                if (parsed != null)
                {
                    parsed.Hosts ??= [];
                    parsed.Bookmarks ??= [];
                    parsed.Settings ??= new AppSettings();
                    return parsed;
                }
            }
        }
        catch
        {
            // Fall back to fresh config
        }
        return new PersistedData();
    }

    private void Persist()
    {
        var dir = Path.GetDirectoryName(_filePath);
        if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
        var json = JsonSerializer.Serialize(_data, JsonOpts);
        File.WriteAllText(_filePath, json, Encoding.UTF8);
    }

    private static string? EncryptSecret(string? secret)
    {
        if (string.IsNullOrEmpty(secret)) return null;
        var bytes = Encoding.UTF8.GetBytes(secret);
        if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
        {
            try
            {
                var enc = ProtectedData.Protect(bytes, null, DataProtectionScope.CurrentUser);
                return $"dpapi:{Convert.ToBase64String(enc)}";
            }
            catch
            {
                // Fallback below
            }
        }
        return $"b64:{Convert.ToBase64String(bytes)}";
    }

    private static string? DecryptSecret(string? encoded)
    {
        if (string.IsNullOrEmpty(encoded)) return null;
        try
        {
            if (encoded.StartsWith("dpapi:", StringComparison.Ordinal) &&
                RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            {
                var raw = Convert.FromBase64String(encoded[6..]);
                var plain = ProtectedData.Unprotect(raw, null, DataProtectionScope.CurrentUser);
                return Encoding.UTF8.GetString(plain);
            }
            if (encoded.StartsWith("b64:", StringComparison.Ordinal))
            {
                var raw = Convert.FromBase64String(encoded[4..]);
                return Encoding.UTF8.GetString(raw);
            }
        }
        catch
        {
            return null;
        }
        return null;
    }

    public List<SavedHost> GetSavedHosts()
    {
        lock (_lock)
        {
            // Reload so multiple native windows see newly saved hosts cleanly
            _data = LoadFromDisk();
            return _data.Hosts.Select(ToPublicHost).ToList();
        }
    }

    public List<SavedHost> SaveHost(ConnectionConfig config)
    {
        lock (_lock)
        {
            _data = LoadFromDisk();
            var host = config.Host.Trim();
            var user = config.Username.Trim();
            var port = config.Port > 0 ? config.Port : 22;
            var hostKey = config.Id ?? $"{user}@{host}:{port}";

            var existingIdx = _data.Hosts.FindIndex(h =>
                (!string.IsNullOrEmpty(config.Id) && h.Id == config.Id) ||
                $"{h.Username}@{h.Host}:{h.Port}" == hostKey);

            var prev = existingIdx >= 0 ? _data.Hosts[existingIdx] : null;
            var encPwd = !string.IsNullOrEmpty(config.Password)
                ? EncryptSecret(config.Password)
                : prev?.EncryptedPassword;
            var encPass = !string.IsNullOrEmpty(config.Passphrase)
                ? EncryptSecret(config.Passphrase)
                : prev?.EncryptedPassphrase;

            var record = new StoredHostRecord
            {
                Id = prev?.Id ?? config.Id ?? Guid.NewGuid().ToString(),
                Name = !string.IsNullOrWhiteSpace(config.Name) ? config.Name.Trim() : $"{user}@{host}",
                Host = host,
                Port = port,
                Username = user,
                AuthType = config.AuthType,
                HasSavedPassword = !string.IsNullOrEmpty(encPwd),
                PrivateKeyPath = config.PrivateKeyPath,
                HasSavedPassphrase = !string.IsNullOrEmpty(encPass),
                DefaultRemotePath = config.DefaultRemotePath,
                DefaultLocalPath = config.DefaultLocalPath,
                PreferredProtocol = config.PreferredProtocol ?? prev?.PreferredProtocol ?? "sftp",
                LastConnectedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
                EncryptedPassword = encPwd,
                EncryptedPassphrase = encPass,
            };

            if (existingIdx >= 0) _data.Hosts[existingIdx] = record;
            else _data.Hosts.Insert(0, record);

            Persist();
            return _data.Hosts.Select(ToPublicHost).ToList();
        }
    }

    public List<SavedHost> DeleteHost(string hostId)
    {
        lock (_lock)
        {
            _data = LoadFromDisk();
            _data.Hosts.RemoveAll(h => h.Id == hostId);
            Persist();
            return _data.Hosts.Select(ToPublicHost).ToList();
        }
    }

    public HostCredentials GetHostSecretCredentials(string hostId)
    {
        lock (_lock)
        {
            _data = LoadFromDisk();
            var found = _data.Hosts.FirstOrDefault(h => h.Id == hostId);
            if (found == null) return new HostCredentials();
            return new HostCredentials
            {
                Password = DecryptSecret(found.EncryptedPassword),
                Passphrase = DecryptSecret(found.EncryptedPassphrase),
            };
        }
    }

    public List<BookmarkItem> GetBookmarks()
    {
        lock (_lock)
        {
            _data = LoadFromDisk();
            return [.. _data.Bookmarks];
        }
    }

    public List<BookmarkItem> AddBookmark(BookmarkItem item)
    {
        lock (_lock)
        {
            _data = LoadFromDisk();
            var exists = _data.Bookmarks.Any(b =>
                b.Side == item.Side && b.Path == item.Path && b.HostKey == item.HostKey);
            if (!exists)
            {
                _data.Bookmarks.Add(new BookmarkItem
                {
                    Id = Guid.NewGuid().ToString(),
                    Side = item.Side,
                    Label = item.Label,
                    Path = item.Path,
                    HostKey = item.HostKey,
                });
                Persist();
            }
            return [.. _data.Bookmarks];
        }
    }

    public List<BookmarkItem> DeleteBookmark(string bookmarkId)
    {
        lock (_lock)
        {
            _data = LoadFromDisk();
            _data.Bookmarks.RemoveAll(b => b.Id == bookmarkId);
            Persist();
            return [.. _data.Bookmarks];
        }
    }

    public AppSettings GetSettings()
    {
        lock (_lock)
        {
            _data = LoadFromDisk();
            return new AppSettings
            {
                DefaultProtocol = _data.Settings.DefaultProtocol,
                DefaultConflictPolicy = _data.Settings.DefaultConflictPolicy,
                MaxConcurrentTransfers = _data.Settings.MaxConcurrentTransfers,
                ShowHiddenLocal = _data.Settings.ShowHiddenLocal,
                ShowHiddenRemote = _data.Settings.ShowHiddenRemote,
                Theme = _data.Settings.Theme,
            };
        }
    }

    public AppSettings UpdateSettings(AppSettingsPatch patch)
    {
        lock (_lock)
        {
            _data = LoadFromDisk();
            if (patch.DefaultProtocol != null) _data.Settings.DefaultProtocol = patch.DefaultProtocol;
            if (patch.DefaultConflictPolicy != null) _data.Settings.DefaultConflictPolicy = patch.DefaultConflictPolicy;
            if (patch.MaxConcurrentTransfers.HasValue) _data.Settings.MaxConcurrentTransfers = patch.MaxConcurrentTransfers.Value;
            if (patch.ShowHiddenLocal.HasValue) _data.Settings.ShowHiddenLocal = patch.ShowHiddenLocal.Value;
            if (patch.ShowHiddenRemote.HasValue) _data.Settings.ShowHiddenRemote = patch.ShowHiddenRemote.Value;
            if (patch.Theme != null) _data.Settings.Theme = patch.Theme;
            Persist();
            return GetSettings();
        }
    }

    private static SavedHost ToPublicHost(StoredHostRecord h) => new()
    {
        Id = h.Id,
        Name = h.Name,
        Host = h.Host,
        Port = h.Port,
        Username = h.Username,
        AuthType = h.AuthType,
        HasSavedPassword = h.HasSavedPassword,
        PrivateKeyPath = h.PrivateKeyPath,
        HasSavedPassphrase = h.HasSavedPassphrase,
        DefaultRemotePath = h.DefaultRemotePath,
        DefaultLocalPath = h.DefaultLocalPath,
        PreferredProtocol = h.PreferredProtocol,
        LastConnectedAt = h.LastConnectedAt,
    };
}
