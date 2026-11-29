#!/usr/bin/env bash
set -e

# Colors for terminal output
BOLD="\033[1m"
GREEN="\033[0;32m"
YELLOW="\033[0;33m"
RED="\033[0;31m"
BLUE="\033[0;34m"
CYAN="\033[0;36m"
NC="\033[0m" # No Color

echo ""
echo -e "${CYAN}${BOLD}====================================================${NC}"
echo -e "${CYAN}${BOLD}     🌀 Sacred Space Development Harness Setup      ${NC}"
echo -e "${CYAN}${BOLD}====================================================${NC}"
echo ""

REPO_ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$REPO_ROOT"

# --- 1. Toolchain & Prerequisite Checks ---
echo -e "${BLUE}${BOLD}[1/5] Checking Required Developer Tools...${NC}"

MISSING_TOOLS=0

# Check Git
if ! command -v git &> /dev/null; then
    echo -e "  ${RED}❌ Git is not installed.${NC} Please install Git to proceed."
    MISSING_TOOLS=1
else
    echo -e "  ${GREEN}✓ Git is available:${NC} $(git --version | head -n 1)"
fi

# Check Cargo / Rust
if ! command -v cargo &> /dev/null; then
    echo -e "  ${RED}❌ Rust / Cargo toolchain is not found!${NC}"
    echo -e "     Please install Rust from https://rustup.rs:"
    echo -e "     ${YELLOW}curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh${NC}"
    MISSING_TOOLS=1
else
    echo -e "  ${GREEN}✓ Rust & Cargo available:${NC} $(cargo --version | head -n 1)"
fi

# Check Node.js & npm
if ! command -v node &> /dev/null || ! command -v npm &> /dev/null; then
    echo -e "  ${RED}❌ Node.js and npm are not installed!${NC}"
    echo -e "     Please install Node.js (v18+) from https://nodejs.org/"
    MISSING_TOOLS=1
else
    echo -e "  ${GREEN}✓ Node.js & npm available:${NC} Node $(node -v), npm $(npm -v)"
fi

# Check Docker CLI
if ! command -v docker &> /dev/null; then
    echo -e "  ${YELLOW}⚠️  Docker CLI is not found.${NC}"
    echo -e "     You will need Docker Desktop to run PostgreSQL: https://www.docker.com/products/docker-desktop/"
else
    echo -e "  ${GREEN}✓ Docker CLI is available:${NC} $(docker --version | head -n 1)"
fi

if [ $MISSING_TOOLS -ne 0 ]; then
    echo ""
    echo -e "${RED}${BOLD}❌ Missing essential tools. Please install the missing software above and rerun this script.${NC}"
    exit 1
fi

echo ""

# --- 2. Git Hooks Setup ---
echo -e "${BLUE}${BOLD}[2/5] Installing Automated Git Hooks...${NC}"

HOOKS_DIR="${REPO_ROOT}/.git/hooks"
if [ -d "$HOOKS_DIR" ]; then
    if [ -f "${REPO_ROOT}/scripts/post-checkout" ]; then
        cp "${REPO_ROOT}/scripts/post-checkout" "${HOOKS_DIR}/post-checkout"
        chmod +x "${HOOKS_DIR}/post-checkout"
        chmod +x "${REPO_ROOT}/scripts/post-checkout"
        echo -e "  ${GREEN}✓ Git post-checkout hook installed:${NC} ${HOOKS_DIR}/post-checkout"
        echo -e "    Automatic S3 bucket switching between 'main' and 'develop' is active."
    else
        echo -e "  ${YELLOW}⚠️ scripts/post-checkout not found; skipping hook installation.${NC}"
    fi
else
    echo -e "  ${YELLOW}⚠️ .git/hooks directory not found (shallow or archive checkout?)${NC}"
fi

echo ""

# --- 3. Environment Configuration (.env) ---
echo -e "${BLUE}${BOLD}[3/5] Configuring Environment Variables (.env)...${NC}"

CURRENT_BRANCH=$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo "develop")

if [ ! -f "${REPO_ROOT}/.env" ]; then
    if [ -f "${REPO_ROOT}/.env.example" ]; then
        cp "${REPO_ROOT}/.env.example" "${REPO_ROOT}/.env"
        echo -e "  ${GREEN}✓ Created .env from .env.example${NC}"
    else
        touch "${REPO_ROOT}/.env"
        echo -e "  ${YELLOW}✓ Created blank .env${NC}"
    fi
fi

# Set appropriate S3 bucket based on branch
if [ "$CURRENT_BRANCH" = "main" ]; then
    TARGET_BUCKET="wormhole-vault"
else
    TARGET_BUCKET="wormhole-vault-dev"
fi

if grep -q "^AWS_S3_BUCKET=" "${REPO_ROOT}/.env"; then
    sed -i.bak "s|^AWS_S3_BUCKET=.*|AWS_S3_BUCKET=${TARGET_BUCKET}|" "${REPO_ROOT}/.env" && rm -f "${REPO_ROOT}/.env.bak"
else
    echo "AWS_S3_BUCKET=${TARGET_BUCKET}" >> "${REPO_ROOT}/.env"
fi

echo -e "  ${GREEN}✓ Environment configured for branch '${CURRENT_BRANCH}':${NC} AWS_S3_BUCKET=${TARGET_BUCKET}"

echo ""

# --- 4. Backend Dependencies ---
echo -e "${BLUE}${BOLD}[4/5] Checking & Compiling Backend Rust Crates & Device Bridge...${NC}"
cargo check --bin backend
if command -v swiftc &> /dev/null && [ -f "${REPO_ROOT}/backend/src/device_bridge/main.swift" ]; then
    mkdir -p "${REPO_ROOT}/backend/bin"
    echo -e "  ⚙️ Compiling native Apple ImageCaptureCore device bridge..."
    swiftc -O "${REPO_ROOT}/backend/src/device_bridge/main.swift" -o "${REPO_ROOT}/backend/bin/sacred-space-device-bridge"
    echo -e "  ${GREEN}✓ Native device bridge compiled:${NC} backend/bin/sacred-space-device-bridge"
fi
echo -e "  ${GREEN}✓ Backend compilation and dependencies verified.${NC}"

echo ""

# --- 5. Frontend Dependencies ---
echo -e "${BLUE}${BOLD}[5/5] Installing Frontend Node Dependencies (web/)...${NC}"
if [ -d "${REPO_ROOT}/web" ]; then
    (cd "${REPO_ROOT}/web" && npm install)
    echo -e "  ${GREEN}✓ Frontend dependencies installed in web/node_modules.${NC}"
else
    echo -e "  ${RED}❌ web/ directory not found.${NC}"
    exit 1
fi

echo ""
echo -e "${GREEN}${BOLD}====================================================${NC}"
echo -e "${GREEN}${BOLD} 🎉 Sacred Space Harness Setup Completed Successfully!${NC}"
echo -e "${GREEN}${BOLD}====================================================${NC}"
echo ""
echo -e "To start PostgreSQL and the development servers, run:"
echo -e "  ${CYAN}${BOLD}./run-all${NC}   (or ${CYAN}./scripts/run-all.sh${NC})"
echo ""
