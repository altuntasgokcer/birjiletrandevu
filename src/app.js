import express from 'express';
import cors from 'cors';
import { prisma } from './db.js';
import { buildSlots, normalizeDate, normalizeTime } from './slots.js';
import { createPassword, generateId, hashPassword, issueToken, publicUser, verifyToken } from './auth.js';
import { sendWhatsApp } from './whatsapp.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

function settingsDto(raw) {
  return {
    businessName: raw.businessName,
    address: raw.address,
    about: raw.about,
    mapEmbedUrl: raw.mapEmbedUrl,
    photos: JSON.parse(raw.photosJson || '[]'),
    workingHours: { start: raw.workStart, end: raw.workEnd },
    slotMinutes: raw.slotMinutes,
    maxAppointmentsPerSlot: raw.maxAppointmentsPerSlot,
    reminderMinutesBefore: raw.reminderMinutesBefore
  };
}

function barberDto(raw) {
  return {
    id: raw.id,
    name: raw.name,
    workStart: raw.workStart,
    workEnd: raw.workEnd,
    isActive: raw.isActive
  };
}

async function getSettings() {
  return prisma.appSettings.findUniqueOrThrow({ where: { id: 1 } });
}

async function listBarbers({ activeOnly = false } = {}) {
  return prisma.barber.findMany({
    where: activeOnly ? { isActive: true } : {},
    orderBy: [{ createdAt: 'asc' }]
  });
}

async function createMessageLog({ appointment, text, automated }) {
  const sent = await sendWhatsApp(appointment.customerPhone, text);
  return prisma.message.create({
    data: {
      id: generateId('msg'),
      appointmentId: appointment.id,
      phone: appointment.customerPhone,
      text,
      automated: Boolean(automated),
      status: sent.ok ? 'sent' : 'failed',
      provider: sent.provider,
      providerDetail: sent.detail
    }
  });
}

function localTodayYmd() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDateTR(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  if (!m) return String(ymd || '');
  return `${m[3]}.${m[2]}.${m[1]}`;
}

function bookingConfirmationText(appointment) {
  const isToday = appointment.date === localTodayYmd();
  const barberText = appointment.barberName ? `Berber: ${appointment.barberName}. ` : '';
  if (isToday) {
    return `Randevunuz oluşturuldu. ${barberText}Bugün randevunuz saat ${appointment.time}'tedir. Lütfen zamanında geliniz.`;
  }
  return `Randevunuz oluşturuldu. ${barberText}Randevu tarihiniz ${formatDateTR(appointment.date)}, saat ${appointment.time}.`;
}

async function authUser(req) {
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) return null;
  const session = verifyToken(auth.slice(7));
  if (!session) return null;
  const user = await prisma.user.findUnique({ where: { id: session.sub } });
  if (!user || user.role !== session.role) return null;
  return user;
}

async function requireAuth(req, res, next) {
  const user = await authUser(req);
  if (!user) return res.status(401).json({ error: 'Giriş gerekli' });
  req.user = user;
  next();
}

async function requireAdmin(req, res, next) {
  const user = await authUser(req);
  if (!user) return res.status(401).json({ error: 'Giriş gerekli' });
  if (user.role !== 'admin') return res.status(403).json({ error: 'Yönetici yetkisi gerekli' });
  req.user = user;
  next();
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, now: new Date().toISOString() });
});

app.get('/api/public/info', async (_req, res, next) => {
  try {
    const [settings, barbers] = await Promise.all([getSettings(), listBarbers({ activeOnly: true })]);
    res.json({ ...settingsDto(settings), barbers: barbers.map(barberDto) });
  } catch (error) {
    next(error);
  }
});

app.post('/api/auth/register', async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const phone = String(req.body.phone || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();

    const isGmail = /^[^\s@]+@gmail\.com$/i.test(email);
    if (!name || !phone || !isGmail) {
      return res.status(400).json({ error: 'Ad soyad, telefon ve gecerli bir Gmail adresi zorunlu' });
    }

    const exists = await prisma.user.findUnique({ where: { phone } });
    if (exists) return res.status(409).json({ error: 'Telefon numarası kayıtlı' });

    const user = await prisma.user.create({
      data: {
        id: generateId('usr'),
        name,
        phone,
        role: 'customer',
        // Customer auth is phone-based in this version. Keep hash fields populated for schema compatibility.
        ...createPassword(generateId('pwd'))
      }
    });

    res.status(201).json({ token: issueToken(user), user: publicUser(user) });
  } catch (error) {
    next(error);
  }
});

