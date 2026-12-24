# Planning: YouTube Transcript Extractor untuk English Shadowing (Web App — Strict Verbatim)

## 1. Tujuan & Prinsip Utama
Membangun **Web App** khusus untuk mengekstrak transkrip YouTube demi latihan **English Shadowing** secara maksimal dengan prinsip utama:

> **Strict Verbatim Rule (0% Perubahan Kata):**
> Sistem **tidak boleh** memparafrase, meringkas, menghapus, atau mengubah satu kata pun dari apa yang diucapkan pembicara di video. Tidak ada LLM yang menulis ulang teks transkrip. Semua kata harus murni berasal dari ucapan asli pembicara dengan akurasi setinggi mungkin, berapa pun durasi videonya.

---

## 2. Format Output Target
Format default mengikuti persis struktur yang dibutuhkan untuk shadowing dan siap di-copy 1 klik:

```text
Berikut adalah transkrip lengkap dari video tersebut untuk keperluan shadowing Anda:
0:00 Hello everyone and welcome to my easy
0:02 English podcast, your daily English
0:05 immersion where we talk about the same
0:07 topics we discuss in our speaking
0:09 program classes. So in this episode I
0:13 want to talk about trips because I have
0:16 two important trips coming up in October
0:19 and in December and January. So, I'm
0:22 really excited and I want to tell you
0:25 guys about it, about the activities and
0:29 everything. So, in October, we are going
0:31 to the south of Argentina because I'm
0:35 traveling with my boyfriend and my
0:38 boyfriend's family. We have a wedding
0:41 party. So, we'll probably travel like
```

### Aturan Strict Formatting
- **Timestamp:**
  - Video `< 1 jam` → `M:SS` (`0:00`, `0:02`, `12:48`).
  - Video `>= 1 jam` → `H:MM:SS` (`1:00:05`, `1:45:22`).
- **Pembersihan Teknis Saja (Tanpa Ubah Kata):**
  - Hanya decode entitas HTML (`&#39;` → `'`, `&quot;` → `"`, `&amp;` → `&`) dan rapikan newline internal bawaan XML YouTube menjadi satu baris per timestamp.
  - **Tidak ada** koreksi grammar otomatis atau penulisan ulang kalimat.
  - Opsi toggle terpisah untuk mempertahankan atau menyembunyikan penanda non-ucapan seperti `[Music]` / `[Applause]` (default: dipertahankan apa adanya atau sesuai toggle user).

---

## 3. Arsitektur & Strategi Akurasi Maksimal

Untuk memastikan kata-kata yang didapat **seakurat mungkin sesuai ucapan asli pembicara** dan **tidak pernah terpotong** (meski video berdurasi 2–4 jam), ekstraksi menggunakan sistem bertingkat (*Accuracy-First Pipeline*):

```mermaid
flowchart TD
    U[User Paste Link YouTube di Web App] --> P[URL Parser -> Ekstrak video_id]
    P --> C{Ada di Cache Lokal?}
    C -- Ya --> F[Strict Verbatim Formatter]
    C -- Tidak --> M{Cek Track Subtitle YouTube}
    M -- 1. Manual Caption Tersedia --> T1[Ambil Manual Caption\nAkurasi Tertinggi & Instan]
    M -- 2. Hanya Auto-Caption --> T2[Ambil Auto-Caption YouTube\n+ Tampilkan Badge Info]
    M -- 3. Tidak Ada Subtitle --> T3[Phase 3: Direct Audio STT\nWhisper Large-v3]
    T1 --> S[Simpan Cache Lokal]
    T2 --> S
    T2 -. Opsional: User Klik\n'High-Accuracy Audio Mode' .-> T3
    T3 --> S
    S --> F --> O[Tampilkan di Web App\nCopy 1-Klik / Download / Shadowing]
```

### Hierarki Sumber Akurasi
1. **Prioritas 1 — Manual Caption (Creator Subtitle):** Biasanya diunggah langsung oleh pembuat video/podcast sehingga kata-kata, ejaan nama/istilah, dan tanda bacanya paling presisi.
2. **Prioritas 2 — Auto-Generated Caption (YouTube ASR):** Cepat, gratis, utuh 100% tanpa batas durasi. UI akan menampilkan badge `Auto-generated` agar user tahu sumbernya.
3. **Prioritas 3 — Direct Audio Transcription / Whisper (Phase 3 — High-Accuracy Fallback & Upgrade):**
   - Otomatis dipakai jika video tidak punya subtitle sama sekali, **atau** bisa dipilih manual jika auto-caption YouTube terasa kurang akurat menangkap aksen/istilah pembicara.
   - Mengunduh audio asli via `yt-dlp` lalu ditranskrip langsung dari suara pembicara menggunakan Whisper (`large-v3` / `faster-whisper`) secara strict verbatim dengan timestamp presisi.

