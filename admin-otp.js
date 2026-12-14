/* Admin OTP for Chiku Type (Vercel serverless function).
   POST /api/admin-otp   Authorization: Bearer <Firebase ID token>
   body: { action: 'status' | 'send' | 'verify', device?: string, code?: string }
   - status : is this device already trusted?
   - send   : email a 6 digit code to the admin (valid 10 min)
   - verify : check the code; on success returns a new device token (the browser stores it, so OTP is asked only once per device) */
const crypto = require('crypto');
const admin = require('firebase-admin');
const nodemailer = require('nodemailer');

const MIN_GAP = 30 * 1000;        // gap between two code emails
const MAX_PER_HOUR = 5;           // code emails per hour
const OTP_TTL = 10 * 60 * 1000;   // code validity
const MAX_TRIES = 5;              // wrong attempts per code
const MAX_DEVICES = 10;           // trusted devices kept per admin

function init() {
  if (admin.apps.length) return;
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT || '').trim();
  if (!raw) throw Object.assign(new Error('not_configured'), { code: 'not_configured' });
  const txt = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
  admin.initializeApp({ credential: admin.credential.cert(JSON.parse(txt)) });
}
const secret = () => process.env.OTP_SECRET || process.env.FIREBASE_SERVICE_ACCOUNT || 'chiku';
const hmac = (s) => crypto.createHmac('sha256', secret()).update(s).digest('hex');
const mask = (e) => { const [a, d] = e.split('@'); return (a.slice(0, 2) + '***@' + d); };
const safeEq = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };

function mailer() {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) throw Object.assign(new Error('not_configured'), { code: 'not_configured' });
  const port = +process.env.SMTP_PORT || 465;
  return nodemailer.createTransport({ host: process.env.SMTP_HOST, port, secure: port === 465, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } });
}

// browsers on these origins may call this API (localhost is allowed so OTP is also asked when the code is run locally)
const ALLOW = [/^https:\/\/(www\.)?chikutype\.com$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];
function cors(req, res) {
  const o = String(req.headers.origin || '');
  const extra = (process.env.ALLOWED_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean);
  if (o && (ALLOW.some(r => r.test(o)) || extra.includes(o))) {
    res.setHeader('Access-Control-Allow-Origin', o);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '600');
  }
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  cors(req, res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  const out = (code, obj) => res.status(code).json(obj);
  if (req.method !== 'POST') return out(405, { error: 'method' });
  try {
    init();
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    if (!m) return out(401, { error: 'auth' });
    let tok;
    try { tok = await admin.auth().verifyIdToken(m[1]); } catch (e) { return out(401, { error: 'auth' }); }
    const db = admin.firestore();
    const uid = tok.uid, email = (tok.email || '').toLowerCase();

    // only real admins may use this endpoint
    const listed = (process.env.ADMIN_EMAILS || 'xorinta@gmail.com').split(',').map(x => x.trim().toLowerCase()).filter(Boolean).includes(email);
    const isAdmin = listed || (await db.doc('admins/' + uid).get()).exists;
    if (!isAdmin) return out(403, { error: 'not_admin' });
    if (!email) return out(400, { error: 'no_email' });

    const action = String(body.action || '');
    const now = Date.now();
    const devRef = db.doc('adminDevices/' + uid), otpRef = db.doc('adminOtp/' + uid);

    if (action === 'status') {
      const dev = String(body.device || '');
      if (!/^[a-f0-9]{64}$/.test(dev)) return out(200, { trusted: false });
      const d = (await devRef.get()).data() || {};
      return out(200, { trusted: (d.h || []).includes(hmac(uid + ':' + dev)) });
    }

    if (action === 'send') {
      const cur = (await otpRef.get()).data() || {};
      const sends = (cur.sends || []).filter(t => now - t < 3600e3);
      if (cur.last && now - cur.last < MIN_GAP) return out(429, { error: 'wait', wait: Math.ceil((MIN_GAP - (now - cur.last)) / 1000) });
      if (sends.length >= MAX_PER_HOUR) return out(429, { error: 'limit' });
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
      const ua = String(req.headers['user-agent'] || '').slice(0, 120);
      await otpRef.set({ h: hmac(uid + ':' + code), exp: now + OTP_TTL, tries: 0, last: now, sends: sends.concat(now) });
      try {
        await mailer().sendMail({
          from: process.env.MAIL_FROM || process.env.SMTP_USER, to: email,
          subject: 'Chiku Type admin verification code: ' + code,
          text: 'Your Chiku Type admin verification code is ' + code + '.\nIt is valid for 10 minutes.\n\nRequested from IP ' + ip + '\nBrowser: ' + ua + '\n\nIf this was not you, ignore this email and change your password.',
          html: '<p>Your Chiku Type admin verification code is</p><p style="font-size:30px;font-weight:700;letter-spacing:6px">' + code + '</p><p>It is valid for 10 minutes.</p><p style="color:#666;font-size:13px">Requested from IP ' + ip + '<br>Browser: ' + ua.replace(/</g, '&lt;') + '<br>If this was not you, ignore this email and change your password.</p>'
        });
      } catch (e) {
        await otpRef.delete().catch(() => {});
        if (e && e.code === 'not_configured') return out(503, { error: 'not_configured' });
        console.error('mail failed', e && e.message);
        return out(502, { error: 'mail' });
      }
      return out(200, { ok: true, to: mask(email) });
    }

    if (action === 'verify') {
      const code = String(body.code || '').replace(/\s/g, '');
      if (!/^\d{6}$/.test(code)) return out(400, { error: 'format' });
      const o = (await otpRef.get()).data();
      if (!o || o.exp < now) return out(400, { error: 'expired' });
      if (o.tries >= MAX_TRIES) { await otpRef.delete(); return out(429, { error: 'locked' }); }
      if (!safeEq(o.h, hmac(uid + ':' + code))) {
        await otpRef.update({ tries: (o.tries || 0) + 1 });
        return out(400, { error: 'wrong', left: MAX_TRIES - (o.tries || 0) - 1 });
      }
      const device = crypto.randomBytes(32).toString('hex');
      const d = (await devRef.get()).data() || {};
      const h = (d.h || []).concat(hmac(uid + ':' + device)).slice(-MAX_DEVICES);
      await devRef.set({ h, at: now });
      await otpRef.delete();
      return out(200, { ok: true, device });
    }

    return out(400, { error: 'action' });
  } catch (e) {
    if (e && e.code === 'not_configured') return out(503, { error: 'not_configured' });
    console.error('admin-otp', e && e.message);
    return out(500, { error: 'server' });
  }
};
