#!/bin/sh
# Check relative Markdown links and PlantUML [[links]]. Prints only "check-done" when all resolve.
cd "$(dirname "$0")/.." || exit 1
for f in README.md AGENTS.md doc/*.md doc/*/*.md doc/entries/*/*.md doc/entries/*/*/*.md; do
  [ -e "$f" ] || continue
  [ "$f" = doc/template.md ] && continue
  grep -o '](\([^)h#][^)]*\))' "$f" | sed 's/^](//;s/)$//;s/#.*$//' | while read -r l; do
    [ -e "$(dirname "$f")/$l" ] || echo "BROKEN $f -> $l"
  done
done
for f in doc/entries/diagram/*.puml; do
  [ -e "$f" ] || continue
  grep -o '\[\[[^]]*\]\]' "$f" | sed 's/^\[\[//;s/\]\]$//' | while read -r l; do
    [ -e "$(dirname "$f")/$l" ] || echo "BROKEN $f -> $l"
  done
done
echo check-done