---

## 4. Tech Stack (Web App — Final)

- **Frontend:** **Next.js (App Router)** + TypeScript + Tailwind CSS + **shadcn/ui**
  - Komponen UI modern, rapi, dan konsisten dari `shadcn/ui` (`Input`, `Button`, `Card`, `Badge`, `Select`, `Switch`, `ScrollArea`, `Tabs`, `Tooltip`, `Sonner/Toast`, `Sheet`).
  - Mendukung ribuan baris transkrip video panjang tanpa lag, serta bisa pakai API rewrite/proxy Next.js ke FastAPI agar komunikasi backend mulus.
- **Backend:** Python **FastAPI** + Uvicorn
  - **Primary Extractor:** `youtube-transcript-api` (stabil untuk mengambil track manual & auto-caption beserta daftar bahasa dan timestamp eksak).
  - **Metadata & Backup Extractor:** `yt-dlp` (mengambil judul video, nama channel, durasi asli, dan nantinya audio untuk Whisper).
- **Penyimpanan Lokal:** Cache file JSON (atau SQLite) berdasarkan `video_id + language + source_mode` supaya video yang sama langsung terbuka instan dan menghindari rate-limit YouTube.

---

## 5. Roadmap Pengembangan

### Phase 1 — Core Web App MVP (Strict Verbatim Extract & Copy) ✅
- [x] **URL Input Bar:** Mendukung semua format link YouTube (`watch?v=`, `youtu.be/`, `shorts/`, `live/`, link dengan `&t=` atau `&list=`).
- [x] **Smart Track Selection:** Otomatis memilih English Manual terlebih dahulu → English Auto-generated → dropdown untuk pindah ke bahasa/track lain yang tersedia di video.
- [x] **Accuracy & Source Badge:** Menampilkan dengan jelas sumber transkrip (`Manual Caption`, `Auto-Generated`, `Whisper AI`) beserta info video: Judul, Channel, Durasi, Jumlah Baris, Total Kata, dan estimasi **WPM (Words Per Minute)**.
- [x] **Verbatim Transcript Viewer:**
  - Tampilan per baris timestamp persis seperti contoh target (`0:00 ...`).
  - Toggle tampilan: **Dengan Timestamp (Default)** vs **Teks Murni (Tanpa Timestamp)**.
  - Toggle opsional untuk menyertakan header pembuka (`Berikut adalah transkrip lengkap...`) saat copy atau langsung mulai dari `0:00`.
  - Toggle tampil/sembunyikan tag non-ucapan (`[Music]`, `[Applause]`).
- [x] **1-Click Copy & Export:**
  - Tombol **Copy All** (langsung salin plek ketiplek seluruh isi transkrip ke clipboard).
  - Tombol **Copy per Bagian / Range Timestamp** (misal hanya ingin copy menit `0:00` sampai `5:00` untuk 1 sesi latihan).
  - Tombol **Download `.txt` dan `.md`**.
- [x] **Local History & Cache:** Daftar video yang pernah diekstrak tersimpan di sidebar/drawer agar bisa dibuka ulang kapan saja untuk latihan rutin.

### Phase 2 — Interactive Shadowing Studio (Belajar Lebih Maksimal) ✅
- [x] **Customizable Shadowing Layouts (5 Preset + Zen Focus):** `Split Left`, `Split Right`, `Theater`, `Teleprompter` (karaoke spotlight + `↑`/`↓` + `Loop This Line`), `Mini Float` (floating corner player + audio-only collapse), rasio split (`Compact`/`Balanced`/`Wide`), ukuran font (`S`/`M`/`L`/`XL`), dan **Zen Focus** — ganti layout tanpa mereset video!
- [x] **Click-to-Seek:** Klik baris timestamp mana pun → video langsung melompat tepat ke detik tersebut.
- [x] **Auto-Follow Highlight:** Baris yang sedang diucapkan pembicara otomatis tersorot (*highlight*) secara real-time mengikuti player.
- [x] **Shadowing Controls:**
  - Tombol cepat kecepatan putar: `0.75x`, `0.85x`, `1.0x`, `1.15x`, `1.25x`.
  - **A-B Loop:** Pilih baris awal (A) dan baris akhir (B) untuk mengulang-ulang potongan kalimat yang sama otomatis sampai pelafalan fasih.
  - **Search In Transcript:** Cari kata/kalimat tertentu langsung di dalam transkrip panjang.

