# Verbatim — YouTube Transcript Extractor & English Shadowing Studio

Web app untuk mengekstrak transkrip YouTube **100% strict verbatim** (0% perubahan kata, tanpa parafrase/LLM) sekaligus studio latihan **English Shadowing** interaktif.

## Prinsip Utama: Strict Verbatim (0% Alteration)
- Tidak ada LLM yang menulis ulang, meringkas, atau mengubah grammar ucapan pembicara.
- Pembersihan hanya dilakukan pada level teknis (`html.unescape` untuk `&#39;`, `&quot;`, `&amp;` dan normalisasi spasi/newline).
- Mendukung video durasi panjang (1–4 jam) tanpa pemotongan segmen (`M:SS` untuk `< 1 jam`, `H:MM:SS` untuk `>= 1 jam`).

## Fitur Utama

### Phase 1 — Verbatim Transcript Extractor & Export
- **Semua Format URL YouTube:** Mendukung `youtube.com/watch?v=`, `youtu.be/`, `shorts/`, `live/`, `embed/`, `m.youtube.com`, link tanpa `https://`, maupun raw 11-karakter `video_id`.
- **Smart Track Selection:** Memprioritaskan **Manual Caption** sebelum **Auto-Generated**, lengkap dengan dropdown untuk berpindah bahasa/track subtitle yang tersedia.
- **Metadata & Pace Indicator:** Menampilkan badge sumber (`Manual Caption` vs `Auto-Generated`), durasi, jumlah kata, jumlah baris, dan estimasi **WPM (Words Per Minute)**.
- **1-Click Copy & Export:**
  - **Copy All** & **Copy Range** (pilih rentang timestamp atau klik *Use A–B Loop*).
  - Toggle **Timestamps** (`0:00 ...`) vs **Clean Text**, **Opening Header** (`Berikut adalah transkrip lengkap dari video tersebut untuk keperluan shadowing Anda:`), dan **Hide `[Music]` tags** (default OFF agar mentah 100% verbatim).
  - **Download `.txt` & `.md`**.
- **Local Cache & History:** Transkrip tersimpan lokal di `backend/cache/` agar akses ulang instan tanpa kena rate-limit YouTube, lengkap dengan drawer **History** (buka ulang / hapus).

### Phase 2 — Interactive Shadowing Studio
- **Customizable Shadowing Layouts (5 Preset + Zen Focus):** Pindah instan tanpa mereset playback YouTube antara **Split Left**, **Split Right**, **Theater**, **Teleprompter** (spotlight ala karaoke + `Loop This Line` + navigasi `↑`/`↓`), dan **Mini Float** (floating corner player + collapse audio-only), lengkap dengan atur rasio video (`Compact`/`Balanced`/`Wide`), ukuran font (`S`/`M`/`L`/`XL`), dan **Zen Focus**.
- **YouTube IFrame Player Integration:** Click-to-seek pada baris mana pun, tombol `-3s` / `Play` / `+3s`, dan auto-follow highlight real-time.
- **Shadowing Controls:** Preset kecepatan (`0.75x`, `0.85x`, `1.0x`, `1.15x`, `1.25x`), **A–B Loop** otomatis antar kalimat, **Search in Transcript** dengan highlight & lompat hasil, serta keyboard shortcuts (`Space`, `[`, `]`, `/`).

### Phase 3 — Local GPU Whisper AI (Always-English Fallback)
- **Tanpa API Key (100% Lokal):** Otomatis mengekstrak audio via `yt-dlp` + `ffmpeg` lalu mentranskrip ke English dengan **`faster-whisper`** (CUDA GPU `int8_float16`, fallback otomatis ke CPU) saat video tidak punya subtitle English (misal video musik/Nightcore atau CC mati).
- **Live Progress & Cache:** Polling progress real-time `0%–100%`, toggle **Always English (Local AI Fallback)**, tombol manual **AI English**, serta cache lokal otomatis (`{video_id}__en__whisper_ai.json`).

### Phase 5 — Guided Shadowing Focus & Practice Workflow
- **Practice Starter Packs:** 4 kategori latihan siap klik di halaman awal (*Remote & Client Calls*, *Tech Interviews*, *Daily Podcast*, *Casual & Entertainment*) berisi 12 video English terverifikasi dengan durasi, badge sumber (`Manual`/`Auto`), dan WPM nyata.
- **History Tags & Filtering:** Beri label preset (`Freelance`, `Interview`, `Podcast`, `Entertainment`, `Music`) maupun tag kustom pada video di **Cached history** dan filter riwayat berdasarkan tag (tersimpan di `localStorage`).
- **Saved Difficult Lines:** Bookmark baris sulit langsung dari `TranscriptViewer` maupun `TeleprompterViewer`, lalu buka drawer **Saved lines** untuk cari, filter per video, copy 1 klik, atau lompat langsung (deep-seek) ke video dan detik tersebut.