app.post('/api/auth/login', async (req, res, next) => {
  try {
    const phone = String(req.body.phone || '').trim();
    const user = await prisma.user.findUnique({ where: { phone } });

    if (!user || user.role !== 'customer') return res.status(401).json({ error: 'Müşteri hesabı bulunamadı' });

    res.json({ token: issueToken(user), user: publicUser(user) });
  } catch (error) {
    next(error);
  }
});

app.post('/api/auth/admin-login', async (req, res, next) => {
  try {
    const phone = String(req.body.phone || '').trim();
    const password = String(req.body.password || '');
    const user = await prisma.user.findUnique({ where: { phone } });

    if (!user) return res.status(401).json({ error: 'Telefon veya şifre hatalı' });
    if (user.role !== 'admin') return res.status(403).json({ error: 'Bu giriş sadece yönetici içindir' });
    if (hashPassword(password, user.passwordSalt) !== user.passwordHash) {
      return res.status(401).json({ error: 'Telefon veya şifre hatalı' });
    }

    res.json({ token: issueToken(user), user: publicUser(user) });
  } catch (error) {
    next(error);
  }
});

app.get('/api/appointments/slots', async (req, res, next) => {
  try {
    const date = normalizeDate(req.query.date);
    const barberId = String(req.query.barberId || '').trim();
    if (!date) return res.status(400).json({ error: 'Tarih gerekli (YYYY-MM-DD)' });

    const [settings, barbers, blockedSlots, appointments] = await Promise.all([
      getSettings(),
      listBarbers({ activeOnly: true }),
      prisma.blockedSlot.findMany({ where: { date } }),
      prisma.appointment.findMany({ where: { date } })
    ]);

    if (!barbers.length) return res.status(409).json({ error: 'Aktif berber bulunamadı' });
    const barber = barbers.find(v => v.id === barberId) || barbers[0];

    const slots = buildSlots({ settings, barber, blockedSlots, appointments, date });
    res.json({ date, barber: barberDto(barber), slots });
  } catch (error) {
    next(error);
  }
});

app.post('/api/appointments', requireAuth, async (req, res, next) => {
  try {
    if (req.user.role !== 'customer') return res.status(403).json({ error: 'Sadece müşteri randevu alabilir' });

    const date = normalizeDate(req.body.date);
    const time = normalizeTime(req.body.time);
    const barberId = String(req.body.barberId || '').trim();
    const note = String(req.body.note || '').slice(0, 300);

    if (!date || !time || !barberId) return res.status(400).json({ error: 'Tarih, saat ve berber seçimi zorunlu' });

    const [settings, barber, blockedSlots, appointments] = await Promise.all([
      getSettings(),
      prisma.barber.findUnique({ where: { id: barberId } }),
      prisma.blockedSlot.findMany({ where: { date } }),
      prisma.appointment.findMany({ where: { date } })
    ]);

    if (!barber || !barber.isActive) return res.status(409).json({ error: 'Seçilen berber aktif değil' });

    const existingForDay = await prisma.appointment.findFirst({
      where: {
        customerId: req.user.id,
        date,
        status: 'booked'
      },
      select: { id: true, time: true }
    });
    if (existingForDay) {
      return res.status(409).json({
        error: `Aynı gün için zaten aktif randevunuz var (${existingForDay.time}). Önce iptal edebilirsiniz.`
      });
    }

    const slot = buildSlots({ settings, barber, blockedSlots, appointments, date }).find(s => s.time === time);
    if (!slot || !slot.available) return res.status(409).json({ error: 'Slot dolu veya kapalı' });

    const appointment = await prisma.appointment.create({
      data: {
        id: generateId('apt'),
        customerId: req.user.id,
        barberId: barber.id,
        barberName: barber.name,
        customerName: req.user.name,
        customerPhone: req.user.phone,
        date,
        time,
        note,
        status: 'booked'
      }
    });

    // Send an automatic booking confirmation message without blocking booking success if provider fails.
    createMessageLog({
      appointment,
      text: bookingConfirmationText(appointment),
      automated: true
    }).catch(error => {
      console.error('Booking confirmation WhatsApp failed:', error?.message || error);
    });

    res.status(201).json({ appointment });
  } catch (error) {
    next(error);
  }
});