### Phase 3 — High-Accuracy Audio Fallback (Local GPU Whisper STT) ✅
- [x] Ekstrak audio asli video via `yt-dlp` (dengan `js_runtimes: node/deno` + `ejs:github`) + decode 16 kHz via `ffmpeg` untuk:
  1. Video yang tidak menyediakan subtitle English (hanya bahasa lain seperti Indo/Spanyol pada video musik/Nightcore) atau CC dimatikan.
  2. Tombol manual **"AI English"** kapan saja di kartu video.
- [x] Integrasi lokal **`faster-whisper`** dengan akselerasi **NVIDIA CUDA GPU** (`int8_float16`, teruji di RTX 3050 4GB) + auto-fallback CPU, toggle **Always English (Local AI Fallback)**, background job polling progress `0%–100%`, dan cache lokal `{video_id}__en__whisper_ai.json`.

### Phase 4 — Cloudflare Production Backend & Remote Tunnel 🚧
Status saat ini: Frontend + Cloudflare Worker + KV Cache sudah live di `https://yt-transcript.ext-ompe.workers.dev` dan sudah terhubung ke backend FastAPI lokal via **Cloudflare Tunnel (`cloudflared` + `BACKEND_ORIGIN`)**, lengkap dengan **auto-mirror ke KV Cache** agar transkrip yang sudah pernah diekstrak tetap bisa dibaca saat PC lokal sedang offline.

**Progres & Backlog Selanjutnya:**
- [x] **Cloudflare Tunnel (`cloudflared`) ke Backend FastAPI Lokal:**
  - Env/secret `BACKEND_ORIGIN` (plus opsional `BACKEND_TOKEN`) di Cloudflare Worker (`worker/index.ts`) mem-proxy seluruh `/api/*` di `https://yt-transcript.ext-ompe.workers.dev` ke backend FastAPI lokal saat tunnel aktif, dengan fallback otomatis ke KV Cache & pesan status rapi saat tunnel offline.
  - Akses dari HP/perangkat lain lewat URL live `workers.dev` kini memakai IP residential (bebas blokir bot YouTube) dan akselerasi GPU **RTX 3050 Whisper AI**, serta otomatis menyalin hasil transkrip ke Cloudflare KV di background (`ctx.waitUntil`).
  - CORS di `backend/main.py` sudah mengizinkan `https://yt-transcript.ext-ompe.workers.dev` (plus env `CORS_ALLOW_ORIGINS`), dan `start.ps1 -Tunnel` (serta `-BackendOnly`, `-Port`, `-SkipWorkerSync`) otomatis menjalankan backend + `cloudflared` + sinkronisasi secret `BACKEND_ORIGIN` dalam 1 perintah.
- [x] **Windows Auto-Start (`autostart.ps1`):**
  - Scheduled Task `VerbatimYTTranscriptTunnel` otomatis menyalakan backend + `cloudflared` + sync `BACKEND_ORIGIN` 10 detik setelah login Windows (silent tanpa flash terminal, aman saat baterai, tunggu Wi-Fi otomatis, auto-restart setelah sleep).
- [ ] **Custom Backend URL Setting (Opsional di UI):**
  - Pengaturan kecil di UI web live untuk memilih/mengisi custom backend endpoint (jika user self-host backend di VPS/tunnel pribadi) dengan penyimpanan di `localStorage`.
- [ ] **Cloud Whisper / Alternative Backend (Opsional untuk 24/7 Tanpa PC Nyala):**
  - Evaluasi opsi backend 24/7 (VPS residential / proxy legal + Groq Whisper API `whisper-large-v3-turbo` opsional) bila ingin link live jalan penuh meski PC lokal mati.
- [ ] **Enhancement Shadowing & Musik (Backlog):**
  - Pilihan model Whisper langsung dari UI (`small.en` cepat vs `medium.en` / `large-v3-turbo` lebih akurat).
  - Opsional lookup synced lyrics (`LRCLIB`) khusus lagu non-Nightcore.

