#!/usr/bin/env bash
set -eu
cd .local/redis
if [ ! -x runtime/usr/bin/redis-server ]; then
  for pkg in *.deb; do dpkg-deb -x "$pkg" runtime; done
fi
export LD_LIBRARY_PATH="$PWD/runtime/usr/lib/x86_64-linux-gnu"
exec ./runtime/usr/bin/redis-server --bind 127.0.0.1 --port 6381 --protected-mode yes --appendonly yes --appendfsync everysec --maxmemory-policy noeviction