app.get('/api/appointments/me', requireAuth, async (req, res, next) => {
  try {
    const appointments = await prisma.appointment.findMany({
      where: { customerId: req.user.id },
      orderBy: [{ date: 'desc' }, { time: 'desc' }]
    });
    res.json({ appointments });
  } catch (error) {
    next(error);
  }
});

app.patch('/api/appointments/me/:id', requireAuth, async (req, res, next) => {
  try {
    if (req.body.status !== 'cancelled') return res.status(400).json({ error: 'Sadece iptal desteklenir' });

    const updated = await prisma.appointment.updateMany({
      where: { id: req.params.id, customerId: req.user.id },
      data: { status: 'cancelled' }
    });

    if (updated.count === 0) return res.status(404).json({ error: 'Randevu bulunamadı' });
    const appointment = await prisma.appointment.findUnique({ where: { id: req.params.id } });
    res.json({ appointment });
  } catch (error) {
    next(error);
  }
});

app.get('/api/admin/appointments', requireAdmin, async (req, res, next) => {
  try {
    const date = normalizeDate(req.query.date);
    const barberId = String(req.query.barberId || '').trim();
    const where = {};
    if (date) where.date = date;
    if (barberId) where.barberId = barberId;
    const appointments = await prisma.appointment.findMany({
      where,
      orderBy: [{ date: 'asc' }, { time: 'asc' }]
    });
    res.json({ appointments });
  } catch (error) {
    next(error);
  }
});

app.patch('/api/admin/appointments/:id', requireAdmin, async (req, res, next) => {
  try {
    const current = await prisma.appointment.findUnique({ where: { id: req.params.id } });
    if (!current) return res.status(404).json({ error: 'Randevu bulunamadı' });

    const patch = {};
    let statusChanged = false;
    let scheduleChanged = false;
    if (req.body.status) {
      if (!['booked', 'cancelled', 'completed'].includes(req.body.status)) {
        return res.status(400).json({ error: 'Geçersiz durum' });
      }
      patch.status = req.body.status;
      statusChanged = req.body.status !== current.status;
    }

    const nextDate = normalizeDate(req.body.date || current.date);
    const nextTime = normalizeTime(req.body.time || current.time);
    const requestedBarberId = String(req.body.barberId || current.barberId || '').trim();
    if (!nextDate || !nextTime) return res.status(400).json({ error: 'Geçersiz tarih/saat' });

    const activeBarbers = await listBarbers({ activeOnly: true });
    const fallbackBarber = activeBarbers[0];
    const nextBarber =
      activeBarbers.find(v => v.id === requestedBarberId) ||
      activeBarbers.find(v => v.name === current.barberName) ||
      fallbackBarber;
    if (!nextBarber) return res.status(409).json({ error: 'Aktif berber bulunamadı' });

    if (nextDate !== current.date || nextTime !== current.time || nextBarber.id !== current.barberId) {
      const [settings, blockedSlots, appointments] = await Promise.all([
        getSettings(),
        prisma.blockedSlot.findMany({ where: { date: nextDate } }),
        prisma.appointment.findMany({ where: { date: nextDate, NOT: { id: current.id } } })
      ]);

      const slot = buildSlots({ settings, barber: nextBarber, blockedSlots, appointments, date: nextDate }).find(
        s => s.time === nextTime
      );
      if (!slot || !slot.available) return res.status(409).json({ error: 'Yeni slot uygun değil' });

      patch.date = nextDate;
      patch.time = nextTime;
      patch.barberId = nextBarber.id;
      patch.barberName = nextBarber.name;
      patch.remindedAt = null;
      scheduleChanged = nextDate !== current.date || nextTime !== current.time || nextBarber.id !== current.barberId;
    }

    const appointment = await prisma.appointment.update({ where: { id: current.id }, data: patch });

    if (statusChanged && appointment.status === 'cancelled') {
      await createMessageLog({
        appointment,
        text: `Randevunuz iptal edildi. Tarih/saat: ${formatDateTR(current.date)} ${current.time}. Bilgi için bize yazabilirsiniz.`,
        automated: true
      });
    }

    if (scheduleChanged) {
      await createMessageLog({
        appointment,
        text: `Randevunuz güncellendi. Yeni tarih/saat: ${formatDateTR(appointment.date)} ${appointment.time}. Berber: ${appointment.barberName || '-'}.`,
        automated: true
      });
    }

    res.json({ appointment });
  } catch (error) {
    next(error);
  }
});