### Phase 5 — Guided Shadowing Focus & Practice Workflow ✅
Tujuan: memberi arah latihan yang jelas agar aplikasi tidak sekadar kotak paste URL kosong, tetap **100% Strict Verbatim** tanpa mengubah kata pembicara.

**Rekomendasi Fokus Latihan (70/30 Split):**
- **70% Track Kerja / Freelance & Remote Tech:** client calls, briefing scope, product walkthrough, tech interview, dan podcast developer (kosakata langsung terpakai untuk meeting & negosiasi).
- **30% Track Casual / Entertainment:** podcast obrolan santai, vlog, wawancara natural, dan review (melatih *connected speech*, intonasi, ritme, dan filler natural agar konsisten latihan).

**Fitur Terimplementasi:**
- [x] **Curated Topic Packs / Starter Picks (di halaman awal):**
  - 4 paket topik siap klik (*Remote & Client Calls*, *Tech Interviews*, *Daily Podcast*, dan *Casual & Entertainment*) berisi 12 video English terverifikasi live via API lokal.
  - Setiap video starter menampilkan thumbnail, durasi nyata, source badge (`Manual`/`Auto`), kecepatan bicara nyata (WPM), dan catatan fokus latihan agar user bisa langsung mulai shadowing tanpa bingung mencari link dulu.
- [x] **Tag / Kategori di History (`Practice Lists`):**
  - User dapat memberi label kategori preset (`Freelance`, `Interview`, `Podcast`, `Entertainment`, `Music`) maupun tag kustom (maks. 24 karakter, case-insensitive dedupe) pada video di History serta memfilter riwayat per kategori (tersimpan lokal di `localStorage` secara SSR-safe).
- [x] **Saved Difficult Lines (Bookmark Kalimat Susah):**
  - Tombol bookmark pada setiap baris di `TranscriptViewer` dan spotlight card di `TeleprompterViewer`, tersimpan lokal di `localStorage` lengkap dengan `video_id` + timestamp + teks verbatim asli 100%.
  - Drawer **Saved lines** dengan pencarian, filter per video, 1-click Copy/Remove, dan deep-seek instan (lompat langsung ke video & detik tersebut, termasuk lintas video).
- [ ] **Practice Focus Filter / Positioning (Opsional jika dipublikasikan):**
  - Menentukan apakah Verbatim tetap personal multi-track atau difokuskan ke niche spesifik (misal *English Shadowing untuk Developer & Freelancer*).

---

## 6. Struktur Folder Proyek

```text
yt-transcript/
├── PLAN.md
├── backend/
│   ├── main.py                  # FastAPI app, CORS, routing API
│   ├── requirements.txt         # fastapi, uvicorn, youtube-transcript-api, yt-dlp, pydantic
│   ├── models/
│   │   └── schemas.py           # Request/Response schemas
│   ├── services/
│   │   ├── youtube_parser.py    # Ekstrak & validasi video_id dari segala format URL
│   │   ├── transcript.py        # Fetch manual/auto caption + strict cleaning (zero word change)
│   │   ├── metadata.py          # Ambil judul, channel, durasi video
│   │   ├── formatter.py         # Format M:SS / H:MM:SS, header builder, kalkulasi WPM
│   │   └── cache.py             # Cache JSON lokal per video_id & track
│   └── cache/                   # Folder cache lokal (masuk .gitignore)
└── frontend/
    ├── package.json
    ├── next.config.ts           # Proxy/rewrites /api/* -> FastAPI backend
    ├── components.json          # Konfigurasi shadcn/ui
    └── src/
        ├── app/
        │   ├── layout.tsx       # Root layout + Toaster (sonner)
        │   ├── globals.css      # Tailwind + theme tokens shadcn/ui
        │   └── page.tsx         # Halaman utama YouTube Transcript Extractor
        ├── types/
        │   └── transcript.ts
        ├── lib/
        │   ├── utils.ts         # Helper cn() bawaan shadcn/ui
        │   └── api.ts           # Client fetch ke backend FastAPI
        └── components/
            ├── ui/              # Komponen shadcn/ui (button, input, card, badge, select, switch, scroll-area, sheet, tabs, dll.)
            ├── UrlInputBar.tsx        # Input URL + tombol Extract + track selector
            ├── VideoMetaCard.tsx      # Info video, badge akurasi, durasi, total kata, WPM
            ├── ExportToolbar.tsx      # Copy 1-klik, filter range, toggle format, download .txt/.md
            ├── TranscriptViewer.tsx   # Render daftar timestamp verbatim + search + copy range
            ├── HistorySidebar.tsx     # Riwayat transkrip tersimpan (Sheet/Sidebar)
            └── ShadowingPlayer.tsx    # (Phase 2) Embed YouTube + click-to-seek + A-B loop
```

