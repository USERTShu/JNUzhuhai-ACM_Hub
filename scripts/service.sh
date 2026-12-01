#!/usr/bin/env bash
set -euo pipefail
umask 077

runtime=.runtime
pid_file="$runtime/server.pid"
port=${ACM_PORT:-3000}
if [[ $1 == stop && ! -d $runtime ]]; then
  exit 0
fi
mkdir -p "$runtime"
exec 9>>"$runtime/service.lock"
flock 9

process_start() {
  awk '$3 != "Z" { print $22 }' "/proc/$1/stat" 2>/dev/null
}

running() {
  local current
  [[ -f $pid_file ]] || return 1
  read -r service_pid recorded_start < "$pid_file" || return 1
  [[ $service_pid =~ ^[1-9][0-9]*$ && $recorded_start =~ ^[0-9]+$ ]] || return 1
  current=$(process_start "$service_pid") || return 1
  [[ $current == "$recorded_start" ]]
}

case "$1" in
  start)
    if running; then
      exit 0
    fi
    command -v node >/dev/null && command -v curl >/dev/null || {
      echo '需要 Node.js 22.13+ 和 curl。' >&2
      exit 1
    }
    ready_file=$(mktemp "$runtime/ready.XXXXXX")
    trap 'rm -f -- "$ready_file"' EXIT
    run_token=${ready_file##*/}
    nohup env ACM_READY_TOKEN="$run_token" node server.mjs >"$runtime/server.log" 2>&1 </dev/null 9>&- &
    service_pid=$!
    recorded_start=$(process_start "$service_pid") || recorded_start=''
    if [[ -n $recorded_start ]]; then
      printf '%s %s\n' "$service_pid" "$recorded_start" > "$pid_file"
      for ((attempt=0; attempt<100; attempt++)); do
        if ! running; then break; fi
        response=$(curl --noproxy '*' -fsS --max-time 0.5 "http://127.0.0.1:$port/health" 2>/dev/null) || response=''
        if [[ $response == "$run_token" ]]; then
          printf '已启动 http://localhost:%s\n' "$port"
          exit 0
        fi
        sleep 0.1
      done
    fi
    if running; then kill -TERM "$service_pid"; fi
    rm -f -- "$pid_file"
    echo '服务启动失败，请查看 .runtime/server.log。' >&2
    exit 1
    ;;
  stop)
    if ! running; then
      rm -f -- "$pid_file"
      exit 0
    fi
    kill -TERM "$service_pid"
    for ((attempt=0; attempt<100; attempt++)); do
      if ! running; then
        rm -f -- "$pid_file"
        echo '已停止'
        exit 0
      fi
      sleep 0.1
    done
    echo '服务仍在退出，请稍后重试。' >&2
    exit 1
    ;;
esac