app.get('/api/admin/settings', requireAdmin, async (_req, res, next) => {
  try {
    const settings = await getSettings();
    const [barbers, blockedSlots] = await Promise.all([
      listBarbers({ activeOnly: false }),
      prisma.blockedSlot.findMany({ orderBy: [{ date: 'asc' }, { time: 'asc' }] })
    ]);
    const byId = new Map(barbers.map(v => [v.id, v]));
    res.json({
      settings: {
        ...settingsDto(settings),
        barbers: barbers.map(barberDto),
        blockedSlots: blockedSlots.map(v => ({ ...v, barberName: v.barberId ? byId.get(v.barberId)?.name || '-' : 'Tüm Berberler' }))
      }
    });
  } catch (error) {
    next(error);
  }
});

app.patch('/api/admin/settings', requireAdmin, async (req, res, next) => {
  try {
    const current = await getSettings();
    const next = {
      businessName: req.body.businessName ? String(req.body.businessName).slice(0, 80) : current.businessName,
      address: req.body.address ? String(req.body.address).slice(0, 180) : current.address,
      about: req.body.about ? String(req.body.about).slice(0, 600) : current.about,
      mapEmbedUrl: req.body.mapEmbedUrl ? String(req.body.mapEmbedUrl).slice(0, 500) : current.mapEmbedUrl,
      photosJson: Array.isArray(req.body.photos)
        ? JSON.stringify(req.body.photos.map(v => String(v).slice(0, 500)).slice(0, 10))
        : current.photosJson,
      workStart: Number.isInteger(req.body?.workingHours?.start) ? req.body.workingHours.start : current.workStart,
      workEnd: Number.isInteger(req.body?.workingHours?.end) ? req.body.workingHours.end : current.workEnd,
      slotMinutes: req.body.slotMinutes ?? current.slotMinutes,
      maxAppointmentsPerSlot: req.body.maxAppointmentsPerSlot ?? current.maxAppointmentsPerSlot,
      reminderMinutesBefore: req.body.reminderMinutesBefore ?? current.reminderMinutesBefore
    };

    if (next.workStart < 0 || next.workEnd > 23 || next.workStart >= next.workEnd) {
      return res.status(400).json({ error: 'Çalışma saati geçersiz' });
    }

    if (![15, 30, 45, 60].includes(Number(next.slotMinutes))) {
      return res.status(400).json({ error: 'Randevu aralığı 15/30/45/60 dakika olmalı' });
    }

    const settings = await prisma.appSettings.update({ where: { id: 1 }, data: next });
    if (Array.isArray(req.body.barbers)) {
      for (const raw of req.body.barbers) {
        const id = String(raw?.id || '').trim();
        if (!id) continue;
        const currentBarber = await prisma.barber.findUnique({ where: { id } });
        if (!currentBarber) continue;

        const workStart = Number.isInteger(raw?.workStart) ? raw.workStart : currentBarber.workStart;
        const workEnd = Number.isInteger(raw?.workEnd) ? raw.workEnd : currentBarber.workEnd;
        if (workStart < 0 || workEnd > 23 || workStart >= workEnd) continue;

        await prisma.barber.update({
          where: { id },
          data: {
            workStart,
            workEnd,
            isActive: raw?.isActive === false ? false : true
          }
        });
      }
    }

    const [barbers, blockedSlots] = await Promise.all([
      listBarbers({ activeOnly: false }),
      prisma.blockedSlot.findMany({ orderBy: [{ date: 'asc' }, { time: 'asc' }] })
    ]);
    const byId = new Map(barbers.map(v => [v.id, v]));
    res.json({
      settings: {
        ...settingsDto(settings),
        barbers: barbers.map(barberDto),
        blockedSlots: blockedSlots.map(v => ({ ...v, barberName: v.barberId ? byId.get(v.barberId)?.name || '-' : 'Tüm Berberler' }))
      }
    });
  } catch (error) {
    next(error);
  }
});

