# 🌀 Sacred Space — Personal Cloud & Media Vault

> **High-Performance, Self-Hosted Personal Cloud Storage powered by Rust, AWS S3, PostgreSQL, and React 19.**

Sacred Space is a private, lightning-fast cloud vault designed for storing, organizing, and streaming photos, videos, and documents directly to and from **AWS S3** with zero server bandwidth bottlenecks and complete data ownership.

---

## ✨ Features

- **🗂️ Hierarchical S3 File Explorer**
  - True directory-based navigation modeled after macOS Finder and Google Drive.
  - Root directory (`/`) displays folder tiles alongside only root files. Subfolder files are cleanly isolated inside their respective folders.
  - Interactive breadcrumbs trail (`Vault > summer_trip`) with `← Back` navigation and folder item counts.
  - Inline folder creation (`+ Folder`) at any directory level.

- **⚡ Direct-to-S3 Presigned Streaming**
  - Uploads stream directly from the browser to your AWS S3 bucket using HMAC-SHA256 presigned PUT URLs.
  - The backend never buffers heavy media files in memory or proxy bandwidth, enabling ultra-fast multi-gigabyte uploads.

- **🎯 Context-Aware Targeted Folder Uploads**
  - When inside any folder (whether empty or populated), a prominent **"Upload files in this folder"** banner appears.
  - The upload modal automatically locks destination targeting to that folder—**no dropdown selection required**.
  - Dynamic toolbar action button automatically adapts (e.g., `Upload to "summer_trip"`).

- **📁 Parallel Multi-File & Recursive Folder Sync**
  - Drag-and-drop individual files or upload entire directory trees (`webkitdirectory`) with relative directory structures preserved.
  - Concurrent upload pool (4 parallel workers) with per-file progress tracking and aggregate transfer statistics.

- **🖼️ Client-Side HEIC/HEIF Preview Decoding**
  - On-the-fly client-side decoding of Apple iPhone `.heic` and `.heif` images into browser-viewable JPEGs using memory-cached Object URLs.
  - Seamless thumbnail rendering without waiting for server-side transcoding.

- **🔍 Full Lightbox Media Viewer**
  - Full-screen high-resolution image viewing and direct HTML5 video streaming with authenticated presigned URLs.
  - Real-time metadata editing: custom captions, searchable comma-separated `#tags`, and one-click favorite toggling.
  - Direct original file download with preserved filenames and MIME headers.

- **🛡️ Safe & Cascading Deletion**
  - Custom glassmorphic confirmation modals with keyboard shortcuts (`Escape` to cancel).
  - Deleting a folder cascades across both PostgreSQL and AWS S3, cleaning up all contained objects and keys.

---

## 🏗️ Architecture & Tech Stack

