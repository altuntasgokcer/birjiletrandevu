import 'dotenv/config';
import app, { runReminderSweep, runWeeklyAppointmentCleanup } from './app.js';
import { ensureBootstrap, prisma } from './db.js';

const PORT = Number(process.env.PORT || 4001);

await ensureBootstrap();

const server = app.listen(PORT, () => {
  console.log(`Backend v2 running on http://localhost:${PORT}`);
  console.log('Admin giriş: 05000000000 / admin123');
  console.log(`WhatsApp provider: ${process.env.WHATSAPP_PROVIDER || 'mock'}`);
});

let lastWeeklyCleanupKey = '';
function ymdLocal(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function weeklyCleanupKey(now) {
  const base = new Date(now);
  base.setHours(0, 0, 0, 0);
  base.setDate(base.getDate() - base.getDay()); // Sunday start
  return ymdLocal(base);
}

const timer = setInterval(async () => {
  try {
    const triggered = await runReminderSweep();
    if (triggered > 0) {
      console.log(`Reminder sweep triggered: ${triggered}`);
    }
  } catch (error) {
    console.error('Reminder sweep error:', error.message);
  }

  try {
    const now = new Date();
    const shouldRunWeekly = now.getDay() === 0 && now.getHours() >= 8;
    const key = weeklyCleanupKey(now);

    if (shouldRunWeekly && key !== lastWeeklyCleanupKey) {
      const result = await runWeeklyAppointmentCleanup(now);
      lastWeeklyCleanupKey = key;
      console.log(
        `Weekly cleanup (${key}) -> appointments: ${result.deletedAppointments}, messages: ${result.deletedMessages}`
      );
    }
  } catch (error) {
    console.error('Weekly cleanup error:', error.message);
  }
}, 30_000);

async function shutdown() {
  clearInterval(timer);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