app.post('/api/admin/blocked-slots', requireAdmin, async (req, res, next) => {
  try {
    const date = normalizeDate(req.body.date);
    const time = normalizeTime(req.body.time);
    const barberId = String(req.body.barberId || '').trim();
    if (!date || !time || !barberId) return res.status(400).json({ error: 'Tarih, saat ve berber seçimi zorunlu' });

    const barber = await prisma.barber.findUnique({ where: { id: barberId } });
    if (!barber) return res.status(404).json({ error: 'Berber bulunamadı' });

    const existing = await prisma.blockedSlot.findFirst({ where: { date, time, barberId } });
    if (existing) return res.status(409).json({ error: 'Bu slot zaten kapalı' });

    await prisma.blockedSlot.create({ data: { id: generateId('blk'), date, time, barberId } });
    const blockedSlots = await prisma.blockedSlot.findMany({ orderBy: [{ date: 'asc' }, { time: 'asc' }] });
    res.status(201).json({ blockedSlots });
  } catch (error) {
    next(error);
  }
});

app.delete('/api/admin/blocked-slots/:id', requireAdmin, async (req, res, next) => {
  try {
    await prisma.blockedSlot.delete({ where: { id: req.params.id } });
    const blockedSlots = await prisma.blockedSlot.findMany({ orderBy: [{ date: 'asc' }, { time: 'asc' }] });
    res.json({ blockedSlots });
  } catch (error) {
    if (error.code === 'P2025') return res.status(404).json({ error: 'Slot bulunamadı' });
    next(error);
  }
});

app.post('/api/admin/whatsapp/send', requireAdmin, async (req, res, next) => {
  try {
    const appointmentId = String(req.body.appointmentId || '');
    const text = String(req.body.message || '').trim();
    if (!text) return res.status(400).json({ error: 'Mesaj boş olamaz' });

    const appointment = await prisma.appointment.findUnique({ where: { id: appointmentId } });
    if (!appointment) return res.status(404).json({ error: 'Randevu bulunamadı' });

    const message = await createMessageLog({ appointment, text, automated: false });

    res.json({ message });
  } catch (error) {
    next(error);
  }
});

app.post('/api/admin/whatsapp/broadcast-day', requireAdmin, async (req, res, next) => {
  try {
    const date = normalizeDate(req.body.date);
    const barberId = String(req.body.barberId || '').trim();
    if (!date) return res.status(400).json({ error: 'Geçerli tarih zorunlu' });

    let selectedBarber = null;
    if (barberId) {
      selectedBarber = await prisma.barber.findUnique({ where: { id: barberId } });
      if (!selectedBarber) return res.status(404).json({ error: 'Berber bulunamadı' });
    }

    const appointments = await prisma.appointment.findMany({
      where: {
        date,
        status: 'booked',
        ...(barberId ? { barberId } : {})
      },
      orderBy: [{ time: 'asc' }]
    });

    let sent = 0;
    let failed = 0;
    for (const appointment of appointments) {
      const barberName = appointment.barberName || selectedBarber?.name || '-';
      const text =
        `Bugün randevunuz bulunmaktadır. Randevu saatinizi sistemden takip edebilirsiniz. ` +
        `Daha iyi bir hizmet alabilmek için lütfen randevu saatinizde geliniz iyi günler dileriz. ` +
        `Berber: ${barberName}.`;
      const message = await createMessageLog({ appointment, text, automated: false });
      if (message.status === 'sent') sent += 1;
      else failed += 1;
    }

    res.json({ date, total: appointments.length, sent, failed });
  } catch (error) {
    next(error);
  }
});

app.get('/api/admin/messages', requireAdmin, async (req, res, next) => {
  try {
    const barberId = String(req.query.barberId || '').trim();
    const messages = await prisma.message.findMany({
      where: barberId ? { appointment: { barberId } } : {},
      orderBy: { sentAt: 'desc' },
      take: 100,
      include: {
        appointment: {
          select: {
            barberId: true,
            barberName: true
          }
        }
      }
    });
    res.json({
      messages: messages.map(m => ({
        id: m.id,
        appointmentId: m.appointmentId,
        phone: m.phone,
        text: m.text,
        automated: m.automated,
        status: m.status,
        provider: m.provider,
        providerDetail: m.providerDetail,
        sentAt: m.sentAt,
        barberId: m.appointment?.barberId || null,
        barberName: m.appointment?.barberName || '-'
      }))
    });
  } catch (error) {
    next(error);
  }
});

