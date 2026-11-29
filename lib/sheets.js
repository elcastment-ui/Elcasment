// Akses Google Sheets API v4 dengan service account (tanpa library tambahan).
const crypto = require("crypto");
const config = require("./config");

const BASE = "https://sheets.googleapis.com/v4/spreadsheets/";
let tokenCache = null;
const metaCache = {}; // spreadsheetId -> {at, sheets: {title: sheetId}}

const b64url = (buf) => Buffer.from(buf).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

async function getToken() {
  if (tokenCache && tokenCache.exp > Date.now() + 60000) return tokenCache.token;
  const sa = config.serviceAccount();
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({
    iss: sa.client_email, scope: "https://www.googleapis.com/auth/spreadsheets",
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600
  }));
  const sig = b64url(crypto.createSign("RSA-SHA256").update(head + "." + claim).sign(sa.private_key));
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: head + "." + claim + "." + sig }).toString()
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error("Login Google service account gagal (" + r.status + "). Cek GOOGLE_SERVICE_ACCOUNT_JSON.");
  tokenCache = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return tokenCache.token;
}

async function api(method, url, body) {
  for (let coba = 0; coba < 3; coba++) {
    const token = await getToken();
    const r = await fetch(url, {
      method,
      headers: Object.assign({ authorization: "Bearer " + token }, body ? { "content-type": "application/json" } : {}),
      body: body ? JSON.stringify(body) : undefined
    });
    if (r.ok) return r.json();
    if ((r.status === 429 || r.status >= 500) && coba < 2) { await new Promise((ok) => setTimeout(ok, 400 * (coba + 1))); continue; }
    const j = await r.json().catch(() => ({}));
    const pesan = (j.error && j.error.message) || r.statusText;
    if (r.status === 403) throw new Error("Akses ke spreadsheet ditolak. Pastikan spreadsheet sudah dibagikan (Editor) ke email service account. " + pesan);
    if (r.status === 404) throw new Error("Spreadsheet tidak ditemukan. Cek ID spreadsheet di Environment Variables.");
    throw new Error("Google Sheets error " + r.status + ": " + pesan);
  }
}

const quote = (title) => "'" + String(title).replace(/'/g, "''") + "'";
const colLetter = (n) => { let s = ""; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };

async function sheetsMeta(id, segarkan) {
  const c = metaCache[id];
  if (!segarkan && c && Date.now() - c.at < 300000) return c.sheets;
  const j = await api("GET", BASE + id + "?fields=sheets.properties(sheetId,title)");
  const sheets = {};
  (j.sheets || []).forEach((s) => { sheets[s.properties.title] = s.properties.sheetId; });
  metaCache[id] = { at: Date.now(), sheets };
  return sheets;
}

/** Baca beberapa sheet sekaligus. Sheet yang tidak ada -> null. Nilai mentah (tanggal = serial number). */
async function bacaSheets(id, judul) {
  const meta = await sheetsMeta(id);
  const ada = judul.filter((t) => meta[t] !== undefined);
  const hasil = {};
  judul.forEach((t) => { hasil[t] = null; });
  if (!ada.length) return hasil;
  const qs = ada.map((t) => "ranges=" + encodeURIComponent(quote(t))).join("&");
  const j = await api("GET", BASE + id + "/values:batchGet?" + qs + "&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER");
  (j.valueRanges || []).forEach((vr, i) => { hasil[ada[i]] = vr.values || []; });
  return hasil;
}

/**
 * Tulis beberapa sel (satu panggilan, atomik).
 * cells: [{row, col, value, format}] ; format: "date" | "datetime" | undefined ; value null/"" = kosongkan.
 */
async function tulisSel(id, title, cells) {
  if (!cells.length) return;
  const meta = await sheetsMeta(id);
  const sheetId = meta[title];
  if (sheetId === undefined) throw new Error("Sheet " + title + " tidak ditemukan.");
  const requests = cells.map((c) => {
    const v = c.value;
    const uev = (v === null || v === undefined || v === "") ? {} :
      typeof v === "number" ? { numberValue: v } : typeof v === "boolean" ? { boolValue: v } : { stringValue: String(v) };
    const cell = { userEnteredValue: uev };
    let fields = "userEnteredValue";
    if (c.format) {
      cell.userEnteredFormat = { numberFormat: c.format === "date" ? { type: "DATE", pattern: "dd/MM/yyyy" } : { type: "DATE_TIME", pattern: "dd/MM/yyyy HH:mm:ss" } };
      fields += ",userEnteredFormat.numberFormat";
    }
    return { updateCells: { start: { sheetId, rowIndex: c.row - 1, columnIndex: c.col - 1 }, rows: [{ values: [cell] }], fields } };
  });
  await api("POST", BASE + id + ":batchUpdate", { requests });
}

/** Tambah satu baris di bawah tabel. Kembalikan nomor barisnya. formats: {kolom(1-based): "date"|"datetime"} */
async function tambahBaris(id, title, values, formats) {
  const range = encodeURIComponent(quote(title) + "!A1");
  const j = await api("POST", BASE + id + "/values/" + range + ":append?valueInputOption=RAW&insertDataOption=INSERT_ROWS",
                      { values: [values.map((v) => (v === null || v === undefined ? "" : v))] });
  const m = /![A-Z]+(\d+)/.exec((j.updates && j.updates.updatedRange) || "");
  if (!m) throw new Error("Gagal membaca posisi baris baru di " + title + ".");
  const row = parseInt(m[1], 10);
  if (formats && Object.keys(formats).length) {
    await tulisSel(id, title, Object.keys(formats).map((col) => ({ row, col: Number(col), value: values[Number(col) - 1], format: formats[col] })));
  }
  return row;
}

/** Buat sheet bila belum ada, lengkap dengan header. */
async function pastikanSheet(id, title, header) {
  const meta = await sheetsMeta(id);
  if (meta[title] !== undefined) return;
  await api("POST", BASE + id + ":batchUpdate", { requests: [{ addSheet: { properties: { title } } }] });
  await sheetsMeta(id, true);
  if (header) {
    await api("PUT", BASE + id + "/values/" + encodeURIComponent(quote(title) + "!A1:" + colLetter(header.length) + "1") + "?valueInputOption=RAW", { values: [header] });
  }
}

module.exports = { bacaSheets, tulisSel, tambahBaris, pastikanSheet, colLetter, _reset: () => { tokenCache = null; Object.keys(metaCache).forEach((k) => delete metaCache[k]); } };
