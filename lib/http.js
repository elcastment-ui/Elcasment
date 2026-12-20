// Pembungkus handler: metode, body JSON, perlindungan CSRF sederhana, pesan error yang aman.
class UserError extends Error {
  constructor(msg, status) { super(msg); this.status = status || 400; }
}

function json(res, status, obj) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(obj));
}

async function bacaBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") { try { return JSON.parse(req.body || "{}"); } catch (e) { return {}; } }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); } catch (e) { return {}; }
}

function handler(metode, fn, opsi) {
  opsi = opsi || {};
  return async (req, res) => {
    try {
      if (metode.indexOf(req.method) < 0) return json(res, 405, { error: "Metode tidak diizinkan." });
      if (req.method === "POST") {
        // Header khusus ini hanya bisa dikirim oleh halaman Elcastment sendiri (bukan form dari situs lain).
        // Pengecualian hanya untuk webhook yang dilindungi tanda tangan sendiri (Midtrans).
        if (!opsi.tanpaCsrf && req.headers["x-elcastment"] !== "1") return json(res, 403, { error: "Permintaan ditolak." });
        req.data = await bacaBody(req);
      }
      const query = req.query || Object.fromEntries(new URL(req.url, "http://x").searchParams);
      req.q = query;
      const hasil = await fn(req, res);
      if (!res.writableEnded) json(res, 200, hasil || { ok: true });
    } catch (e) {
      if (e instanceof UserError) return json(res, e.status, { error: e.message });
      console.error(e);
      const pesan = /Pengaturan|spreadsheet|service account|Sheets error|SESSION_SECRET/i.test(e.message) ? e.message : "Terjadi kesalahan di server. Silakan coba lagi.";
      json(res, 500, { error: pesan });
    }
  };
}

module.exports = { handler, json, UserError };
