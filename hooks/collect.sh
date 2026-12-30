#!/bin/sh
# Prints the person's language, then every live Claude Code session: its registry file, running helpers, and the last model calls of its transcript with the time each was asked for.
# Reads only. Nothing leaves this machine.
base="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"
printf '%s' "$( (defaults read io.github.axelabc00.demli lang 2>/dev/null | sed 's/.*/"&"/'; defaults read -g AppleLanguages 2>/dev/null; echo "\"${LC_ALL:-$LANG}\"") | sed -n 's/.*"\([A-Za-z]*\).*".*/\1/p' | head -n 1)"
for f in "$base"/sessions/*.json; do
  [ -f "$f" ] || continue
  pid=$(basename "$f" .json); case "$pid" in *[!0-9]*) continue;; esac
  kill -0 "$pid" 2>/dev/null || continue
  id=$(sed -n 's/.*"sessionId" *: *"\([0-9a-f-]*\)".*/\1/p' "$f" | head -n 1); [ -n "$id" ] || continue
  printf '\036'; tr '\n' ' ' < "$f"; printf '\037'
  t=$(ls -t "$base"/projects/*/"$id".jsonl 2>/dev/null | head -n 1)
  n=0; [ -n "$t" ] && [ -d "${t%.jsonl}/subagents" ] && n=$(find "${t%.jsonl}/subagents" -name 'agent-*.jsonl' -mmin -2 | wc -l | tr -d ' ')
  printf '%s\037' "$n"
  # Of a line the model answered only its time is kept: the cache's life runs from the request, not from the reply.
  [ -n "$t" ] && tail -c 600000 "$t" | grep -e '"type":"user"' -e '"type":"assistant".*"usage"' -e '"usage".*"type":"assistant"' | sed '/"type":"assistant"/!s/.*"timestamp":"\([0-9TZ:.+-]*\)".*/{"type":"user","timestamp":"\1"}/' | tail -n 8
done
exit 0
