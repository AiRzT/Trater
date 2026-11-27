using System.Security.Cryptography;
using LanTransfer.Native.Models;
using LanTransfer.Native.Utils;
using Renci.SshNet;

namespace LanTransfer.Native.Services;

public sealed class SshSessionService : IDisposable
{
    private static readonly string[] PreferredLowLatencyCiphers =
    [
        "aes128-gcm@openssh.com",
        "aes256-gcm@openssh.com",
        "aes128-ctr",
        "aes192-ctr",
        "aes256-ctr",
    ];

    private readonly LocalFsService _localFs;
    private readonly object _lock = new();

    private SshClient? _sshClient;
    private SftpClient? _sftpClient;
    private SftpClient? _transferSftp;
    private ConnectionConfig? _activeConfig;
    private ConnectionStatus? _status;
    private string? _remoteShell;

    public event Action<ConnectionStatus>? StatusChanged;

    public SshSessionService(LocalFsService localFs)
    {
        _localFs = localFs;
    }

    public ConnectionStatus GetStatus()
    {
        lock (_lock)
        {
            if (_status != null && _sshClient is { IsConnected: true })
            {
                return CloneStatus(_status);
            }
        }
        var local = _localFs.GetLocalInfo();
        return new ConnectionStatus
        {
            Connected = false,
            LocalOs = local.Os,
            LocalHome = local.Home,
        };
    }

    public SshClient GetSshClient()
    {
        lock (_lock)
        {
            if (_sshClient is not { IsConnected: true })
            {
                throw new InvalidOperationException("尚未连接到远程主机");
            }
            return _sshClient;
        }
    }

    public SftpClient GetSftpClient()
    {
        lock (_lock)
        {
            if (_sftpClient is not { IsConnected: true })
            {
                throw new InvalidOperationException("SFTP 会话未就绪");
            }
            return _sftpClient;
        }
    }

    public string GetRemoteOs()
    {
        lock (_lock)
        {
            return _status?.RemoteOs ?? "posix";
        }
    }

    internal string? GetRemoteShell()
    {
        lock (_lock)
        {
            return _remoteShell;
        }
    }

    public ConnectionInfo BuildConnectionInfo(ConnectionConfig config)
    {
        var host = config.Host.Trim();
        var port = config.Port > 0 ? config.Port : 22;
        var user = config.Username.Trim();
        var methods = new List<AuthenticationMethod>();

        if (config.AuthType == "privateKey")
        {
            if (string.IsNullOrWhiteSpace(config.PrivateKeyPath))
            {
                throw new InvalidOperationException("请选择 SSH 私钥文件");
            }
            var keyFile = string.IsNullOrEmpty(config.Passphrase)
                ? new PrivateKeyFile(config.PrivateKeyPath)
                : new PrivateKeyFile(config.PrivateKeyPath, config.Passphrase);
            methods.Add(new PrivateKeyAuthenticationMethod(user, keyFile));
        }
        else
        {
            var pwd = config.Password ?? string.Empty;
            methods.Add(new PasswordAuthenticationMethod(user, pwd));

            var kbd = new KeyboardInteractiveAuthenticationMethod(user);
            kbd.AuthenticationPrompt += (_, e) =>
            {
                foreach (var prompt in e.Prompts)
                {
                    prompt.Response = pwd;
                }
            };
            methods.Add(kbd);
        }

        var info = new ConnectionInfo(host, port, user, [.. methods])
        {
            Timeout = TimeSpan.FromSeconds(15),
            MaxSessions = 16,
        };

        // Prioritize hardware-accelerated AES-GCM / AES-CTR ciphers (AES-NI on Windows, ARMv8 Crypto on Apple Silicon)
        // while preserving any remaining ciphers as fallback.
        var existingCiphers = info.Encryptions.ToList();
        info.Encryptions.Clear();
        foreach (var pref in PreferredLowLatencyCiphers)
        {
            var match = existingCiphers.FirstOrDefault(kv => kv.Key.Equals(pref, StringComparison.Ordinal));
            if (!string.IsNullOrEmpty(match.Key))
            {
                info.Encryptions[match.Key] = match.Value;
            }
        }
        foreach (var kv in existingCiphers)
        {
            if (!info.Encryptions.ContainsKey(kv.Key))
            {
                info.Encryptions[kv.Key] = kv.Value;
            }
        }

        // Keep LAN SSH compression disabled ("none" only) to avoid per-packet CPU latency
        var noneComp = info.CompressionAlgorithms.FirstOrDefault(kv => kv.Key == "none");
        if (!string.IsNullOrEmpty(noneComp.Key))
        {
            info.CompressionAlgorithms.Clear();
            info.CompressionAlgorithms[noneComp.Key] = noneComp.Value;
        }

        return info;
    }

    public SftpClient GetOrCreateTransferSftp()
    {
        lock (_lock)
        {
            if (_transferSftp is { IsConnected: true })
            {
                return _transferSftp;
            }
            if (_activeConfig == null)
            {
                return GetSftpClient();
            }
        }

        try
        {
            var cfg = _activeConfig!;
            var info = BuildConnectionInfo(cfg);
            var secondary = new SftpClient(info)
            {
                KeepAliveInterval = TimeSpan.FromSeconds(10),
                OperationTimeout = TimeSpan.FromSeconds(30),
                BufferSize = 128 * 1024,
            };
            secondary.HostKeyReceived += (_, e) => e.CanTrust = true;
            secondary.Connect();

            lock (_lock)
            {
                if (_sshClient is not { IsConnected: true })
                {
                    secondary.Dispose();
                    throw new InvalidOperationException("主连接已断开");
                }
                _transferSftp?.Dispose();
                _transferSftp = secondary;
                return _transferSftp;
            }
        }
        catch
        {
            return GetSftpClient();
        }
    }

