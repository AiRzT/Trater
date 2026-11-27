import { useEffect, useRef, useState, type RefObject } from 'react';
import type { CliKind, CliQuotaResult, CliQuotaWindow, CliTokenUsage } from '../../shared/types';

export const CLI_QUOTA_OSC = 6975;
const REFRESH_MS = 90_000;
const CLI_NAMES: Record<CliKind, string> = {
  codex: 'Codex',
  claude: 'Claude Code',
  agy: 'Antigravity',
};

const percentFormat = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
const tokenFormat = new Intl.NumberFormat('zh-CN');
const resetFormat = new Intl.DateTimeFormat('zh-CN', {
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export interface CliQuotaSnapshot {
  cli: CliKind;
  quota?: { windows: CliQuotaWindow[]; receivedAt: number };
  tokens?: CliTokenUsage;
}

export interface CodexTitleTokens {
  input?: string;
  output?: string;
}

const compactTitleCount = '(\\d+(?:\\.\\d+)?[KMBT]|\\d+)';
const codexTokenTitle = new RegExp(`^codex(?:\\s*\\|\\s*${compactTitleCount} in)?(?:\\s*\\|\\s*${compactTitleCount} out)?$`);

export function readCodexTitleTokens(title: string): CodexTitleTokens | undefined {
  const match = codexTokenTitle.exec(title.trim());
  return match ? { input: match[1], output: match[2] } : undefined;
}

function isQuotaWindow(value: unknown): value is CliQuotaWindow {
  if (typeof value !== 'object' || value === null) return false;
  const { label, remainingPercent, resetsAt } = value as Partial<CliQuotaWindow>;
  return typeof label === 'string' && label.trim().length > 0 &&
    typeof remainingPercent === 'number' && remainingPercent >= 0 && remainingPercent <= 100 &&
    (resetsAt === null || (typeof resetsAt === 'number' && resetsAt >= 0 && resetsAt <= 8_640_000_000_000));
}

function isTokenCount(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0);
}

function isTokenUsage(value: unknown): value is CliTokenUsage {
  if (typeof value !== 'object' || value === null) return false;
  const { kind, inputTokens, outputTokens, contextPercent } = value as Partial<CliTokenUsage>;
  return (kind === 'session' || kind === 'context') &&
    isTokenCount(inputTokens) && isTokenCount(outputTokens) &&
    (contextPercent === null || (typeof contextPercent === 'number' && contextPercent >= 0 && contextPercent <= 100));
}

export function readCliQuotaSnapshot(data: string): CliQuotaSnapshot | undefined {
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return undefined;
  }
  if (typeof value !== 'object' || value === null || !('cli' in value)) return undefined;
  const { cli } = value;
  if (cli !== 'codex' && cli !== 'claude' && cli !== 'agy') return undefined;

  const snapshot: CliQuotaSnapshot = { cli };
  if ('windows' in value && Array.isArray(value.windows) && value.windows.every(isQuotaWindow)) {
    snapshot.quota = { windows: value.windows, receivedAt: Date.now() };
  }
  if ('tokens' in value && isTokenUsage(value.tokens)) snapshot.tokens = value.tokens;
  return snapshot.quota || snapshot.tokens ? snapshot : undefined;
}

interface CliQuotaRowProps {
  id: string;
  cli: CliKind;
  snapshot?: CliQuotaSnapshot;
  codexTitleTokens?: CodexTitleTokens;
  now: number;
  pendingRequest: RefObject<Promise<CliQuotaResult> | null>;
}

