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
    Paket_Pricing: [["Paket", "Harga", "QR"], ["Netflix", 52000, "https://qr.test/n.png"], ["Spotify", 25000, "https://qr.test/s.png"], ["YouTube", 45000, ""], ["Apple Music", 25000, ""]],
    Template_Layanan: [["Paket", "Subjek", "Pembuka", "Label", "Tombol", "Teks", "Label Info", "Isi Info", "Langkah", "Catatan"],
                       ["Netflix", "Akses Netflix", "Berikut akses.", "Akun Login", "Tidak", "", "", "", "Buka Netflix", ""]],
    Settings: [["QrisURL", "https://qr.test/default.png"]]
  }
});
global.fetch = E.fetch;
const surat = [];
global.__ELC_MAILER = { sendMail: async (m) => { surat.push(m); } };

const handlers = {};
["paket", "daftar", "konfirmasi", "auth", "akun", "admin"].forEach((n) => { handlers[n] = require(ROOT + "/api/" + n); });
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
    await page.goto(B + "/?tab=ketentuan");
    ok(await page.locator("#section-ketentuan").isVisible(), "tab ketentuan terbuka");
  });

  await langkah("Daftar: paket dari Paket_Pricing, prefill ?paket, wajib setuju ketentuan, hasil menampilkan Registration ID", async () => {
    await page.goto(B + "/daftar?paket=Spotify");
    await page.waitForSelector('input[name="paket"]');
    ok((await page.locator('input[name="paket"]').count()) === 4, "4 paket");
    ok(await page.locator('input[name="paket"][value="Spotify"]').isChecked(), "Spotify terpilih");
    await page.fill("#nama", "Budi Santoso"); await page.fill("#email", "budi@mail.test"); await page.fill("#wa", "081234567890");
    await page.click("#kirim");
    ok(/Ketentuan/.test(await page.textContent("#pesan")), "harus setuju ketentuan");
    await page.check("#setuju"); await page.click("#kirim");
    await page.waitForSelector("#hasil:not([hidden])");
    const id = await page.textContent("#hasil-id");
    ok(/^ELREG-/.test(id), id);
    ok((await page.getAttribute("#ke-konfirmasi", "href")) === "/konfirmasi?id=" + id);
    ok(surat.some((s) => s.to === "budi@mail.test"), "email tagihan");
  });

  await langkah("Konfirmasi pelanggan: pilih 3 bulan -> total Rp75.000 -> terkirim", async () => {
    await page.goto(B + "/konfirmasi?id=el018");
    await page.waitForSelector("#info:not([hidden])");
    await page.click('#durasi button[data-d="3"]');
    ok((await page.textContent("#i-total")) === "Rp75.000", await page.textContent("#i-total"));
    await page.click("#btn-bayar");
    await page.waitForSelector("#selesai:not([hidden])");
    ok(/3 bulan/.test(await page.textContent("#selesai-teks")));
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
    await page.click('[data-tab="profil"]'); await page.click("#keluar");
    await page.waitForURL(B + "/");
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
    await page.locator(".kolom-bar").nth(4).focus();
    ok(/Okt 26: Rp25\.000 \(1 transaksi\)/.test(await page.textContent("#tip")), "tooltip grafik: " + await page.textContent("#tip"));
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
    await page.click('[data-tab="pelanggan"]');
    await page.fill("#cari", "rio");
    ok((await page.locator("#daftar-pelanggan details").count()) === 1, "pencarian");
    await page.locator("#daftar-pelanggan summary").first().click();
    const i = await page.locator("[data-status]").first().getAttribute("data-status");
    await page.selectOption("#cs" + i, "Suspend");
    await page.click('[data-status="' + i + '"]');
    await page.waitForFunction(() => /Suspend/.test(document.getElementById("info").textContent));
    ok(E.sel("bill", "Billing_Master", 3, 8) === "Suspend", "status tersimpan");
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

  ok(true);
  hasil.push([galat.length === 0, "Tidak ada error JavaScript di semua halaman", galat.join("\n")]);
  await browser.close(); server.close();
  let lulus = 0;
  hasil.forEach((r) => { console.log((r[0] ? "PASS " : "FAIL ") + r[1]); if (!r[0]) console.log("     " + r[2]); else lulus++; });
  console.log("\n" + lulus + "/" + hasil.length + " lulus");
  process.exitCode = lulus === hasil.length ? 0 : 1;
})().catch((e) => { console.error(e); server.close(); process.exit(1); });
