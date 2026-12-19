#!/bin/sh
if [ -n "$VIA_PEER_URL" ]; then
  set -- -e "$(dirname "$0")/pi-peer.ts" "$@"
fi
set -- ${VIA_PI_NA:+-na} "$@"
if [ -n "$VIA_PI_TOOLS" ]; then
  tools=$VIA_PI_TOOLS
  case "$tools" in
    [+-]*) ;;
    *) [ -n "$VIA_PEER_URL" ] && tools="$tools,mcp__via__message,mcp__via__agents" ;;
  esac
  set -- --tools "$tools" "$@"
fi
exec pi "$@"
