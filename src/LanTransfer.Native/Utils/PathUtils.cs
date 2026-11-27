using System.Text.RegularExpressions;

namespace LanTransfer.Native.Utils;

public static partial class PathUtils
{
    [GeneratedRegex(@"^/?[A-Za-z]:([\\/]|$)")]
    private static partial Regex WinDrivePrefixRegex();

    [GeneratedRegex(@"^[A-Za-z]:$")]
    private static partial Regex WinDriveOnlyRegex();

    [GeneratedRegex(@"^\\[A-Za-z]:")]
    private static partial Regex LeadingBackslashDriveRegex();

    [GeneratedRegex(@"^[A-Za-z]:\\$")]
    private static partial Regex WinDriveRootRegex();

    [GeneratedRegex(@"^/[A-Za-z]:/?$")]
    private static partial Regex WinSftpDriveRootRegex();

    [GeneratedRegex(@"^/[A-Za-z]:$")]
    private static partial Regex WinSftpDriveNoSlashRegex();

    [GeneratedRegex(@"^[A-Za-z]:(/|$)")]
    private static partial Regex WinForwardDriveRegex();

    [GeneratedRegex(@"^/[A-Za-z]:(/|$)")]
    private static partial Regex WinLeadingSlashDriveRegex();

    public static string DetectRemoteOs(string pathSample, string? unameOutput = null)
    {
        if (!string.IsNullOrWhiteSpace(unameOutput))
        {
            var lower = unameOutput.ToLowerInvariant();
            if (lower.Contains("windows") || lower.Contains("mingw") ||
                lower.Contains("cygwin") || lower.Contains("msys"))
            {
                return "win32";
            }
            if (lower.Contains("darwin") || lower.Contains("linux") ||
                lower.Contains("freebsd") || lower.Contains("unix"))
            {
                return "posix";
            }
        }

        return WinDrivePrefixRegex().IsMatch(pathSample.Trim()) ? "win32" : "posix";
    }

    public static string NormalizePosixPath(string input)
    {
        var cleaned = input.Replace('\\', '/');
        while (cleaned.Contains("//", StringComparison.Ordinal))
        {
            cleaned = cleaned.Replace("//", "/", StringComparison.Ordinal);
        }
        if (string.IsNullOrEmpty(cleaned) || cleaned == "/") return "/";
        return cleaned.Length > 1 && cleaned.EndsWith('/') ? cleaned[..^1] : cleaned;
    }

