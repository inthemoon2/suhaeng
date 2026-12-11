'use strict';
const { handle } = require('../lib/handler');

module.exports = async (req, res) => {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const r = await handle({ method: req.method, headers: req.headers, body: req.body, ip });
  res.statusCode = r.status;
  for (const [k, v] of Object.entries(r.headers)) res.setHeader(k, v);
  res.end(r.body);
};
module.exports.config = { maxDuration: 60 };
