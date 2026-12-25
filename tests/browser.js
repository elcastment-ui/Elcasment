// Uji alur di browser sungguhan (Chromium via Playwright) dengan API lokal + emulator Sheets.
// Opsional, butuh Playwright: node tests/browser.js
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { buatEmulator } = require("./emulator");

const ROOT = path.join(__dirname, "..");
const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
Object.assign(process.env, {
  SHEET_BILLING_ID: "bill", SHEET_ONBOARDING_ID: "onb", SITE_URL: "http://localhost:4173",
  SESSION_SECRET: "rahasia-uji-yang-panjangnya-lebih-dari-32-karakter", GMAIL_USER: "elcastment@gmail.com", GMAIL_APP_PASSWORD: "x",
  ADMIN_EMAILS: "admin@elc.test",
  GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: "web@x.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) })
});
const D = require(ROOT + "/lib/dates");
const ser = (y, m, d) => D.dateKeSerial(D.tanggalWib(y, m - 1, d));
const E = buatEmulator({
  bill: {
    Billing_Master: [["User ID", "Nama", "Email", "Whatsapp", "Paket", "Harga", "Paid Until", "Status", "Freeze", "Invoice", "K", "L", "M"],
                     ["EL0024", "Rizki Collega", "rizki@mail.test", "", "YouTube", 45000, ser(2026, 11, 25), "Active"],
                     ["EL018", "Rio", "rio@mail.test", "", "Apple Music", 25000, ser(2026, 12, 25), "Active"]],
    Billing_Confirmation: [["Waktu", "User ID", "Nama", "Paket", "Harga", "Keterangan", "Status"],
                           [ser(2026, 11, 26), "EL0024", "Rizki Collega", "YouTube", 45000, "Konfirmasi Klik WebApp", "Pending"]],
    Payment_History: [["Waktu", "Inv", "User ID", "Nama", "Paket", "Durasi", "Total"], [ser(2026, 10, 28), "INV-20261028-EL018", "EL018", "Rio", "Apple Music", 1, 25000]],
    Settings: [["QrisURL", "https://qr.test/billing.png"]]
  },
  onb: {
    Onboarding_Master: [["User ID", "Nama", "Email", "Whatsapp", "Paket", "Status", "Link/Akun", "Tanggal Daftar"],
                        ["ELREG-20261128090000", "Sari", "sari@mail.test", "081200000000", "Netflix", "Payment Confirmed", "", ser(2026, 11, 28)]],
    Paket_Pricing: [["Paket", "Harga", "QR", "Status", "Slot"], ["Netflix", 52000, "", "Buka", 5], ["Spotify", 25000, "", "Buka", 4], ["YouTube", 45000, "", "Tutup", 5], ["Apple Music", 20000, "", "Buka", 6]],
    Template_Layanan: [["Paket", "Subjek", "Pembuka", "Label", "Tombol", "Teks", "Label Info", "Isi Info", "Langkah", "Catatan"],
                       ["Netflix", "Akses Netflix", "Berikut akses.", "Akun Login", "Tidak", "", "", "", "Buka Netflix", ""]],
    Settings: [["QrisURL", "https://qr.test/default.png"]]
  }
});
global.fetch = E.fetch;
const surat = [];
global.__ELC_MAILER = { sendMail: async (m) => { surat.push(m); } };

const handlers = {};
["paket", "daftar", "konfirmasi", "auth", "akun", "admin", "qris", "bayar", "midtrans"].forEach((n) => { handlers[n] = require(ROOT + "/api/" + n); });
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".webp": "image/webp", ".svg": "image/svg+xml", ".png": "image/png" };

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://localhost");
  const m = /^\/api\/([a-z]+)$/.exec(u.pathname);
  if (m && handlers[m[1]]) {
    req.query = Object.fromEntries(u.searchParams);
    return handlers[m[1]](req, res);
  }
  let p = u.pathname === "/" ? "/index.html" : u.pathname;
  if (!path.extname(p)) p += ".html"; // cleanUrls
  const f = path.join(ROOT, "public", p);
  if (!f.startsWith(path.join(ROOT, "public")) || !fs.existsSync(f)) { res.statusCode = 404; return res.end("404"); }
  res.setHeader("content-type", MIME[path.extname(f)] || "application/octet-stream");
  fs.createReadStream(f).pipe(res);
});

const hasil = [];
const ok = (c, m) => { if (!c) throw new Error(m); };