app.get('/api/admin/customers', requireAdmin, async (_req, res, next) => {
  try {
    const users = await prisma.user.findMany({
      where: { role: 'customer' },
      orderBy: [{ createdAt: 'desc' }],
      select: {
        id: true,
        name: true,
        phone: true,
        createdAt: true
      }
    });

    const customerIds = users.map(v => v.id);
    const appointments = customerIds.length
      ? await prisma.appointment.findMany({
          where: { customerId: { in: customerIds } },
          orderBy: [{ date: 'desc' }, { time: 'desc' }],
          select: {
            customerId: true,
            date: true,
            time: true,
            status: true,
            barberName: true
          }
        })
      : [];

    const statsByCustomer = new Map();
    for (const user of users) {
      statsByCustomer.set(user.id, {
        totalAppointments: 0,
        bookedCount: 0,
        cancelledCount: 0,
        completedCount: 0,
        lastAppointment: null
      });
    }

    for (const appointment of appointments) {
      const stats = statsByCustomer.get(appointment.customerId);
      if (!stats) continue;
      stats.totalAppointments += 1;
      if (appointment.status === 'booked') stats.bookedCount += 1;
      if (appointment.status === 'cancelled') stats.cancelledCount += 1;
      if (appointment.status === 'completed') stats.completedCount += 1;
      if (!stats.lastAppointment) {
        stats.lastAppointment = {
          date: appointment.date,
          time: appointment.time,
          barberName: appointment.barberName || '-'
        };
      }
    }

    res.json({
      customers: users.map(user => ({
        id: user.id,
        name: user.name,
        phone: user.phone,
        createdAt: user.createdAt,
        ...statsByCustomer.get(user.id)
      }))
    });
  } catch (error) {
    next(error);
  }
});

export async function runReminderSweep() {
  const settings = await getSettings();
  const now = new Date();
  const appointments = await prisma.appointment.findMany({ where: { status: 'booked', remindedAt: null } });
  let triggered = 0;

  for (const appointment of appointments) {
    const at = new Date(`${appointment.date}T${appointment.time}:00`);
    const diffMin = (at.getTime() - now.getTime()) / (1000 * 60);
    if (!(diffMin > 0 && diffMin <= settings.reminderMinutesBefore)) continue;

    const text = `Hatırlatma: ${formatDateTR(appointment.date)} ${appointment.time} randevunuz var. Berber: ${appointment.barberName || '-'}.`;
    await createMessageLog({ appointment, text, automated: true });

    await prisma.appointment.update({ where: { id: appointment.id }, data: { remindedAt: new Date() } });
    triggered += 1;
  }

  return triggered;
}

export async function runWeeklyAppointmentCleanup(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const today = `${y}-${m}-${d}`;
  const currentTime = `${hh}:${mm}`;

  const staleAppointments = await prisma.appointment.findMany({
    where: {
      OR: [
        { date: { lt: today } },
        {
          AND: [{ date: today }, { time: { lt: currentTime } }]
        }
      ]
    },
    select: { id: true }
  });

  if (!staleAppointments.length) return { deletedAppointments: 0, deletedMessages: 0 };

  const staleIds = staleAppointments.map(v => v.id);
  const [deletedMessages, deletedAppointments] = await prisma.$transaction([
    prisma.message.deleteMany({ where: { appointmentId: { in: staleIds } } }),
    prisma.appointment.deleteMany({ where: { id: { in: staleIds } } })
  ]);

  return {
    deletedAppointments: deletedAppointments.count,
    deletedMessages: deletedMessages.count
  };
}

app.post('/api/admin/reminders/run', requireAdmin, async (_req, res, next) => {
  try {
    const triggered = await runReminderSweep();
    res.json({ triggered });
  } catch (error) {
    next(error);
  }
});

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: error.message || 'Sunucu hatası' });
});

export default app;
