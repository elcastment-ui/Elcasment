# Web Elcastment: Daftar, Login, Area Pelanggan & Admin

Satu web di Vercel yang menggantikan halaman web app Google Apps Script (GAS) untuk **pendaftaran** dan **konfirmasi pembayaran**, ditambah **login** dengan dua peran: Admin dan Pelanggan.

- **Data** tetap di Google Sheets (dua file: Billing_System dan Onboarding). Vercel membaca dan menulis langsung lewat Google Sheets API.
- **Email** dikirim dari Gmail Elcastment (App Password).
- **GAS tetap dipakai** untuk jadwal otomatis (tagihan tanggal 25, suspend tanggal 5) dan tombol verifikasi di Telegram. Hanya *halaman* GAS yang tidak dipakai lagi.

## Isi web

| Halaman | Untuk | Fungsi |
|---|---|---|
| `/` | Publik | Beranda lama. Tombol Daftar/Pilih Paket kini ke `/daftar`, ditambah tombol **Masuk** |
| `/daftar` | Publik | Form pendaftaran → baris `Pending` di Onboarding_Master + email tagihan + Telegram |
| `/konfirmasi?id=...` | Publik | Konfirmasi bayar dengan **User ID** (pelanggan, bisa pilih 1/3/6/9/12 bulan) atau **Registration ID** (pendaftar baru) |
| `/masuk` | Semua | Login dengan kode 6 angka yang dikirim ke email (tanpa password) |
| `/akun` | Pelanggan | Status layanan & tanggal aktif, peringatan jatuh tempo, Bayar/Perpanjang, riwayat pembayaran, status konfirmasi |
| `/admin` | Admin | Lihat tabel menu Admin di bawah |

### Menu Admin

| Menu | Isi |
|---|---|
| **Ringkasan** | Pendapatan bulan ini, grafik pendapatan 6 bulan (dari Payment_History), pelanggan aktif per layanan, daftar *perlu perhatian* (jatuh tempo / lewat batas suspend) |
| **Verifikasi** | Setujui 1–12 bulan (pratinjau Paid Until baru) atau tolak; aktifkan kembali pelanggan Suspend |
| **Pendaftar** | Isi link/akun → aktifkan & kirim email; otomatis masuk Billing_Master dan mengurangi slot |
| **Pelanggan** | Cari & filter, ubah status, ubah Paid Until, **edit nama/email/iuran**, **tambah pelanggan manual** (tanpa email) |
| Lainnya → **Layanan & Harga** | Ubah harga (opsional terapkan ke pelanggan aktif), **buka/tutup** pendaftaran, **slot** tersedia, QRIS khusus, isi email akses; **tambah layanan baru** |
| Lainnya → **Log Aktivitas** | 150 aksi admin terakhir (sheet `Web_Log`) |
| Lainnya → **Pengaturan** | Mode suspend otomatis GAS (uji coba / aktif), link QRIS utama, daftar admin |

## Revisi V3.4: Domain utama www.elcastment.site di semua link
- Semua link (email, WhatsApp pengingat, QRIS, Bayar Tagihan, Midtrans) memakai **https://www.elcastment.site**. `SITE_URL` kosong atau masih `*.vercel.app` otomatis diganti domain utama; tidak ada lagi alamat cadangan lama di kode.
- `vercel.json`: halaman di `elcastment.vercel.app` dialihkan permanen (308) ke `www.elcastment.site`, sehingga link lama di email/WA yang sudah terkirim tetap sampai ke domain baru. `/api/*` tidak dialihkan agar webhook & GAS lama tetap jalan.
- GAS V3.5: `situs_()` memakai domain utama bila SiteURL kosong/alamat lama; link FAQ & Ketentuan di semua template email GAS diganti ke domain baru.

## Revisi V3.3: Ubah layanan pelanggan & tolak pendaftaran
- **Pelanggan → (buka kartu) → Layanan pelanggan**: centang layanan yang dipakai (tambah/kurangi). Iuran otomatis = jumlah harga layanan (boleh diubah). Paid Until tetap; iuran baru berlaku tagihan berikutnya. Slot layanan yang ditambah dicek (bisa dipaksa dengan centang "Tambahkan walau slot penuh"). Layanan yang dilepas memicu notifikasi slot kosong. Telegram 🔁 UBAH LAYANAN. Akses layanan baru tetap dikirim manual.
- **Pendaftar**: tombol **Tolak** di setiap kartu, centang beberapa lalu **Tolak n**, tombol "Pilih yang ganda (sisakan terbaru)", label **Ganda** / "Terbaru dari n" untuk email + layanan yang sama. Alasan (opsional) dicatat di kolom Log; status jadi Batal; tidak ada email ke pendaftar; slot yang dipesan kosong lagi.
- Aksi API baru: `ubah_layanan`, `tolak_pendaftar`.