    public static string NormalizeWinLocalPath(string input)
    {
        var cleaned = input.Trim().Replace('/', '\\');
        while (cleaned.Contains(@"\\", StringComparison.Ordinal))
        {
            cleaned = cleaned.Replace(@"\\", @"\", StringComparison.Ordinal);
        }
        if (WinDriveOnlyRegex().IsMatch(cleaned))
        {
            return $"{cleaned.ToUpperInvariant()}\\";
        }
        if (LeadingBackslashDriveRegex().IsMatch(cleaned))
        {
            cleaned = cleaned[1..];
        }
        if (cleaned.Length >= 3 && char.IsLetter(cleaned[0]) && cleaned[1] == ':' && cleaned[2] == '\\')
        {
            cleaned = $"{char.ToUpperInvariant(cleaned[0])}:{cleaned[2..]}";
        }
        if (cleaned.Length > 3 && cleaned.EndsWith('\\'))
        {
            cleaned = cleaned[..^1];
        }
        return string.IsNullOrEmpty(cleaned) ? @"C:\" : cleaned;
    }

    public static string NormalizeWinSftpPath(string input)
    {
        var cleaned = input.Trim().Replace('\\', '/');
        while (cleaned.Contains("//", StringComparison.Ordinal))
        {
            cleaned = cleaned.Replace("//", "/", StringComparison.Ordinal);
        }
        if (string.IsNullOrEmpty(cleaned) || cleaned == "/") return "/";
        if (WinForwardDriveRegex().IsMatch(cleaned))
        {
            cleaned = $"/{char.ToUpperInvariant(cleaned[0])}:{cleaned[2..]}";
        }
        else if (WinLeadingSlashDriveRegex().IsMatch(cleaned))
        {
            cleaned = $"/{char.ToUpperInvariant(cleaned[1])}:{cleaned[3..]}";
        }
        if (WinSftpDriveNoSlashRegex().IsMatch(cleaned))
        {
            return $"{cleaned}/";
        }
        if (cleaned.Length > 4 && cleaned.EndsWith('/'))
        {
            cleaned = cleaned[..^1];
        }
        return cleaned;
    }

    public static string NormalizePath(string input, string osFlavor, bool isSftpRemote = false)
    {
        if (osFlavor == "posix") return NormalizePosixPath(input);
        return isSftpRemote ? NormalizeWinSftpPath(input) : NormalizeWinLocalPath(input);
    }

    public static string ToScpRemotePath(string remotePath, string osFlavor)
    {
        if (osFlavor == "posix") return NormalizePosixPath(remotePath);
        var p = remotePath.Replace('\\', '/');
        while (p.Contains("//", StringComparison.Ordinal))
        {
            p = p.Replace("//", "/", StringComparison.Ordinal);
        }
        if (WinLeadingSlashDriveRegex().IsMatch(p))
        {
            p = p[1..];
        }
        if (WinDriveOnlyRegex().IsMatch(p))
        {
            p = $"{p}/";
        }
        return p;
    }

    public static string JoinPath(string basePath, string name, string osFlavor, bool isSftpRemote = false)
    {
        var cleanName = name.TrimStart('/', '\\');
        if (string.IsNullOrEmpty(cleanName)) return NormalizePath(basePath, osFlavor, isSftpRemote);
        if (osFlavor == "posix")
        {
            var norm = NormalizePosixPath(basePath);
            return norm == "/" ? $"/{cleanName}" : $"{norm}/{cleanName}";
        }
        if (isSftpRemote)
        {
            var norm = NormalizeWinSftpPath(basePath);
            if (norm == "/") return NormalizeWinSftpPath($"/{cleanName}");
            return norm.EndsWith('/') ? $"{norm}{cleanName}" : $"{norm}/{cleanName}";
        }
        var winNorm = NormalizeWinLocalPath(basePath);
        return winNorm.EndsWith('\\') ? $"{winNorm}{cleanName}" : $"{winNorm}\\{cleanName}";
    }

    public static string? DirnamePath(string target, string osFlavor, bool isSftpRemote = false)
    {
        if (osFlavor == "posix")
        {
            var norm = NormalizePosixPath(target);
            if (norm == "/") return null;
            var idx = norm.LastIndexOf('/');
            return idx <= 0 ? "/" : norm[..idx];
        }
        if (isSftpRemote)
        {
            var norm = NormalizeWinSftpPath(target);
            if (norm == "/") return null;
            if (WinSftpDriveRootRegex().IsMatch(norm)) return "/";
            var idx = norm.LastIndexOf('/');
            if (idx <= 0) return "/";
            var parent = norm[..idx];
            return WinSftpDriveNoSlashRegex().IsMatch(parent) ? $"{parent}/" : parent;
        }
        var winNorm = NormalizeWinLocalPath(target);
        if (WinDriveRootRegex().IsMatch(winNorm)) return null;
        var winIdx = winNorm.LastIndexOf('\\');
        if (winIdx < 0) return null;
        var winParent = winNorm[..winIdx];
        return WinDriveOnlyRegex().IsMatch(winParent) ? $"{winParent}\\" : winParent;
    }

    public static string MakeRenamedCandidate(string filename, int attempt)
    {
        var dotIdx = filename.LastIndexOf('.');
        if (dotIdx <= 0) return $"{filename} ({attempt})";
        return $"{filename[..dotIdx]} ({attempt}){filename[dotIdx..]}";
    }

    public static string QuoteRemoteShellArg(string arg, string osFlavor)
    {
        if (osFlavor == "posix")
        {
            return $"'{arg.Replace("'", "'\\''")}'";
        }
        return $"\"{arg.Replace("\"", "\\\"")}\"";
    }
}