export function CliQuotaRow({ id, cli, snapshot, codexTitleTokens, now, pendingRequest }: CliQuotaRowProps) {
  const [result, setResult] = useState<CliQuotaResult | null>(null);
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;

  useEffect(() => {
    if (cli === 'claude') return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;

    async function refresh(provider: 'codex' | 'agy') {
      const previous = pendingRequest.current;
      if (previous) await previous.catch(() => undefined);
      if (disposed) return;

      const pushed = snapshotRef.current?.quota;
      if (provider === 'agy' && pushed?.windows.length) {
        const untilStale = pushed.receivedAt + REFRESH_MS - Date.now();
        if (untilStale > 0) {
          timer = setTimeout(() => refresh(provider), untilStale);
          return;
        }
      }

      try {
        const request = window.electronApi.getCliQuota(id, provider);
        pendingRequest.current = request;
        try {
          const reply = await request;
          if (!disposed) setResult(reply);
        } finally {
          if (pendingRequest.current === request) pendingRequest.current = null;
        }
      } catch {
        if (!disposed) setResult({ windows: [], report: null });
      }
      if (!disposed) timer = setTimeout(() => refresh(provider), REFRESH_MS);
    }

    void refresh(cli);
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [id, cli, pendingRequest]);

  const quota = snapshot?.quota;
  const useSnapshot = quota?.windows.length && (cli === 'claude' || now < quota.receivedAt + REFRESH_MS);
  const windows = useSnapshot ? quota.windows : result?.windows;
  const report = cli === 'agy' ? result?.report : null;
  const nativeCommand = cli === 'codex' ? '/status' : '/usage';
  const contextCommand = cli === 'codex' ? '/status' : '/context';
  const tokens = snapshot?.tokens;
  const exactSession = tokens?.kind === 'session' && (tokens.inputTokens !== null || tokens.outputTokens !== null);
  const input = exactSession
    ? (tokens.inputTokens === null ? undefined : tokenFormat.format(tokens.inputTokens))
    : codexTitleTokens?.input;
  const output = exactSession
    ? (tokens.outputTokens === null ? undefined : tokenFormat.format(tokens.outputTokens))
    : codexTitleTokens?.output;
  const latest = cli !== 'codex' && tokens?.kind === 'context' ? tokens : undefined;
  const contextPercent = tokens?.contextPercent ?? null;
  const hasSession = input !== undefined || output !== undefined;
  const hasContext = contextPercent !== null || latest?.inputTokens != null || latest?.outputTokens != null;

  return (
    <section className="terminal-cli-quota" aria-label={`${CLI_NAMES[cli]} 用量`}>
      <strong>{CLI_NAMES[cli]} 额度</strong>
      {windows?.length ? (
        <div className="cli-quota-windows">
          {windows.map(({ label, remainingPercent, resetsAt }, index) => (
            <span key={`${label}-${index}`} className="cli-quota-window">
              <span>{label}</span>
              <span>剩余 <strong className="mono">{percentFormat.format(remainingPercent)}%</strong></span>
              {resetsAt === null ? (
                <span className="cli-quota-note">重置时间未知</span>
              ) : (
                <time className="cli-quota-note" dateTime={new Date(resetsAt * 1000).toISOString()}>
                  {resetFormat.format(resetsAt * 1000)} 重置
                </time>
              )}
            </span>
          ))}
        </div>
      ) : report ? (
        <details className="cli-quota-report">
          <summary>原始额度</summary>
          <pre className="mono">{report}</pre>
        </details>
      ) : (
        <span className="cli-quota-note" title={`在 CLI 输入 ${nativeCommand} 查看额度`}>
          {cli !== 'claude' && result === null ? '读取中…' : '暂无数据'}
        </span>
      )}
      {hasSession && (
        <div className="cli-token-group">
          <strong>会话 Token</strong>
          {input !== undefined && <span>输入 <strong className="mono">{input}</strong></span>}
          {output !== undefined && <span>输出 <strong className="mono">{output}</strong></span>}
        </div>
      )}
      {hasContext && (
        <div className="cli-token-group">
          <strong>上下文</strong>
          {contextPercent !== null && (
            <span>已用 <strong className="mono">{percentFormat.format(contextPercent)}%</strong></span>
          )}
          {latest?.inputTokens != null && (
            <span>最近请求输入 <strong className="mono">{tokenFormat.format(latest.inputTokens)}</strong></span>
          )}
          {latest?.outputTokens != null && (
            <span>最近回复输出 <strong className="mono">{tokenFormat.format(latest.outputTokens)}</strong></span>
          )}
        </div>
      )}
      {!hasSession && !hasContext && (
        <div className="cli-token-group" title={`在 CLI 输入 ${contextCommand} 查看上下文`}>
          <strong>会话 Token</strong>
          <span className="cli-quota-note">暂无数据</span>
        </div>
      )}
    </section>
  );
}