## Revisi V3.2: Gambar email selalu tampil
- Logo dan QRIS di email web **ditempel langsung di email** (lampiran inline `cid:`), tidak lagi diambil dari URL situs saat email dibuka. Gambar tetap tampil walau SITE_URL salah tulis, domain sedang pindah, atau aplikasi email memblokir gambar luar. QRIS bernominal dibuat di server (nominal + kode unik sama seperti sebelumnya).
- `SITE_URL` dirapikan otomatis: tanpa tanda kutip/spasi, `https://` ditambahkan bila lupa, path di belakang dibuang.
- GAS V3.4 (`code.gs`): semua email GAS lewat `kirimEmail_()`, yang mengunduh gambar (logo, QRIS) lalu menempelkannya inline (`inlineImages`). SiteURL di Settings juga dirapikan otomatis.

## Revisi V3.1: Rombak Beranda
Urutan Beranda: Banner utama → kartu menu → **Gabung bersama Keluarga Elcastment** → **Yang kamu dapatkan** (5 manfaat, klik untuk ilustrasi & penjelasan) → **Cara berlangganan** (2 jalur: Slot tersedia / Slot penuh-PO) → Tentang Kami → Nilai Utama → **Karya lain dari Eltic** (Rinciarta) → **Layanan pembayaran** (GoPay Merchant, Midtrans) & **Keluarga besar Elmirats** (Eltic, Elcastment, Elgrava).
- Data dinamis: daftar layanan di "Gabung" = layanan yang dibuka di Admin; contoh "Hemat biaya" = harga resmi ÷ kuota grup dari Admin (utama Netflix).
- Section Eltic: blok "Layanan Elmirats Group" (aplikasi, website, desain grafis, percetakan digital: banner, stiker, seminar kit, gift kit, hampers) dengan tombol WhatsApp ke nomor Elmin.
- Footer: "Headquarters" (Adrilianto Group, Aceh Singkil) dan "Jakarta".
- Logo baru: `logo-eltic.webp`, `logo-elgrava.webp`, `logo-midtrans.webp`, `logo-gopay-merchant.webp`.
- Desain & ilustrasi orisinal Elcastment (navy/oranye), bukan salinan situs lain.

## Revisi V3.0: Banner promo Beranda, iCloud+ Pre-Order, Rinciarta
- **Banner utama di paling atas Beranda** (lebar penuh, menggantikan hero): slide 1 hero "Kepercayaan & Kenyamanan Streaming", lalu Canva, iCloud+, Rinciarta. Pindah tiap 6 detik (geser 0,7 detik), bisa digeser jari/tombol/titik/panah keyboard. Tinggi banner mengikuti slide yang sedang tampil (tidak ada ruang kosong); semua ukuran layar.
  1. **Canva**: nama, harga promo, harga normal & tanggal promo diambil otomatis dari layanan Canva di Admin → Layanan & Harga. Tanpa promo aktif, slide menampilkan harga normal. Layanan Canva ditutup = slide disembunyikan.
  2. **iCloud+ 2 TB Sharing (PO)**: penjelasan pembagian penyimpanan, jumlah peserta PO langsung dari waiting list, pembagian GB per orang = 2 TB ÷ Kuota grup.
  3. **Rinciarta**: logo & palet aplikasi, tombol ke https://rinciarta.vercel.app (ganti lewat `RinciartaURL` di Settings file Billing bila perlu).
- **Pre-Order**: layanan dengan **Slot 0** dan Kuota grup terisi = mode PO. Tombol jadi "Ikut Pre-Order", halaman Daftar berjudul Pre-Order. Alurnya sama dengan waiting list (gratis, 🎉 Telegram saat kuota penuh, lalu Buka Grup Baru).
- Tombol PO selalu membuka form Daftar (tidak ke WhatsApp). Layanan iCloud di Admin boleh bernama apa saja yang mengandung "iCloud" (mis. "iCloud", "iCloud+ 2TB").
- **iCloud+ ditambahkan otomatis**: saat halaman Admin pertama kali dibuka, sistem menambahkan layanan **iCloud+** ke Paket_Pricing (Rp35.000, Slot 0 = Pre-Order, Kuota grup 6, harga resmi Rp199.000, logo, 8 fitur termasuk Apple TV/Arcade/Music Select, 7 ketentuan) dan template email "Undangan iCloud+". Hanya sekali: penanda `LayananICloud` di Settings Onboarding. Dilewati bila sudah ada layanan bernama "iCloud...". Bila dihapus, tidak dibuat ulang. Setelah itu ubah seperti layanan lain di Admin → Layanan & Harga.
- Kartu iCloud+ di Layanan Kami kini dari sheet (tidak ada kartu tulis-tangan, jadi tidak dobel).

