// POST /api/daftar {nama, email, wa, paket}
const { handler } = require("../lib/http");
const data = require("../lib/data");

module.exports = handler(["POST"], async (req) => data.daftar(req.data || {}));
