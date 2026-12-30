#!/bin/sh
# Prints the person's language, then every live Claude Code session: its registry file, running helpers, the last model calls of its transcript with the time each was asked for, and the name and start of the tool call still running.
# Reads only. Nothing leaves this machine.
base="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"
printf '%s' "$( (defaults read io.github.axelabc00.demli lang 2>/dev/null | sed 's/.*/"&"/'; defaults read -g AppleLanguages 2>/dev/null; echo "\"${LC_ALL:-$LANG}\"") | sed -n 's/.*"\([A-Za-z]*\).*".*/\1/p' | head -n 1)"
# "Less than n minutes" is rounded up to whole minutes by BSD find and not by GNU find: these mean two minutes and half an hour on both.
if find --version >/dev/null 2>&1; then two=2 half=30; else two=3 half=31; fi
for f in "$base"/sessions/*.json; do
  [ -f "$f" ] || continue
  pid=$(basename "$f" .json); case "$pid" in *[!0-9]*) continue;; esac
  kill -0 "$pid" 2>/dev/null || continue
  id=$(sed -n 's/.*"sessionId" *: *"\([0-9a-f-]*\)".*/\1/p' "$f" | head -n 1); [ -n "$id" ] || continue
  printf '\036'; tr '\n' ' ' < "$f"; printf '\037'
  t=$(ls -t "$base"/projects/*/"$id".jsonl 2>/dev/null | head -n 1)
  # A helper whose note says it finished is done. One with a note that does not say so counts while its file moved in the last half hour; one without a note, for two minutes. Only helpers that moved lately have their note opened.
  n=0; [ -n "$t" ] && [ -d "${t%.jsonl}/subagents" ] && n=$(find "${t%.jsonl}/subagents" -name 'agent-*.jsonl' -mmin -$half | while IFS= read -r a; do
    if [ -f "${a%.jsonl}.meta.json" ]; then grep -q '"finished" *: *true' "${a%.jsonl}.meta.json" || echo 1; else find "$a" -mmin -$two; fi
  done | wc -l | tr -d ' ')
  printf '%s\037' "$n"
  # Of a line the model answered only its time is kept: the cache's life runs from the request, not from the reply.
  [ -n "$t" ] && tail -c 600000 "$t" | grep -e '"type":"user"' -e '"type":"assistant".*"usage"' -e '"usage".*"type":"assistant"' | sed '/"type":"assistant"/!s/.*"timestamp":"\([0-9TZ:.+-]*\)".*/{"type":"user","timestamp":"\1"}/' | tail -n 8
  # A call is running once it started (or, in transcripts without start lines, once the reply asked for it) and no result names it yet; a line of the person's own closes whatever an interrupted turn left open. Nothing of what a tool was given is printed.
  [ -n "$t" ] && tail -c 600000 "$t" | LC_ALL=C grep -e '"type":"call-started"' -e '"type":"user"' -e '"type":"tool_use"' | LC_ALL=C awk '
    function val(s, k,   i) { i = index(s, "\"" k "\":\""); if (!i) return ""; s = substr(s, i + length(k) + 4, 200); return substr(s, 1, index(s, "\"") - 1) }
    function open(id, n, t) { if (id != "" && !(id in closed)) { name[id] = n; at[id] = t } }
    index($0, "\"type\":\"user\"") { s = $0; any = 0; while (i = index(s, "\"tool_use_id\":\"")) { s = substr(s, i + 15); id = substr(s, 1, index(s, "\"") - 1); delete name[id]; delete at[id]; closed[id] = 1; any = 1 }; if (!any) { split("", name); split("", at) }; next }
    index($0, "\"type\":\"call-started\"") { open(val($0, "toolUseId"), val($0, "name"), val($0, "timestamp")); next }
    index($0, "\"type\":\"assistant\"") && !index($0, "\"isSidechain\":true") { s = $0; t = ""; while (i = index(s, "\"timestamp\":\"")) { s = substr(s, i + 13); t = substr(s, 1, index(s, "\"") - 1) }
      s = $0; while (i = index(s, "\"type\":\"tool_use\"")) { s = substr(s, i + 17); id = val(substr(s, 1, 400), "id"); if (!(id in at)) open(id, val(substr(s, 1, 400), "name"), t) } }
    END { t = ""; for (id in at) if (at[id] != "" && (t == "" || at[id] < t || (at[id] == t && name[id] < n))) { t = at[id]; n = name[id] }
      if (t != "") { gsub(/[^A-Za-z0-9_-]/, "", n); gsub(/[^0-9TZ:.+-]/, "", t); printf "{\"type\":\"call-started\",\"name\":\"%s\",\"timestamp\":\"%s\"}\n", substr(n, 1, 80), t } }'
done
exit 0
