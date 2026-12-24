# WINDALS ASSETHUB — Enterprise Fixed Asset Management System (FAMS)

**Organisation:** Windals Precision Pvt. Ltd. (Multi-Plant Manufacturing, India)  
**Collaboration:** Industry-Oriented Academic Project with VIT  

WINDALS ASSETHUB is a centralised, full-stack Fixed Asset Management System designed to manage the complete lifecycle of industrial and IT assets—from **acquisition & capitalization** to **depreciation (SLM/WDV)**, **preventive/breakdown maintenance & NABL calibration**, **inter-plant transfers**, **physical verification**, **disposal**, and **immutable audit logging**.

---

## Key Modules Implemented

1. **Executive Dashboard**: Real-time Gross Asset Block, Net Book Value (NBV), Accumulated Depreciation, Operational Readiness, Plant-wise & Category-wise valuation bars, Open Work Orders, and Compliance Audit Trail.
2. **Fixed Asset Register & 360° Asset Drawer**:
   - Auto-generated Asset Tags (`WPPL-<PLANT>-<CAT>-<SEQ>`), searchable/filterable across all 4 Indian plants (`Pune Chakan`, `Aurangabad Waluj`, `Chennai Sriperumbudur`, `Bengaluru Peenya`).
   - Click any asset to view its **360° Profile**, deterministic **QR Tag**, multi-year **Depreciation Schedule**, maintenance/transfer history, and **Retire/Dispose** workflow.
3. **Depreciation Engine (Companies Act Schedule II)**:
   - Supports **SLM** (Straight-Line Method) and **WDV** (Written Down Value) with salvage value floor protection.
   - Executes transactional batch runs (`Quarterly`, `Half-Yearly`, `Annual`) and records per-asset depreciation ledger entries.
4. **Maintenance & Calibration**:
   - Tracks `Preventive`, `Breakdown`, and `Calibration` work orders with priority, cost, downtime, and automatic asset status transitions (`Active` ↔ `Under Maintenance`).
5. **Inter-Plant & Department Transfers**:
   - Controlled 4-stage workflow (`Requested` → `Approved` → `In Transit` → `Received`), automatically updating asset plant, department, and custodian on receipt.
6. **Physical Verification & Audit**:
   - Plant-level verification campaigns with live progress tracking and quick Asset Tag / QR scan verification.
7. **Immutable Audit Trail & CSV Export**:
   - Every lifecycle action is recorded in `audit_trail` and the full Fixed Asset Register can be exported to CSV.

---

## Architecture & Database Schema

- **Backend:** Zero-dependency Node.js (`node:http`) REST API (`server.js`, `routes/api.js`, `services/depreciation.js`).
- **Database:** Embedded SQLite (`node:sqlite` `DatabaseSync`) with WAL mode and foreign-key enforcement (`db/schema.js`, `db/seed.js`).
- **Frontend:** Responsive Single-Page Application (`public/index.html`, `public/styles.css`, `public/app.js`).

```mermaid
erDiagram
    PLANTS ||--o{ ASSETS : houses
    DEPARTMENTS ||--o{ ASSETS : owns
    CATEGORIES ||--o{ ASSETS : classifies
    ASSETS ||--o{ DEPRECIATION_ENTRIES : depreciates
    DEPRECIATION_RUNS ||--o{ DEPRECIATION_ENTRIES : contains
    ASSETS ||--o{ MAINTENANCE_LOGS : services
    ASSETS ||--o{ ASSET_TRANSFERS : moves
    VERIFICATION_CAMPAIGNS ||--o{ VERIFICATION_ITEMS : audits
    ASSETS ||--o{ VERIFICATION_ITEMS : verified_in
    ASSETS ||--o| DISPOSALS : retired_via
```

---

## Running & Testing

```bash
# 1. Run automated end-to-end API & lifecycle tests
npm test

# 2. Start the server (http://localhost:3000)
npm start
```
