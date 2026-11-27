using System.Text;
using System.Text.Json;
using LanTransfer.Native.Models;
using Renci.SshNet;

namespace LanTransfer.Native.Services;

internal static class CodexQuotaReader
{
    private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(12);

    public static async Task<IReadOnlyList<CliQuotaWindow>> ReadAsync(SshClient client, CancellationToken cancellationToken)
    {
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        deadline.CancelAfter(Timeout);
        try
        {
            using var command = client.CreateCommand("""exec "${SHELL:-/bin/sh}" -lc 'exec codex app-server'""");
            command.CommandTimeout = Timeout;
            var execution = command.ExecuteAsync(deadline.Token);
            try
            {
                using var input = command.CreateInputStream();
                using var writer = new StreamWriter(input, new UTF8Encoding(false), leaveOpen: true)
                {
                    AutoFlush = true,
                    NewLine = "\n",
                };
                using var reader = new StreamReader(command.OutputStream, Encoding.UTF8, leaveOpen: true);

                // App Server uses newline-delimited JSON-RPC and requires initialization before requests.
                var initialize = JsonSerializer.Serialize(new
                {
                    id = 1,
                    method = "initialize",
                    @params = new
                    {
                        clientInfo = new
                        {
                            name = "trater",
                            version = typeof(CodexQuotaReader).Assembly.GetName().Version?.ToString(3) ?? "1.0.0",
                        },
                    },
                });
                await writer.WriteLineAsync(initialize.AsMemory(), deadline.Token);
                await ReadResultAsync(reader, 1, deadline.Token);
                await writer.WriteLineAsync("""{"method":"initialized","params":{}}""".AsMemory(), deadline.Token);
                await writer.WriteLineAsync("""{"id":2,"method":"account/rateLimits/read"}""".AsMemory(), deadline.Token);
                return ParseWindows(await ReadResultAsync(reader, 2, deadline.Token));
            }
            finally
            {
                if (!execution.IsCompleted) await deadline.CancelAsync();
                try { await execution; } catch { }
            }
        }
        catch (Exception) when (cancellationToken.IsCancellationRequested)
        {
            throw new OperationCanceledException(cancellationToken);
        }
        catch (Exception)
        {
            // Remote diagnostics can contain account data or paths. Only expose a fixed local message.
            throw new InvalidOperationException("无法读取远端 Codex 订阅额度。");
        }
    }

    private static async Task<JsonElement> ReadResultAsync(StreamReader reader, int requestId, CancellationToken cancellationToken)
    {
        while (await reader.ReadLineAsync(cancellationToken) is string line)
        {
            try
            {
                using var message = JsonDocument.Parse(line);
                var id = GetProperty(message.RootElement, "id");
                if (id.ValueKind != JsonValueKind.Number || !id.TryGetInt32(out var value) || value != requestId)
                    continue;

                var result = GetProperty(message.RootElement, "result");
                if (result.ValueKind != JsonValueKind.Object)
                    throw new InvalidOperationException();

                return result.Clone();
            }
            catch (JsonException)
            {
                // Some SSH shells print a greeting before the first protocol message.
            }
        }

        throw new EndOfStreamException();
    }

    internal static IReadOnlyList<CliQuotaWindow> ParseWindows(JsonElement result)
    {
        var buckets = GetProperty(result, "rateLimitsByLimitId");
        var snapshot = GetProperty(buckets, "codex");
        if (snapshot.ValueKind != JsonValueKind.Object)
            snapshot = GetProperty(result, "rateLimits");

        var windows = new List<CliQuotaWindow>(2);
        AddWindow(windows, GetProperty(snapshot, "primary"), "主要额度");
        AddWindow(windows, GetProperty(snapshot, "secondary"), "次要额度");
        return windows;
    }

    private static void AddWindow(List<CliQuotaWindow> windows, JsonElement window, string fallbackLabel)
    {
        var used = GetProperty(window, "usedPercent");
        if (used.ValueKind != JsonValueKind.Number || !used.TryGetDouble(out var usedPercent) ||
            !double.IsFinite(usedPercent) || usedPercent is < 0 or > 100)
            return;

        var duration = GetProperty(window, "windowDurationMins");
        var label = duration.ValueKind == JsonValueKind.Number && duration.TryGetInt32(out var minutes) && minutes > 0
            ? FormatDuration(minutes)
            : fallbackLabel;
        var reset = GetProperty(window, "resetsAt");
        var resetsAt = reset.ValueKind == JsonValueKind.Number && reset.TryGetInt64(out var epoch) &&
            epoch > 0 && epoch <= DateTimeOffset.MaxValue.ToUnixTimeSeconds() ? (long?)epoch : null;

        windows.Add(new CliQuotaWindow(label, 100 - usedPercent, resetsAt));
    }

    private static string FormatDuration(int minutes)
    {
        if (minutes == 7 * 24 * 60) return "每周";
        if (minutes % (24 * 60) == 0) return $"{minutes / (24 * 60)} 天";
        if (minutes % 60 == 0) return $"{minutes / 60} 小时";
        return $"{minutes} 分钟";
    }

    private static JsonElement GetProperty(JsonElement element, string name) =>
        element.ValueKind == JsonValueKind.Object && element.TryGetProperty(name, out var value) ? value : default;
}
