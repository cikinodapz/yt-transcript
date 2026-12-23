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
- **Split-Screen Studio & Reader Mode:** Pindah cepat antara tampilan *Shadowing Studio* (player + transkrip sinkron) dan *Reader / Copy Mode* (lebar penuh).
- **YouTube IFrame Player Integration:** Click-to-seek pada baris mana pun, tombol `-3s` / `Play` / `+3s`, dan auto-follow highlight real-time.
- **Shadowing Controls:** Preset kecepatan (`0.75x`, `0.85x`, `1.0x`, `1.15x`, `1.25x`), **A–B Loop** otomatis antar kalimat, **Search in Transcript** dengan highlight & lompat hasil, serta keyboard shortcuts (`Space`, `[`, `]`, `/`).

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
