using System.Diagnostics;
using System.Runtime.InteropServices;
using LanTransfer.Native.Models;
using LanTransfer.Native.Utils;

namespace LanTransfer.Native.Services;

public sealed class LocalFsService
{
    private static readonly HashSet<string> WindowsSystemHiddenNames = new(StringComparer.OrdinalIgnoreCase)
    {
        "$recycle.bin",
        "system volume information",
        "pagefile.sys",
        "hiberfil.sys",
        "swapfile.sys",
        "dumpstack.log.tmp",
        "recovery",
        "config.msi",
        "desktop.ini",
        "thumbs.db",
    };

    public static string GetLocalOsFlavor() =>
        RuntimeInformation.IsOSPlatform(OSPlatform.Windows) ? "win32" : "posix";

    public static bool IsEntryHidden(FileSystemInfo info, string localOs)
    {
        var name = info.Name;
        if (name.StartsWith('.')) return true;
        if (localOs == "win32")
        {
            if (WindowsSystemHiddenNames.Contains(name)) return true;
            if (name.StartsWith("ntuser.dat", StringComparison.OrdinalIgnoreCase)) return true;
            try
            {
                if ((info.Attributes & (FileAttributes.Hidden | FileAttributes.System)) != 0)
                {
                    return true;
                }
            }
            catch
            {
                // Ignore protected system entry attribute read failure
            }
        }
        return false;
    }

    public LocalInfo GetLocalInfo()
    {
        var localOs = GetLocalOsFlavor();
        var home = PathUtils.NormalizePath(
            Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
            localOs,
            false);

        var candidates = new List<QuickLocation>
        {
            new() { Label = "用户主目录", Path = home, Kind = "home" },
            new() { Label = "桌面 (Desktop)", Path = PathUtils.JoinPath(home, "Desktop", localOs, false), Kind = "desktop" },
            new() { Label = "下载 (Downloads)", Path = PathUtils.JoinPath(home, "Downloads", localOs, false), Kind = "downloads" },
            new() { Label = "文档 (Documents)", Path = PathUtils.JoinPath(home, "Documents", localOs, false), Kind = "documents" },
        };

        var quick = candidates.Where(c => Directory.Exists(c.Path)).ToList();

        if (localOs == "win32")
        {
            foreach (var drive in DriveInfo.GetDrives())
            {
                try
                {
                    if (drive.IsReady)
                    {
                        var letter = drive.Name.TrimEnd('\\');
                        quick.Add(new QuickLocation
                        {
                            Label = $"{letter} 盘",
                            Path = drive.Name,
                            Kind = "drive",
                        });
                    }
                }
                catch
                {
                    // Skip unmounted removable drives
                }
            }
        }
        else
        {
            quick.Add(new QuickLocation { Label = "根目录 /", Path = "/", Kind = "root" });
            if (Directory.Exists("/Volumes"))
            {
                quick.Add(new QuickLocation { Label = "Volumes (外接卷)", Path = "/Volumes", Kind = "volumes" });
            }
        }

        return new LocalInfo
        {
            Os = localOs,
            Home = home,
            QuickLocations = quick,
        };
    }

    public DirectoryListing ListDir(string? dirPath, bool showHidden)
    {
        var localOs = GetLocalOsFlavor();
        var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        var normDir = PathUtils.NormalizePath(string.IsNullOrWhiteSpace(dirPath) ? home : dirPath, localOs, false);

        var dirInfo = new DirectoryInfo(normDir);
        if (!dirInfo.Exists)
        {
            throw new DirectoryNotFoundException($"本地目录不存在: {normDir}");
        }

        var entries = new List<FileEntry>();
        foreach (var item in dirInfo.EnumerateFileSystemInfos())
        {
            var hidden = IsEntryHidden(item, localOs);
            if (!showHidden && hidden) continue;

            try
            {
                var isSymlink = item.LinkTarget != null || (item.Attributes & FileAttributes.ReparsePoint) != 0;
                var isDir = item is DirectoryInfo;
                long size = 0;
                if (!isDir && item is FileInfo fi)
                {
                    size = fi.Length;
                }
                var mtime = new DateTimeOffset(item.LastWriteTimeUtc).ToUnixTimeMilliseconds();

                entries.Add(new FileEntry
                {
                    Name = item.Name,
                    Path = PathUtils.NormalizePath(item.FullName, localOs, false),
                    IsDirectory = isDir,
                    IsSymlink = isSymlink,
                    Size = size,
                    ModifiedAt = mtime,
                    Permissions = null,
                    Hidden = hidden,
                });
            }
            catch
            {
                // Skip locked Windows system files
            }
        }

        entries.Sort((a, b) =>
        {
            if (a.IsDirectory != b.IsDirectory) return a.IsDirectory ? -1 : 1;
            return StringComparer.OrdinalIgnoreCase.Compare(a.Name, b.Name);
        });

        return new DirectoryListing
        {
            Path = normDir,
            ParentPath = PathUtils.DirnamePath(normDir, localOs, false),
            Entries = entries,
        };
    }

