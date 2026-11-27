using System.Collections.Concurrent;
using System.Diagnostics;
using System.Reflection;
using System.Text;
using LanTransfer.Native.Models;
using LanTransfer.Native.Utils;
using Renci.SshNet;

namespace LanTransfer.Native.Services;

public sealed class TerminalService : IDisposable
{
    private sealed class ShellEntry
    {
        public required ShellStream Stream { get; init; }
        public required CancellationTokenSource Cts { get; init; }
        public object WriteLock { get; } = new();
    }

    private readonly SshSessionService _ssh;
    private readonly ConcurrentDictionary<string, ShellEntry> _sessions = new();

    public event Action<string, string>? DataReceived;
    public event Action<string>? Exited;

    public TerminalService(SshSessionService ssh)
    {
        _ssh = ssh;
        _ssh.StatusChanged += status =>
        {
            if (!status.Connected) CloseAll();
        };
    }

    public Task<string> CreateAsync(int cols, int rows, string? initialDir, string? initialCommand)
    {
        return Task.Run(() =>
        {
            var client = _ssh.GetSshClient();
            var safeCols = (uint)Math.Max(20, cols);
            var safeRows = (uint)Math.Max(5, rows);

            var stream = client.CreateShellStream("xterm-256color", safeCols, safeRows, 0, 0, 65536);
            var id = Guid.NewGuid().ToString();
            var cts = new CancellationTokenSource();
            var entry = new ShellEntry { Stream = stream, Cts = cts };
            _sessions[id] = entry;

            var cliBootstrap = TerminalCliIntegration.BuildBootstrap(_ssh.GetRemoteShell());
            if (cliBootstrap != null) Write(id, cliBootstrap);

            // Dedicated long-running reader avoids ThreadPool queueing jitter during heavy file transfers
            _ = Task.Factory.StartNew(
                () => ReadLoop(id, entry, cliBootstrap != null),
                CancellationToken.None,
                TaskCreationOptions.LongRunning,
                TaskScheduler.Default);

            if (!string.IsNullOrWhiteSpace(initialDir) && !string.IsNullOrWhiteSpace(initialCommand))
            {
                var remoteOs = _ssh.GetRemoteOs();
                var quoted = PathUtils.QuoteRemoteShellArg(PathUtils.ToScpRemotePath(initialDir, remoteOs), remoteOs);
                Write(id, $"cd {quoted} && {initialCommand}\r");
            }
            else if (!string.IsNullOrWhiteSpace(initialDir))
            {
                CdToPath(id, initialDir);
            }
            else if (!string.IsNullOrWhiteSpace(initialCommand))
            {
                Write(id, $"{initialCommand}\r");
            }

            return id;
        });
    }

    private void ReadLoop(string id, ShellEntry entry, bool awaitingCliBootstrap)
    {
        var buffer = new byte[8192];
        var decoder = Encoding.UTF8.GetDecoder();
        var charBuf = new char[8192];

        try
        {
            if (awaitingCliBootstrap && entry.Stream.Expect(TerminalCliIntegration.ReadyMarker, TimeSpan.FromSeconds(2)) is string startup)
            {
                var visibleStartup = TerminalCliIntegration.StripBootstrapEcho(startup);
                if (visibleStartup.Length > 0) DataReceived?.Invoke(id, visibleStartup);
            }

            while (!entry.Cts.IsCancellationRequested)
            {
                var read = entry.Stream.Read(buffer, 0, buffer.Length);
                if (read <= 0) break;
                var charCount = decoder.GetChars(buffer, 0, read, charBuf, 0, flush: false);
                if (charCount > 0)
                {
                    DataReceived?.Invoke(id, new string(charBuf, 0, charCount));
                }
            }
        }
        catch
        {
            // Stream closed or disconnected
        }
        finally
        {
            if (_sessions.TryRemove(id, out _))
            {
                try { entry.Stream.Dispose(); } catch { }
                Exited?.Invoke(id);
            }
        }
    }

    public void Write(string id, string data)
    {
        if (!_sessions.TryGetValue(id, out var entry)) return;
        var bytes = Encoding.UTF8.GetBytes(data);
        lock (entry.WriteLock)
        {
            try
            {
                entry.Stream.Write(bytes, 0, bytes.Length);
                entry.Stream.Flush();
            }
            catch { }
        }
    }

    public void Resize(string id, int cols, int rows)
    {
        if (!_sessions.TryGetValue(id, out var entry)) return;
        var safeCols = (uint)Math.Max(20, cols);
        var safeRows = (uint)Math.Max(5, rows);

        lock (entry.WriteLock)
        {
            try
            {
                // SSH.NET 2024.2+ exposes window change on the underlying channel
                var channelField = typeof(ShellStream).GetField("_channel", BindingFlags.NonPublic | BindingFlags.Instance);
                var channel = channelField?.GetValue(entry.Stream);
                var method = channel?.GetType().GetMethod(
                    "SendWindowChangeRequest",
                    BindingFlags.Public | BindingFlags.Instance,
                    [typeof(uint), typeof(uint), typeof(uint), typeof(uint)]);
                method?.Invoke(channel, [safeCols, safeRows, 0u, 0u]);
            }
            catch
            {
                // Ignore resize errors while closing
            }
        }
    }

