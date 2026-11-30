# RAGNOS GymOS — Frontend Application

**Tagline:** The Next Generation Gym Management System  
**Target Market:** Kuwait (`KWD` 3 decimal precision, `+965` 8-digit phones, optional Civil ID, CR No., `Asia/Kuwait`, English + Arabic RTL, Ramadan operating hours)  
**Scope:** Frontend-Only Development Phase (local state & mock data via Zustand + `localStorage`; designed for future Oracle Database REST API integration).

## Tech Stack

- **Framework:** React 19 + TypeScript (Strict) + Vite + Tailwind CSS v4
- **State & Validation:** Zustand (`src/stores/useRagnosStore.ts`), Zod
- **Charts & Receipts:** Recharts, `qrcode.react`, `date-fns`, `sonner`, `lucide-react`
- **Typography:** `Inter` (English UI), `Cairo` (Arabic RTL UI), `JetBrains Mono` (tabular KWD numbers, IDs, receipts)

## Implemented Modules (11/11)

1. **Login (`src/components/auth/LoginScreen.tsx`)** — Official Ragnos logo, password show/hide, generic invalid credential error handling, English/Arabic + Dark/Light toggles.
2. **Dashboard (`src/components/dashboard/DashboardModule.tsx`)** — Kuwait KPIs, 7-day revenue/attendance/growth charts, Ramadan banner, expiring memberships, outstanding dues, quick actions.
3. **Members (`src/components/members/MembersModule.tsx`)** — Search, sort, pagination, gender/status filters, add/edit validation, role-based Civil ID masking, profile modal with freeze/unfreeze/renew/upgrade/transfer & payment/attendance history.
4. **Membership Plans (`src/components/plans/PlansModule.tsx`)** — Monthly (`KD 25.000`), Quarterly (`KD 65.000`), Yearly (`KD 180.000`), Gold VIP (`KD 250.000`) + Add/Edit/Deactivate.
5. **Billing & Receipts (`src/components/billing/BillingModule.tsx`, `ReceiptPreviewModal.tsx`)** — Line items, discounts with approval/limit checks, partial payments, KWD 3-decimal math, bilingual amount-in-words, A4 & 80mm thermal print preview, immutable frontend receipt snapshot simulation, QR code. No payment gateway/card/KNET/UPI UI.
6. **Attendance (`src/components/attendance/AttendanceModule.tsx`)** — Member verification, check-in/out, duplicate prevention, expired/frozen warnings, Men/Women filters.
7. **Trainers & Staff (`src/components/trainers/TrainersModule.tsx`)** — Staff directory cards, shifts, gender assignment, Add/Edit staff.
8. **Inventory / Store (`src/components/inventory/InventoryModule.tsx`)** — Supplements/Protein/Creatine/Accessories, SKU, batch & expiry, low-stock alerts, stock adjustments & history.
9. **Reports (`src/components/reports/ReportsModule.tsx`)** — 9 operational reports with date filtering, charts, local UTF-8 CSV (Excel) export, and Print/PDF export.
10. **Settings / Gym Profile (`src/components/settings/SettingsModule.tsx`)** — Bilingual gym profile, logo upload, receipt terms/stamp/signature/tax/discount limits, Ramadan schedule.
11. **Users & Roles (`SettingsModule.tsx`, `useRagnosStore.ts`)** — Simulated `Admin`, `Reception` (Civil ID masked), and `Trainer` access restrictions.

## Development credentials

> **Warning:** These are development-only seed credentials stored as PBKDF2-SHA256 hashes in `src/data/mockData.ts`. They **must be changed before real use**.

| Role | Username / Email | Dev Password |
| --- | --- | --- |
| Master Key (Owner) | `owner@ragnos.kw` | `RagnosDev#2026` |
| Admin | `admin@ragnos.kw` | `RagnosDev#2026` |
| Manager | `manager@ragnos.kw` | `RagnosDev#2026` |
| Reception | `reception@ragnos.kw` | `RagnosDev#2026` |
| Trainer | `trainer@ragnos.kw` | `RagnosDev#2026` |

## Authentication Security Note

Frontend-only hashing does NOT make the app secure. Anyone with browser access can edit `localStorage`. Real authentication must be done by the backend API (Oracle) with server-side password hashing and sessions/JWT.

## Setup & Commands

```bash
npm install
npm run dev       # Starts frontend on http://localhost:3000
npm run lint      # TypeScript type-check (tsc --noEmit)
npm run build     # Production Vite build
npx --yes tsx --test src/lib/gymCalculations.test.ts src/lib/arabicTransliterate.test.ts src/lib/authSecurity.test.ts
```

## Future Oracle Database Integration

No backend or database is implemented in this phase. Service contracts are isolated in `src/lib/services/ragnosService.ts` for future Oracle REST API binding.
