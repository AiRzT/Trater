#!/usr/bin/env python3
"""Forward CLI quota and token data to a Trater SSH terminal."""

import argparse
from datetime import datetime
from itertools import islice
import json
import os
import re
import subprocess
import sys


MAX_UNIX_SECONDS = 253402300799  # 9999-12-31T23:59:59Z
ISO_RESET = re.compile(
    r"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2})",
    re.ASCII,
)


def as_object(value):
    return value if isinstance(value, dict) else {}


def window(label, remaining, reset):
    return {"label": label, "remainingPercent": round(remaining, 4), "resetsAt": reset}


def claude_windows(data):
    limits = as_object(data.get("rate_limits"))
    for key, label in (("five_hour", "5h"), ("seven_day", "7d"), ("spend_limit", "Spend limit")):
        limit = as_object(limits.get(key))
        used = limit.get("used_percentage")
        if type(used) in (int, float) and 0 <= used <= 100:
            reset = limit.get("resets_at")
            if type(reset) in (int, float) and 0 < reset <= MAX_UNIX_SECONDS:
                reset = int(reset)
            else:
                reset = None
            yield window(label, 100 - used, reset)


def iso_reset(value):
    if not isinstance(value, str):
        return None
    match = ISO_RESET.fullmatch(value)
    if not match:
        return None
    date, zone = match.groups()
    try:
        instant = datetime.fromisoformat(date + ("+00:00" if zone == "Z" else zone))
        seconds = int(instant.timestamp())
        if 0 < seconds <= MAX_UNIX_SECONDS:
            return seconds
    except (ValueError, OverflowError, OSError):
        pass
    return None


def agy_windows(data):
    for label, status in as_object(data.get("quota")).items():
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,31}", label):
            continue
        status = as_object(status)
        if status.get("disabled") is True:
            continue
        remaining = status.get("remaining_fraction")
        if type(remaining) in (int, float) and 0 <= remaining <= 1:
            yield window(label, 100 * remaining, iso_reset(status.get("reset_time")))


def token_count(value):
    return value if type(value) is int and 0 <= value < 2**53 else None


def context_tokens(data):
    context = as_object(data.get("context_window"))
    current = as_object(context.get("current_usage"))
    input_tokens = token_count(current.get("input_tokens"))
    output_tokens = token_count(current.get("output_tokens"))
    percent = context.get("used_percentage")
    if type(percent) not in (float, int) or not 0 <= percent <= 100:
        percent = None
    if input_tokens is None and output_tokens is None and percent is None:
        return None
    return {
        "inputTokens": input_tokens,
        "outputTokens": output_tokens,
        "contextPercent": percent,
        "kind": "context",
    }


def publish(report):
    tty = os.environ.get("TRATER_USAGE_TTY")
    if not tty:
        return

    payload = json.dumps(report, separators=(",", ":"))
    frame = f"\x1b]6975;{payload}\a".encode("ascii")
    try:
        fd = os.open(tty, os.O_WRONLY | os.O_NOCTTY | os.O_NONBLOCK)
        try:
            if os.isatty(fd):
                os.write(fd, frame)
        finally:
            os.close(fd)
    except OSError:
        pass


def main():
    parser = argparse.ArgumentParser(usage="%(prog)s {claude,agy} [-- STATUSLINE_COMMAND [ARG ...]]")
    parser.add_argument("cli", choices=("claude", "agy"))
    argv = sys.argv[1:]
    split = argv.index("--") if "--" in argv else len(argv)
    args = parser.parse_args(argv[:split])
    command = argv[split + 1:]
    if split < len(argv) and not command:
        parser.error("supply the existing status-line command after --")

    raw = sys.stdin.buffer.read()
    try:
        data = as_object(json.loads(raw))
    except ValueError:
        data = {}

    read_windows = claude_windows if args.cli == "claude" else agy_windows
    windows = list(islice(read_windows(data), 8))
    report = {"cli": args.cli, "windows": windows}
    tokens = context_tokens(data)
    if tokens is not None:
        report["tokens"] = tokens
    publish(report)

    if command:
        try:
            return subprocess.run(command, input=raw, check=False).returncode
        except OSError as error:
            print(error, file=sys.stderr)
            return 1

    if windows:
        print(" | ".join(f"{item['label']} {item['remainingPercent']:.1f}% left" for item in windows))
    return 0


if __name__ == "__main__":
    sys.exit(main())
