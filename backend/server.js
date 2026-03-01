const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');

const PORT = Number(process.env.PORT || 4000);
const DATA_FILE = path.join(__dirname, 'data.json');
const TOKEN_SECRET = process.env.TOKEN_SECRET || 'local-dev-secret-change-me';
const TOKEN_TTL_HOURS = 24 * 7;

function defaultSettings() {
  return {
    businessName: 'Prime Barber',
    address: 'Kadıköy, İstanbul',
    about:
      'Modern tekniklerle saç-sakal bakımı sunuyoruz. Hijyen, dakiklik ve müşteri memnuniyeti önceliğimizdir.',
    mapEmbedUrl: 'https://www.google.com/maps?q=Kadikoy+Istanbul&output=embed',
    photos: [
      'https://images.unsplash.com/photo-1517837016564-bfcf1de491d7?q=80&w=1200&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1599351431613-18ef1fdd27e1?q=80&w=1200&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1621605815971-fbc98d665033?q=80&w=1200&auto=format&fit=crop'
    ],
    workingHours: {
      start: 9,
      end: 20
    },
    slotMinutes: 60,
    maxAppointmentsPerSlot: 1,
    reminderMinutesBefore: 60,
    blockedSlots: []
  };
}

function derivePassword(password, salt) {
  return crypto.pbkdf2Sync(password, salt, 120000, 32, 'sha256').toString('hex');
}

function createUser({ id, name, phone, password, role }) {
  const salt = crypto.randomBytes(16).toString('hex');
  return {
    id,
    name,
    phone,
    role,
    passwordSalt: salt,
    passwordHash: derivePassword(password, salt),
    createdAt: new Date().toISOString()
  };
}

function defaultData() {
  return {
    users: [
      createUser({
        id: 'admin-1',
        name: 'Salon Admin',
        phone: '05000000000',
        password: 'admin123',
        role: 'admin'
      })
    ],
    appointments: [],
    messages: [],
    settings: defaultSettings()
  };
}

function ensureDataFile() {
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(defaultData(), null, 2));
  }
}

function readData() {
  ensureDataFile();
  const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));

  data.settings = {
    ...defaultSettings(),
    ...(data.settings || {})
  };

  let changed = false;
  data.users = (data.users || []).map(user => {
    if (user.passwordHash && user.passwordSalt) return user;
    const migrated = createUser({
      id: user.id,
      name: user.name,
      phone: user.phone,
      password: user.password || 'changeme123',
      role: user.role || 'customer'
    });
    changed = true;
    return migrated;
  });

  if (!Array.isArray(data.appointments)) data.appointments = [];
  if (!Array.isArray(data.messages)) data.messages = [];

  if (changed) writeData(data);
  return data;
}

function writeData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk.toString();
      if (body.length > 1_000_000) {
        reject(new Error('Body çok büyük'));
      }
    });
    req.on('end', () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error('Geçersiz JSON body'));
      }
    });
  });
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization'
  });
  res.end(JSON.stringify(payload));
}