## Revisi V2.9: Pembayaran tidak biasa (bayar duluan, 4 bulan, perpanjang manual)
- **Cocokkan pembayaran** mencoba durasi 1–12 bulan (mis. 4 × Rp25.000 + kode 9 = Rp100.009) dan juga nominal **tanpa kode unik** (untuk yang bayar sebelum email tagihan). Hasil tanpa kode ditandai ⚠️ karena bisa milik pelanggan lain dengan harga sama.
- **Verifikasi manual**: pilihan durasi 1–12 bulan + kolom **Nominal diterima** (opsional). Nominal ini yang ditulis di e-receipt dan dihitung di Keuangan.
- **Ubah Paid Until** + centang "Ini perpanjangan karena bayar": mencatat Payment_History dan mengirim e-receipt. Tanggal boleh sama dengan sekarang untuk mengirim e-receipt yang terlewat. Tanpa centang = koreksi tanggal saja.
- Pilihan durasi untuk pelanggan di web tetap 1/3/6/9/12.
- **Keuangan:** pembayaran dihitung di periode yang DIBAYAR (awal masa = Paid Until baru − durasi). Bayar 23 Des untuk 25 Des–24 Jan masuk periode 25 Des; sebelum tanggal 25 tampil sebagai "Sudah dibayar lebih awal untuk periode berikutnya". Bayar telat tetap di periode tanggal bayar.
- **Mutasi pembayaran** (Lainnya → Keuangan): daftar Payment_History terbaru dengan pencarian ID/nama/nominal, tanda "bayar lebih awal" dan "akun pemilik".

## Revisi V2.8: Buka/tutup layanan, deskripsi detail, harga promo
- **Buka/Tutup Layanan**: tombol di atas form setiap layanan (Admin → Layanan & Harga). Hanya mengubah kolom D, isian lain tetap.
- **Lihat Detail** bisa diatur dari Admin untuk semua layanan, termasuk 4 layanan bawaan:
  - Fitur (G), Ketentuan khusus (L, baru, tampil setelah "Mengikuti ketentuan umum"), dan Harga resmi (I) yang dipakai untuk rincian biaya dasar & admin.
  - Kalau dikosongkan, isi bawaan dipakai.
  - "Jumlah slot" sekarang menampilkan anggota per akun (Kuota Grup), bukan total kapasitas semua grup.
- **Harga promo bulan pertama** untuk pendaftar baru: kolom M Harga Promo, N Promo Sampai, O Label Promo.
  - Syarat: Rp1.000 ≤ promo < harga normal, dan wajib ada tanggal akhir.
  - Beranda menampilkan harga coret, label promo, dan batas tanggal. Halaman Daftar menghitung "Total bulan pertama".
  - Harga yang ditagihkan saat daftar dicatat di **Onboarding_Master kolom K (Harga Daftar)**, jadi tagihan yang sudah terkirim tidak berubah meski promo berakhir.
  - Saat diaktifkan: Billing_Master memakai **iuran normal**, sedangkan Payment_History bulan pertama mencatat harga yang dibayar (promo).
- Harga normal tetap minimal Rp1.000. Untuk potongan harga, pakai Harga promo.

## Revisi V2.7: Waiting list (mirip Seakun)
- Layanan yang **penuh**: tombol di Beranda menjadi **Gabung Waiting List** (`/daftar?tunggu=1&paket=X`), dan kartu menampilkan "Slot penuh · 3/5 di waiting list".
- Daftar antre **gratis**: baris Onboarding_Master berstatus `Waiting List`, lalu pendaftar menerima email `Email_Waiting_List` (urutan antrean, belum perlu bayar). Satu email hanya bisa antre sekali per layanan. Kalau ternyata masih ada slot, pendaftaran berjalan biasa.
- **Telegram** setiap ada yang antre: "🕒 Waiting list Netflix: 3/5 orang". Saat kuota terpenuhi: "🎉 Waiting list Netflix sudah 5/5 orang! Silakan buat akun baru, lalu tekan Buka Grup Baru".
- **Kuota grup** = kolom K `Kuota Grup` di Paket_Pricing (bisa diatur di Layanan & Harga). Kalau kosong, dipakai jumlah Slot.
- **Admin → Pendaftar → Waiting list**:
  - **Buka Grup Baru**: kapasitas slot bertambah sebesar kuota, orang-orang pertama sebanyak kuota menjadi `Pending` dengan penanda `[ANTREAN]` di kolom I, lalu masing-masing menerima email tagihan (QRIS + kode unik).
  - **Tawarkan ke antrean pertama**: aktif bila ada slot kosong di grup lama.
