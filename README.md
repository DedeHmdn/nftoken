# NFToken

interaktif untuk [nftoken.comdev.cyou](https://nftoken.comdev.cyou/): generate token Netflix berdasarkan negara, lihat detail akun, ambil link login PC/Android/TV, dan konversi cookie Netflix menjadi token. Ditulis dengan Node.js murni, tanpa dependensi npm.

## Fitur

- Menu interaktif penuh, tanpa opsi command-line.
- Generate token per negara atau acak dari seluruh stok.
- Daftar negara diurutkan berdasarkan stok, pencarian kode atau nama negara, dan muat ulang daftar.
- Detail negara sebelum generate: stok, status ketersediaan, status alat, dan sisa kuota.
- Verifikasi hCaptcha otomatis lewat solver lokal; tanpa centang manual.
- Tampilan detail akun: email, paket, kualitas, masa aktif, profil, dan info akun lain dari server.
- Link login untuk PC, Android, dan TV.
- Konversi cookie dari tempelan langsung, file Netscape TSV, JSON, atau raw string.
- Penanganan timeout, EOF, Ctrl+C, HTTP 429, halaman verifikasi Vercel, dan input tidak valid.

## Kebutuhan

- Node.js 22 atau lebih baru.
- Chrome, Chromium, Edge, atau Brave. Chrome 137+ menghapus `--load-extension`; untuk versi itu gunakan Chromium atau Chrome for Testing.
- Tidak perlu tampilan grafis. Di Linux tanpa `DISPLAY`/`WAYLAND_DISPLAY`, browser dijalankan dalam mode headless; bila tampilan tersedia, jendela browser dibuka.
- Folder `extension/` (sudah disertakan di repo). Bisa diarahkan ke folder lain lewat `NFTOKEN_EXTENSION`.

Tidak ada `npm install`. Semua yang dipakai adalah modul bawaan Node.js.

## Pasang

```bash
git clone https://github.com/DedeHmdn/nftoken.git
cd nftoken
node nftoken.js
```

Tidak ada `npm install` dan tidak ada opsi command-line. Semua tindakan lewat nomor menu. Menjalankan dengan argumen akan ditolak:

```bash
node nftoken.js foo
# Jalankan tanpa argumen: node nftoken.js
```

## Menu

```
1. Generate Token
2. Convert Cookie
3. Keluar
```

### 1. Generate Token

Alur:

1. Pilih negara.
   - `1` sampai `10` memilih dari sepuluh negara dengan stok terbanyak.
   - `0` memilih negara acak dari seluruh stok.
   - Kode dua huruf (`ID`, `US`, `IN`) atau nama negara (`Indonesia`, `Brazil`) memilih langsung.
   - `r` memuat ulang daftar negara dari server.
2. Detail negara ditampilkan: stok, status, status alat, kuota. Negara dengan stok kosong atau alat nonaktif tidak bisa dipakai.
3. hCaptcha diselesaikan otomatis di browser yang dibuka CLI.
4. Token dibuat dan ditampilkan beserta link login.

Contoh keluaran:

```
━━━ Token #1 ━━━
Negara      : Indonesia · ID
Format      : netscape
Email       : user@example.com
Paket       : Premium
Kualitas    : 4K
Kedaluwarsa : 2027-01-01
Profil      : Profil 1, Profil 2

NFToken:
eyJ...

Link login:
  PC        : https://www.netflix.com/login?nftoken=...
  Android   : https://www.netflix.com/...
  TV        : https://www.netflix.com/...
```

Link PC memakai nilai dari server. Bila server tidak mengirim link PC, CLI membuat fallback `https://www.netflix.com/login?nftoken=<token>`.

### Verifikasi hCaptcha

Server memakai hCaptcha dengan site key `26283c72-d426-4f4a-9d68-0bf4ba6c2d8c`. Generate ditolak dengan HTTP 403 dan `requiresHCaptcha: true` sampai verifikasi selesai.

CLI menyelesaikannya tanpa centang manual:

1. Browser Chrome/Chromium dibuka dengan profil persisten di `~/.nftoken/browser` dan memuat folder `extension/`. Tanpa tampilan grafis, browser berjalan headless.
2. Extension solver mendaftarkan kunci gratisnya sendiri saat pertama kali dipasang, lalu menyelesaikan tantangan hCaptcha di halaman.
3. Sebelum tombol Generate diklik, CLI menambal `window.fetch` di halaman. Permintaan `/api/generate` milik halaman ditahan dan `hcaptchaToken` yang dikirim aplikasi ditangkap.
4. Token hCaptcha dipakai untuk memanggil `/api/generate` dari dalam sesi browser yang sama, lalu hasil SSE-nya diparse seperti biasa.

Profil browser dipertahankan antar-jalankan supaya kunci gratis extension tidak didaftarkan ulang setiap kali. Hapus `~/.nftoken/browser` bila ingin memulai dari profil bersih. Kunci gratis dibatasi 100 penyelesaian per hari dan ada batas tambahan per jaringan yang direset pukul 00:00 UTC.

Bila hCaptcha dinonaktifkan server, CLI langsung memanggil API tanpa membuka browser.

**Third-party:** solver hCaptcha memakai [NoneCap Extension](https://github.com/nonecap/nonecap-extension) v0.3.109, lisensi MIT, Copyright (c) 2026 NoneCap. Salinan lisensi ada di `extension/LICENSE`. Extension ini pihak ketiga dan dapat berubah sewaktu-waktu; bila pengembangannya berhenti, alur otomatis ikut berhenti.

### 2. Convert Cookie

Tiga format masukan:

- Raw string: `NetflixId=...; SecureNetflixId=...`
- Netscape TSV (hasil ekspor cookie browser)
- JSON array cookie

Dua cara memasukkan:

1. Tempel langsung. Akhiri dengan satu baris kosong. Baris berisi `.` pada input pertama membatalkan.
2. Baca dari file. Path boleh diapit tanda kutip. Ukuran file dibatasi 2 MB.

Konversi tidak memerlukan hCaptcha. Cookie yang tidak valid atau kedaluwarsa menghasilkan pesan dari server.

## Batas dan perilaku server

- Daftar negara di-cache selama 5 menit di dalam proses; pilih `r` untuk memuat ulang.
- Kuota dari server ditampilkan apa adanya. Generate tetap bisa ditolak walaupun kuota lokal tersisa.
- Permintaan dibatasi per alamat IP: negara 35, konfigurasi hCaptcha 30, generate 6, konversi 10 per jendela waktu. CLI menampilkan pesan HTTP 429 bila terkena.
- Stok dan jumlah akun berubah mengikuti server, bukan nilai statis di CLI.
- Token adalah kredensial akun. Perlakukan seperti password.

## Troubleshooting

**HTTP 429** — terlalu banyak permintaan. Tunggu jendela waktu berikutnya, lalu coba lagi.

**"Situs mengembalikan halaman verifikasi"** — checkpoint Vercel menolak permintaan. CLI memakai cipher TLS Chrome dan ALPN HTTP/1.1 agar lolos; bila tetap muncul, coba lagi beberapa saat kemudian.

**"Modul solver hCaptcha tidak ditemukan"** — folder `extension/` hilang. Salin ulang dari repo, atau set `NFTOKEN_EXTENSION` ke folder extension yang valid (harus berisi `manifest.json`).

**Solver tidak aktif di Chrome 137+** — Chrome branded menghapus `--load-extension`. Pasang Chromium atau Chrome for Testing, lalu set `CHROME_PATH` ke binary itu.

**"Profil browser sedang dipakai proses lain"** — ada jendela Chromium NFToken yang masih terbuka. Tutup jendela itu, lalu ulangi.

**"hCaptcha tidak selesai"** — extension gagal menyelesaikan tantangan. Kuota gratis solver mungkin habis; batas per jaringan direset pukul 00:00 UTC. Bila berulang, hapus `~/.nftoken/browser` agar extension mendaftar ulang.

**Kuota solver habis** — kunci gratis dibatasi 100 penyelesaian per hari ditambah batas per jaringan, reset pukul 00:00 UTC.

**Cookie ditolak** — `NetflixId`/`SecureNetflixId` salah, kedaluwarsa, atau diblokir Netflix. Konversi hanya membaca cookie yang masih hidup.

**Browser tidak mau dibuka sebagai root** — CLI menambahkan `--no-sandbox` dan `--disable-dev-shm-usage` hanya saat berjalan sebagai root di Linux.

## Struktur

```
nftoken/
├── nftoken.js    CLI, klien HTTP, alur menu, solver hCaptcha
├── extension/    NoneCap Extension (MIT), solver hCaptcha
├── package.json  metadata, tanpa dependensi
├── README.md
├── LICENSE
└── .gitignore
```

## Lisensi

MIT untuk CLI. Lihat `LICENSE`.

Folder `extension/` adalah [NoneCap Extension](https://github.com/nonecap/nonecap-extension), lisensi MIT, Copyright (c) 2026 NoneCap. Teks lisensinya ada di `extension/LICENSE`.