```
┌────────────────────────────────────────────────────────┐
│              React 19 Frontend (Vite)                  │
│       Hierarchical Explorer • HEIC Decoder • Lightbox  │
└───────────────┬────────────────────────┬───────────────┘
  1. Presign    │                        │ 2. Direct PUT Stream
     Request    │                        │    (Multi-Part)
                ▼                        ▼
┌────────────────────────┐      ┌────────────────────────┐
│   Axum Rust Backend    │      │      AWS S3 Bucket     │
│  SQLx • Tokio • Tower  │      │    (wormhole-vault)    │
└───────────┬────────────┘      └────────────────────────┘
            │ Metadata & Indexes
            ▼
┌────────────────────────┐
│  PostgreSQL Database   │
│   (Port 5433 Docker)   │
└────────────────────────┘
```

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| **Backend** | [Rust](https://www.rust-lang.org/) & [Axum 0.7](https://github.com/tokio-rs/axum) | High-concurrency async HTTP API & presigned URL signing |
| **Database** | [PostgreSQL 16](https://www.postgresql.org/) & [SQLx 0.8](https://github.com/launchbadge/sqlx) | ACID metadata storage with compile-time checked migrations |
| **Object Store** | [AWS S3](https://aws.amazon.com/s3/) (`aws-sdk-s3`) | Durable, scalable cloud storage for all media assets |
| **Frontend** | [React 19](https://react.dev/), [TypeScript](https://www.typescriptlang.org/), [Vite](https://vitejs.dev/) | Client interface with modern glassmorphic styling |
| **Icons & Style**| [Lucide React](https://lucide.dev/) & Vanilla CSS | Zero-dependency styling with custom animations |
| **Testing** | [Vitest](https://vitest.dev/) & [Cargo Test](https://doc.rust-lang.org/cargo/commands/cargo-test.html) | Automated unit, component, and integration suites |

---

## 📋 Prerequisites

Before running Sacred Space, ensure you have installed:

- **Rust**: Version `1.80+` (`rustup update`)
- **Node.js**: Version `18.0+` & `npm`
- **Docker & Docker Compose**: For running PostgreSQL locally
- **AWS Account**: An active AWS S3 bucket with IAM credentials (or local MinIO)

---

## 🌿 Branching Strategy & Environment Separation

Sacred Space enforces strict data isolation between environments:

| Branch | Environment | AWS S3 Bucket (ap-south-1) | Purpose |
| :--- | :--- | :--- | :--- |
| **`main`** | **Production** | `wormhole-vault` | Production code and live user data. Never used for test uploads. |
| **`develop`** | **Development** | `wormhole-vault-dev` | Active development, feature integration, and testing. |

### Development & Promotion Lifecycle
1. **Feature Branching**: Branch off `develop` for new features (`git checkout -b feature/<name> develop`).
2. **Develop Testing**: Merge completed features into `develop` and test against the dedicated `wormhole-vault-dev` bucket.
3. **Promote to Production**: Once verified and approved on `develop`, merge `develop` into `main`.

---

## 🚀 Quick Start Guide

Sacred Space includes automated onboarding harnesses that set up dependencies, install Git hooks, and launch all services with a single command.

### 1. One-Step Development Harness Setup

After cloning the repository, simply run the setup harness:

```bash
git clone https://github.com/ankusht2307/sacred-space.git
cd sacred-space

# Run setup harness:
./create-harness
```

**What `./create-harness` does automatically:**
- 🔍 **Toolchain Verification**: Validates Git, Rust (`cargo`), Node.js (`npm`), and Docker.
- ⚓ **Automated Git Hook Installation**: Installs `.git/hooks/post-checkout` so switching between `main` and `develop` automatically switches `AWS_S3_BUCKET` in `.env`.
- ⚙️ **Environment Setup**: Initializes `.env` tailored to your active branch (`wormhole-vault-dev` on develop, `wormhole-vault` on main).
- 🦀 **Rust Crates**: Verifies and compiles backend dependencies.
- 📦 **Frontend Packages**: Runs `npm install` inside `web/`.

---

### 2. Start All Services & Servers

Launch PostgreSQL (via Docker) and both dev servers (Axum + Vite) with a single command:

```bash
./run-all
```

**What `./run-all` does automatically:**
- ✅ **Sanity Checks**: Verifies `.env`, toolchains, and `node_modules`. If anything is missing, it provides clear, actionable instructions.
- 🐳 **Docker Daemon & PostgreSQL Check**: Checks if Docker is running (warns with a helpful message if Docker is closed), spins up PostgreSQL in Docker, and waits for health checks.
- ⚡ **Branch & S3 Sync**: Ensures the S3 bucket in `.env` matches your active Git branch.
- 🚀 **Launches Services**:
  - **Frontend UI**: [http://localhost:5173](http://localhost:5173)
  - **Backend API**: [http://localhost:4000](http://localhost:4000)
- 🛑 **Graceful Shutdown**: Press `Ctrl+C` at any time to cleanly stop all server processes.
- 🛡️ **Race-Free Sequential Boot**: Polls backend `http://localhost:4000/health` before starting Vite, ensuring zero proxy `ECONNREFUSED` errors.

---

### 🛠️ Developer Scripts Reference

| Command | File Path | Description |
| :--- | :--- | :--- |
| **`./create-harness`** | [`scripts/create-harness.sh`](file:///Users/ankushthakur/git/projects/sacredspace/scripts/create-harness.sh) | Complete 1-step environment setup: validates toolchains, installs Git hooks, generates `.env`, and installs backend & frontend dependencies. |
| **`./run-all`** | [`scripts/run-all.sh`](file:///Users/ankushthakur/git/projects/sacredspace/scripts/run-all.sh) | 1-step runner: checks dependencies, verifies Docker, starts PostgreSQL, syncs S3 bucket to branch, boots backend, waits for health check, and starts frontend. |
| **`setup-git-hooks`** | [`scripts/setup-git-hooks.sh`](file:///Users/ankushthakur/git/projects/sacredspace/scripts/setup-git-hooks.sh) | Installs the `post-checkout` hook into `.git/hooks/` to automate bucket switching. |
| **`post-checkout`** | [`scripts/post-checkout`](file:///Users/ankushthakur/git/projects/sacredspace/scripts/post-checkout) | Automatically toggles `AWS_S3_BUCKET` in `.env` between `wormhole-vault` (on `main`) and `wormhole-vault-dev` (on `develop`). |

#### Built-in Guardrails & Error Reporting

The runner script includes smart guardrails so you never hit cryptic crashes:
- **Missing `.env` or `node_modules`**:
  ```text
  ❌ Frontend dependencies are missing (web/node_modules not found)!
     Please run the setup harness first: ./create-harness
  ```
- **Docker Daemon Inactive**:
  ```text
  ❌ Docker daemon is NOT running!
     Please start Docker Desktop on your machine and rerun this script:
     open -a Docker (on macOS) or start the Docker service.
  ```
- **Port Conflicts**:
  Automatically identifies and kills any orphaned processes on port `4000` or `5173` before starting fresh instances.

---

### Manual Setup (Alternative)
If you prefer running individual steps manually:



Launch PostgreSQL using Docker Compose:

```bash
docker compose up -d postgres
```

> **Note**: PostgreSQL is exposed on host port `5433` to avoid conflicts with any existing local Postgres instances running on default port `5432`.

### 3. Run the Backend API

Start the Axum backend. Database migrations are automatically applied on startup:

```bash
cargo run --bin backend
```

The backend starts listening on `http://localhost:4000`. You can verify it with:

```bash
curl http://localhost:4000/api/health
# {"status":"ok","timestamp":"..."}
```

### 4. Start the Frontend Web App

In a separate terminal, install dependencies and launch Vite:

```bash
cd web
npm install
npm run dev
```

Open your browser at **`http://localhost:5173`**.

---

## 📖 How-To-Use Guide

### 1. Navigating the File Explorer
- **Vault Root (`/`)**: Displays top-level folder cards (e.g. `summer_trip`, `test`) and only files uploaded directly to the root. Files inside subfolders do not appear here.
- **Entering a Folder**: Click any folder card to navigate into it.
- **Breadcrumbs Trail**: Click **`Vault`** or any parent directory segment in the breadcrumbs bar to jump back, or click the **`← Back`** button to return one level up.

### 2. Creating New Folders
1. Click the **`+ Folder`** button on the right side of the toolbar.
2. Enter the folder name (e.g. `vacation/tokyo` or `documents`).
3. Press **Enter** or click the **`+`** check button. The folder is created and the upload modal opens targeting that folder.

### 3. Uploading Files to a Folder (Targeted Uploads)
1. Navigate into any folder (e.g. `summer_trip`).
2. Notice the dedicated **Active Folder Action Banner** at the top:
   ```
   Active Folder: summer_trip
   2 files stored in this folder
   [ ☁️ Upload files in this folder ]
   ```
3. Click **`Upload files in this folder`** (or click **`Upload to "summer_trip"`** in the toolbar).
4. The upload modal opens with your destination locked:
   ```
   UPLOADING DIRECTLY INTO FOLDER: summer_trip [Change folder]
   ```
   **You do not have to select a folder.**
5. Drag-and-drop your files or click **`Browse Files`**.
6. Click **`Upload X Files to "summer_trip"`** to start direct parallel S3 transfers.

### 4. Uploading Entire Directory Trees
1. Open the upload modal by clicking the upload button.
2. Click **`Upload Entire Folder`**.
3. Select any folder from your computer. Sacred Space preserves nested folder hierarchies and automatically creates subfolders in S3 and the database.

### 5. Viewing & Managing Media
- **Lightbox Preview**: Click any thumbnail in the grid to open the full-screen media viewer.
- **Video Streaming**: Videos play directly in the browser via authenticated presigned S3 streams.
- **Add Captions & Tags**: Type notes into the *Caption* field or enter comma-separated tags (e.g. `#beach, #travel`) and click **Save Changes**.
- **Favorite Media**: Click the heart icon in the viewer or thumbnail hover overlay to bookmark an item.
- **Download Original**: Click **`Download`** in the viewer to download the original file with proper filename disposition.

### 6. Deleting Assets & Folders
- **Delete Single File**: Hover over a thumbnail and click the trash icon (or click the trash icon in the viewer). Confirm deletion in the modal.
- **Delete Entire Folder**: Hover over a folder card in the explorer and click the red trash icon on the top-left of the card. A confirmation modal will display the exact number of items and total bytes that will be purged from AWS S3.

---

## ⚙️ AWS S3 Bucket Setup & Permissions

To allow direct browser uploads to your AWS S3 bucket, configure your bucket's **CORS** policy in the AWS Console.

### S3 CORS Configuration
In the **AWS S3 Console** ➔ **[Your Bucket]** ➔ **Permissions** ➔ **Cross-origin resource sharing (CORS)**, add:

```json
[
  {
    "AllowedHeaders": ["*"],
    "AllowedMethods": ["GET", "PUT", "HEAD", "DELETE"],
    "AllowedOrigins": [
      "http://localhost:5173",
      "http://localhost:4000",
      "http://127.0.0.1:5173"
    ],
    "ExposeHeaders": ["ETag", "x-amz-request-id"],
    "MaxAgeSeconds": 3600
  }
]
```

### Minimum Recommended IAM Policy
Assign the following permissions to your IAM user or role:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "s3:PutObject",
        "s3:GetObject",
        "s3:DeleteObject",
        "s3:ListBucket"
      ],
      "Resource": [
        "arn:aws:s3:::wormhole-vault",
        "arn:aws:s3:::wormhole-vault/*"
      ]
    }
  ]
}
```

---

## 🧪 Testing & Verification

### Backend Tests (Rust)
Run the Rust unit and S3 integration tests:

```bash
cargo test
```
*Tests coverage: Media type detection, filename sanitization, folder path normalization, presigned URL signing.*

### Frontend Tests (Vitest)
Run the React test suites:

```bash
cd web
npm test
```
*Tests coverage: Explorer breadcrumbs, toolbar actions, folder cards, targeted upload banner, locked folder modal, deletion modals, and media viewer lightbox.*

### Production Build
Verify client production build:

```bash
cd web
npm run build
```

---

## 📡 REST API Reference

All endpoints are hosted at `http://localhost:4000/api`.

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Healthcheck endpoint (`{"status": "ok"}`) |
| `GET` | `/api/stats` | Storage overview metrics (total items, bytes, folder count, types breakdown) |
| `GET` | `/api/folders` | List all distinct directories with item counts and total sizes |
| `DELETE` | `/api/folders?path=<path>` | Permanently delete a folder and all its S3 assets |
| `GET` | `/api/media?folder=<path>` | List paginated media items scoped to a specific directory |
| `GET` | `/api/media/:id` | Fetch details and fresh presigned streaming/download URLs for an item |
| `PATCH` | `/api/media/:id` | Update metadata (`caption`, `tags`, `is_favorite`, `folder_path`) |
| `DELETE` | `/api/media/:id` | Permanently delete an asset from S3 and PostgreSQL |
| `POST` | `/api/uploads/presign` | Generate an S3 Presigned PUT URL for direct browser streaming |
| `POST` | `/api/uploads/complete` | Complete upload and record asset metadata in PostgreSQL |
| `POST` | `/api/uploads/direct` | Fallback direct multipart upload proxied through the server |

---

## 📁 Repository Structure

```
sacred-space/
├── backend/                  # Rust Axum API service
│   ├── migrations/           # SQLx migration scripts
│   │   ├── 20240101000000_init.sql
│   │   └── 20240102000000_add_folders.sql
│   ├── src/
│   │   ├── handlers/         # Media, upload, and folder route handlers
│   │   ├── config.rs         # Environment config & AWS credentials
│   │   ├── db.rs             # Database pool & migration runners
│   │   ├── models.rs         # Domain structs & DTOs
│   │   ├── routes.rs         # Axum route definitions & CORS
│   │   ├── s3.rs             # AWS S3 client & presigning service
│   │   └── main.rs           # Server entry point
│   └── tests/                # S3 integration tests
├── web/                      # React 19 + TypeScript + Vite frontend
│   ├── src/
│   │   ├── components/       # Explorer, Breadcrumbs, Modals, Viewer
│   │   ├── services/         # API client & client-side HEIC preview decoder
│   │   ├── types.ts          # TypeScript interfaces
│   │   ├── App.tsx           # Main application state & explorer controller
│   │   └── App.css           # Modern design system & styles
│   └── __tests__/            # Vitest unit & component test suites
├── docker-compose.yml        # Local PostgreSQL & MinIO services
├── .env.example              # Sample environment configuration
└── README.md                 # Project documentation & guides
```

---

## 📄 License

MIT License. Free for personal and commercial use.