function base64UrlEncode(input) {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(input) {
  return Buffer.from(input, 'base64url').toString('utf8');
}

function signToken(payloadObj) {
  const payload = base64UrlEncode(JSON.stringify(payloadObj));
  const signature = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${signature}`;
}

function verifyToken(token) {
  const [payload, signature] = (token || '').split('.');
  if (!payload || !signature) return null;

  const expected = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(payload)
    .digest('base64url');

  if (expected !== signature) return null;

  try {
    const data = JSON.parse(base64UrlDecode(payload));
    if (!data.exp || Date.now() > data.exp) return null;
    return data;
  } catch {
    return null;
  }
}

function issueSession(user) {
  return signToken({
    sub: user.id,
    role: user.role,
    exp: Date.now() + TOKEN_TTL_HOURS * 60 * 60 * 1000
  });
}

function getAuthUser(req, data) {
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) return null;
  const token = auth.slice('Bearer '.length);
  const session = verifyToken(token);
  if (!session) return null;
  const user = data.users.find(u => u.id === session.sub);
  if (!user || user.role !== session.role) return null;
  return user;
}

function requireAuth(req, res, data) {
  const user = getAuthUser(req, data);
  if (!user) {
    sendJson(res, 401, { error: 'Giriş gerekli veya oturum süresi bitti' });
    return null;
  }
  return user;
}

function requireAdmin(req, res, data) {
  const user = requireAuth(req, res, data);
  if (!user) return null;
  if (user.role !== 'admin') {
    sendJson(res, 403, { error: 'Admin yetkisi gerekli' });
    return null;
  }
  return user;
}

function generateId(prefix) {
  return `${prefix}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
}

function normalizeDate(input) {
  if (!input || !/^\d{4}-\d{2}-\d{2}$/.test(input)) return null;
  return input;
}

function normalizeTime(input) {
  if (!input || !/^\d{2}:\d{2}$/.test(input)) return null;
  return input;
}

function timeToMinutes(time) {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

function minutesToTime(minutes) {
  const h = String(Math.floor(minutes / 60)).padStart(2, '0');
  const m = String(minutes % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function isBlocked(settings, date, time) {
  return settings.blockedSlots.some(b => b.date === date && b.time === time);
}

function buildSlotList(date, data, skipAppointmentId = null) {
  const settings = data.settings;
  const openMinutes = settings.workingHours.start * 60;
  const closeMinutes = settings.workingHours.end * 60;
  const step = settings.slotMinutes;

  const appointments = data.appointments.filter(a => {
    if (a.id === skipAppointmentId) return false;
    return a.date === date && a.status === 'booked';
  });

  const slots = [];
  for (let current = openMinutes; current <= closeMinutes; current += step) {
    const time = minutesToTime(current);
    const bookedCount = appointments.filter(a => a.time === time).length;
    const blocked = isBlocked(settings, date, time);
    slots.push({
      time,
      bookedCount,
      blocked,
      available: !blocked && bookedCount < settings.maxAppointmentsPerSlot
    });
  }

  return slots;
}

function shouldSendReminder(now, appointment, reminderMinutesBefore) {
  if (appointment.status !== 'booked') return false;
  if (appointment.remindedAt) return false;
  const appointmentAt = new Date(`${appointment.date}T${appointment.time}:00`);
  const diff = (appointmentAt.getTime() - now.getTime()) / (1000 * 60);
  return diff > 0 && diff <= reminderMinutesBefore;
}

async function trySendWhatsApp(phone, text) {
  const provider = process.env.WHATSAPP_PROVIDER || 'mock';

  if (provider === 'mock') {
    return { ok: true, provider: 'mock', detail: 'Mesaj simülasyon olarak kaydedildi' };
  }

  if (provider === 'twilio') {
    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    const from = process.env.TWILIO_WHATSAPP_FROM;

    if (!accountSid || !authToken || !from) {
      return { ok: false, provider: 'twilio', detail: 'Twilio env değişkenleri eksik' };
    }

    const url = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;
    const body = new URLSearchParams({
      To: `whatsapp:${phone}`,
      From: `whatsapp:${from}`,
      Body: text
    });

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body
    });

    if (!response.ok) {
      const raw = await response.text();
      return { ok: false, provider: 'twilio', detail: raw.slice(0, 250) };
    }

    return { ok: true, provider: 'twilio', detail: 'Twilio gönderimi başarılı' };
  }

  return { ok: false, provider, detail: 'Desteklenmeyen provider' };
}

async function createAndSendMessage({ data, appointment, text, automated }) {
  const message = {
    id: generateId('msg'),
    appointmentId: appointment.id,
    phone: appointment.customerPhone,
    text,
    automated: Boolean(automated),
    sentAt: new Date().toISOString(),
    status: 'pending',
    provider: process.env.WHATSAPP_PROVIDER || 'mock',
    providerDetail: ''
  };

  const result = await trySendWhatsApp(message.phone, message.text);
  message.status = result.ok ? 'sent' : 'failed';
  message.provider = result.provider;
  message.providerDetail = result.detail;

  data.messages.push(message);
  return message;
}

async function runReminderSweep(data) {
  const now = new Date();
  const reminderMinutesBefore = data.settings.reminderMinutesBefore;
  const reminders = [];

  for (const appointment of data.appointments) {
    if (!shouldSendReminder(now, appointment, reminderMinutesBefore)) continue;

    const message = await createAndSendMessage({
      data,
      appointment,
      text: `Hatırlatma: ${appointment.date} ${appointment.time} randevunuz var.`,
      automated: true
    });

    appointment.remindedAt = new Date().toISOString();
    reminders.push({ appointmentId: appointment.id, messageId: message.id, status: message.status });
  }

  return reminders;
}

function pickUserPublic(user) {
  return { id: user.id, name: user.name, phone: user.phone, role: user.role };
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, { ok: true });

  const data = readData();
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = url.pathname;

  try {
    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, {
        ok: true,
        message: 'Backend çalışıyor',
        now: new Date().toISOString()
      });
    }

    if (req.method === 'GET' && pathname === '/api/public/info') {
      const s = data.settings;
      return sendJson(res, 200, {
        businessName: s.businessName,
        about: s.about,
        address: s.address,
        mapEmbedUrl: s.mapEmbedUrl,
        photos: s.photos
      });
    }

    if (req.method === 'POST' && pathname === '/api/auth/register') {
      const body = await parseJsonBody(req);
      const name = String(body.name || '').trim();
      const phone = String(body.phone || '').trim();
      const password = String(body.password || '');

      if (!name || !phone || password.length < 6) {
        return sendJson(res, 400, { error: 'name, phone zorunlu. password en az 6 karakter olmalı' });
      }

      if (data.users.some(u => u.phone === phone)) {
        return sendJson(res, 409, { error: 'Bu telefon numarası zaten kayıtlı' });
      }

      const user = createUser({
        id: generateId('usr'),
        name,
        phone,
        password,
        role: 'customer'
      });

      data.users.push(user);
      writeData(data);

      return sendJson(res, 201, {
        token: issueSession(user),
        user: pickUserPublic(user)
      });
    }

    if (req.method === 'POST' && pathname === '/api/auth/login') {
      const body = await parseJsonBody(req);
      const phone = String(body.phone || '').trim();
      const password = String(body.password || '');

      const user = data.users.find(u => u.phone === phone);
      if (!user) return sendJson(res, 401, { error: 'Telefon veya şifre hatalı' });

      const hash = derivePassword(password, user.passwordSalt);
      if (hash !== user.passwordHash) {
        return sendJson(res, 401, { error: 'Telefon veya şifre hatalı' });
      }

      return sendJson(res, 200, {
        token: issueSession(user),
        user: pickUserPublic(user)
      });
    }

    if (req.method === 'GET' && pathname === '/api/appointments/slots') {
      const date = normalizeDate(url.searchParams.get('date'));
      if (!date) return sendJson(res, 400, { error: 'date gerekli (YYYY-MM-DD)' });
      return sendJson(res, 200, { date, slots: buildSlotList(date, data) });
    }

    if (req.method === 'POST' && pathname === '/api/appointments') {
      const user = requireAuth(req, res, data);
      if (!user) return;
      if (user.role !== 'customer') return sendJson(res, 403, { error: 'Sadece müşteri randevu alabilir' });

      const body = await parseJsonBody(req);
      const date = normalizeDate(body.date);
      const time = normalizeTime(body.time);
      const note = String(body.note || '').slice(0, 300);

      if (!date || !time) return sendJson(res, 400, { error: 'date ve time gerekli' });

      const slot = buildSlotList(date, data).find(s => s.time === time);
      if (!slot || !slot.available) {
        return sendJson(res, 409, { error: 'Bu saat dolu, kapalı veya geçersiz' });
      }

      const appointment = {
        id: generateId('apt'),
        customerId: user.id,
        customerName: user.name,
        customerPhone: user.phone,
        date,
        time,
        note,
        status: 'booked',
        createdAt: new Date().toISOString(),
        remindedAt: null
      };

      data.appointments.push(appointment);
      writeData(data);
      return sendJson(res, 201, { appointment });
    }

    if (req.method === 'GET' && pathname === '/api/appointments/me') {
      const user = requireAuth(req, res, data);
      if (!user) return;

      const appointments = data.appointments.filter(a => a.customerId === user.id);
      appointments.sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));
      return sendJson(res, 200, { appointments });
    }

    if (req.method === 'PATCH' && pathname.startsWith('/api/appointments/me/')) {
      const user = requireAuth(req, res, data);
      if (!user) return;

      const appointmentId = pathname.split('/').pop();
      const appointment = data.appointments.find(a => a.id === appointmentId && a.customerId === user.id);
      if (!appointment) return sendJson(res, 404, { error: 'Randevu bulunamadı' });

      const body = await parseJsonBody(req);
      if (body.status !== 'cancelled') return sendJson(res, 400, { error: 'Sadece iptal işlemi desteklenir' });

      appointment.status = 'cancelled';
      writeData(data);
      return sendJson(res, 200, { appointment });
    }

    if (req.method === 'GET' && pathname === '/api/admin/appointments') {
      const admin = requireAdmin(req, res, data);
      if (!admin) return;

      const date = normalizeDate(url.searchParams.get('date'));
      const appointments = date ? data.appointments.filter(a => a.date === date) : data.appointments;
      appointments.sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
      return sendJson(res, 200, { appointments });
    }

    if (req.method === 'PATCH' && pathname.startsWith('/api/admin/appointments/')) {
      const admin = requireAdmin(req, res, data);
      if (!admin) return;

      const appointmentId = pathname.split('/').pop();
      const appointment = data.appointments.find(a => a.id === appointmentId);
      if (!appointment) return sendJson(res, 404, { error: 'Randevu bulunamadı' });

      const body = await parseJsonBody(req);

      if (body.status) {
        const status = String(body.status);
        if (!['booked', 'cancelled', 'completed'].includes(status)) {
          return sendJson(res, 400, { error: 'Geçersiz status' });
        }
        appointment.status = status;
      }

      if (body.date || body.time) {
        const nextDate = normalizeDate(body.date || appointment.date);
        const nextTime = normalizeTime(body.time || appointment.time);

        if (!nextDate || !nextTime) return sendJson(res, 400, { error: 'Geçersiz tarih/saat' });

        const slot = buildSlotList(nextDate, data, appointment.id).find(s => s.time === nextTime);
        if (!slot || !slot.available) {
          return sendJson(res, 409, { error: 'Yeni tarih/saat dolu, kapalı veya geçersiz' });
        }

        appointment.date = nextDate;
        appointment.time = nextTime;
        appointment.remindedAt = null;
      }

      writeData(data);
      return sendJson(res, 200, { appointment });
    }

    if (req.method === 'GET' && pathname === '/api/admin/settings') {
      const admin = requireAdmin(req, res, data);
      if (!admin) return;
      return sendJson(res, 200, { settings: data.settings });
    }

    if (req.method === 'PATCH' && pathname === '/api/admin/settings') {
      const admin = requireAdmin(req, res, data);
      if (!admin) return;

      const body = await parseJsonBody(req);
      const s = data.settings;

      if (body.businessName) s.businessName = String(body.businessName).slice(0, 80);
      if (body.about) s.about = String(body.about).slice(0, 600);
      if (body.address) s.address = String(body.address).slice(0, 180);
      if (body.mapEmbedUrl) s.mapEmbedUrl = String(body.mapEmbedUrl).slice(0, 500);

      if (body.workingHours) {
        const start = Number(body.workingHours.start);
        const end = Number(body.workingHours.end);
        if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > 23 || start >= end) {
          return sendJson(res, 400, { error: 'Çalışma saati geçersiz' });
        }
        s.workingHours = { start, end };
      }

      if (body.slotMinutes != null) {
        const slotMinutes = Number(body.slotMinutes);
        if (![15, 30, 45, 60].includes(slotMinutes)) {
          return sendJson(res, 400, { error: 'slotMinutes sadece 15/30/45/60 olabilir' });
        }
        s.slotMinutes = slotMinutes;
      }

      if (body.maxAppointmentsPerSlot != null) {
        const n = Number(body.maxAppointmentsPerSlot);
        if (!Number.isInteger(n) || n < 1 || n > 10) {
          return sendJson(res, 400, { error: 'maxAppointmentsPerSlot 1-10 arasında olmalı' });
        }
        s.maxAppointmentsPerSlot = n;
      }

      if (body.reminderMinutesBefore != null) {
        const n = Number(body.reminderMinutesBefore);
        if (!Number.isInteger(n) || n < 5 || n > 24 * 60) {
          return sendJson(res, 400, { error: 'reminderMinutesBefore 5-1440 arasında olmalı' });
        }
        s.reminderMinutesBefore = n;
      }

      if (Array.isArray(body.photos)) {
        s.photos = body.photos.map(v => String(v).slice(0, 500)).slice(0, 10);
      }

      writeData(data);
      return sendJson(res, 200, { settings: s });
    }

    if (req.method === 'POST' && pathname === '/api/admin/blocked-slots') {
      const admin = requireAdmin(req, res, data);
      if (!admin) return;

      const body = await parseJsonBody(req);
      const date = normalizeDate(body.date);
      const time = normalizeTime(body.time);
      if (!date || !time) return sendJson(res, 400, { error: 'date/time gerekli' });

      if (isBlocked(data.settings, date, time)) {
        return sendJson(res, 409, { error: 'Bu slot zaten kapalı' });
      }

      data.settings.blockedSlots.push({ id: generateId('blk'), date, time });
      writeData(data);
      return sendJson(res, 201, { blockedSlots: data.settings.blockedSlots });
    }

    if (req.method === 'DELETE' && pathname.startsWith('/api/admin/blocked-slots/')) {
      const admin = requireAdmin(req, res, data);
      if (!admin) return;

      const blockId = pathname.split('/').pop();
      const before = data.settings.blockedSlots.length;
      data.settings.blockedSlots = data.settings.blockedSlots.filter(b => b.id !== blockId);
      if (before === data.settings.blockedSlots.length) {
        return sendJson(res, 404, { error: 'Kapatılmış slot bulunamadı' });
      }

      writeData(data);
      return sendJson(res, 200, { blockedSlots: data.settings.blockedSlots });
    }

    if (req.method === 'POST' && pathname === '/api/admin/whatsapp/send') {
      const admin = requireAdmin(req, res, data);
      if (!admin) return;

      const body = await parseJsonBody(req);
      const appointmentId = String(body.appointmentId || '');
      const messageText = String(body.message || '').trim();

      if (!messageText) return sendJson(res, 400, { error: 'Mesaj boş olamaz' });
      const appointment = data.appointments.find(a => a.id === appointmentId);
      if (!appointment) return sendJson(res, 404, { error: 'Randevu bulunamadı' });

      const message = await createAndSendMessage({
        data,
        appointment,
        text: messageText,
        automated: false
      });

      writeData(data);
      return sendJson(res, 200, { message });
    }

    if (req.method === 'GET' && pathname === '/api/admin/messages') {
      const admin = requireAdmin(req, res, data);
      if (!admin) return;
      const messages = data.messages.slice().sort((a, b) => b.sentAt.localeCompare(a.sentAt));
      return sendJson(res, 200, { messages });
    }

    if (req.method === 'POST' && pathname === '/api/admin/reminders/run') {
      const admin = requireAdmin(req, res, data);
      if (!admin) return;
      const results = await runReminderSweep(data);
      writeData(data);
      return sendJson(res, 200, { triggered: results.length, results });
    }

    return sendJson(res, 404, { error: 'Route bulunamadı' });
  } catch (error) {
    return sendJson(res, 500, { error: error.message || 'Sunucu hatası' });
  }
});

setInterval(async () => {
  try {
    const data = readData();
    const results = await runReminderSweep(data);
    if (results.length > 0) writeData(data);
  } catch (error) {
    console.error('Reminder loop error:', error.message);
  }
}, 30 * 1000);

server.listen(PORT, () => {
  console.log(`Backend running on http://localhost:${PORT}`);
  console.log('Admin giriş: phone=05000000000, password=admin123');
  console.log(`WhatsApp provider: ${process.env.WHATSAPP_PROVIDER || 'mock'}`);
});
