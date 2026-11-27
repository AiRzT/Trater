using System.Text.Json;
using LanTransfer.Native.Models;
using LanTransfer.Native.Services;
using LanTransfer.Native.Utils;
using Xunit;

namespace LanTransfer.Tests;

public sealed class NativeCoreTests : IDisposable
{
    private readonly string _tmpDir;

    public NativeCoreTests()
    {
        _tmpDir = Path.Combine(Path.GetTempPath(), $"lan-transfer-native-test-{Guid.NewGuid():N}");
        Directory.CreateDirectory(_tmpDir);
    }

    public void Dispose()
    {
        try { Directory.Delete(_tmpDir, recursive: true); } catch { }
    }

    [Fact]
    public void PathUtils_HandlesWindowsAndMacPaths()
    {
        Assert.Equal("posix", PathUtils.DetectRemoteOs("/Users/alice", "Darwin"));
        Assert.Equal("win32", PathUtils.DetectRemoteOs("/C:/Users/alice", ""));
        Assert.Equal("/Users/alice/Desktop", PathUtils.NormalizePath("/Users/alice/Desktop/", "posix", true));
        Assert.Equal("/C:/Users/bob/Desktop", PathUtils.NormalizePath(@"C:\Users\bob\Desktop", "win32", true));
        Assert.Equal("C:/Users/bob/Desktop", PathUtils.ToScpRemotePath("/C:/Users/bob/Desktop", "win32"));
        Assert.Equal("report (2).pdf", PathUtils.MakeRenamedCandidate("report.pdf", 2));
        Assert.Equal("'/Users/alice/it'\\''s.txt'", PathUtils.QuoteRemoteShellArg("/Users/alice/it's.txt", "posix"));
    }

    [Fact]
    public void LocalFsService_ListsCreatesRenamesDeletesAndResolvesConflicts()
    {
        var fs = new LocalFsService();
        var subDir = Path.Combine(_tmpDir, "Alpha");
        fs.CreateDir(subDir);
        var fileA = Path.Combine(subDir, "note.txt");
        File.WriteAllText(fileA, "hello native");

        var listing = fs.ListDir(_tmpDir, false);
        Assert.Contains(listing.Entries, e => e.Name == "Alpha" && e.IsDirectory);

        var (skipPath, skipFlag) = LocalFsService.ResolveLocalTargetPath(subDir, "note.txt", "skip");
        Assert.True(skipFlag);
        Assert.Equal(fileA, skipPath);

        var (renamePath, renameSkip) = LocalFsService.ResolveLocalTargetPath(subDir, "note.txt", "rename");
        Assert.False(renameSkip);
        Assert.EndsWith("note (1).txt", renamePath);

        var renamedDir = Path.Combine(_tmpDir, "Beta");
        fs.RenamePath(subDir, renamedDir);
        Assert.True(Directory.Exists(renamedDir));

        fs.DeletePaths([renamedDir]);
        Assert.False(Directory.Exists(renamedDir));
    }

    [Fact]
    public void AppStore_PersistsEncryptedHostsBookmarksAndSettings()
    {
        var store = new AppStore(_tmpDir);
        var hosts = store.SaveHost(new ConnectionConfig
        {
            Name = "Mac Studio",
            Host = "192.168.50.96",
            Port = 22,
            Username = "lx",
            AuthType = "password",
            Password = "super-secret-password",
            PreferredProtocol = "scp",
        });

        Assert.Single(hosts);
        Assert.True(hosts[0].HasSavedPassword);
        var creds = store.GetHostSecretCredentials(hosts[0].Id);
        Assert.Equal("super-secret-password", creds.Password);

        var bms = store.AddBookmark(new BookmarkItem
        {
            Side = "remote",
            Label = "Desktop",
            Path = "/Users/lx/Desktop",
            HostKey = "lx@192.168.50.96:22",
        });
        Assert.Single(bms);

        var updated = store.UpdateSettings(new AppSettingsPatch { Theme = "light", DefaultProtocol = "scp" });
        Assert.Equal("light", updated.Theme);
        Assert.Equal("scp", updated.DefaultProtocol);
    }

    [Fact]
    public async Task StaticAssetServer_ServesFilesAndBlocksTraversal()
    {
        var www = Path.Combine(_tmpDir, "www");
        Directory.CreateDirectory(www);
        await File.WriteAllTextAsync(Path.Combine(www, "index.html"), "<html>ok</html>");
        await File.WriteAllTextAsync(Path.Combine(_tmpDir, "secret.txt"), "nope");

        using var server = new StaticAssetServer(www);
        using var http = new HttpClient();

        var okResp = await http.GetAsync(server.BaseUrl);
        Assert.Equal(System.Net.HttpStatusCode.OK, okResp.StatusCode);
        Assert.Contains("<html>ok</html>", await okResp.Content.ReadAsStringAsync());

        var badResp = await http.GetAsync($"{server.BaseUrl}../secret.txt");
        Assert.Equal(System.Net.HttpStatusCode.NotFound, badResp.StatusCode);
    }

    [Fact]
    public async Task RpcBridge_DispatchesLocalAndSettingsCalls()
    {
        var localFs = new LocalFsService();
        var store = new AppStore(_tmpDir);
        using var ssh = new SshSessionService(localFs);
        var transfers = new TransferManager(ssh);
        using var terminals = new TerminalService(ssh);

        var bridge = new RpcBridge(
            localFs,
            ssh,
            transfers,
            terminals,
            store,
            _ => { },
            () => null,
            () => null,
            _ => { });

        var replyJson = await bridge.ProcessMessageForTestAsync(
            JsonSerializer.Serialize(new { id = 1, method = "local:info", args = Array.Empty<object>() }));
        Assert.NotNull(replyJson);
        using var doc = JsonDocument.Parse(replyJson!);
        Assert.Equal(1, doc.RootElement.GetProperty("id").GetInt32());
        Assert.True(doc.RootElement.GetProperty("result").TryGetProperty("home", out _));
    }

    [Fact]
    public void SshSessionService_PrioritizesLowLatencyCiphersAndNoCompression()
    {
        using var ssh = new SshSessionService(new LocalFsService());
        var info = ssh.BuildConnectionInfo(new ConnectionConfig
        {
            Host = "192.168.50.96",
            Port = 22,
            Username = "lx",
            AuthType = "password",
            Password = "demo",
        });

        Assert.Equal("aes128-gcm@openssh.com", info.Encryptions.Keys.First());
        Assert.Single(info.CompressionAlgorithms);
        Assert.True(info.CompressionAlgorithms.ContainsKey("none"));
    }
}
