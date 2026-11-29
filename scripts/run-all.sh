#!/usr/bin/env bash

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
echo -e "${CYAN}${BOLD}         🚀 Sacred Space Development Runner         ${NC}"
echo -e "${CYAN}${BOLD}====================================================${NC}"
echo ""

REPO_ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$REPO_ROOT"

# --- 1. Dependency & Environment Checks ---
echo -e "${BLUE}${BOLD}[1/4] Validating Dependencies & Environment...${NC}"

# Check .env
if [ ! -f "${REPO_ROOT}/.env" ]; then
    echo -e "  ${RED}❌ Configuration file (.env) is missing!${NC}"
    echo -e "     Please run the setup harness first:"
    echo -e "     ${CYAN}${BOLD}./create-harness${NC}   (or ${CYAN}./scripts/create-harness.sh${NC})"
    exit 1
fi

# Check frontend node_modules
if [ ! -d "${REPO_ROOT}/web/node_modules" ]; then
    echo -e "  ${RED}❌ Frontend dependencies are missing (web/node_modules not found)!${NC}"
    echo -e "     Please run the setup harness first:"
    echo -e "     ${CYAN}${BOLD}./create-harness${NC}   (or ${CYAN}./scripts/create-harness.sh${NC})"
    exit 1
fi

# Check Cargo / Rust
if ! command -v cargo &> /dev/null; then
    echo -e "  ${RED}❌ Rust toolchain ('cargo') is not found!${NC}"
    echo -e "     Please install Rust from https://rustup.rs and run ${CYAN}./create-harness${NC}."
    exit 1
fi

# Check Node / npm
if ! command -v npm &> /dev/null; then
    echo -e "  ${RED}❌ Node.js / npm is not found!${NC}"
    echo -e "     Please install Node.js and run ${CYAN}./create-harness${NC}."
    exit 1
fi

# Check Device Bridge
if [ -f "${REPO_ROOT}/backend/src/device_bridge/main.swift" ]; then
    if [ ! -f "${REPO_ROOT}/backend/bin/sacred-space-device-bridge" ] || [ "${REPO_ROOT}/backend/src/device_bridge/main.swift" -nt "${REPO_ROOT}/backend/bin/sacred-space-device-bridge" ]; then
        if command -v swiftc &> /dev/null; then
            echo -e "  ⚙️ Compiling native Apple ImageCaptureCore device bridge..."
            mkdir -p "${REPO_ROOT}/backend/bin"
            swiftc -O "${REPO_ROOT}/backend/src/device_bridge/main.swift" -o "${REPO_ROOT}/backend/bin/sacred-space-device-bridge"
            echo -e "  ${GREEN}✓ Native device bridge compiled:${NC} backend/bin/sacred-space-device-bridge"
        fi
    fi
fi

echo -e "  ${GREEN}✓ Build toolchains and dependencies are verified.${NC}"

# --- 2. Docker & Database Service Check ---
echo ""
echo -e "${BLUE}${BOLD}[2/4] Checking Docker & Database Services...${NC}"

# Check Docker CLI
if ! command -v docker &> /dev/null; then
    echo -e "  ${RED}❌ Docker is not installed on this system!${NC}"
    echo -e "     Sacred Space requires Docker for the local PostgreSQL database."
    echo -e "     Please install Docker Desktop: https://www.docker.com/products/docker-desktop/"
    exit 1
fi

# Check Docker Daemon
if ! docker info >/dev/null 2>&1; then
    echo -e "  ${RED}❌ Docker daemon is NOT running!${NC}"
    echo -e "     Please start Docker Desktop on your machine and rerun this script:"
    echo -e "     ${YELLOW}open -a Docker${NC} (on macOS) or start the Docker service."
    exit 1
fi

echo -e "  ${GREEN}✓ Docker daemon is active.${NC}"

# Start PostgreSQL container via Docker Compose
echo -e "  🐳 Ensuring PostgreSQL container is running..."
docker compose up -d postgres >/dev/null 2>&1

# Wait for PostgreSQL healthcheck
echo -n "  ⏳ Waiting for PostgreSQL to accept connections..."
RETRIES=20
READY=0
while [ $RETRIES -gt 0 ]; do
    if docker exec sacred-space-postgres pg_isready -U sacred_space -d sacred_space >/dev/null 2>&1; then
        READY=1
        break
    fi
    echo -n "."
    sleep 1
    RETRIES=$((RETRIES-1))
done
echo ""

if [ $READY -eq 0 ]; then
    echo -e "  ${RED}❌ Timed out waiting for PostgreSQL container 'sacred-space-postgres' to be ready.${NC}"
    echo -e "     Check logs with: ${YELLOW}docker compose logs postgres${NC}"
    exit 1
fi

echo -e "  ${GREEN}✓ PostgreSQL database is healthy on localhost:5433.${NC}"

# --- 3. Branch & S3 Bucket Check ---
echo ""
echo -e "${BLUE}${BOLD}[3/4] Aligning Branch & S3 Bucket...${NC}"

