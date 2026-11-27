using System.Drawing;
using LanTransfer.Native.Services;
using Photino.NET;

namespace LanTransfer.Native;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        var wwwroot = Path.Combine(AppContext.BaseDirectory, "wwwroot");
        if (!Directory.Exists(wwwroot))
        {
            wwwroot = Path.GetFullPath(Path.Combine(Directory.GetCurrentDirectory(), "wwwroot"));
        }

        using var assetServer = new StaticAssetServer(wwwroot);
        var localFs = new LocalFsService();
        var store = new AppStore();
        using var ssh = new SshSessionService(localFs);
        var transfers = new TransferManager(ssh);
        transfers.SetMaxConcurrent(store.GetSettings().MaxConcurrentTransfers);
        using var terminals = new TerminalService(ssh);

        if (args.Contains("--smoke-test", StringComparer.OrdinalIgnoreCase))
        {
            RunSmokeTest(assetServer, localFs, store);
            return;
        }

        PhotinoWindow? window = null;
        RpcBridge? bridge = null;

        var iconFile = Path.Combine(AppContext.BaseDirectory, "Assets", "app.ico");

        window = new PhotinoWindow()
            .SetTitle("Trater")
            .SetUseOsDefaultSize(false)
            .SetSize(new Size(1420, 880))
            .SetMinSize(1020, 640)
            .Center()
            .SetResizable(true)
            .SetContextMenuEnabled(false)
            .SetDevToolsEnabled(args.Contains("--devtools", StringComparer.OrdinalIgnoreCase))
            .RegisterWebMessageReceivedHandler((_, message) =>
            {
                bridge?.HandleWebMessage(message);
            });

        if (File.Exists(iconFile))
        {
            window.SetIconFile(iconFile);
        }

        bridge = new RpcBridge(
            localFs,
            ssh,
            transfers,
            terminals,
            store,
            sendToWebView: json => window.SendWebMessage(json),
            pickKeyFile: () =>
            {
                var sshDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".ssh");
                var files = window.ShowOpenFile("选择 SSH 私钥文件", Directory.Exists(sshDir) ? sshDir : null, multiSelect: false);
                return files is { Length: > 0 } ? files[0] : null;
            },
            pickLocalDir: () =>
            {
                var dirs = window.ShowOpenFolder("选择本地目录", multiSelect: false);
                return dirs is { Length: > 0 } ? dirs[0] : null;
            },
            setWindowTitle: title =>
            {
                try { window.SetTitle(title); } catch { }
            });

        window.Load(assetServer.BaseUrl);
        window.WaitForClose();

        transfers.CancelAllActive();
        terminals.CloseAll();
        ssh.Disconnect();
    }

    private static void RunSmokeTest(StaticAssetServer server, LocalFsService localFs, AppStore store)
    {
        using var http = new HttpClient();
        var html = http.GetStringAsync(server.BaseUrl).GetAwaiter().GetResult();
        var info = localFs.GetLocalInfo();
        var listing = localFs.ListDir(info.Home, false);
        var settings = store.GetSettings();

        var ok = html.Contains("<div id=\"root\">", StringComparison.Ordinal) &&
                 !string.IsNullOrEmpty(info.Home) &&
                 listing.Entries.Count >= 0 &&
                 !string.IsNullOrEmpty(settings.Theme);

        Console.WriteLine(
            $"NATIVE_SMOKE_OK={ok} url={server.BaseUrl} os={info.Os} entries={listing.Entries.Count} theme={settings.Theme}");
        Environment.Exit(ok ? 0 : 1);
    }
}
