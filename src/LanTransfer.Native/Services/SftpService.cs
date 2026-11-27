using LanTransfer.Native.Models;
using LanTransfer.Native.Utils;
using Renci.SshNet;
using Renci.SshNet.Sftp;

namespace LanTransfer.Native.Services;

public sealed class SftpService
{
    public static DirectoryListing ListDir(SftpClient sftp, string remoteOs, string? dirPath, bool showHidden)
    {
        var normDir = PathUtils.NormalizePath(string.IsNullOrWhiteSpace(dirPath) ? "/" : dirPath, remoteOs, true);
        var rawItems = sftp.ListDirectory(normDir);
        var entries = new List<FileEntry>();

        foreach (var item in rawItems)
        {
            if (item.Name is "." or "..") continue;
            var hidden = item.Name.StartsWith('.');
            if (!showHidden && hidden) continue;

            var fullPath = PathUtils.JoinPath(normDir, item.Name, remoteOs, true);
            var isSymlink = item.IsSymbolicLink;
            var isDir = item.IsDirectory;
            var size = isDir ? 0 : item.Length;

            if (isSymlink)
            {
                try
                {
                    var targetAttrs = sftp.GetAttributes(fullPath);
                    isDir = targetAttrs.IsDirectory;
                    size = isDir ? 0 : targetAttrs.Size;
                }
                catch
                {
                    // Keep symlink metadata if target broken
                }
            }

            entries.Add(new FileEntry
            {
                Name = item.Name,
                Path = fullPath,
                IsDirectory = isDir,
                IsSymlink = isSymlink,
                Size = size,
                ModifiedAt = new DateTimeOffset(item.LastWriteTimeUtc).ToUnixTimeMilliseconds(),
                Permissions = FormatPermissions(item.Attributes),
                Hidden = hidden,
            });
        }

        entries.Sort((a, b) =>
        {
            if (a.IsDirectory != b.IsDirectory) return a.IsDirectory ? -1 : 1;
            return StringComparer.OrdinalIgnoreCase.Compare(a.Name, b.Name);
        });

        return new DirectoryListing
        {
            Path = normDir,
            ParentPath = PathUtils.DirnamePath(normDir, remoteOs, true),
            Entries = entries,
        };
    }

    public static List<QuickLocation> GetQuickLocations(SftpClient sftp, string remoteOs, string remoteHome)
    {
        var normHome = PathUtils.NormalizePath(remoteHome, remoteOs, true);
        var candidates = new List<QuickLocation>
        {
            new() { Label = "远程主目录", Path = normHome, Kind = "home" },
            new() { Label = "桌面 (Desktop)", Path = PathUtils.JoinPath(normHome, "Desktop", remoteOs, true), Kind = "desktop" },
            new() { Label = "下载 (Downloads)", Path = PathUtils.JoinPath(normHome, "Downloads", remoteOs, true), Kind = "downloads" },
            new() { Label = "文档 (Documents)", Path = PathUtils.JoinPath(normHome, "Documents", remoteOs, true), Kind = "documents" },
        };

        var available = new List<QuickLocation>();
        foreach (var item in candidates)
        {
            try
            {
                if (sftp.Exists(item.Path) && sftp.GetAttributes(item.Path).IsDirectory)
                {
                    available.Add(item);
                }
            }
            catch { }
        }

        if (remoteOs == "posix")
        {
            available.Add(new QuickLocation { Label = "根目录 /", Path = "/", Kind = "root" });
            try
            {
                if (sftp.Exists("/Volumes") && sftp.GetAttributes("/Volumes").IsDirectory)
                {
                    available.Add(new QuickLocation { Label = "Volumes (外接磁盘)", Path = "/Volumes", Kind = "volumes" });
                }
            }
            catch { }
        }
        else
        {
            available.Add(new QuickLocation { Label = "驱动器列表 /", Path = "/", Kind = "root" });
        }

        return available;
    }