---

## Cloudflare Live Deployment & Remote Tunnel ✅
Detail lengkap ada di [PLAN.md](./PLAN.md#phase-4--cloudflare-production-backend--remote-tunnel-).

- **Live URL:** `https://yt-transcript.ext-ompe.workers.dev`
- **Cloudflare Tunnel (`start.ps1 -Tunnel`):**
  - [x] Cloudflare Worker (`worker/index.ts`) otomatis mem-proxy `/api/*` ke `BACKEND_ORIGIN` (FastAPI lokal via `cloudflared`), lengkap dengan GPU **RTX 3050 Whisper AI**, bebas blokir bot YouTube, dan **background auto-mirror ke KV Cache** agar video yang sudah diekstrak tetap bisa dibuka dari HP/perangkat lain saat PC lokal sedang offline.
  - [x] CORS di `backend/main.py` mengizinkan `https://yt-transcript.ext-ompe.workers.dev` (+ env opsional `CORS_ALLOW_ORIGINS`), dan `.\start.ps1 -Tunnel` otomatis menyalakan tunnel + update secret `BACKEND_ORIGIN` via Wrangler.
- **Backlog Opsional:**
  - [ ] Opsi **Custom Backend URL** di UI (`localStorage`).
  - [ ] Selector model Whisper di UI (`small.en` / `medium.en` / `large-v3-turbo`) & integrasi synced lyrics (`LRCLIB`) untuk video musik standar.

---

## Prasyarat
- **Python 3.10+**
- **Node.js 18+** & **npm**

## Setup Awal (Sekali Saja)

### 1. Backend (FastAPI)
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\pip.exe install -r requirements.txt
```

### 2. Frontend (Next.js + Tailwind CSS + shadcn/ui)
```powershell
cd frontend
npm install
```

---

## Cara Menjalankan

### Opsi 1 — Satu Perintah via `start.ps1` (Direkomendasikan)
Dari folder root proyek (`yt-transcript`):
```powershell
.\start.ps1
```
Untuk menjalankan mode production (setelah `cd frontend; npm run build`):
```powershell
.\start.ps1 -Prod
```
Untuk menghubungkan web live Cloudflare (`https://yt-transcript.ext-ompe.workers.dev`) ke backend lokal + GPU Whisper AI via **Cloudflare Tunnel** (bisa diakses dari HP/perangkat lain):
```powershell
.\start.ps1 -Tunnel
```
Jika hanya ingin menyalakan backend FastAPI + Cloudflare Tunnel tanpa Next.js lokal (hemat RAM saat pakai web live):
```powershell
.\start.ps1 -Tunnel -BackendOnly
```
Untuk menyalakan backend + tunnel **otomatis tiap login Windows** (silent di background, aman saat baterai, auto-reconnect setelah sleep):
```powershell
.\autostart.ps1 -Install    # Pasang & langsung jalankan auto-start
.\autostart.ps1 -Status     # Cek status task, FastAPI lokal, live tunnel, & log terbaru
.\autostart.ps1 -Uninstall  # Hapus auto-start & hentikan tunnel background
```

Akses aplikasi:
- **Web App:** `http://localhost:3000`
- **FastAPI Swagger Docs:** `http://127.0.0.1:8000/docs`

Tekan `Ctrl+C` di terminal untuk menghentikan kedua server secara bersih.

### Opsi 2 — Manual di 2 Terminal Terpisah
Terminal 1 (Backend):
```powershell
cd backend
.\.venv\Scripts\uvicorn.exe main:app --host 127.0.0.1 --port 8000
```
Terminal 2 (Frontend):
```powershell
cd frontend
npm run dev
```

---

## API Endpoints (Backend Port 8000, diproxy lewat `/api/*` di Next.js)
- `GET /api/health` — Cek status server (`{"status": "ok"}`)
- `POST /api/transcript` — Ekstrak transkrip verbatim (`{ "url", "lang", "prefer_manual", "force_refresh" }`)
- `GET /api/history` — Daftar transkrip yang tersimpan di cache lokal (terbaru di atas)
- `DELETE /api/history/{video_id}` — Hapus cache transkrip untuk video tertentu

## Verifikasi & Testing
```powershell
# Backend unit & API tests
cd backend
.\.venv\Scripts\pytest.exe -v tests

# Frontend typecheck, lint & production build
cd frontend
npx tsc --noEmit
npm run lint
npm run build
```
