using LanTransfer.Native.Utils;

namespace LanTransfer.Native.Services;

internal static class TerminalCliIntegration
{
    private const string InstallPrefix = "eval ': __trater_cli_install;";
    public const string ReadyMarker = "\x1b]6974;trater-ready\a";

    // The command runs in this interactive session only. OSC 6973 is handled by xterm.
    private const string Functions = """
        : __trater_cli_install;
        __trater_cli_start() {
            local cli="${1##*/}";
            case "$cli" in
                codex|claude|agy)
                    if command -v "$1" >/dev/null 2>&1; then
                        __trater_cli_active=1;
                        printf '\033]6973;%s\007' "$cli" >/dev/tty;
                    fi;;
            esac;
        };
        __trater_cli_clear() {
            if [ -n "${__trater_cli_active-}" ]; then
                unset __trater_cli_active;
                printf '\033]6973;shell\007' >/dev/tty;
            fi;
        };
        """;

    private const string Zsh = """
        if [ -n "${ZSH_VERSION-}" ]; then
            __trater_zsh_preexec() {
                local line="$3";
                __trater_cli_start "${line%%[[:space:]]*}";
            };
            autoload -Uz add-zsh-hook;
            add-zsh-hook preexec __trater_zsh_preexec;
            add-zsh-hook precmd __trater_cli_clear;
        fi;
        """;

    private const string Bash = """
        if [ -n "${BASH_VERSION-}" ] && [ -z "$(trap -p DEBUG)" ]; then
            __trater_bash_prompt() {
                local previous=$?;
                __trater_cli_clear;
                return "$previous";
            };
            PROMPT_COMMAND[0]="__trater_bash_prompt${PROMPT_COMMAND[0]:+; ${PROMPT_COMMAND[0]}}";
            trap 'if [ "$BASH_SUBSHELL" = 0 ]; then __trater_cli_start "${BASH_COMMAND%%[[:space:]]*}"; fi' DEBUG;
        fi;
        """;

    public static string? BuildBootstrap(string? shell)
    {
        var hook = shell switch
        {
            "zsh" => Zsh,
            "bash" => Bash,
            _ => null,
        };
        if (hook is null) return null;

        var script = $"{Functions}\n{hook}\nprintf '\\033]6974;trater-ready\\007'";
        var singleLine = string.Join(' ', script.Split('\n', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries));
        return " eval " + PathUtils.QuoteRemoteShellArg(singleLine, "posix") + "\r";
    }

    public static string StripBootstrapEcho(string startup)
    {
        var end = startup.Length - ReadyMarker.Length;
        // Readline can hide the initial space or redraw a long command; match its invariant prefix.
        var echo = startup.IndexOf(InstallPrefix, StringComparison.Ordinal);
        if (echo < 0) return startup[..end];

        var promptStart = startup.LastIndexOf('\n', echo);
        return promptStart < 0 ? string.Empty : startup[..(promptStart + 1)];
    }
}