(async () => {
  await new Promise((r) => server.listen(4173, r));
  const { chromium } = require("playwright");
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const galat = [];
  await ctx.route(/^https?:\/\/(?!localhost)/, (route) => {
    const url = route.request().url();
    if (url.includes("cdn.tailwindcss.com")) return route.fulfill({ contentType: "text/javascript", body: "window.tailwind={};" });
    return route.fulfill({ status: 200, body: "" });
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => galat.push(page.url() + " :: " + e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) galat.push(page.url() + " :: " + m.text()); });
  page.on("dialog", (d) => d.accept());
  const B = "http://localhost:4173";
  const langkah = async (nama, fn) => { try { await fn(); hasil.push([true, nama]); } catch (e) { const g = await page.textContent("#galat").catch(() => ""); hasil.push([false, nama, e.message.split("\n")[0] + " | galat: " + g + " | info: " + (await page.textContent("#info").catch(() => ""))]); await page.screenshot({ path: "/tmp/gagal-" + hasil.length + ".png" }).catch(() => {}); } };

  await langkah("Beranda: tombol Daftar/Masuk mengarah ke halaman baru, ?tab=ketentuan membuka Ketentuan", async () => {
    await page.goto(B + "/");
    ok((await page.locator('a[href="/daftar?paket=Spotify"]').count()) === 1, "Pilih Paket Spotify");
    ok((await page.locator('a[href*="script.google.com"]').count()) === 0, "tidak ada link GAS");
    await page.waitForFunction(() => /Sisa/.test(document.querySelector('[data-slot="Apple Music"]').textContent));
    ok((await page.textContent('[data-slot="Apple Music"]')) === "Sisa 5 slot", "Apple Music 6 - 1 (Rio aktif): " + await page.textContent('[data-slot="Apple Music"]'));
    ok((await page.textContent('[data-slot="Netflix"]')) === "Sisa 4 slot", "Netflix 5 - 1 (Sari sudah bayar)");
    ok((await page.textContent('[data-slot="YouTube"]')) === "Sedang tutup");
    ok((await page.textContent('[data-harga="Apple Music"]')) === "Rp20.000");
    ok(!/PROMO|3 bulan/.test(await page.textContent("#section-layanan")), "promo Apple Music sudah hilang");
    await page.evaluate(() => switchTab("layanan"));
    await page.click('[data-detail="Apple Music"]');
    const isi = await page.textContent("#dl-isi");
    ok(/Rp99\.000\/bulan/.test(isi) && /Rp16\.500/.test(isi) && /Rp3\.500/.test(isi) && /Rp20\.000\/bulan/.test(isi) && /6 akun/.test(isi), "detail Apple Music");
    ok((await page.getAttribute("#dl-daftar", "href")) === "/daftar?paket=Apple%20Music");
    await page.keyboard.press("Escape");
    ok(await page.evaluate(() => document.getElementById("detail-layanan").classList.contains("hidden")), "Esc menutup detail");
    await page.goto(B + "/?tab=ketentuan");
    ok(await page.locator("#section-ketentuan").isVisible(), "tab ketentuan terbuka");
  });

  await langkah("Daftar: paket dari Paket_Pricing, prefill ?paket, wajib setuju ketentuan, hasil menampilkan Registration ID", async () => {
    await page.goto(B + "/daftar?paket=Spotify");
    await page.waitForSelector('input[name="paket"]');
    ok((await page.locator('input[name="paket"]').count()) === 3, "3 paket (YouTube tutup)");
    ok(await page.locator('input[name="paket"][value="Spotify"]').isChecked(), "Spotify terpilih");
    ok(!(await page.locator('input[name="paket"][value="Netflix"]').isChecked()), "hanya yang diklik yang tercentang");
    await page.locator('label:has(input[value="Apple Music"])').click();
    ok((await page.textContent("#total")) === "Rp45.000", "total 2 layanan: " + await page.textContent("#total"));
    await page.fill("#nama", "Budi Santoso"); await page.fill("#email", "budi@mail.test"); await page.fill("#wa", "081234567890");
    await page.click("#kirim");
    ok(/Ketentuan/.test(await page.textContent("#pesan")), "harus setuju ketentuan");
    await page.check("#setuju"); await page.click("#kirim");
    await page.waitForSelector("#hasil:not([hidden])");
    const id = await page.textContent("#hasil-id");
    ok(/^ELREG-/.test(id), id);
    ok((await page.locator("#ke-konfirmasi").count()) === 0, "tidak ada tombol Saya Sudah Bayar");
    ok(/Tidak perlu konfirmasi/.test(await page.textContent("#hasil")), "langkah tanpa konfirmasi");
    ok(/Spotify/.test(await page.textContent("#hasil-rincian")) && /Apple Music/.test(await page.textContent("#hasil-rincian")) && (await page.textContent("#hasil-harga")) === "Rp45.000");
    ok(surat.some((s) => s.to === "budi@mail.test"), "email tagihan");
  });

  await langkah("Bayar Tagihan pelanggan: pilih 3 bulan -> total Rp75.000, QR + kode unik, tanpa tombol konfirmasi", async () => {
    await page.goto(B + "/konfirmasi?id=el018");
    await page.waitForSelector("#info:not([hidden])");
    await page.click('#durasi button[data-d="3"]');
    ok((await page.textContent("#i-total")) === "Rp75.000", await page.textContent("#i-total"));
    await page.waitForFunction(() => /\/api\/qris\?n=75018$/.test(document.getElementById("qris").src) && document.getElementById("qris").naturalWidth > 0);
    ok(/Nominal Rp75\.018 sudah terisi otomatis saat discan \(termasuk kode unik Rp18\), jadi Kakak tidak perlu konfirmasi manual lagi/.test(await page.textContent("#qris-ket")), "keterangan nominal QRIS");
    ok((await page.locator("#btn-bayar").count()) === 0 && /Tidak perlu konfirmasi/.test(await page.textContent("#info")), "tanpa tombol konfirmasi");
    ok((await page.textContent("h1")) === "Bayar Tagihan");
    await page.locator("#info").screenshot({ path: "/tmp/bayar-tagihan.png" });
    // Langkah admin berikutnya memakai konfirmasi lama yang masih bisa ada di sheet: buat lewat API (endpoint tetap ada untuk data lama).
    const r = await page.evaluate(() => fetch("/api/konfirmasi", { method: "POST", headers: { "content-type": "application/json", "x-elcastment": "1" }, body: JSON.stringify({ id: "EL018", durasi: 3 }) }).then((x) => x.json()));
    ok(r.ok, JSON.stringify(r));
  });

  await langkah("Masuk (OTP) sebagai pelanggan -> /akun: kartu layanan, riwayat, keluar", async () => {
    await page.goto(B + "/masuk");
    await page.fill("#email", "rio@mail.test"); await page.click("#b-email");
    await page.waitForSelector("#f-kode:not([hidden])");
    const kode = /\b(\d{6})\b/.exec(surat[surat.length - 1].subject)[1];
    await page.fill("#kode", kode); await page.click("#b-kode");
    await page.waitForURL(B + "/akun");
    await page.waitForSelector("#isi:not([hidden])");
    ok(/Apple Music/.test(await page.textContent('[data-panel="beranda"]')), "kartu layanan");
    ok(/sedang diverifikasi/i.test(await page.textContent('[data-panel="beranda"]')), "konfirmasi tadi tampil pending");
    await page.click('[data-tab="riwayat"]');
    ok(/INV-20261028-EL018/.test(await page.textContent("#r-hist")));
    await page.click('#r-filter [data-fk="Pending"]');
    ok(/Menunggu/.test(await page.textContent("#r-konf")) && !/Diverifikasi/.test(await page.textContent("#r-konf")), "filter Menunggu");
    await page.click('#r-filter [data-fk="Rejected"]');
    ok(/Tidak ada konfirmasi/.test(await page.textContent("#r-konf")), "filter Ditolak kosong");
    await page.click('[data-inv="0"]');
    ok((await page.textContent("#inv-no")) === "INV-20261028-EL018" && (await page.textContent("#inv-total")) === "Rp25.000" && (await page.textContent("#inv-durasi")) === "1 Bulan", "invoice digital");
    ok((await page.textContent("#inv-tagihan")) === "25 Desember 2026", "tagihan selanjutnya: " + await page.textContent("#inv-tagihan"));
    await page.click("#inv-tutup");
    ok(await page.locator("[data-elc-keluar]").isVisible(), "tombol Keluar terlihat di header akun");
    await page.goto(B + "/");
    await page.waitForSelector("#btn-keluar:not([hidden])");
    ok(await page.locator("#btn-keluar").isVisible(), "tombol Keluar terlihat di beranda");
    await page.goto(B + "/akun");
    await page.waitForSelector("[data-elc-keluar]");
    await page.click("[data-elc-keluar]");
    await page.waitForURL(B + "/");
    ok((await page.locator("#btn-keluar").getAttribute("hidden")) !== null, "setelah keluar, tombol Keluar hilang");
    await page.goto(B + "/akun"); await page.waitForURL(/\/masuk/);
  });

  await langkah("Admin: masuk, setujui konfirmasi, aktifkan pendaftar Netflix, ubah status pelanggan", async () => {
    await page.goto(B + "/masuk");
    await page.fill("#email", "admin@elc.test"); await page.click("#b-email");
    await page.waitForSelector("#f-kode:not([hidden])");
    const kode = /\b(\d{6})\b/.exec(surat[surat.length - 1].subject)[1];
    await page.fill("#kode", kode); await page.click("#b-kode");
    await page.waitForURL(B + "/admin");
    await page.waitForSelector('[data-panel="ringkasan"]:not([hidden]) .kolom-bar');
    ok((await page.locator(".kolom-bar").count()) === 6, "grafik 6 bulan");
    // Posisi batang bergeser tiap tanggal 25 (periode baru): cari batang "Okt 26" di antara 6 batang.
    let tipOkt = "";
    for (let k = 0; k < 6 && !/Okt 26/.test(tipOkt); k++) { await page.locator(".kolom-bar").nth(k).focus(); tipOkt = await page.textContent("#tip"); }
    ok(/Okt 26: Rp25\.000 \(1 transaksi\)/.test(tipOkt), "tooltip grafik: " + tipOkt);
    await page.click('[data-tab="verifikasi"]');
    await page.waitForSelector("[data-setujui]");
    ok((await page.locator("[data-setujui]").count()) === 2, "2 konfirmasi pending (lama + dari tes tadi)");
    await page.locator("[data-setujui]").first().click();
    await page.waitForSelector("#info:not([hidden])");
    ok(/disetujui/.test(await page.textContent("#info")), await page.textContent("#info"));
    await page.click('[data-tab="pendaftar"]');
    await page.locator('[data-panel="pendaftar"] summary').first().click();
    await page.fill("#pd0", "Email: akun@netflix.test\nPassword: rahasia");
    await page.click('[data-aktif="0"]');
    await page.waitForFunction(() => /aktif sebagai/.test(document.getElementById("info").textContent));
    await page.click('[data-tab="ringkasan"]');
    await page.click('[data-filter="Active"]');
    ok((await page.inputValue("#filter")) === "Active" && /3 dari 3/.test(await page.textContent("#jumlah-pelanggan")), "kotak Pelanggan aktif memfilter");
    await page.click('[data-tab="ringkasan"]');
    await page.click('[data-filter="Suspend"]');
    ok(/0 dari 3/.test(await page.textContent("#jumlah-pelanggan")), "kotak Ditangguhkan memfilter: " + await page.textContent("#jumlah-pelanggan"));
    await page.selectOption("#filter", "");
    await page.click('[data-tab="pelanggan"]');
    await page.fill("#cari", "rio");
    ok((await page.locator("#daftar-pelanggan > details").count()) === 1, "pencarian");
    await page.locator("#daftar-pelanggan summary").first().click();
    const i = await page.locator("[data-status]").first().getAttribute("data-status");
    await page.selectOption("#cs" + i, "Suspend");
    await page.click('[data-status="' + i + '"]');
    await page.waitForFunction(() => /Suspend/.test(document.getElementById("info").textContent));
    ok(E.sel("bill", "Billing_Master", 3, 8) === "Suspend", "status tersimpan");
    await page.fill("#cari", "rio");
    await page.locator("#daftar-pelanggan summary").first().click();
    await page.locator("#daftar-pelanggan details summary:has-text('Verifikasi manual')").first().click();
    const k = await page.locator("[data-manual]").first().getAttribute("data-manual");
    await page.selectOption("#md" + k, "3");
    ok((await page.textContent("#mt" + k)) === "Rp75.000", "total verifikasi manual");
    await page.fill("#mc" + k, "bukti via WA");
    await page.click('[data-manual="' + k + '"]');
    await page.waitForFunction(() => /disetujui/.test(document.getElementById("info").textContent));
    ok(E.sel("bill", "Billing_Master", 3, 8) === "Active", "Suspend -> Active lewat verifikasi manual");
  });

  await langkah("Admin: Lainnya -> Layanan & Harga (ubah harga & slot), Pengaturan (QRIS dari web), Log mencatat", async () => {
    await page.click('[data-tab="lainnya"]');
    await page.click('[data-buka="layanan"]');
    ok((await page.textContent("#judul")) === "Layanan & Harga");
    await page.locator('[data-panel="layanan"] details summary').nth(1).click();
    await page.fill("#l1-harga", "30000"); await page.fill("#l1-slot", "3");
    await page.click('[data-simpan-layanan="1"]');
    await page.waitForFunction(() => /Spotify disimpan/.test(document.getElementById("info").textContent));
    ok(E.sel("onb", "Paket_Pricing", 3, 2) === 30000 && E.sel("onb", "Paket_Pricing", 3, 5) === 3, "tersimpan di Paket_Pricing");
    await page.click('[data-tab-ke="lainnya"] >> visible=true');
    await page.click('[data-buka="pengaturan"]');
    await page.click("#qris-default");
    ok((await page.inputValue("#qris-url")).endsWith("/assets/img/qris.png"), "tombol QRIS web mengisi alamat");
    await page.fill("#qris-url", "https://elcastment.vercel.app/assets/img/qris.png"); // server uji memakai http://localhost
    await page.click("#simpan-qris");
    await page.waitForFunction(() => /QRIS diperbarui/.test(document.getElementById("info").textContent));
    await page.click('[data-tab-ke="lainnya"] >> visible=true');
    await page.click('[data-buka="log"]');
    ok(/Layanan & harga/.test(await page.textContent('[data-panel="log"]')) && /Pengaturan/.test(await page.textContent('[data-panel="log"]')), "log tercatat");
  });

  await langkah("Admin: kartu saldo/pendapatan/laba, kirim pengingat Email & WA, Lainnya -> Keuangan (biaya langganan, saldo awal)", async () => {
    E.sheet("bill", "Billing_Master").rows.push(["EL030", "Budi Santoso", "budi@mail.test", "0812-3456-7890", "Spotify", 25000, ser(2026, 11, 25), "Active"]);
    await page.click('[data-tab="ringkasan"]');
    await page.click("#segarkan");
    await page.waitForFunction(() => /EL030/.test(document.querySelector('[data-panel="ringkasan"]').textContent));
    const ring = await page.textContent('[data-panel="ringkasan"]');
    ok(/Saldo saat ini/.test(ring) && /Pendapatan bulan ini/.test(ring) && /Laba bersih bulan ini/.test(ring), "tiga kartu keuangan");
    await page.locator("summary:has-text('Kirim pengingat')").first().click();
    // Urutan daftar pengingat ikut tanggal hari ini: ambil link milik Budi (EL030).
    const semuaWa = await page.locator("[data-ingat-wa]").evaluateAll((xs) => xs.map((x) => x.getAttribute("href")));
    const wa = semuaWa.find((h) => /Kak%20Budi/.test(h)) || semuaWa[0];
    ok(wa.startsWith("https://wa.me/6281234567890?text=") && /Kak%20Budi/.test(wa) && /\*Rp25\.000\*/.test(decodeURIComponent(wa)), "link WA: " + wa.slice(0, 80));
    const n = surat.length;
    await page.locator("[data-ingat-email]").first().click();
    await page.waitForFunction(() => /Email pengingat terkirim/.test(document.getElementById("info").textContent));
    ok(surat.length === n + 1 && surat[n].to === "budi@mail.test" && /PENGINGAT/.test(surat[n].subject), "email pengingat terkirim");
    ok(/terakhir .*\(Email\)/.test(await page.textContent('[data-panel="ringkasan"]')), "pengingat terakhir tampil");

    await page.click('[data-tab="lainnya"]');
    await page.click('[data-buka="keuangan"]');
    ok((await page.textContent("#judul")) === "Keuangan");
    await page.fill("#kl0", "Netflix"); await page.fill("#kb0", "186000"); await page.fill("#kt0", "10");
    await page.click("#tambah-keluar");
    await page.fill("#kl1", "Spotify"); await page.fill("#kb1", "96000"); await page.fill("#kt1", "28");
    ok((await page.textContent("#total-keluar")) === "Rp282.000", "total dihitung langsung: " + await page.textContent("#total-keluar"));
    await page.click("#simpan-keluar");
    await page.waitForFunction(() => /2 langganan tersimpan/.test(document.getElementById("info").textContent));
    // Browser test memakai tanggal nyata, jadi angka dicek lewat rumus, bukan tanggal tertentu.
    const kp = await page.textContent('[data-panel="keuangan"]');
    ok(/Netflix/.test(kp) && /Spotify/.test(kp) && /(Terpotong|Belum)/.test(kp), "tabel auto-debet: " + kp.slice(-300));
    const angka = (re) => { const m = re.exec(kp); return m ? (m[1] === "−" ? -1 : 1) * Number(m[2].replace(/\./g, "")) : NaN; };
    const masuk = angka(/Pemasukan periode ini()Rp([\d.]+)/), potong = angka(/Sudah terpotong(−)Rp([\d.]+)/), saldo = angka(/Saldo saat ini(−?)Rp([\d.]+)/);
    ok(saldo === masuk + potong, "saldo = pemasukan - terpotong: " + [masuk, potong, saldo]);
    await page.click('[data-tab="ringkasan"]');
    const r2 = await page.textContent('[data-panel="ringkasan"]');
    ok(/Periode \d+ \w+ \d{4} – \d+ \w+ \d{4}/.test(r2), "periode tampil");
    ok(/Laba bersih bulan ini/.test(r2) && /biaya langganan Rp282\.000/.test(r2), "laba memakai total biaya Rp282.000");
    await page.screenshot({ path: "/tmp/admin-ringkasan.png", fullPage: true });
  });

  await langkah("Midtrans: tombol QRIS & VA (+biaya) di Konfirmasi, ikut durasi, membuka halaman bayar; pesan setelah kembali", async () => {
    process.env.MIDTRANS_SERVER_KEY = "SB-Mid-server-UJICOBA-123456";
    await page.route("https://app.sandbox.midtrans.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<h1>Snap palsu</h1>" }));
    await page.goto(B + "/konfirmasi?id=EL018");
    await page.waitForSelector('#otomatis [data-m="qris"]');
    ok(!(await page.isHidden("#otomatis")) && !(await page.isHidden("#label-manual")), "tombol otomatis + label manual tampil");
    await page.click('#durasi button[data-d="3"]');
    const t = await page.textContent("#otomatis");
    ok(/QRIS \/ GoPay \/ ShopeePay · Rp75\.000/.test(t) && /Transfer Bank \(VA\) · Rp79\.440/.test(t) && /biaya layanan Rp4\.440/.test(t), t);
    await page.screenshot({ path: "/tmp/konfirmasi-midtrans.png", fullPage: true });
    await Promise.all([page.waitForURL(/app\.sandbox\.midtrans\.com/), page.click('#otomatis [data-m="va"]')]);
    const o = E.sheet("bill", "Midtrans_Order").rows.slice(-1)[0];
    ok(o[3] === "EL018" && o[5] === 3 && o[8] === 79440 && o[9] === "va", JSON.stringify(o));
    await page.goto(B + "/konfirmasi?id=EL018&bayar=selesai&order_id=x&status_code=200&transaction_status=settlement");
    await page.waitForSelector("#kembali-bayar:not([hidden])");
    ok(/Pembayaran berhasil/.test(await page.textContent("#kembali-bayar")));
    delete process.env.MIDTRANS_SERVER_KEY;
  });

  await langkah("Layanan baru: unggah logo di Admin, kartu otomatis muncul di Beranda dengan logo, harga, slot, fitur & rincian", async () => {
    await page.goto(B + "/admin?tab=layanan");
    await page.waitForSelector("text=Tambah layanan baru");
    await page.click("text=Tambah layanan baru");
    await page.fill("#lbaru-paket", "Canva Pro"); await page.fill("#lbaru-harga", "25000"); await page.fill("#lbaru-slot", "5");
    await page.fill("#lbaru-judul", "Canva Pro Team"); await page.fill("#lbaru-resmi", "125000");
    await page.fill("#lbaru-fitur", "Desain premium\nBackground remover\nBrand kit");
    await page.setInputFiles("#lbaru-file", ROOT + "/public/assets/img/logo-elcastment.png");
    await page.waitForFunction(() => /^data:image\/(webp|png);base64,/.test(document.getElementById("lbaru-logo").value));
    const panjang = await page.evaluate(() => document.getElementById("lbaru-logo").value.length);
    ok(panjang > 100 && panjang <= 40000, "logo diperkecil: " + panjang + " karakter");
    await page.click('[data-simpan-layanan="baru"]');
    await page.waitForFunction(() => /Canva Pro/.test(document.getElementById("info").textContent) || /Canva Pro/.test(document.querySelector('[data-panel="layanan"]').textContent));
    const row = E.sheet("onb", "Paket_Pricing").rows.find((x) => x[0] === "Canva Pro");
    ok(row && /^data:image\//.test(row[5]) && row[8] === 125000, "tersimpan di Paket_Pricing");
    await page.goto(B + "/");
    await page.waitForSelector('[data-pilih="Canva Pro"]');
    const kartu = page.locator(".kartu-layanan", { hasText: "Canva Pro Team" });
    ok(/Rp25\.000/.test(await kartu.textContent()) && /Sisa 5 slot/.test(await kartu.textContent()) && /Background remover/.test(await kartu.textContent()), await kartu.textContent());
    ok(/^data:image\//.test(await kartu.locator("img").getAttribute("src")), "logo tampil");
    // Gambar kartu memakai loading="lazy": tampilkan tab Layanan & gulir ke kartunya dulu (Beranda kini lebih panjang karena banner).
    await page.evaluate(() => window.switchTab && switchTab("layanan"));
    await kartu.locator("img").scrollIntoViewIfNeeded();
    await kartu.locator("img").evaluate((i) => i.complete && i.naturalWidth ? null : new Promise((ok) => { i.loading = "eager"; i.addEventListener("load", ok, { once: true }); setTimeout(ok, 5000); }));
    ok((await kartu.locator("img").evaluate((i) => i.naturalWidth)) > 0, "gambar logo termuat");
    await kartu.locator("[data-detail]").click();
    const d = await page.textContent("#dl-isi");
    ok(/Rp125\.000 ÷ 5 = Rp25\.000/.test(d) && /Background remover/.test(d), d.slice(0, 300));
    await page.locator("#grid-layanan").screenshot({ path: "/tmp/beranda-layanan.png" });
    await page.keyboard.press("Escape");
  });

  await langkah("Waiting list: Beranda 'Gabung Waiting List' -> form antre -> urutan; Admin -> panel Waiting list -> Buka Grup Baru", async () => {
    const harga = E.sheet("onb", "Paket_Pricing").rows;
    const iY = harga.findIndex((r) => r[0] === "YouTube");
    harga[iY][3] = "Buka"; harga[iY][4] = 50;
    const sisa = (await (await page.request.get(B + "/api/paket")).json()).paket.find((p) => p.paket === "YouTube").sisa;
    harga[iY][4] = 50 - sisa; harga[iY][10] = 1; // penuh, kuota 1
    await page.goto(B + "/?tab=layanan");
    const a = page.locator('[data-pilih="YouTube"]');
    await page.waitForFunction(() => /Waiting List/.test((document.querySelector('[data-pilih="YouTube"]') || {}).textContent || ""));
    ok((await a.getAttribute("href")) === "/daftar?tunggu=1&paket=YouTube", await a.getAttribute("href"));
    await a.click();
    await page.waitForSelector("#antre-info:not([hidden])");
    ok(/Gabung Waiting List YouTube/.test(await page.textContent("#judul")) && (await page.isHidden("#pilih-paket")), "mode antre");
    await page.fill("#nama", "Eka Antre"); await page.fill("#email", "eka@mail.test"); await page.fill("#wa", "085555555555");
    await page.check("#setuju"); await page.click("#kirim");
    await page.waitForSelector("#hasil-antre:not([hidden])");
    ok((await page.textContent("#antre-urutan")).trim() === "1 / 1", await page.textContent("#antre-urutan"));
    await page.screenshot({ path: "/tmp/waiting-list.png", fullPage: true });
    await page.goto(B + "/admin?tab=pendaftar");
    await page.waitForSelector('[data-buka-grup="YouTube"]');
    ok(/1 \/ 1 orang/.test(await page.textContent('[data-panel="pendaftar"]')), "panel waiting list");
    await page.click('[data-buka-grup="YouTube"]');
    await page.waitForFunction(() => /Grup baru YouTube dibuka/.test(document.getElementById("info").textContent));
    ok(E.sheet("onb", "Paket_Pricing").rows[iY][4] === 50 - sisa + 1, "kapasitas bertambah");
    ok(E.sheet("onb", "Onboarding_Master").rows.find((x) => x[1] === "Eka Antre")[5] === "Pending", "Eka ditawari slot");
  });

  await langkah("Layanan: tombol Tutup/Buka Layanan; promo tampil di kartu, detail & daftar; ketentuan dari Admin di Lihat Detail; jumlah slot per akun", async () => {
    const rows = E.sheet("onb", "Paket_Pricing").rows;
    const iA = rows.findIndex((r) => r[0] === "Apple Music");
    rows[iA][12] = 15000; rows[iA][13] = ser(2027, 12, 31); rows[iA][14] = "Promo Tahun Baru"; rows[iA][11] = "Khusus pengguna iOS 17 ke atas"; rows[iA][8] = 99000; rows[iA][10] = 6;
    await page.goto(B + "/admin?tab=layanan");
    await page.waitForSelector('[data-panel="layanan"] summary:has-text("Apple Music")');
    const det = page.locator('[data-panel="layanan"] details', { hasText: "Apple Music" }).first();
    await det.locator("summary").click();
    const tb = det.locator("[data-status-layanan]");
    ok(/Tutup Layanan/.test(await tb.textContent()), "tombol tutup");
    await tb.click();
    await page.waitForFunction(() => /ditutup/.test(document.getElementById("info").textContent));
    ok(E.sheet("onb", "Paket_Pricing").rows[iA][3] === "Tutup");
    const det2 = page.locator("[data-panel=\"layanan\"] details", { hasText: "Apple Music" }).first();
    await det2.locator("summary").click();
    ok(/Buka Layanan/.test(await det2.locator("[data-status-layanan]").textContent()), "tombol buka muncul");
    await det2.locator("[data-status-layanan]").click();
    await page.waitForFunction(() => /dibuka kembali/.test(document.getElementById("info").textContent));
    ok(E.sheet("onb", "Paket_Pricing").rows[iA][3] === "Buka");
    await page.goto(B + "/?tab=layanan");
    await page.waitForFunction(() => /line-through/.test((document.querySelector('[data-harga="Apple Music"]') || {}).innerHTML || ""));
    const kartu = page.locator(".kartu-layanan", { hasText: "Apple Music" }).first();
    ok(/Rp20\.000\s*Rp15\.000/.test(await kartu.textContent()) && /Promo Tahun Baru: bulan pertama/.test(await kartu.textContent()), await kartu.textContent());
    await kartu.locator("[data-detail]").click();
    const d = await page.textContent("#dl-isi");
    ok(/Promo Tahun Baru bulan pertama/.test(d) && /Khusus pengguna iOS 17 ke atas/.test(d) && /Jumlah slot\s*6 akun/.test(d) && /Rp99\.000 ÷ 6 = Rp16\.500/.test(d), d.slice(0, 500));
    await page.locator("#dl-isi").screenshot({ path: "/tmp/detail-promo.png" });
    await page.keyboard.press("Escape");
    await page.goto(B + "/daftar?paket=Apple%20Music");
    await page.waitForSelector('input[name="paket"]');
    ok((await page.textContent("#total")) === "Rp15.000" && (await page.textContent("#label-total")) === "Total bulan pertama", await page.textContent("#total"));
  });

  await langkah("Favicon terpasang di semua halaman", async () => {
    for (const h of ["/", "/daftar", "/konfirmasi", "/masuk", "/akun", "/admin"]) {
      const t = await (await page.request.get(B + h)).text();
      ok(/<link rel="icon" href="\/favicon\.ico"/.test(t), "favicon di " + h);
    }
    for (const f of ["/favicon.ico", "/favicon-32.png", "/favicon-192.png", "/apple-touch-icon.png"]) ok((await page.request.get(B + f)).status() === 200, f);
  });

  ok(true);
  hasil.push([galat.length === 0, "Tidak ada error JavaScript di semua halaman", galat.join("\n")]);
  await browser.close(); server.close();
  let lulus = 0;
  hasil.forEach((r) => { console.log((r[0] ? "PASS " : "FAIL ") + r[1]); if (!r[0]) console.log("     " + r[2]); else lulus++; });
  console.log("\n" + lulus + "/" + hasil.length + " lulus");
  process.exitCode = lulus === hasil.length ? 0 : 1;
})().catch((e) => { console.error(e); server.close(); process.exit(1); });
