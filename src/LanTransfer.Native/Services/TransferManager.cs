using System.Collections.Concurrent;
using System.Diagnostics;
using LanTransfer.Native.Models;
using LanTransfer.Native.Utils;

namespace LanTransfer.Native.Services;

public sealed class TransferManager
{
    private readonly SshSessionService _ssh;
    private readonly object _lock = new();
    private readonly List<TransferTask> _tasks = [];
    private readonly ConcurrentDictionary<string, CancellationTokenSource> _controllers = new();
    private int _maxConcurrent = 2;
    private int _activeCount;

    public event Action<List<TransferTask>>? TasksUpdated;

    public TransferManager(SshSessionService ssh)
    {
        _ssh = ssh;
    }

    public void SetMaxConcurrent(int max)
    {
        lock (_lock)
        {
            _maxConcurrent = Math.Clamp(max, 1, 8);
        }
        Pump();
    }

    public List<TransferTask> GetTasks()
    {
        lock (_lock)
        {
            return _tasks.Select(t => t.Clone()).ToList();
        }
    }

    public List<TransferTask> Enqueue(TransferEnqueueRequest req)
    {
        var localOs = LocalFsService.GetLocalOsFlavor();
        var remoteOs = _ssh.GetRemoteOs();
        var added = new List<TransferTask>();

        lock (_lock)
        {
            foreach (var item in req.Items)
            {
                var isDir = item.IsDirectory;
                var size = item.Size;
                if (req.Direction == "upload")
                {
                    if (Directory.Exists(item.SourcePath))
                    {
                        isDir = true;
                        size = 0;
                    }
                    else if (File.Exists(item.SourcePath))
                    {
                        isDir = false;
                        size = new FileInfo(item.SourcePath).Length;
                    }
                }

                var targetPath = req.Direction == "upload"
                    ? PathUtils.JoinPath(req.TargetDir, item.Name, remoteOs, true)
                    : PathUtils.JoinPath(req.TargetDir, item.Name, localOs, false);

                var task = new TransferTask
                {
                    Id = Guid.NewGuid().ToString(),
                    Name = item.Name,
                    SourcePath = item.SourcePath,
                    TargetDir = req.TargetDir,
                    TargetPath = targetPath,
                    IsDirectory = isDir,
                    Direction = req.Direction,
                    Protocol = req.Protocol,
                    ConflictPolicy = req.ConflictPolicy,
                    Status = "queued",
                    TotalBytes = isDir ? 0 : size,
                    CreatedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
                };
                _tasks.Insert(0, task);
                added.Add(task.Clone());
            }
        }

        EmitUpdate();
        Pump();
        return added;
    }

    public void Cancel(string taskId)
    {
        bool emitNow = false;
        lock (_lock)
        {
            var task = _tasks.FirstOrDefault(t => t.Id == taskId);
            if (task == null) return;
            if (task.Status == "queued")
            {
                task.Status = "cancelled";
                task.FinishedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                task.SpeedBytesPerSec = 0;
                task.EtaSeconds = null;
                emitNow = true;
            }
            else if (task.Status == "transferring" && _controllers.TryGetValue(taskId, out var cts))
            {
                cts.Cancel();
            }
        }
        if (emitNow) EmitUpdate();
    }

    public void Retry(string taskId)
    {
        bool changed = false;
        lock (_lock)
        {
            var task = _tasks.FirstOrDefault(t => t.Id == taskId);
            if (task != null && task.Status is "failed" or "cancelled")
            {
                task.Status = "queued";
                task.TransferredBytes = 0;
                task.SpeedBytesPerSec = 0;
                task.EtaSeconds = null;
                task.Error = null;
                task.StartedAt = null;
                task.FinishedAt = null;
                changed = true;
            }
        }
        if (changed)
        {
            EmitUpdate();
            Pump();
        }
    }

    public void ClearFinished()
    {
        lock (_lock)
        {
            _tasks.RemoveAll(t => t.Status is not ("queued" or "transferring"));
        }
        EmitUpdate();
    }

    public void CancelAllActive()
    {
        List<string> ids;
        lock (_lock)
        {
            ids = _tasks.Where(t => t.Status is "queued" or "transferring").Select(t => t.Id).ToList();
        }
        foreach (var id in ids) Cancel(id);
    }

    private void EmitUpdate()
    {
        TasksUpdated?.Invoke(GetTasks());
    }