    public static void MkdirRecursive(SftpClient sftp, string remoteOs, string dirPath)
    {
        var norm = PathUtils.NormalizePath(dirPath, remoteOs, true);
        if (norm == "/" || (norm.Length <= 4 && norm.EndsWith(":/", StringComparison.Ordinal))) return;
        if (sftp.Exists(norm))
        {
            if (!sftp.GetAttributes(norm).IsDirectory)
            {
                throw new IOException($"目标路径已存在同名文件: {norm}");
            }
            return;
        }

        var parent = PathUtils.DirnamePath(norm, remoteOs, true);
        if (!string.IsNullOrEmpty(parent) && parent != norm)
        {
            MkdirRecursive(sftp, remoteOs, parent);
        }

        try
        {
            sftp.CreateDirectory(norm);
        }
        catch
        {
            if (!sftp.Exists(norm) || !sftp.GetAttributes(norm).IsDirectory)
            {
                throw;
            }
        }
    }

    public static void Rename(SftpClient sftp, string remoteOs, string oldPath, string newPath)
    {
        sftp.RenameFile(
            PathUtils.NormalizePath(oldPath, remoteOs, true),
            PathUtils.NormalizePath(newPath, remoteOs, true));
    }

    public static void DeleteRecursive(SftpClient sftp, string remoteOs, string targetPath)
    {
        var norm = PathUtils.NormalizePath(targetPath, remoteOs, true);
        if (!sftp.Exists(norm)) return;
        var attrs = sftp.GetAttributes(norm);
        if (!attrs.IsDirectory || attrs.IsSymbolicLink)
        {
            sftp.DeleteFile(norm);
            return;
        }

        foreach (var child in sftp.ListDirectory(norm))
        {
            if (child.Name is "." or "..") continue;
            var childPath = PathUtils.JoinPath(norm, child.Name, remoteOs, true);
            if (child.IsDirectory && !child.IsSymbolicLink)
            {
                DeleteRecursive(sftp, remoteOs, childPath);
            }
            else
            {
                sftp.DeleteFile(childPath);
            }
        }
        sftp.DeleteDirectory(norm);
    }

    public static (string Path, bool Skip) ResolveRemoteTargetPath(
        SftpClient sftp,
        string remoteOs,
        string targetDir,
        string desiredName,
        string conflictPolicy)
    {
        var candidate = PathUtils.JoinPath(targetDir, desiredName, remoteOs, true);
        if (!sftp.Exists(candidate))
        {
            return (candidate, false);
        }
        if (conflictPolicy == "overwrite") return (candidate, false);
        if (conflictPolicy == "skip") return (candidate, true);

        for (var i = 1; i <= 999; i++)
        {
            var renamed = PathUtils.MakeRenamedCandidate(desiredName, i);
            var alt = PathUtils.JoinPath(targetDir, renamed, remoteOs, true);
            if (!sftp.Exists(alt))
            {
                return (alt, false);
            }
        }
        throw new IOException($"无法为 {desiredName} 生成唯一重命名路径");
    }

    public static long ComputeRemoteTotalBytes(SftpClient sftp, string remoteOs, string remotePath)
    {
        var norm = PathUtils.NormalizePath(remotePath, remoteOs, true);
        var attrs = sftp.GetAttributes(norm);
        if (!attrs.IsDirectory) return attrs.Size;

        long total = 0;
        foreach (var child in sftp.ListDirectory(norm))
        {
            if (child.Name is "." or ".." || child.IsSymbolicLink) continue;
            var childPath = PathUtils.JoinPath(norm, child.Name, remoteOs, true);
            total += child.IsDirectory ? ComputeRemoteTotalBytes(sftp, remoteOs, childPath) : child.Length;
        }
        return total;
    }

