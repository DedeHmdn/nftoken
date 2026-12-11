# NFToken CLI

CLI interaktif untuk [nftoken.comdev.cyou](https://nftoken.comdev.cyou/): generate token Netflix berdasarkan negara, lihat detail akun, ambil link login PC/Android/TV, dan konversi cookie Netflix menjadi token. Ditulis dengan Node.js murni, tanpa dependensi npm.

## Fitur

- Menu interaktif penuh, tanpa opsi command-line.
- Generate token per negara atau acak dari seluruh stok.
- Daftar negara diurutkan berdasarkan stok, pencarian kode atau nama negara, dan muat ulang daftar.
- Detail negara sebelum generate: stok, status ketersediaan, status alat, dan sisa kuota.
- Verifikasi hCaptcha sekali, lalu grace token dipakai ulang sampai kedaluwarsa.
- Tampilan detail akun: email, paket, kualitas, masa aktif, profil, dan info akun lain dari server.
- Link login untuk PC, Android, dan TV.
- Konversi cookie dari tempelan langsung, file Netscape TSV, JSON, atau raw string.
- Penanganan timeout, EOF, Ctrl+C, HTTP 429, halaman verifikasi Vercel, dan input tidak valid.

## Kebutuhan

- Node.js 22 atau lebih baru.
- Chrome, Chromium, Edge, atau Brave untuk alur verifikasi hCaptcha otomatis.
- Tampilan grafis (X11/Wayland di Linux) untuk membuka browser. Tanpa tampilan, verifikasi dilakukan manual lewat browser lain.

Tidak ada `npm install`. Semua yang dipakai adalah modul bawaan Node.js.

## Menjalankan

```bash
cd /root/nftoken
node nftoken.js
```

Atau:

```bash
npm start
```

Argumen apa pun ditolak:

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
3. Verifikasi hCaptcha bila diaktifkan server.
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

Dua jalur yang disediakan CLI:

**A. Browser otomatis** (Chrome/Chromium dan tampilan grafis tersedia)

1. CLI membuka jendela browser baru menuju situs.
2. CLI menekan tombol Generate Token; modal hCaptcha muncul.
3. Selesaikan centang "Aku manusia" dan tantangan hCaptcha yang muncul.
4. Setelah hCaptcha selesai, aplikasi situs menyimpan grace token di `sessionStorage`. CLI menangkapnya, menutup browser, lalu memanggil API sendiri.
5. Grace token disimpan di `~/.nftoken/grace.json` dengan permission `600` dan dipakai ulang pada generate berikutnya selama masih berlaku (dikurangi margin 5 detik).

**B. Manual** (tanpa tampilan grafis atau browser tidak ditemukan)

1. Buka `https://nftoken.comdev.cyou/` di browser.
2. Klik Generate Token, selesaikan hCaptcha.
3. Buka DevTools (F12) > Console, jalankan:

   ```js
   copy(sessionStorage.getItem("nftoken_hcaptcha_grace"))
   ```

4. Tempel hasilnya di prompt CLI. JSON lengkap `{"token":"...","expiresAt":...}` maupun token saja diterima.

Grace token yang ditolak server dihapus otomatis, lalu CLI meminta verifikasi ulang.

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

**"Tidak ada tampilan grafis untuk membuka browser"** — jalankan dari sesi desktop, atau pakai jalur manual dengan menempel grace token.

**"Grace token tidak valid"** — token sudah kedaluwarsa atau tidak cocok. Verifikasi ulang lewat browser.

**Cookie ditolak** — `NetflixId`/`SecureNetflixId` salah, kedaluwarsa, atau diblokir Netflix. Konversi hanya membaca cookie yang masih hidup.

**Browser tidak mau dibuka sebagai root** — CLI menambahkan `--no-sandbox` dan `--disable-dev-shm-usage` hanya saat berjalan sebagai root di Linux.

## Struktur

```
nftoken/
├── nftoken.js    CLI, klien HTTP, alur menu, verifikasi hCaptcha
├── package.json  metadata, tanpa dependensi
├── README.md
├── LICENSE
└── .gitignore
```

## Lisensi

MIT. Lihat `LICENSE`.