    public void CreateDir(string dirPath)
    {
        var norm = PathUtils.NormalizePath(dirPath, GetLocalOsFlavor(), false);
        Directory.CreateDirectory(norm);
    }

    public void RenamePath(string oldPath, string newPath)
    {
        var os = GetLocalOsFlavor();
        var src = PathUtils.NormalizePath(oldPath, os, false);
        var dst = PathUtils.NormalizePath(newPath, os, false);
        if (Directory.Exists(src))
        {
            Directory.Move(src, dst);
        }
        else if (File.Exists(src))
        {
            File.Move(src, dst);
        }
        else
        {
            throw new FileNotFoundException($"路径不存在: {src}");
        }
    }

    public void DeletePaths(IEnumerable<string> paths)
    {
        var os = GetLocalOsFlavor();
        foreach (var p in paths)
        {
            var norm = PathUtils.NormalizePath(p, os, false);
            if (Directory.Exists(norm))
            {
                Directory.Delete(norm, recursive: true);
            }
            else if (File.Exists(norm))
            {
                File.Delete(norm);
            }
        }
    }

    public void RevealPath(string targetPath)
    {
        var os = GetLocalOsFlavor();
        var norm = PathUtils.NormalizePath(targetPath, os, false);
        if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
        {
            Process.Start(new ProcessStartInfo("explorer.exe", $"/select,\"{norm}\"") { UseShellExecute = true });
        }
        else if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
        {
            Process.Start(new ProcessStartInfo("open", $"-R \"{norm}\"") { UseShellExecute = false });
        }
        else
        {
            var dir = Directory.Exists(norm) ? norm : Path.GetDirectoryName(norm) ?? "/";
            Process.Start(new ProcessStartInfo("xdg-open", dir) { UseShellExecute = false });
        }
    }

    public static (string Path, bool Skip) ResolveLocalTargetPath(
        string targetDir,
        string desiredName,
        string conflictPolicy)
    {
        var candidate = Path.Combine(targetDir, desiredName);
        if (!File.Exists(candidate) && !Directory.Exists(candidate))
        {
            return (candidate, false);
        }
        if (conflictPolicy == "overwrite") return (candidate, false);
        if (conflictPolicy == "skip") return (candidate, true);

        for (var i = 1; i <= 999; i++)
        {
            var renamed = PathUtils.MakeRenamedCandidate(desiredName, i);
            var alt = Path.Combine(targetDir, renamed);
            if (!File.Exists(alt) && !Directory.Exists(alt))
            {
                return (alt, false);
            }
        }
        throw new IOException($"无法为 {desiredName} 生成唯一重命名路径");
    }

    public static long ComputeLocalTotalBytes(string sourcePath)
    {
        if (File.Exists(sourcePath))
        {
            return new FileInfo(sourcePath).Length;
        }
        if (!Directory.Exists(sourcePath)) return 0;

        long total = 0;
        foreach (var file in Directory.EnumerateFiles(sourcePath, "*", SearchOption.AllDirectories))
        {
            try
            {
                total += new FileInfo(file).Length;
            }
            catch
            {
                // Ignore inaccessible file
            }
        }
        return total;
    }
}
