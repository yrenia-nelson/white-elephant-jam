#!/usr/bin/env bash
set -euo pipefail

if [ ! -d "backend" ] || [ ! -d "frontend" ]; then
  echo "Run this script from the repository root." >&2
  exit 1
fi

cleaned_up=0

cleanup() {
  if [ "$cleaned_up" -eq 1 ]; then
    return
  fi
  cleaned_up=1

  echo
  echo "Stopping frontend and backend..."
  kill "$backend_pid" "$frontend_pid" 2>/dev/null || true
  wait "$backend_pid" "$frontend_pid" 2>/dev/null || true
}

trap cleanup INT TERM EXIT

npm --prefix backend run dev &
backend_pid=$!

npm --prefix frontend run dev &
frontend_pid=$!

echo "Backend:  http://localhost:8787"
echo "Frontend: http://localhost:5173"
echo "Press Ctrl+C to stop both."

while true; do
  if ! kill -0 "$backend_pid" 2>/dev/null; then
    wait "$backend_pid" || true
    exit 1
  fi

  if ! kill -0 "$frontend_pid" 2>/dev/null; then
    wait "$frontend_pid" || true
    exit 1
  fi

  sleep 1
done
