# AgriChain Design Contract — Operational Cold-Chain System

**Product:** Real-time Agricultural Product Storage and Transportation Monitoring System (Hubballi–Dharwad APMC · `WH-HUB-01`).

## 1. Color & Surface Tokens
- **Canvas:** `#F4F4EF` (warm organic alabaster)
- **Docked Sidebar / Deep Botanical Ink:** `#11140F`
- **Card Surface:** `#FFFFFF` with crisp `1px solid #E5E7E7` hairline borders (zero blurry shadows)
- **Inner Wells / Table Headers:** `#F7F8F5`
- **Primary Action & Botanical Accent:** `#0B5D2A` (`#094A22` hover)
- **Soft Sage Accent:** `#A8BFB4`
- **Secondary Ink:** `#5A5E64` / Muted Ink: `#747C6B`
- **Chart Secondary Series:** `#0284C7`
- **Commodity Dots (`6px`):** Pomegranate `#DC2626`, Onion `#7C3AED`, Grapes `#16A34A`

## 2. Confident Operational Type Scale
- **Root (`html, body, #root`):** `16px` (`Inter`, system-ui, sans-serif)
- **Page Titles (`h1`):** `26px–28px`, bold (`-0.02em` tracking, `#11140F`)
- **KPI Hero Numbers (`.kpi-value`):** `26px–28px`, `JetBrains Mono` tabular (`font-mono-nums`), `font-semibold`, `leading-none`
- **Section / Card Titles (`h2`, `h3`):** `16px–17px` (`text-base font-semibold`, `Plus Jakarta Sans`)
- **Body Copy, Form Labels, Table Cells, Nav Links:** `14px` (`text-sm`) minimum; never `< 12px` for primary labels or table data
- **Secondary Metadata / Badges / Timestamps:** `12px–13px` (`text-xs` / `text-[13px]`)

## 3. Sharp Geometry & Layout Shell
- **Interactive Controls (Buttons, Inputs, Selects, Filter Tabs):** strictly `8px` (`border-radius: 8px` / `rounded-lg`) — zero `rounded-full` / `9999px` capsules
- **Status & Count Badges:** crisp `6px` (`rounded-md`)
- **Indicator Dots / Avatars Only:** `rounded-full` permitted strictly on tiny `6px–8px` color dots, timeline nodes, and circular spinners/avatars
- **Docked Desktop Sidebar (`Layout.jsx`):** `264px` (`lg:w-[264px]`, content offset `lg:pl-[264px]`), guaranteeing zero label/badge truncation across all portals (`Book Storage`, `Batch Register`, etc.)
- **Top Bar:** `60px` (`h-[60px]`) pure white hairline bar (`#E5E7E7`)

## 4. Domain & Compliance Locks
- Strictly plain English across all 5 routes (`/login`, `/farmer`, `/manager`, `/admin`, `/trace/:batchId`). Zero emojis, zero blockchain/SHA-256/ledger terminology, zero QR codes, zero Kisan AI.
- Supported commodities strictly locked to **Pomegranate**, **Onion**, and **Grapes**.

