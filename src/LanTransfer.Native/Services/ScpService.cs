using LanTransfer.Native.Utils;
using Renci.SshNet;

namespace LanTransfer.Native.Services;

public sealed class ScpService
{
    private sealed class ProgressCancelStream : Stream
    {
        private readonly Stream _inner;
        private readonly Action<long> _onDelta;
        private readonly CancellationToken _ct;

        public ProgressCancelStream(Stream inner, Action<long> onDelta, CancellationToken ct)
        {
            _inner = inner;
            _onDelta = onDelta;
            _ct = ct;
        }

        public override bool CanRead => _inner.CanRead;
        public override bool CanSeek => _inner.CanSeek;
        public override bool CanWrite => _inner.CanWrite;
        public override long Length => _inner.Length;
        public override long Position { get => _inner.Position; set => _inner.Position = value; }
        public override void Flush() => _inner.Flush();
        public override long Seek(long offset, SeekOrigin origin) => _inner.Seek(offset, origin);
        public override void SetLength(long value) => _inner.SetLength(value);

        public override int Read(byte[] buffer, int offset, int count)
        {
            _ct.ThrowIfCancellationRequested();
            var read = _inner.Read(buffer, offset, count);
            if (read > 0) _onDelta(read);
            return read;
        }

        public override void Write(byte[] buffer, int offset, int count)
        {
            _ct.ThrowIfCancellationRequested();
            _inner.Write(buffer, offset, count);
            if (count > 0) _onDelta(count);
        }
    }

    public static string Upload(
        SshSessionService session,
        SftpClient sftp,
        string remoteOs,
        string localSourcePath,
        string remoteTargetDir,
        string desiredName,
        bool isDirectory,
        string conflictPolicy,
        Action<long> onTotalBytes,
        Action<string> onTargetResolved,
        Action<long, string?> onProgress,
        CancellationToken ct)
    {
        onTotalBytes(LocalFsService.ComputeLocalTotalBytes(localSourcePath));
        using var scp = session.CreateTransferScpClient();
        using var cancelReg = ct.Register(() => { try { scp.Disconnect(); } catch { } });

        if (!isDirectory)
        {
            var (resolvedPath, skip) = SftpService.ResolveRemoteTargetPath(sftp, remoteOs, remoteTargetDir, desiredName, conflictPolicy);
            onTargetResolved(resolvedPath);
            if (skip) return "skipped";

            SftpService.MkdirRecursive(sftp, remoteOs, remoteTargetDir);
            onProgress(0, desiredName);
            using var fs = File.OpenRead(localSourcePath);
            using var tracked = new ProgressCancelStream(fs, d => onProgress(d, desiredName), ct);
            scp.Upload(tracked, PathUtils.ToScpRemotePath(resolvedPath, remoteOs));
            return "completed";
        }

        var targetRoot = PathUtils.JoinPath(remoteTargetDir, desiredName, remoteOs, true);
        if (conflictPolicy == "rename")
        {
            (targetRoot, _) = SftpService.ResolveRemoteTargetPath(sftp, remoteOs, remoteTargetDir, desiredName, "rename");
        }
        onTargetResolved(targetRoot);

        void Walk(string localDir, string remoteDir)
        {
            ct.ThrowIfCancellationRequested();
            SftpService.MkdirRecursive(sftp, remoteOs, remoteDir);
            foreach (var entry in new DirectoryInfo(localDir).EnumerateFileSystemInfos())
            {
                ct.ThrowIfCancellationRequested();
                if (entry is DirectoryInfo subDir)
                {
                    Walk(subDir.FullName, PathUtils.JoinPath(remoteDir, subDir.Name, remoteOs, true));
                }
                else if (entry is FileInfo fi)
                {
                    var (dst, skip) = SftpService.ResolveRemoteTargetPath(sftp, remoteOs, remoteDir, fi.Name, conflictPolicy);
                    if (skip)
                    {
                        onProgress(fi.Length, fi.Name);
                        continue;
                    }
                    onProgress(0, fi.Name);
                    using var fs = File.OpenRead(fi.FullName);
                    using var tracked = new ProgressCancelStream(fs, d => onProgress(d, fi.Name), ct);
                    scp.Upload(tracked, PathUtils.ToScpRemotePath(dst, remoteOs));
                }
            }
        }

        Walk(localSourcePath, targetRoot);
        return "completed";
    }

    public static string Download(
        SshSessionService session,
        SftpClient sftp,
        string remoteOs,
        string remoteSourcePath,
        string localTargetDir,
        string desiredName,
        bool isDirectory,
        string conflictPolicy,
        Action<long> onTotalBytes,
        Action<string> onTargetResolved,
        Action<long, string?> onProgress,
        CancellationToken ct)
    {
        onTotalBytes(SftpService.ComputeRemoteTotalBytes(sftp, remoteOs, remoteSourcePath));
        using var scp = session.CreateTransferScpClient();
        using var cancelReg = ct.Register(() => { try { scp.Disconnect(); } catch { } });

        if (!isDirectory)
        {
            var (resolvedPath, skip) = LocalFsService.ResolveLocalTargetPath(localTargetDir, desiredName, conflictPolicy);
            onTargetResolved(resolvedPath);
            if (skip) return "skipped";

            Directory.CreateDirectory(localTargetDir);
            onProgress(0, desiredName);
            DownloadSingleScp(scp, PathUtils.ToScpRemotePath(remoteSourcePath, remoteOs), resolvedPath, d => onProgress(d, desiredName), ct);
            return "completed";
        }

        var targetRoot = Path.Combine(localTargetDir, desiredName);
        if (conflictPolicy == "rename")
        {
            (targetRoot, _) = LocalFsService.ResolveLocalTargetPath(localTargetDir, desiredName, "rename");
        }
        onTargetResolved(targetRoot);

        void Walk(string remoteDir, string localDir)
        {
            ct.ThrowIfCancellationRequested();
            Directory.CreateDirectory(localDir);
            foreach (var entry in sftp.ListDirectory(remoteDir))
            {
                ct.ThrowIfCancellationRequested();
                if (entry.Name is "." or ".." || entry.IsSymbolicLink) continue;
                var childRemote = PathUtils.JoinPath(remoteDir, entry.Name, remoteOs, true);
                if (entry.IsDirectory)
                {
                    Walk(childRemote, Path.Combine(localDir, entry.Name));
                }
                else
                {
                    var (dst, skip) = LocalFsService.ResolveLocalTargetPath(localDir, entry.Name, conflictPolicy);
                    if (skip)
                    {
                        onProgress(entry.Length, entry.Name);
                        continue;
                    }
                    onProgress(0, entry.Name);
                    DownloadSingleScp(scp, PathUtils.ToScpRemotePath(childRemote, remoteOs), dst, d => onProgress(d, entry.Name), ct);
                }
            }
        }

        Walk(remoteSourcePath, targetRoot);
        return "completed";
    }

    private static void DownloadSingleScp(
        ScpClient scp,
        string scpRemotePath,
        string localPath,
        Action<long> onDelta,
        CancellationToken ct)
    {
        var completed = false;
        try
        {
            using var fs = File.Create(localPath);
            using var tracked = new ProgressCancelStream(fs, onDelta, ct);
            scp.Download(scpRemotePath, tracked);
            fs.Flush();
            completed = true;
        }
        finally
        {
            if (!completed && ct.IsCancellationRequested)
            {
                try { File.Delete(localPath); } catch { }
            }
        }
    }
}
