using System.Diagnostics;
using System.Text.Json;
using LanTransfer.Native.Models;

namespace LanTransfer.Native.Services;

public sealed class RpcBridge
{
    public static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
    };

    private readonly LocalFsService _localFs;
    private readonly SshSessionService _ssh;
    private readonly TransferManager _transfers;
    private readonly TerminalService _terminals;
    private readonly AppStore _store;
    private readonly Action<string> _sendToWebView;
    private readonly Func<string?> _pickKeyFile;
    private readonly Func<string?> _pickLocalDir;
    private readonly Action<string> _setWindowTitle;

    public RpcBridge(
        LocalFsService localFs,
        SshSessionService ssh,
        TransferManager transfers,
        TerminalService terminals,
        AppStore store,
        Action<string> sendToWebView,
        Func<string?> pickKeyFile,
        Func<string?> pickLocalDir,
        Action<string> setWindowTitle)
    {
        _localFs = localFs;
        _ssh = ssh;
        _transfers = transfers;
        _terminals = terminals;
        _store = store;
        _sendToWebView = sendToWebView;
        _pickKeyFile = pickKeyFile;
        _pickLocalDir = pickLocalDir;
        _setWindowTitle = setWindowTitle;

        _transfers.TasksUpdated += tasks => PushEvent("transfer:update", tasks);
        _terminals.DataReceived += (id, data) => PushEvent("terminal:data", new { id, data });
        _terminals.Exited += id => PushEvent("terminal:exit", new { id });
        _ssh.StatusChanged += status =>
        {
            PushEvent("ssh:statusChange", status);
            if (status.Connected && !string.IsNullOrEmpty(status.Host))
            {
                _setWindowTitle($"Trater — {status.Username}@{status.Host}");
            }
            else
            {
                _setWindowTitle("Trater");
            }
        };
    }

    public void PushEvent(string eventName, object? payload)
    {
        try
        {
            var json = JsonSerializer.Serialize(new { @event = eventName, payload }, JsonOpts);
            _sendToWebView(json);
        }
        catch
        {
            // Ignore send after window closed
        }
    }

    public void HandleWebMessage(string rawMessage)
    {
        // Zero-jitter fast-path for interactive terminal keystrokes & resize events
        if (rawMessage.Contains("\"terminal:write\"", StringComparison.Ordinal) ||
            rawMessage.Contains("\"terminal:resize\"", StringComparison.Ordinal))
        {
            try
            {
                using var doc = JsonDocument.Parse(rawMessage);
                var root = doc.RootElement;
                if (!root.TryGetProperty("id", out _))
                {
                    var method = root.GetProperty("method").GetString();
                    var args = root.TryGetProperty("args", out var argsEl) && argsEl.ValueKind == JsonValueKind.Array
                        ? argsEl.EnumerateArray().ToArray()
                        : [];
                    if (method == "terminal:write" && args.Length >= 2)
                    {
                        _terminals.Write(args[0].GetString()!, args[1].GetString() ?? string.Empty);
                        return;
                    }
                    if (method == "terminal:resize" && args.Length >= 3)
                    {
                        _terminals.Resize(args[0].GetString()!, args[1].GetInt32(), args[2].GetInt32());
                        return;
                    }
                }
            }
            catch
            {
                // Fall through to normal async path
            }
        }

        _ = Task.Run(() => ProcessMessageAsync(rawMessage));
    }

    public async Task<string?> ProcessMessageForTestAsync(string rawMessage)
    {
        string? captured = null;
        await ProcessMessageCoreAsync(rawMessage, json => captured = json);
        return captured;
    }

    private Task ProcessMessageAsync(string rawMessage) =>
        ProcessMessageCoreAsync(rawMessage, _sendToWebView);

    private async Task ProcessMessageCoreAsync(string rawMessage, Action<string> reply)
    {
        int? id = null;
        try
        {
            using var doc = JsonDocument.Parse(rawMessage);
            var root = doc.RootElement;
            if (root.TryGetProperty("id", out var idEl) && idEl.ValueKind == JsonValueKind.Number)
            {
                id = idEl.GetInt32();
            }
            var method = root.GetProperty("method").GetString() ?? string.Empty;
            var args = root.TryGetProperty("args", out var argsEl) && argsEl.ValueKind == JsonValueKind.Array
                ? argsEl.EnumerateArray().Select(e => e.Clone()).ToArray()
                : [];

            var result = await DispatchAsync(method, args);
            if (id.HasValue)
            {
                reply(JsonSerializer.Serialize(new { id = id.Value, result }, JsonOpts));
            }
        }
        catch (Exception ex)
        {
            if (id.HasValue)
            {
                reply(JsonSerializer.Serialize(new { id = id.Value, error = ex.Message }, JsonOpts));
            }
        }
    }

    private async Task<object?> DispatchAsync(string method, JsonElement[] args)
    {
        switch (method)
        {
            case "window:new":
                SpawnNewWindowProcess();
                return null;

            // Local FS
            case "local:info":
                return _localFs.GetLocalInfo();
            case "local:list":
                return _localFs.ListDir(GetString(args, 0), GetBool(args, 1));
            case "local:mkdir":
                _localFs.CreateDir(GetString(args, 0)!);
                return null;
            case "local:rename":
                _localFs.RenamePath(GetString(args, 0)!, GetString(args, 1)!);
                return null;
            case "local:delete":
                _localFs.DeletePaths(Deserialize<List<string>>(args, 0) ?? []);
                return null;
            case "local:reveal":
                _localFs.RevealPath(GetString(args, 0)!);
                return null;
            case "dialog:pickKeyFile":
                return _pickKeyFile();
            case "dialog:pickLocalDir":
                return _pickLocalDir();

            // SSH Connection
            case "ssh:connect":
            {
                var config = Deserialize<ConnectionConfig>(args, 0)
                    ?? throw new ArgumentException("缺少连接配置");
                var saveHost = GetBool(args, 1);
                if (!string.IsNullOrEmpty(config.Id))
                {
                    var savedSecrets = _store.GetHostSecretCredentials(config.Id);
                    if (config.AuthType == "password" && string.IsNullOrEmpty(config.Password))
                    {
                        config.Password = savedSecrets.Password;
                    }
                    if (config.AuthType == "privateKey" && string.IsNullOrEmpty(config.Passphrase))
                    {
                        config.Passphrase = savedSecrets.Passphrase;
                    }
                }
                var status = await _ssh.ConnectAsync(config);
                if (saveHost) _store.SaveHost(config);
                return status;
            }
            case "ssh:disconnect":
                _transfers.CancelAllActive();
                _terminals.CloseAll();
                return _ssh.Disconnect();
            case "ssh:status":
                return _ssh.GetStatus();

            // Remote FS (SFTP)
            case "remote:list":
                return await Task.Run(() =>
                    SftpService.ListDir(_ssh.GetSftpClient(), _ssh.GetRemoteOs(), GetString(args, 0), GetBool(args, 1)));
            case "remote:mkdir":
                await Task.Run(() =>
                    SftpService.MkdirRecursive(_ssh.GetSftpClient(), _ssh.GetRemoteOs(), GetString(args, 0)!));
                return null;
            case "remote:rename":
                await Task.Run(() =>
                    SftpService.Rename(_ssh.GetSftpClient(), _ssh.GetRemoteOs(), GetString(args, 0)!, GetString(args, 1)!));
                return null;
            case "remote:delete":
                await Task.Run(() =>
                {
                    var paths = Deserialize<List<string>>(args, 0) ?? [];
                    var sftp = _ssh.GetSftpClient();
                    var os = _ssh.GetRemoteOs();
                    foreach (var p in paths) SftpService.DeleteRecursive(sftp, os, p);
                });
                return null;
            case "remote:quickLocations":
                return await Task.Run(() =>
                {
                    var st = _ssh.GetStatus();
                    if (!st.Connected || string.IsNullOrEmpty(st.RemoteHome)) return new List<QuickLocation>();
                    return SftpService.GetQuickLocations(_ssh.GetSftpClient(), _ssh.GetRemoteOs(), st.RemoteHome);
                });

            // Terminal
            case "terminal:create":
                return await _terminals.CreateAsync(
                    GetInt(args, 0, 100),
                    GetInt(args, 1, 24),
                    GetString(args, 2),
                    GetString(args, 3));
            case "terminal:write":
                _terminals.Write(GetString(args, 0)!, GetString(args, 1) ?? string.Empty);
                return null;
            case "terminal:resize":
                _terminals.Resize(GetString(args, 0)!, GetInt(args, 1, 100), GetInt(args, 2, 24));
                return null;
            case "terminal:cd":
                _terminals.CdToPath(GetString(args, 0)!, GetString(args, 1) ?? string.Empty);
                return null;
            case "terminal:close":
                _terminals.Close(GetString(args, 0)!);
                return null;
            case "terminal:telemetry":
                return await _terminals.CollectRemoteTelemetryAsync();
            case "terminal:ping":
                return await _terminals.PingRemoteAsync();
            case "terminal:quota":
                return await _terminals.GetCliQuotaAsync(GetString(args, 0)!, GetString(args, 1));

            // Transfers
            case "transfer:enqueue":
                return _transfers.Enqueue(Deserialize<TransferEnqueueRequest>(args, 0)!);
            case "transfer:cancel":
                _transfers.Cancel(GetString(args, 0)!);
                return null;
            case "transfer:retry":
                _transfers.Retry(GetString(args, 0)!);
                return null;
            case "transfer:clearFinished":
                _transfers.ClearFinished();
                return null;
            case "transfer:list":
                return _transfers.GetTasks();

            // Hosts, Bookmarks, Settings
            case "hosts:list":
                return _store.GetSavedHosts();
            case "hosts:save":
                return _store.SaveHost(Deserialize<ConnectionConfig>(args, 0)!);
            case "hosts:delete":
                return _store.DeleteHost(GetString(args, 0)!);
            case "hosts:getSecrets":
                return _store.GetHostSecretCredentials(GetString(args, 0)!);
            case "bookmarks:list":
                return _store.GetBookmarks();
            case "bookmarks:add":
                return _store.AddBookmark(Deserialize<BookmarkItem>(args, 0)!);
            case "bookmarks:delete":
                return _store.DeleteBookmark(GetString(args, 0)!);
            case "settings:get":
                return _store.GetSettings();
            case "settings:update":
            {
                var patch = Deserialize<AppSettingsPatch>(args, 0) ?? new AppSettingsPatch();
                var next = _store.UpdateSettings(patch);
                if (patch.MaxConcurrentTransfers.HasValue)
                {
                    _transfers.SetMaxConcurrent(next.MaxConcurrentTransfers);
                }
                return next;
            }

            default:
                throw new NotSupportedException($"未知 RPC 方法: {method}");
        }
    }

    private static void SpawnNewWindowProcess()
    {
        var exe = Environment.ProcessPath;
        if (string.IsNullOrEmpty(exe)) return;
        Process.Start(new ProcessStartInfo(exe)
        {
            UseShellExecute = true,
        });
    }

    private static string? GetString(JsonElement[] args, int index)
    {
        if (index >= args.Length) return null;
        return args[index].ValueKind == JsonValueKind.String ? args[index].GetString() : null;
    }

    private static bool GetBool(JsonElement[] args, int index)
    {
        if (index >= args.Length) return false;
        return args[index].ValueKind == JsonValueKind.True;
    }

    private static int GetInt(JsonElement[] args, int index, int fallback)
    {
        if (index >= args.Length) return fallback;
        return args[index].ValueKind == JsonValueKind.Number ? args[index].GetInt32() : fallback;
    }

    private static T? Deserialize<T>(JsonElement[] args, int index)
    {
        if (index >= args.Length || args[index].ValueKind is JsonValueKind.Null or JsonValueKind.Undefined)
        {
            return default;
        }
        return args[index].Deserialize<T>(JsonOpts);
    }
}
