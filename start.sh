#!/bin/bash
set -e

LOG_DIR="/mnt/usb/ytdl/logs"
WEBHOOK="https://discordapp.com/api/webhooks/1515159910759796878/epLHmsedX0O1513QS_rDPtv5HuVxOaQqUXE2yudu0POGoOgpPiZ5beiEL_eI5RgKnD7h"

mkdir -p "$LOG_DIR"

send_webhook() {
  curl -s -X POST -H "Content-Type: application/json" \
    -d "{\"content\": \"$1\"}" "$WEBHOOK" > /dev/null
}

CF_LOG="$LOG_DIR/cloudflared.log"
> "$CF_LOG"
cloudflared tunnel --url http://localhost:3002 \
  --logfile "$CF_LOG" --loglevel info &
CF_PID=$!

TUNNEL_URL=""
for i in $(seq 1 30); do
  sleep 1
  TUNNEL_URL=$(grep -oP 'https://[a-z0-9-]+\.trycloudflare\.com' "$CF_LOG" 2>/dev/null | tail -1)
  [ -n "$TUNNEL_URL" ] && break
done

if [ -n "$TUNNEL_URL" ]; then
  send_webhook "🎬 YT-DL起動\nURL: $TUNNEL_URL\n時刻: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
else
  send_webhook "⚠️ YT-DL起動: TunnelURL取得失敗"
fi

node /mnt/usb/ytdl/index.js &
APP_PID=$!

cleanup() {
  kill $APP_PID $CF_PID 2>/dev/null || true
  send_webhook "🔴 YT-DL停止 $(date -u +%Y-%m-%dT%H:%M:%SZ)"
}
trap cleanup EXIT
wait $APP_PID