    public ScpClient CreateTransferScpClient()
    {
        ConnectionConfig? cfg;
        lock (_lock)
        {
            cfg = _activeConfig;
        }
        if (cfg == null)
        {
            throw new InvalidOperationException("尚未连接到远程主机");
        }
        var info = BuildConnectionInfo(cfg);
        var pathTransform = GetRemoteOs() == "win32"
            ? RemotePathTransformation.DoubleQuote
            : RemotePathTransformation.ShellQuote;
        var scp = new ScpClient(info, pathTransform)
        {
            KeepAliveInterval = TimeSpan.FromSeconds(10),
            BufferSize = 128 * 1024,
        };
        scp.HostKeyReceived += (_, e) => e.CanTrust = true;
        scp.Connect();
        return scp;
    }

    public async Task<ConnectionStatus> ConnectAsync(ConnectionConfig config)
    {
        Disconnect();
        var local = _localFs.GetLocalInfo();
        string? fingerprint = null;

        var sshInfo = BuildConnectionInfo(config);
        var ssh = new SshClient(sshInfo)
        {
            KeepAliveInterval = TimeSpan.FromSeconds(10),
        };
        ssh.HostKeyReceived += (_, e) =>
        {
            e.CanTrust = true;
            var hash = SHA256.HashData(e.HostKey);
            fingerprint = $"SHA256:{Convert.ToBase64String(hash).TrimEnd('=')}";
        };

        var sftpInfo = BuildConnectionInfo(config);
        var sftp = new SftpClient(sftpInfo)
        {
            KeepAliveInterval = TimeSpan.FromSeconds(10),
            OperationTimeout = TimeSpan.FromSeconds(20),
            BufferSize = 64 * 1024,
        };
        sftp.HostKeyReceived += (_, e) => e.CanTrust = true;

        try
        {
            // Connect interactive SSH channel and browsing SFTP channel in parallel to halve handshake time
            await Task.WhenAll(
                Task.Run(() => ssh.Connect()),
                Task.Run(() => sftp.Connect()));
        }
        catch
        {
            SafeDispose(sftp);
            SafeDispose(ssh);
            throw;
        }

        var rawHomeTask = Task.Run(() => sftp.WorkingDirectory ?? "/");
        var platformTask = Task.Run(() =>
        {
            try
            {
                using var cmd = ssh.CreateCommand("uname -s; printenv SHELL");
                cmd.CommandTimeout = TimeSpan.FromSeconds(4);
                return cmd.Execute().Trim().Split('\n', 2, StringSplitOptions.TrimEntries);
            }
            catch
            {
                return Array.Empty<string>();
            }
        });

        await Task.WhenAll(rawHomeTask, platformTask);
        var rawHome = rawHomeTask.Result;
        var platform = platformTask.Result;
        var unameOut = platform.FirstOrDefault();

        var remoteOs = PathUtils.DetectRemoteOs(rawHome, unameOut);
        var remoteHome = PathUtils.NormalizePath(rawHome, remoteOs, true);

        var status = new ConnectionStatus
        {
            Connected = true,
            Host = config.Host.Trim(),
            Port = config.Port > 0 ? config.Port : 22,
            Username = config.Username.Trim(),
            RemoteOs = remoteOs,
            RemoteHome = remoteHome,
            LocalOs = local.Os,
            LocalHome = local.Home,
            HostFingerprint = fingerprint,
        };

        lock (_lock)
        {
            _sshClient = ssh;
            _sftpClient = sftp;
            _activeConfig = config;
            _status = status;
            _remoteShell = remoteOs == "posix" && platform.Length == 2 ? Path.GetFileName(platform[1]) : null;
        }

        ssh.ErrorOccurred += (_, _) =>
        {
            if (!ssh.IsConnected)
            {
                Disconnect();
            }
        };

        StatusChanged?.Invoke(CloneStatus(status));
        return CloneStatus(status);
    }

    public ConnectionStatus Disconnect()
    {
        SshClient? oldSsh;
        SftpClient? oldSftp;
        SftpClient? oldTransfer;

        lock (_lock)
        {
            oldSsh = _sshClient;
            oldSftp = _sftpClient;
            oldTransfer = _transferSftp;
            _sshClient = null;
            _sftpClient = null;
            _transferSftp = null;
            _activeConfig = null;
            _status = null;
            _remoteShell = null;
        }

        SafeDispose(oldTransfer);
        SafeDispose(oldSftp);
        SafeDispose(oldSsh);

        var next = GetStatus();
        StatusChanged?.Invoke(CloneStatus(next));
        return next;
    }

    private static void SafeDispose(BaseClient? client)
    {
        if (client == null) return;
        try
        {
            if (client.IsConnected) client.Disconnect();
        }
        catch { }
        try
        {
            client.Dispose();
        }
        catch { }
    }

    private static ConnectionStatus CloneStatus(ConnectionStatus s) => new()
    {
        Connected = s.Connected,
        Host = s.Host,
        Port = s.Port,
        Username = s.Username,
        RemoteOs = s.RemoteOs,
        RemoteHome = s.RemoteHome,
        LocalOs = s.LocalOs,
        LocalHome = s.LocalHome,
        HostFingerprint = s.HostFingerprint,
        Error = s.Error,
    };

    public void Dispose()
    {
        Disconnect();
    }
}