- Slot untuk pendaftar dari antrean ikut **dipesan** (dihitung terisi) sampai dibayar atau dibatalkan, jadi tidak bisa direbut pendaftar baru.
- **Telegram "🔔 Ada slot kosong"** bila ada slot kosong saat ada yang antre (setelah status pelanggan jadi Inactive, pendaftar dibatalkan, atau slot layanan diubah).
- Halaman Bayar Tagihan untuk ID yang masih antre menampilkan urutan antrean, tanpa QR.

## Revisi V2.6: Tanpa tombol konfirmasi (kode unik + cek manual admin)
- Tombol "Saya Sudah Bayar" / "KONFIRMASI SUDAH BAYAR" dihapus dari halaman Bayar Tagihan (/konfirmasi), Akun → Bayar, hasil Daftar, dan semua email (web & GAS). Penggantinya catatan "Tidak perlu konfirmasi, Elmin memverifikasi maks. 1x24 jam".
- Teks kode unik: "Sudah termasuk kode unik RpX agar pembayaran Kakak mudah dicocokkan dan Kakak tidak perlu konfirmasi manual lagi."
- Pesan WA pengingat tidak lagi meminta konfirmasi ("Jika Kakak sudah bayar, abaikan pesan ini ya Kak, Elmin segera memverifikasinya.").
- Admin → Verifikasi → **Cocokkan pembayaran**: ketik nominal dari GoPay Merchant (mis. 135024) untuk melihat pelanggan dan durasinya (EL0024, 3 bulan), lalu satu tombol verifikasi + e-receipt. Pendaftar dikenali dari total + kode Registration ID.
- Midtrans tetap ada dan bisa dinyalakan/dimatikan di Admin → Pengaturan. `/api/konfirmasi` (POST) tetap ada untuk data lama.

## Revisi V2.5: Kredit pengembang
- Footer semua halaman: "© <tahun berjalan> Elmirats Broadcast & Entertainment. All rights reserved." dan "Dikembangkan oleh Elmirats Technology & Innovation Center (Eltic)". Kredit ini tidak dimasukkan ke email pelanggan.
- Footer Beranda: alamat Kantor Operasional (Jl. Mampang Prapatan XVI, Tegal Parang, Mampang Prapatan, Jakarta Selatan 12790) di bawah Kantor Pusat.

## Revisi V2.4: Link bayar lama dicek dulu ke Midtrans
- Kalau pelanggan menekan Bayar lagi dalam 12 jam, web menanyakan status order sebelumnya ke Midtrans sebelum memakai ulang link-nya:
  - **Sudah lunas** (notifikasinya terlewat): langsung diproses (Paid Until, e-receipt, Telegram), lalu pelanggan mendapat pesan "sudah lunas". Link yang sudah dibayar tidak dibuka lagi.
  - **Belum dibayar / menunggu**: link lama dipakai ulang.
  - **Kedaluwarsa / batal**, atau Midtrans tidak bisa dihubungi: dibuat order baru.

## Revisi V2.3: Signature Secret Key Midtrans + tombol Cek status
- Sejak 28 Okt 2026 Midtrans menandatangani notifikasi dengan **Signature Secret Key** (Settings → Access Keys), terpisah dari Server Key. Isi di Vercel sebagai `MIDTRANS_SIGNATURE_KEY`. Saat rotasi kunci boleh dua kunci dipisah koma. Server Key tetap diterima untuk akun lama.
- Admin → Pengaturan → Midtrans menampilkan peringatan merah bila Signature Secret Key belum diisi.
- Tombol **Cek** di "10 order terakhir" untuk order DIBUAT/MENUNGGU: menanyakan status langsung ke Midtrans (`GET /v2/{order_id}/status`). Kalau sudah lunas, order diproses seperti notifikasi biasa. Berguna untuk notifikasi yang terlewat. Order yang sudah lunas tidak diproses dua kali.

## Revisi V2.2: Email tagihan mengikuti Midtrans
- Email pengingat (web), email rincian pendaftaran (web), dan email tagihan bulanan (GAS V3.2) menampilkan tombol **BAYAR SEKARANG** ke halaman Konfirmasi bila Midtrans aktif.
- QRIS manual, kode unik, dan tombol "Konfirmasi sudah bayar" hanya tampil bila QRIS manual masih diaktifkan. Saat Midtrans aktif, nominal kode unik dipindah ke kotak QRIS supaya tidak tertukar dengan nominal Midtrans.
- `GET /api/paket?bayar=1` → `{ bayar: { midtrans, biayaVA, qrisManual } }` dipakai GAS untuk menyesuaikan isi email.

