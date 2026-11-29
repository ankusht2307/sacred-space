#!/usr/bin/env bash

# Setup Sacred Space Git hooks
REPO_ROOT="$(git rev-parse --show-toplevel 2>/dev/null)"
HOOKS_DIR="${REPO_ROOT}/.git/hooks"

if [ -d "$HOOKS_DIR" ]; then
    cp "${REPO_ROOT}/scripts/post-checkout" "${HOOKS_DIR}/post-checkout"
    chmod +x "${HOOKS_DIR}/post-checkout"
    chmod +x "${REPO_ROOT}/scripts/post-checkout"
    echo "✅ Installed post-checkout hook into ${HOOKS_DIR}/post-checkout"
else
    echo "❌ .git/hooks directory not found."
    exit 1
fi
