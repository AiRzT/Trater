using System.Net;
using System.Net.Sockets;
using System.Text;

namespace LanTransfer.Native.Services;

/// <summary>
/// Minimal loopback-only HTTP static asset server for Photino WebView2 / WKWebView.
/// Uses raw TcpListener (no Windows HttpListener URLACL or admin rights required)
/// so ES modules, WebGL, and Clipboard API work identically on Windows and macOS.
/// </summary>
public sealed class StaticAssetServer : IDisposable
{
    private readonly string _rootDir;
    private readonly TcpListener _listener;
    private readonly CancellationTokenSource _cts = new();

    public int Port { get; }
    public string BaseUrl => $"http://127.0.0.1:{Port}/";

    public StaticAssetServer(string rootDir)
    {
        _rootDir = Path.GetFullPath(rootDir);
        _listener = new TcpListener(IPAddress.Loopback, 0);
        _listener.Start();
        Port = ((IPEndPoint)_listener.LocalEndpoint).Port;
        _ = Task.Run(() => AcceptLoop(_cts.Token));
    }

    private async Task AcceptLoop(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try
            {
                var client = await _listener.AcceptTcpClientAsync(ct);
                _ = Task.Run(() => HandleClientAsync(client, ct), ct);
            }
            catch (OperationCanceledException)
            {
                break;
            }
            catch
            {
                // Ignore transient socket accept errors while shutting down
            }
        }
    }

    private async Task HandleClientAsync(TcpClient client, CancellationToken ct)
    {
        using (client)
        {
            client.NoDelay = true;
            await using var stream = client.GetStream();
            using var reader = new StreamReader(stream, Encoding.ASCII, leaveOpen: true);

            var requestLine = await reader.ReadLineAsync(ct);
            if (string.IsNullOrWhiteSpace(requestLine)) return;

            // Drain remaining HTTP headers
            string? headerLine;
            while (!string.IsNullOrEmpty(headerLine = await reader.ReadLineAsync(ct))) { }

            var parts = requestLine.Split(' ');
            if (parts.Length < 2)
            {
                await WriteResponseAsync(stream, 400, "text/plain", Encoding.UTF8.GetBytes("Bad Request"), ct);
                return;
            }

            var rawTarget = parts[1];
            var qIdx = rawTarget.IndexOf('?');
            if (qIdx >= 0) rawTarget = rawTarget[..qIdx];
            var decodedPath = Uri.UnescapeDataString(rawTarget);
            if (string.IsNullOrEmpty(decodedPath) || decodedPath == "/")
            {
                decodedPath = "/index.html";
            }

            var relative = decodedPath.TrimStart('/').Replace('/', Path.DirectorySeparatorChar);
            var fullPath = Path.GetFullPath(Path.Combine(_rootDir, relative));

            if (!fullPath.StartsWith(_rootDir, StringComparison.OrdinalIgnoreCase) || !File.Exists(fullPath))
            {
                await WriteResponseAsync(stream, 404, "text/plain", Encoding.UTF8.GetBytes("Not Found"), ct);
                return;
            }

            var bytes = await File.ReadAllBytesAsync(fullPath, ct);
            var mime = GetMimeType(Path.GetExtension(fullPath));
            await WriteResponseAsync(stream, 200, mime, bytes, ct);
        }
    }

    private static async Task WriteResponseAsync(
        NetworkStream stream,
        int statusCode,
        string contentType,
        byte[] body,
        CancellationToken ct)
    {
        var statusText = statusCode switch
        {
            200 => "OK",
            400 => "Bad Request",
            404 => "Not Found",
            _ => "Error",
        };
        var headers =
            $"HTTP/1.1 {statusCode} {statusText}\r\n" +
            $"Content-Type: {contentType}\r\n" +
            $"Content-Length: {body.Length}\r\n" +
            $"Cache-Control: no-cache\r\n" +
            $"Connection: close\r\n\r\n";

        var headerBytes = Encoding.ASCII.GetBytes(headers);
        await stream.WriteAsync(headerBytes, ct);
        await stream.WriteAsync(body, ct);
        await stream.FlushAsync(ct);
    }

    private static string GetMimeType(string ext) => ext.ToLowerInvariant() switch
    {
        ".html" => "text/html; charset=utf-8",
        ".js" or ".mjs" => "application/javascript; charset=utf-8",
        ".css" => "text/css; charset=utf-8",
        ".json" => "application/json; charset=utf-8",
        ".svg" => "image/svg+xml",
        ".png" => "image/png",
        ".jpg" or ".jpeg" => "image/jpeg",
        ".ico" => "image/x-icon",
        ".woff2" => "font/woff2",
        ".woff" => "font/woff",
        _ => "application/octet-stream",
    };

    public void Dispose()
    {
        try { _cts.Cancel(); } catch { }
        try { _listener.Stop(); } catch { }
        _cts.Dispose();
    }
}