    public void CdToPath(string id, string remotePath)
    {
        if (string.IsNullOrWhiteSpace(remotePath)) return;
        var remoteOs = _ssh.GetRemoteOs();
        var target = PathUtils.ToScpRemotePath(remotePath, remoteOs);
        var quoted = PathUtils.QuoteRemoteShellArg(target, remoteOs);
        Write(id, $"cd {quoted}\r");
    }

    public void Close(string id)
    {
        if (!_sessions.TryRemove(id, out var entry)) return;
        try { entry.Cts.Cancel(); } catch { }
        try { entry.Stream.Close(); } catch { }
        try { entry.Stream.Dispose(); } catch { }
        Exited?.Invoke(id);
    }

    public void CloseAll()
    {
        foreach (var id in _sessions.Keys.ToList())
        {
            Close(id);
        }
    }

    public Task<long> PingRemoteAsync()
    {
        return Task.Run(() =>
        {
            var sftp = _ssh.GetSftpClient();
            var sw = Stopwatch.StartNew();
            _ = sftp.GetAttributes(".");
            sw.Stop();
            return Math.Max(1L, sw.ElapsedMilliseconds);
        });
    }

    public async Task<CliQuotaResult> GetCliQuotaAsync(string id, string? cli)
    {
        if (!_sessions.TryGetValue(id, out var session)) return new CliQuotaResult([]);

        var token = session.Cts.Token;
        return cli switch
        {
            "codex" => new CliQuotaResult(await CodexQuotaReader.ReadAsync(_ssh.GetSshClient(), token)),
            "agy" => new CliQuotaResult([], await AntigravityQuotaReader.ReadAsync(_ssh.GetSshClient(), token)),
            _ => new CliQuotaResult([]),
        };
    }

    public Task<RemoteTelemetry> CollectRemoteTelemetryAsync()
    {
        return Task.Run(async () =>
        {
            var status = _ssh.GetStatus();
            if (!status.Connected)
            {
                throw new InvalidOperationException("尚未连接到远程主机");
            }
            var client = _ssh.GetSshClient();
            var remoteOs = _ssh.GetRemoteOs();

            var probeCmd = remoteOs == "posix"
                ? string.Join("; ",
                    "echo \"HOST=$(hostname 2>/dev/null || echo unknown)\"",
                    "echo \"UNAME_S=$(uname -s 2>/dev/null || echo UNIX)\"",
                    "echo \"ARCH=$(uname -m 2>/dev/null || echo unknown)\"",
                    "echo \"KERNEL=$(uname -r 2>/dev/null || echo unknown)\"",
                    "echo \"MAC_VER=$(sw_vers -productVersion 2>/dev/null || true)\"",
                    "echo \"SHELL_PATH=${SHELL:-/bin/sh}\"",
                    "echo \"DISK=$(df -h ~ 2>/dev/null | tail -n 1 | awk '{print $4\" 可用 / \"$2}' || true)\"")
                : "echo HOST=%COMPUTERNAME% & echo UNAME_S=Windows & echo ARCH=%PROCESSOR_ARCHITECTURE% & echo KERNEL=WinNT & echo SHELL_PATH=%COMSPEC%";

            var rawOutput = string.Empty;
            try
            {
                using var cmd = client.CreateCommand(probeCmd);
                cmd.CommandTimeout = TimeSpan.FromSeconds(5);
                rawOutput = cmd.Execute();
            }
            catch { }

            long latencyMs;
            try
            {
                latencyMs = await PingRemoteAsync();
            }
            catch
            {
                latencyMs = 1;
            }

            var kv = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (var line in rawOutput.Split(['\r', '\n'], StringSplitOptions.RemoveEmptyEntries))
            {
                var idx = line.IndexOf('=');
                if (idx > 0)
                {
                    var key = line[..idx].Trim();
                    var val = line[(idx + 1)..].Trim();
                    if (!kv.ContainsKey(key) || string.IsNullOrEmpty(kv[key]))
                    {
                        kv[key] = val;
                    }
                }
            }

            var unameS = kv.GetValueOrDefault("UNAME_S", remoteOs == "win32" ? "Windows" : "UNIX");
            var macVer = kv.GetValueOrDefault("MAC_VER", string.Empty);
            var osName = unameS.Equals("darwin", StringComparison.OrdinalIgnoreCase)
                ? (!string.IsNullOrEmpty(macVer) ? $"macOS {macVer}" : "macOS")
                : unameS;

            return new RemoteTelemetry
            {
                Hostname = kv.GetValueOrDefault("HOST", status.Host ?? "remote"),
                OsName = osName,
                Arch = kv.GetValueOrDefault("ARCH", "unknown"),
                Kernel = kv.GetValueOrDefault("KERNEL", "—"),
                Shell = kv.GetValueOrDefault("SHELL_PATH", remoteOs == "win32" ? "PowerShell" : "/bin/zsh"),
                DiskSummary = kv.GetValueOrDefault("DISK", "—"),
                LatencyMs = latencyMs,
                Fingerprint = status.HostFingerprint,
                CheckedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
            };
        });
    }

    public void Dispose()
    {
        CloseAll();
    }
}
