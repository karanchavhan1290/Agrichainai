# AgriChain — Agricultural Storage & Transportation Monitoring System

Real-time Cold-Storage & Farm-to-Market Transit Monitoring platform for Karnataka APMC produce (**Pomegranate**, **Onion**, **Grapes**).

---

## Run on Any Computer (3 Simple Steps)

### 1. Install Node.js (v18+)
Download and install Node.js LTS from [nodejs.org](https://nodejs.org/) (verified on Node.js 18+).

### 2. Install Dependencies
Open a terminal in the project folder:

```bash
npm install
```

### 3. Start Full-Stack App
```bash
npm run dev
```

- **Frontend Application:** http://localhost:5173
- **Backend REST API:** http://127.0.0.1:3001 (health check: `/api/health`)

> **Windows One-Click Launch:** Double-click **`run.bat`** from anywhere — it automatically navigates to the project folder, checks Node.js, installs missing packages on first launch, and starts both servers cleanly.

---

## Demo Accounts (`password: password123`)

| Role | Email | User & Terminal | Portal Capabilities |
| :--- | :--- | :--- | :--- |
| **Farmer** | `ramesh@agrichain.in` | Ramesh Patil (`Hubballi APMC Yard`) | AI Harvest Scanner (CLIP vision + pixel grading & strict crop validation), Cold Storage Estimator & Booking, My Lots & Notifications, 7-day APMC market intelligence |
| **Manager** | `suresh@apmc.in` | Suresh Deshmukh (`WH-HUB-01`) | Incoming & Grading, Cold Chambers (24h Sensor Telemetry & Smart Thermal Guard), Quality Monitor (`Log Check` & automatic time-based decay), Dispatch & Transit (`Confirm Arrival` + live highway GPS speed & ETA), Analytics & Reports |

- **Public Batch Trace (Unauthenticated):** Visit `/trace/POM-HUB-2026-0041` or use the batch lookup box on `/login`.

---

## Architecture & Portability

- **Frontend:** React 18, Vite 6 (`vite.config.js` proxies `/api` and `/uploads` to `http://127.0.0.1:3001`), Tailwind CSS, Recharts, Lucide React, Transformers.js (CLIP WebGPU/WASM vision).
- **Backend:** Express (`server/index.js`) bound cleanly to `127.0.0.1:3001` (configurable via `PORT` / `HOST`), persistent JSON storage in `server/data/db.json`, and uploaded photos in `server/uploads/`.
- **Auto-Healing Startup:** `server/index.js` automatically creates `server/data/` and `server/uploads/` and re-seeds `server/data/db.json` cleanly if missing or corrupted.
- **Verification:** Run `npm run verify` to execute the end-to-end API security & lifecycle regression suite (`scripts/test-api.mjs`), and `npm run build` for production builds.