    public static string Upload(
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

        if (!isDirectory)
        {
            var (resolvedPath, skip) = ResolveRemoteTargetPath(sftp, remoteOs, remoteTargetDir, desiredName, conflictPolicy);
            onTargetResolved(resolvedPath);
            if (skip) return "skipped";

            MkdirRecursive(sftp, remoteOs, remoteTargetDir);
            onProgress(0, desiredName);
            UploadSingleFile(sftp, localSourcePath, resolvedPath, delta => onProgress(delta, desiredName), ct);
            return "completed";
        }

        var targetRoot = PathUtils.JoinPath(remoteTargetDir, desiredName, remoteOs, true);
        if (conflictPolicy == "rename")
        {
            (targetRoot, _) = ResolveRemoteTargetPath(sftp, remoteOs, remoteTargetDir, desiredName, "rename");
        }
        onTargetResolved(targetRoot);

        void Walk(string localDir, string remoteDir)
        {
            ct.ThrowIfCancellationRequested();
            MkdirRecursive(sftp, remoteOs, remoteDir);
            foreach (var entry in new DirectoryInfo(localDir).EnumerateFileSystemInfos())
            {
                ct.ThrowIfCancellationRequested();
                if (entry is DirectoryInfo subDir)
                {
                    Walk(subDir.FullName, PathUtils.JoinPath(remoteDir, subDir.Name, remoteOs, true));
                }
                else if (entry is FileInfo fi)
                {
                    var (dst, skip) = ResolveRemoteTargetPath(sftp, remoteOs, remoteDir, fi.Name, conflictPolicy);
                    if (skip)
                    {
                        onProgress(fi.Length, fi.Name);
                        continue;
                    }
                    onProgress(0, fi.Name);
                    UploadSingleFile(sftp, fi.FullName, dst, delta => onProgress(delta, fi.Name), ct);
                }
            }
        }

        Walk(localSourcePath, targetRoot);
        return "completed";
    }

    public static string Download(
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
        onTotalBytes(ComputeRemoteTotalBytes(sftp, remoteOs, remoteSourcePath));

        if (!isDirectory)
        {
            var (resolvedPath, skip) = LocalFsService.ResolveLocalTargetPath(localTargetDir, desiredName, conflictPolicy);
            onTargetResolved(resolvedPath);
            if (skip) return "skipped";

            Directory.CreateDirectory(localTargetDir);
            onProgress(0, desiredName);
            DownloadSingleFile(sftp, remoteSourcePath, resolvedPath, delta => onProgress(delta, desiredName), ct);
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
                    DownloadSingleFile(sftp, childRemote, dst, delta => onProgress(delta, entry.Name), ct);
                }
            }
        }

        Walk(remoteSourcePath, targetRoot);
        return "completed";
    }

    private static void UploadSingleFile(
        SftpClient sftp,
        string localPath,
        string remotePath,
        Action<long> onDelta,
        CancellationToken ct)
    {
        var buffer = new byte[64 * 1024];
        using var input = File.OpenRead(localPath);
        using var output = sftp.Open(remotePath, FileMode.Create, FileAccess.Write);
        int read;
        while ((read = input.Read(buffer, 0, buffer.Length)) > 0)
        {
            ct.ThrowIfCancellationRequested();
            output.Write(buffer, 0, read);
            onDelta(read);
        }
        output.Flush();
    }

    private static void DownloadSingleFile(
        SftpClient sftp,
        string remotePath,
        string localPath,
        Action<long> onDelta,
        CancellationToken ct)
    {
        var buffer = new byte[64 * 1024];
        var completed = false;
        try
        {
            using var input = sftp.OpenRead(remotePath);
            using var output = File.Create(localPath);
            int read;
            while ((read = input.Read(buffer, 0, buffer.Length)) > 0)
            {
                ct.ThrowIfCancellationRequested();
                output.Write(buffer, 0, read);
                onDelta(read);
            }
            output.Flush();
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

    private static string FormatPermissions(SftpFileAttributes attrs)
    {
        return string.Concat(
            attrs.OwnerCanRead ? 'r' : '-',
            attrs.OwnerCanWrite ? 'w' : '-',
            attrs.OwnerCanExecute ? 'x' : '-',
            attrs.GroupCanRead ? 'r' : '-',
            attrs.GroupCanWrite ? 'w' : '-',
            attrs.GroupCanExecute ? 'x' : '-',
            attrs.OthersCanRead ? 'r' : '-',
            attrs.OthersCanWrite ? 'w' : '-',
            attrs.OthersCanExecute ? 'x' : '-');
    }
}
