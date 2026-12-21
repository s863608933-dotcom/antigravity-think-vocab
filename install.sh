#!/usr/bin/env bash
set -euo pipefail

REPO_URL="https://github.com/s863608933-dotcom/antigravity-think-vocab.git"
ZIP_URL="https://github.com/s863608933-dotcom/antigravity-think-vocab/releases/latest/download/think-vocab-v1.2.0.zip"
PLUGINS_ROOT="${HOME}/.gemini/config/plugins"
TARGET_DIR="${PLUGINS_ROOT}/think-vocab"

echo ""
echo "=== 思译伴读 · ThinkVocab (Antigravity Plugin Installer) ==="

if command -v node >/dev/null 2>&1; then
  echo "Node.js: $(node --version)"
else
  echo "Warning: Node.js v20+ not found. Please install Node.js from https://nodejs.org"
fi

mkdir -p "${PLUGINS_ROOT}"

if [ -d "${TARGET_DIR}/.git" ] && command -v git >/dev/null 2>&1; then
  echo "Updating existing installation via git pull..."
  git -C "${TARGET_DIR}" pull --ff-only
elif [ ! -e "${TARGET_DIR}" ] && command -v git >/dev/null 2>&1; then
  echo "Cloning repository into ${TARGET_DIR}..."
  git clone --depth 1 "${REPO_URL}" "${TARGET_DIR}"
else
  echo "Downloading Release archive into ${TARGET_DIR}..."
  TMP_DIR="$(mktemp -d)"
  trap 'rm -rf "${TMP_DIR}"' EXIT
  curl -fsSL "${ZIP_URL}" -o "${TMP_DIR}/think-vocab.zip"
  unzip -q "${TMP_DIR}/think-vocab.zip" -d "${TMP_DIR}/out"
  SRC_DIR="${TMP_DIR}/out"
  if [ ! -f "${SRC_DIR}/plugin.json" ]; then
    FOUND="$(find "${TMP_DIR}/out" -maxdepth 2 -name plugin.json | head -n 1)"
    if [ -n "${FOUND}" ]; then
      SRC_DIR="$(dirname "${FOUND}")"
    fi
  fi
  mkdir -p "${TARGET_DIR}"
  cp -R "${SRC_DIR}/." "${TARGET_DIR}/"
fi

if [ -f "${TARGET_DIR}/plugin.json" ]; then
  echo ""
  echo "Installed successfully at: ${TARGET_DIR}"
  echo "Next steps:"
  echo "  1. Refresh or restart Google Antigravity."
  echo "  2. Click '+' in the right-hand auxiliary pane and choose '思译伴读'."
  echo ""
else
  echo "Installation verification failed: plugin.json missing in ${TARGET_DIR}" >&2
  exit 1
fi