---

## 7. API Contract (Phase 1)

### `POST /api/transcript`
Mengambil transkrip lengkap verbatim dari URL YouTube.

**Request:**
```json
{
  "url": "https://www.youtube.com/watch?v=xxxxxxxxxxx",
  "lang": "en",
  "prefer_manual": true
}
```

**Response:**
```json
{
  "video_id": "xxxxxxxxxxx",
  "title": "Easy English Podcast - Upcoming Trips",
  "channel": "Easy English",
  "duration_seconds": 912,
  "language": "en",
  "language_name": "English",
  "source_type": "manual",
  "available_tracks": [
    { "code": "en", "name": "English", "is_generated": false },
    { "code": "en", "name": "English (auto-generated)", "is_generated": true }
  ],
  "stats": {
    "segment_count": 310,
    "word_count": 2145,
    "estimated_wpm": 141
  },
  "segments": [
    { "start": 0.0, "duration": 2.4, "timestamp": "0:00", "text": "Hello everyone and welcome to my easy" },
    { "start": 2.4, "duration": 2.8, "timestamp": "0:02", "text": "English podcast, your daily English" }
  ]
}
```

### `GET /api/history` & `DELETE /api/history/{video_id}`
Mengelola daftar transkrip yang sudah pernah disimpan di cache lokal.

---

## 8. Penanganan Edge Cases (Menjaga Akurasi & Stabilitas)
| Kasus | Penanganan |
|---|---|
| Video memiliki Manual Caption dan Auto-Caption sekaligus | Selalu prioritaskan **Manual Caption** terlebih dahulu agar kata-kata & ejaan paling akurat. |
| Video hanya punya Auto-Caption | Tampilkan tetap 100% verbatim apa adanya + badge `Auto-Generated`, dan siapkan upgrade ke Whisper di Phase 3. |
| Video berdurasi panjang (1–4 jam) | Format timestamp otomatis beralih ke `H:MM:SS` dan render frontend dibuat ringan tanpa memotong satu baris pun. |
| Link YouTube beragam (`youtu.be`, `shorts`, `live`, ada parameter playlist/waktu) | Parser khusus mengekstrak `video_id` 11 karakter secara presisi. |
| Entitas HTML (`&#39;`, `&quot;`, `&amp;`) & newline acak | Di-decode dan dirapikan hanya pada level karakter teknis—**tidak menyentuh substansi kata**. |
| Video tanpa subtitle / private / restricted | Pesan error yang informatif di UI (dan diarahkan ke Whisper Fallback saat Phase 3 aktif). |
| Akses berulang video yang sama | Disajikan langsung dari cache lokal agar instan dan tidak kena batasan request YouTube. |

---

## 9. Status Proyek Saat Ini
- **Bentuk Aplikasi:** Web App (**Next.js App Router + TypeScript + Tailwind CSS + shadcn/ui** + **Python FastAPI** + **Cloudflare Workers**).
- **Kebijakan Akurasi:** **Strict Verbatim (0% Perubahan Kata)** — tidak ada LLM yang menulis ulang teks.
- **Selesai:** Phase 1 (Core MVP), Phase 2 (Interactive Shadowing Studio + 5 Customizable Layouts & Zen Focus), Phase 3 (Local GPU Whisper AI English Fallback), Phase 4 Poin 1 (**Cloudflare Tunnel `cloudflared` + `BACKEND_ORIGIN` proxy + auto-mirror KV cache + `start.ps1 -Tunnel` + `autostart.ps1`**), Phase 5 (**Guided Shadowing Focus**: Curated Topic Packs dengan 12 video starter terverifikasi, Tag/Kategori History, dan Saved Difficult Lines drawer dengan deep-seek), serta audit & pembersihan UI (`antislop`, WCAG AA contrast, keyboard/mobile, Theater/Split auto-scroll, History scroll).
- **Planned / Backlog:** Custom Backend URL setting di UI, backend 24/7 (VPS/Groq Whisper), selector model Whisper di UI, `LRCLIB` synced lyrics, dan positioning opsional jika dipublikasikan.