## Revisi V2.1: Layanan baru tampil otomatis di Beranda
- Layanan yang ditambahkan lewat Admin → Lainnya → Layanan & Harga sekarang otomatis mendapat kartu di Beranda (harga, sisa slot, fitur, Lihat Detail, Pilih Paket). Layanan yang ditutup tidak tampil. Netflix, YouTube, Spotify, dan Apple Music tetap memakai kartu bawaan.
- Kolom baru di Paket_Pricing (judul kolom diisi otomatis): F Logo | G Fitur (per baris) | H Warna | I Harga Resmi | J Nama Tampilan.
- **Logo**: unggah PNG/JPG/WebP dari HP di form layanan. Gambar otomatis diperkecil (maks. 160 px, < 40.000 karakter) lalu disimpan langsung di sel F, jadi tidak perlu hosting gambar. Bisa juga diisi link https publik. Link Google Drive dan SVG ditolak. Kalau tanpa logo, kartu menampilkan inisial layanan dengan warna aksen.
- **Rincian (Lihat Detail)** dihitung dari Harga Resmi ÷ slot: biaya dasar per orang dan biaya admin.

## Revisi V2.0: Pembayaran otomatis Midtrans
- Tombol **Bayar Otomatis** di Konfirmasi, Akun → Bayar, dan hasil Daftar:
  - **QRIS / GoPay / ShopeePay**: nominal = tagihan, tanpa biaya tambahan ke pelanggan.
  - **Transfer Bank (VA)**: nominal = tagihan + biaya VA (default Rp4.440, bisa diubah di Admin → Pengaturan).
- `POST /api/bayar` membuat transaksi Snap dan mencatatnya di sheet **Midtrans_Order** (dibuat otomatis). Kolomnya: Order ID, Waktu, Tipe, ID, Nama, Durasi, Tagihan, Biaya, Total, Metode, Status, Diproses, Keterangan, Link Bayar. Tombol yang ditekan ulang dalam 12 jam memakai link yang sama.
- `POST /api/midtrans` menerima notifikasi pembayaran. Alurnya:
  - Setiap notifikasi diperiksa `signature_key` (SHA512 dengan Server Key). Kalau salah, ditolak 403.
  - Nominal harus sama dengan order. Kalau beda, status jadi PERLU_CEK dan admin dikabari lewat Telegram.
  - Notifikasi ulang tidak memproses dua kali.
  - **Pelanggan:** Paid Until diperpanjang, Suspend → Active, Payment_History dicatat sebesar tagihan (tanpa biaya VA), e-receipt dikirim, konfirmasi manual yang menunggu ditandai Verified, dan Telegram "VERIFIED (web, Midtrans otomatis)".
  - **Pendaftar:** status jadi Payment Confirmed dan admin dikabari lewat Telegram "💰 LUNAS via Midtrans". Admin tetap mengisi link/akun lalu mengaktifkan dari Admin → Pendaftar.
- Admin → Pengaturan → Midtrans: status kunci, mode Sandbox/Production, Notification URL (tombol Salin), tampil/sembunyikan Midtrans, tampil/sembunyikan QRIS manual, biaya VA, dan 10 order terakhir. Pengaturan disimpan di `Settings`: `Midtrans`, `QrisManual`, `BiayaVA`.
- Environment Variables Vercel:
  - `MIDTRANS_SERVER_KEY` (wajib)
  - `MIDTRANS_PRODUCTION` (`true` untuk transaksi nyata)
  - Kalau `MIDTRANS_SERVER_KEY` kosong, tombol Midtrans tidak tampil dan semuanya berjalan seperti sebelumnya.
- Dashboard Midtrans → Settings → Payment Notification URL: `https://elcastment.vercel.app/api/midtrans`.

## Revisi V1.9: Kode unik + QRIS bernominal di email GAS
- **Kode unik** (Rp1–99) ditambahkan ke nominal transfer, diambil dari angka User ID (EL0024 → +Rp24 → transfer Rp45.024). Pendaftar baru memakai angka dari Registration ID. Rumusnya sama di web (`lib/qris.js` → `kodeUnik`) dan GAS (`kodeUnik_`).
- Kode unik ikut di QR dinamis, halaman Daftar/Konfirmasi/Akun, email rincian pendaftaran, email pengingat, pesan WA (baris "Nominal transfer"), dan di Admin: kartu verifikasi ("cek mutasi Rp…"), pendaftar, dan Perlu perhatian.
- Notifikasi Telegram (pendaftar baru, konfirmasi pendaftar, konfirmasi pelanggan) memuat baris "💳 Cek GoPay Merchant: Rp… (kode unik …)", jadi tinggal dicocokkan dengan notifikasi GoPay Merchant.
- Yang dicatat di Billing_Confirmation, Payment_History, invoice dan keuangan tetap **harga tagihan** (tanpa kode unik).
- Admin → Pengaturan → "Kode unik" untuk menyalakan atau mematikannya. Status disimpan di `Settings` → `KodeUnik` (Ya/Tidak, default Ya) di kedua spreadsheet.
- **GAS V3.1** (paket terpisah): `kirimEmailTagihan_` memakai `/api/qris?n=<tagihan+kode>` bila `QrisDinamis` aktif, dan menampilkan baris "Nominal Transfer". Opsional: `SiteURL` di Settings bila domain berganti.