CURRENT_BRANCH=$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo "develop")
if [ "$CURRENT_BRANCH" = "main" ]; then
    EXPECTED_BUCKET="wormhole-vault"
else
    EXPECTED_BUCKET="wormhole-vault-dev"
fi

ACTUAL_BUCKET=$(grep "^AWS_S3_BUCKET=" "${REPO_ROOT}/.env" 2>/dev/null | cut -d '=' -f2)

if [ "$ACTUAL_BUCKET" != "$EXPECTED_BUCKET" ]; then
    sed -i.bak "s|^AWS_S3_BUCKET=.*|AWS_S3_BUCKET=${EXPECTED_BUCKET}|" "${REPO_ROOT}/.env" && rm -f "${REPO_ROOT}/.env.bak"
    echo -e "  ${YELLOW}⚡ Aligned AWS_S3_BUCKET to '${EXPECTED_BUCKET}' for branch '${CURRENT_BRANCH}'.${NC}"
else
    echo -e "  ${GREEN}✓ Branch '${CURRENT_BRANCH}' properly matches S3 Bucket '${ACTUAL_BUCKET}'.${NC}"
fi

# --- 4. Launching Servers ---
echo ""
echo -e "${BLUE}${BOLD}[4/4] Starting Development Servers...${NC}"

# Check for existing port occupancy
PORT_4000_PID=$(lsof -ti :4000 2>/dev/null || true)
if [ -n "$PORT_4000_PID" ]; then
    echo -e "  ${YELLOW}⚠️  Port 4000 is already occupied (PID: ${PORT_4000_PID}). Killing previous instance...${NC}"
    kill -9 $PORT_4000_PID 2>/dev/null || true
    sleep 1
fi

PORT_5173_PID=$(lsof -ti :5173 2>/dev/null || true)
if [ -n "$PORT_5173_PID" ]; then
    echo -e "  ${YELLOW}⚠️  Port 5173 is already occupied (PID: ${PORT_5173_PID}). Killing previous instance...${NC}"
    kill -9 $PORT_5173_PID 2>/dev/null || true
    sleep 1
fi

# Setup clean shutdown trap
cleanup() {
    echo ""
    echo -e "${YELLOW}🛑 Shutting down Sacred Space development servers...${NC}"
    if [ -n "$BACKEND_PID" ]; then
        kill "$BACKEND_PID" 2>/dev/null || true
    fi
    if [ -n "$FRONTEND_PID" ]; then
        kill "$FRONTEND_PID" 2>/dev/null || true
    fi
    wait "$BACKEND_PID" 2>/dev/null || true
    wait "$FRONTEND_PID" 2>/dev/null || true
    echo -e "${GREEN}✓ Servers stopped cleanly.${NC}"
    exit 0
}
trap cleanup INT TERM

# Start Axum Backend
echo -e "  🦀 Starting Axum backend on http://localhost:4000..."
cargo run --bin backend &
BACKEND_PID=$!

# Wait for backend to be ready before starting frontend to prevent ECONNREFUSED proxy race condition
echo -n "  ⏳ Waiting for Backend API to be ready..."
RETRIES=40
BACKEND_READY=0
while [ $RETRIES -gt 0 ]; do
    if curl -sf http://localhost:4000/health >/dev/null 2>&1; then
        BACKEND_READY=1
        break
    fi
    # Check if backend process crashed
    if ! kill -0 "$BACKEND_PID" 2>/dev/null; then
        echo ""
        echo -e "  ${RED}❌ Backend process exited prematurely. Check logs above.${NC}"
        exit 1
    fi
    echo -n "."
    sleep 0.5
    RETRIES=$((RETRIES-1))
done
echo ""

if [ $BACKEND_READY -eq 0 ]; then
    echo -e "  ${RED}❌ Timed out waiting for Backend API on port 4000.${NC}"
    kill "$BACKEND_PID" 2>/dev/null || true
    exit 1
fi
echo -e "  ${GREEN}✓ Backend API is healthy and accepting connections.${NC}"

# Start Vite Frontend
echo -e "  ⚡ Starting Vite frontend on http://localhost:5173..."
npm --prefix web run dev -- --host &
FRONTEND_PID=$!


echo ""
echo -e "${GREEN}${BOLD}====================================================${NC}"
echo -e "${GREEN}${BOLD}   🌟 All Sacred Space Services are Live!           ${NC}"
echo -e "${GREEN}${BOLD}====================================================${NC}"
echo -e "   🌐 Frontend UI:  ${CYAN}${BOLD}http://localhost:5173${NC}"
echo -e "   🔌 Backend API:  ${CYAN}${BOLD}http://localhost:4000${NC}"
echo -e "   📦 Target S3:    ${YELLOW}${BOLD}${EXPECTED_BUCKET}${NC} (${CURRENT_BRANCH})"
echo ""
echo -e "${BOLD}Press [Ctrl+C] at any time to stop all servers.${NC}"
echo ""

# Wait for both processes
wait "$BACKEND_PID" "$FRONTEND_PID"
