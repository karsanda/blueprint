#!/bin/sh
# Check that every test case of a built slice has an e2e test of the same name:
# "Given a, when b, then c." in the use case is the test "given a, when b, then c".
# A built slice has work items, all checked, in a use case that is not retired.
# Slices still being built are skipped: their test cases come before their tests.
# Prints one MISSING line per test case without its test, and nothing else.
cd "$(dirname "$0")/.." || exit 1
for f in doc/entries/usecase/blueprint/*.md; do
  grep -q '^status: retired' "$f" && continue
  awk '
    function flush() { if (done > 0 && open == 0) printf "%s", cases; cases = ""; done = 0; open = 0 }
    /^### Slice / { flush(); next }
    /^## / { flush(); next }
    /^- \[x\] / { done++ }
    /^- \[ \] / { open++ }
    /^- Given / { t = substr($0, 3); sub(/\.$/, "", t); cases = cases "g" substr(t, 2) "\n" }
    END { flush() }
  ' "$f" | while IFS= read -r t; do
    grep -qF -e "test('$t'," -e "test(\"$t\"," tests/e2e/*.spec.ts || echo "MISSING $f -> $t"
  done
done
