# Source from the repository root. Changes apply only to the current shell.
if [ ! -f .migration/agent-reach.py ]; then
  printf '%s\n' 'Run: cd /workspace/dorigumi; source .migration/tool-env.sh' >&2
  return 1
fi
export PATH="$PWD/.cloud-handoff/shims:$PWD/.cloud-handoff/bin:$PWD/.cache/uv-tools/agent-reach/bin:$PATH"