## Revisi V1.8: QRIS dinamis (nominal otomatis)
- `/api/qris?n=<nominal>` membuat gambar PNG QRIS Elcastment dengan nominal sudah terisi. Hanya tag 01 (11→12) dan tag 54 (nominal) yang diubah, lalu CRC dihitung ulang. Penerima dana (NMID, nama merchant) tidak berubah.
- Dipakai otomatis di: hasil Daftar + email rincian (total semua layanan), halaman Konfirmasi dan Akun → Bayar (ikut berubah saat durasi dipilih), serta email pengingat dari Admin.
- Kalau gambar gagal dimuat, halaman otomatis kembali ke QRIS statis `/assets/img/qris.png`.
- Admin → Lainnya → Pengaturan → "QRIS dinamis": tombol aktif/nonaktif. Status disimpan di `Settings` → `QrisDinamis` (Ya/Tidak) di kedua spreadsheet. Default aktif.
- Kalau QRIS merchant berganti, isi teks QR yang baru di Environment Variable Vercel `QRIS_PAYLOAD`. Kalau kosong, dipakai QRIS Elcastment saat ini.
- Email tagihan dari GAS belum ikut. Bisa menyusul dengan mengganti gambar QRIS di template GAS menjadi `https://elcastment.vercel.app/api/qris?n=<nominal>`.
- Verifikasi pembayaran tetap manual seperti sebelumnya.
- Dependensi baru: `qrcode` (dipasang otomatis oleh Vercel saat build).

## Revisi V1.6
- **Favicon** tampil di semua halaman (`/favicon.ico`, `/favicon-32.png`, `/favicon-192.png`, `/apple-touch-icon.png`).
- **Ringkasan keuangan per periode tagihan** (tanggal 25 s/d 24 bulan berikutnya, batas bayar tanggal 5):
  - **Saldo saat ini** = pembayaran terverifikasi sejak tanggal 25 − auto-debet periode ini yang tanggalnya **sudah lewat**. Auto-debet yang belum lewat tidak mengurangi saldo, tapi ditampilkan sebagai "akan terpotong" dan "sisa setelah semua auto-debet".
  - **Pendapatan bulan ini** = pembayaran terverifikasi periode ini, tanpa akun pemilik (default EL001).
  - **Laba bersih** = pendapatan bulan ini − total biaya langganan bulanan yang aktif. Saldo tidak memengaruhi laba.
- **Admin → Lainnya → Keuangan**:
  - Daftar biaya langganan (layanan, biaya/bulan, tanggal auto-debet, aktif).
  - Tanggal 25–31 dipotong di bulan awal periode, tanggal 1–24 di bulan berikutnya. Tanggal di atas akhir bulan dijepit ke akhir bulan.
  - Tabel auto-debet periode ini (Terpotong/Belum), User ID pemilik.
  - Data ada di sheet `Keuangan_Langganan` (dibuat otomatis) dan `Settings` → `OwnerUserId` pada file Billing.
- **Kirim pengingat** di "Perlu perhatian":
  - **Email** memakai template `Reminder_Email_Tagihan_Rutin` dan langsung terkirim.
  - **WhatsApp** membuka WA dengan pesan singkat yang sudah terisi; admin tinggal menekan kirim. Nomor diambil dari kolom D Billing_Master, kalau kosong dari data pendaftaran dengan email yang sama.
  - Setiap pengingat tercatat di Web_Log dan muncul sebagai "terakhir …".
  - Pengingat dari web tidak mengubah penanda kolom K, jadi jadwal tagihan otomatis GAS tetap berjalan seperti biasa.

## Revisi V1.4

| Poin | Perubahan |
|---|---|
| Konfirmasi lama muncul di antrean | Konfirmasi "Pending" yang sudah lunas (ada pembayaran sesudahnya di Payment_History, atau berumur > 35 hari dengan Paid Until sudah jauh melewatinya) disembunyikan. Admin bisa **Rapikan** (ditandai `Arsip`) |
| Slot | Kolom E Paket_Pricing = **kapasitas** (jumlah anggota maksimal). Sisa dihitung otomatis: kapasitas − pelanggan Active/Suspend − pendaftar yang sudah bayar. Tampil di beranda, form daftar, dan Admin |
| Paket gabungan | Isi kolom Paket seperti `Netflix, Spotify, & Youtube` dihitung ke **masing-masing layanan** (grafik & slot) |
| Detail layanan | Tombol **Lihat Detail** di beranda (rincian harga, fitur, jadwal, ketentuan). Apple Music: 99.000 ÷ 6 = 16.500 + 3.500 = **20.000/bulan**, tanpa promo |
| Daftar | Bisa memilih lebih dari satu layanan (satu Registration ID, satu baris per layanan) |
| Akun | Filter konfirmasi (Menunggu/Diverifikasi/Ditolak) dan **invoice digital** per pembayaran |
| Admin | Kotak ringkasan membuka daftar sesuai kriteria; nominal tagihan + **Verifikasi manual** (bukti via WA); aktivasi bisa **digabung** ke User ID lama (paket ditambah, iuran dijumlah, Paid Until tetap) |
| Payment_History | Kolom **H = Paid Until** setelah pembayaran (diisi web), dipakai invoice "Tagihan Selanjutnya" |