    private void Pump()
    {
        while (true)
        {
            TransferTask? next = null;
            lock (_lock)
            {
                if (_activeCount >= _maxConcurrent) break;
                for (var i = _tasks.Count - 1; i >= 0; i--)
                {
                    if (_tasks[i].Status == "queued")
                    {
                        next = _tasks[i];
                        next.Status = "transferring";
                        next.StartedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                        next.TransferredBytes = 0;
                        next.SpeedBytesPerSec = 0;
                        next.EtaSeconds = null;
                        next.Error = null;
                        _activeCount++;
                        break;
                    }
                }
            }

            if (next == null) break;
            EmitUpdate();
            _ = Task.Run(() => RunTask(next));
        }
    }

    private void RunTask(TransferTask task)
    {
        using var cts = new CancellationTokenSource();
        _controllers[task.Id] = cts;

        var sw = Stopwatch.StartNew();
        long lastSampleMs = 0;
        long lastSampleBytes = 0;
        long lastEmitMs = 0;

        void OnTotalBytes(long total)
        {
            lock (_lock) { task.TotalBytes = total; }
        }

        void OnTargetResolved(string path)
        {
            lock (_lock) { task.TargetPath = path; }
        }

        void OnProgress(long delta, string? currentFile)
        {
            bool shouldEmit = false;
            lock (_lock)
            {
                task.TransferredBytes += delta;
                if (!string.IsNullOrEmpty(currentFile)) task.CurrentFile = currentFile;
                var nowMs = sw.ElapsedMilliseconds;
                var dtSec = (nowMs - lastSampleMs) / 1000.0;
                if (dtSec >= 0.4)
                {
                    var dBytes = task.TransferredBytes - lastSampleBytes;
                    var instant = Math.Max(0, dBytes / dtSec);
                    task.SpeedBytesPerSec = task.SpeedBytesPerSec > 0
                        ? task.SpeedBytesPerSec * 0.4 + instant * 0.6
                        : instant;
                    lastSampleMs = nowMs;
                    lastSampleBytes = task.TransferredBytes;

                    if (task.TotalBytes > 0 && task.SpeedBytesPerSec > 0)
                    {
                        var remaining = Math.Max(0, task.TotalBytes - task.TransferredBytes);
                        task.EtaSeconds = (long)Math.Ceiling(remaining / task.SpeedBytesPerSec);
                    }
                    else
                    {
                        task.EtaSeconds = null;
                    }
                }
                if (nowMs - lastEmitMs >= 150)
                {
                    lastEmitMs = nowMs;
                    shouldEmit = true;
                }
            }
            if (shouldEmit) EmitUpdate();
        }

        try
        {
            var sftp = _ssh.GetOrCreateTransferSftp();
            var remoteOs = _ssh.GetRemoteOs();
            string result;

            if (task.Direction == "upload")
            {
                result = task.Protocol == "scp"
                    ? ScpService.Upload(_ssh, sftp, remoteOs, task.SourcePath, task.TargetDir, task.Name, task.IsDirectory, task.ConflictPolicy, OnTotalBytes, OnTargetResolved, OnProgress, cts.Token)
                    : SftpService.Upload(sftp, remoteOs, task.SourcePath, task.TargetDir, task.Name, task.IsDirectory, task.ConflictPolicy, OnTotalBytes, OnTargetResolved, OnProgress, cts.Token);
            }
            else
            {
                result = task.Protocol == "scp"
                    ? ScpService.Download(_ssh, sftp, remoteOs, task.SourcePath, task.TargetDir, task.Name, task.IsDirectory, task.ConflictPolicy, OnTotalBytes, OnTargetResolved, OnProgress, cts.Token)
                    : SftpService.Download(sftp, remoteOs, task.SourcePath, task.TargetDir, task.Name, task.IsDirectory, task.ConflictPolicy, OnTotalBytes, OnTargetResolved, OnProgress, cts.Token);
            }

            lock (_lock)
            {
                task.Status = result == "skipped" ? "skipped" : "completed";
                if (task.TotalBytes == 0 && task.TransferredBytes > 0) task.TotalBytes = task.TransferredBytes;
                task.SpeedBytesPerSec = 0;
                task.EtaSeconds = 0;
                task.FinishedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            }
        }
        catch (OperationCanceledException)
        {
            lock (_lock)
            {
                task.Status = "cancelled";
                task.Error = null;
                task.SpeedBytesPerSec = 0;
                task.EtaSeconds = null;
                task.FinishedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            }
        }
        catch (Exception ex)
        {
            lock (_lock)
            {
                task.Status = cts.IsCancellationRequested ? "cancelled" : "failed";
                task.Error = cts.IsCancellationRequested ? null : ex.Message;
                task.SpeedBytesPerSec = 0;
                task.EtaSeconds = null;
                task.FinishedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            }
        }
        finally
        {
            _controllers.TryRemove(task.Id, out _);
            lock (_lock) { _activeCount--; }
            EmitUpdate();
            Pump();
        }
    }
}
