# AgriChain AI — Engineering & Design Rules

- **Real Full-Stack Persistence:** Express backend (`server/index.js`, `server/data/db.json`) + static photo storage (`server/uploads/`). Real Auth (Login, Sign Up, Logout) must work end-to-end.
- **Plain-English Only (Zero Jargon/Bloat):** ZERO blockchain, SHA-256, hash, "Block #", "Audit Ledger", "Kisan AI", QR codes, "Reset Demo", or "Switch Role" anywhere in the UI or routes. Use plain English: "Batch Activity History" and "Verified Quality & Storage Record".
- **5 Clean Routes Only:** `/login` (and `/`), `/farmer`, `/manager`, `/admin`, and `/trace/:batchId` (plus `/trace`).
- **Dark-Glass Live-Motion Aesthetic:** Keep the full-screen `#040D0A` dark-glass UI and live-motion photographic backdrop across all 5 routes. ZERO plain white backgrounds (`bg-white`, `bg-slate-50`) and ZERO emojis (use crisp `lucide-react` icons only).
