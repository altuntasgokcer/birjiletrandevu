export function normalizeDate(input) {
  if (!input || !/^\d{4}-\d{2}-\d{2}$/.test(input)) return null;
  return input;
}

export function normalizeTime(input) {
  if (!input || !/^\d{2}:\d{2}$/.test(input)) return null;
  return input;
}

export function minutesToTime(minutes) {
  const h = String(Math.floor(minutes / 60)).padStart(2, '0');
  const m = String(minutes % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function isSunday(date) {
  return new Date(`${date}T00:00:00`).getDay() === 0;
}

export function buildSlots({ settings, barber, blockedSlots, appointments, date }) {
  if (isSunday(date)) {
    return [];
  }

  const openMinutes = (barber?.workStart ?? settings.workStart) * 60;
  const closeMinutes = (barber?.workEnd ?? settings.workEnd) * 60;
  const slots = [];

  // Closing time is exclusive. Example: 08:00-20:00 with 30 min => last slot 19:30.
  for (let t = openMinutes; t < closeMinutes; t += settings.slotMinutes) {
    const time = minutesToTime(t);
    const bookedCount = appointments.filter(
      a =>
        a.time === time &&
        a.status === 'booked' &&
        (barber ? (a.barberId ? a.barberId === barber.id : a.barberName === barber.name) : true)
    ).length;
    const blocked = blockedSlots.some(b => b.date === date && b.time === time && (!b.barberId || b.barberId === barber?.id));
    slots.push({
      time,
      bookedCount,
      blocked,
      available: !blocked && bookedCount < settings.maxAppointmentsPerSlot
    });
  }

  return slots;
}
