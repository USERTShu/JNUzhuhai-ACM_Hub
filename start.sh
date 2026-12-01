#!/bin/sh
exec node "$(dirname "$0")/scripts/service.mjs" start "$@"
