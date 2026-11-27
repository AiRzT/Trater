using System.Text.RegularExpressions;
using Renci.SshNet;

namespace LanTransfer.Native.Services;

internal static partial class AntigravityQuotaReader
{
    private static readonly Version FirstReadOnlyPrintVersion = new(1, 1, 11);

    public static async Task<string?> ReadAsync(SshClient client, CancellationToken cancellationToken)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(12));

        // Older versions can send a slash command in print mode as a model prompt.
        var version = await RunAsync(client, "agy --version", timeout.Token);
        if (!SupportsReadOnlyPrint(version)) return null;

        var result = await RunAsync(client, "agy -p /usage --output-format text", timeout.Token);
        if (string.IsNullOrWhiteSpace(result) || result.Length > 8192) return null;

        return TerminalStyle().Replace(result, string.Empty).Replace("\r", "").Trim();
    }

    internal static bool SupportsReadOnlyPrint(string? value)
    {
        if (value is null) return false;
        var match = VersionLine().Match(value.Trim());
        return match.Success && Version.TryParse(match.Groups[1].Value, out var version) &&
               version >= FirstReadOnlyPrintVersion;
    }

    private static async Task<string?> RunAsync(SshClient client, string trustedCommand, CancellationToken token)
    {
        using var command = client.CreateCommand($"exec \"${{SHELL:-/bin/sh}}\" -lc 'exec {trustedCommand}'");
        await command.ExecuteAsync(token);
        return command.ExitStatus == 0 ? command.Result : null;
    }

    [GeneratedRegex(@"^(?:(?:agy|antigravity cli)(?: version)?\s+)?v?(\d+\.\d+\.\d+)(?:\+[\w.-]+)?$", RegexOptions.IgnoreCase)]
    private static partial Regex VersionLine();

    [GeneratedRegex(@"\x1b\[[0-?]*[ -/]*[@-~]")]
    private static partial Regex TerminalStyle();
}