**Setelah deploy:** buka Admin → Lainnya → Layanan & Harga dan isi **Slot** sebagai kapasitas: Netflix 5, YouTube 5, Spotify 4, Apple Music 6. Ubah harga Apple Music menjadi 20000. Centang "Terapkan ke pelanggan aktif" bila pelanggan lama juga ikut harga baru.

## Cara kerjanya bersama sistem lama

- **Tombol Telegram tetap berfungsi.** Konfirmasi dari web mengirim tombol dengan format yang sama seperti GAS. Admin boleh menyetujui lewat Telegram **atau** web. Yang kedua akan ditolak dengan pesan "sudah diproses".
- **Logika Paid Until** sama persis dengan `code.gs` V3 (siklus tanggal 25, pembayaran di muka tidak hilang). Ini sudah diuji dengan kasus yang sama.
- **Ubah status di web mengirim email sendiri**, karena trigger onEdit GAS tidak berjalan untuk perubahan dari API:
  - Suspend: email penangguhan + penanda kolom M (format V3). Kalau email gagal, job harian GAS mengulangnya.
  - Inactive: email Goodbye + kolom L.
- **Kolom tidak digeser.** Kolom tambahan hanya di sebelah kanan dan tidak dibaca GAS: Billing_Confirmation **H** (durasi pilihan pelanggan), Paket_Pricing **D Status** (Buka/Tutup) dan **E Slot** (kosong = tanpa batas). Sheet baru dibuat otomatis di file Billing: `Web_Login` (kode login, disimpan sebagai hash) dan `Web_Log` (log aktivitas admin).
- **Mode suspend** di Pengaturan menulis `AutoSuspendMode` di sheet Settings Billing, yaitu nilai yang dibaca job harian GAS V3.

## Langkah pemasangan (sekali saja)

### 1. Service account Google (agar Vercel bisa membuka Sheet)
1. Buka https://console.cloud.google.com → buat project, misalnya `elcastment-web`.
2. **APIs & Services → Library** → cari **Google Sheets API** → **Enable**.
3. **IAM & Admin → Service Accounts → Create service account** (beri nama `elcastment-web`, tanpa role tambahan).
4. Buka service account tersebut → **Keys → Add key → Create new key → JSON**. File JSON akan terunduh. **Simpan rahasia; jangan diunggah ke GitHub.**
5. Salin email service account (contoh `elcastment-web@...iam.gserviceaccount.com`).
6. Buka **kedua spreadsheet** (Billing_System dan Onboarding) → **Bagikan** → tempel email tadi → peran **Editor** → matikan "Beri tahu".
7. Di kedua spreadsheet: **File → Setelan → Zona waktu** harus **(GMT+07:00) Jakarta**, agar tanggal terbaca benar.

### 2. App Password Gmail
1. Login ke Elcastment@gmail.com → https://myaccount.google.com/security → aktifkan **Verifikasi 2 Langkah**.
2. Buka https://myaccount.google.com/apppasswords → buat App Password bernama `Vercel` → salin 16 hurufnya.

### 3. Unggah ke GitHub lalu Vercel
1. Buat repository baru (Private) di GitHub → **uploading an existing file** → seret semua isi folder ini (tanpa `node_modules` dan tanpa file JSON kunci) → Commit.
2. Di Vercel: **Add New → Project → Import** repository tersebut. Framework Preset: **Other**. Jangan isi build command.
3. Sebelum Deploy, buka **Environment Variables** dan isi sesuai `.env.example`:

| Nama | Isi |
|---|---|
| `SITE_URL` | `https://elcastment.vercel.app` |
| `SHEET_BILLING_ID` | ID spreadsheet Billing (bagian di antara `/d/` dan `/edit`) |
| `SHEET_ONBOARDING_ID` | ID spreadsheet Onboarding |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | **Seluruh isi** file JSON langkah 1 |
| `GMAIL_USER` | `elcastment@gmail.com` |
| `GMAIL_APP_PASSWORD` | App Password langkah 2 |
| `ADMIN_EMAILS` | Email admin, pisahkan dengan koma |
| `SESSION_SECRET` | Teks acak ≥ 32 karakter (misalnya dari https://1password.com/password-generator) |

4. Deploy. Kalau domain `elcastment.vercel.app` masih terpasang di project lama, pindahkan domain itu ke project baru (Settings → Domains).

### 4. Arahkan email lama ke web baru
Di sheet **Settings** pada **kedua** spreadsheet, ubah nilai `WebAppURL` menjadi:
```
https://elcastment.vercel.app/konfirmasi
```
Tombol "Konfirmasi Sudah Bayar" di email tagihan rutin dan reminder dari GAS pun akan membuka web baru (`/konfirmasi?id=EL0024`). **Jangan** mengubah webhook Telegram: webhook itu tetap ke GAS.

### 4b. Gambar QRIS & logo (agar tampil untuk semua pelanggan)
Link gambar Drive berbentuk `lh3.googleusercontent.com/u/0/d/...` **hanya tampil bagi pemilik akun yang sedang login**, sehingga rusak di email pelanggan dan mode Incognito.
- **Logo email** kini diambil dari web sendiri (`/assets/img/logo-elcastment.png`). Tidak perlu diubah.
- **QRIS** sudah disertakan di `public/assets/img/qris.png` (800×1000, isi QR diperiksa sama dengan aslinya). Setelah deploy, cukup buka **Admin → Lainnya → Pengaturan → "Pakai QRIS yang tersimpan di web" → Simpan QRIS**, atau isi manual:
  - di sheet **Settings** (kedua file), isi `QrisURL` = `https://elcastment.vercel.app/assets/img/qris.png`, dan `LogoURL` = `https://elcastment.vercel.app/assets/img/logo-elcastment.png` (dipakai email dari GAS);
  - di **Paket_Pricing**, kosongkan kolom C (QR) atau isi dengan alamat yang sama. Kolom ini diprioritaskan di atas Settings.
- **Alternatif tanpa unggah file:** di Google Drive, bagikan file QRIS ke **"Siapa saja yang memiliki link"**. Web otomatis mengubah link `/u/0/d/ID` menjadi bentuk publik `/d/ID`, tetapi email dari GAS tetap perlu memakai link publik tersebut di Settings.

### 5. Uji setelah deploy
1. Buka `/masuk` dengan email admin, lalu cek apakah kode masuk diterima di email.
2. Di `/admin`, cek apakah angka ringkasan cocok dengan sheet.
3. Daftar memakai email Anda sendiri di `/daftar`, lalu konfirmasi dari tombol di email. Cek bahwa notifikasi Telegram masuk dan pendaftar muncul di Admin → Pendaftar.
4. Batalkan pendaftaran uji tersebut dari Admin.

## Pengujian yang sudah dijalankan

- `node tests/run.js` → **39/39 lulus**. Semua endpoint diuji terhadap emulator Google Sheets API, dengan Gmail dan Telegram tiruan. Cakupannya: pendaftaran, konfirmasi, login OTP (batas percobaan, kedaluwarsa, cookie palsu), isolasi data antar-pelanggan, hak admin, verifikasi dan approve ganda, aktivasi pendaftar, ubah status, kesamaan perhitungan dengan V3, dan escape HTML. Tujuh mutasi sengaja pada pengaman penting semuanya tertangkap.
- `node tests/browser.js` → **7/7 lulus**. Alur lengkap dijalankan di Chromium ukuran HP (390×844), tanpa error JavaScript.
- **Belum diuji dengan Google Sheets, Gmail, dan Vercel sungguhan.** Lakukan langkah 5 di atas. Tampilan juga belum diperiksa dengan styling Tailwind karena CDN tidak bisa diakses dari lingkungan uji.

## Batasan & catatan

- **Gmail** membatasi sekitar 500 email/hari. Ini cukup untuk skala sekarang.
- **Approve bersamaan.** Kalau dua admin menekan Setujui untuk konfirmasi yang sama di web dan Telegram pada detik yang sama, keduanya bisa lolos karena Sheets API tidak punya lock bersama dengan GAS. Peluangnya kecil; cek Payment_History bila ada invoice ganda.
- **Belum ada:** unggah bukti bayar oleh pelanggan, ekspor laporan, dan penambahan slot otomatis saat pelanggan berhenti. Slot diatur manual di Layanan & Harga.
- **Harga di halaman beranda masih statis.** Form daftar sudah mengambil harga dari `Paket_Pricing`. Apple Music di beranda tertulis "Rp25.000 / 3 bulan", sedangkan sheet berisi 25.000 per bulan, jadi samakan salah satunya.
- **Pendaftar yang diaktifkan sebelum tanggal 25** akan disarankan Paid Until tanggal 25 bulan berjalan (logika V3). Ubah tanggal di form aktivasi bila perlu.
- **Halaman web app GAS lama** masih bisa dibuka untuk email lama, dan boleh dibiarkan.
