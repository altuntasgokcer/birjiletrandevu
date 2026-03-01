import { PrismaClient } from '@prisma/client';
import { createPassword } from './auth.js';

export const prisma = new PrismaClient();
const DEFAULT_ADDRESS = 'Yavruturna mahallesi kıbrıs caddesi 25/D Çorum Merkez BİRJİLET ERKEK KUAFÖRÜ, Çorum 19200';
const DEFAULT_MAP_EMBED_URL =
  'https://www.google.com/maps?q=Yavruturna+mahallesi+K%C4%B1br%C4%B1s+caddesi+25%2FD+%C3%87orum+Merkez+B%C4%B0RJ%C4%B0LET+ERKEK+KUAF%C3%96R%C3%9C%2C+%C3%87orum+19200&output=embed';
const DEFAULT_ABOUT =
  "BIRJILET Erkek Kuaförü, 15 yıllık deneyimi ile erkek bakımında kalite, hijyen ve profesyonelliği bir araya getirir. Klasik ve modern tüm saç ve sakal kesim tekniklerinde uzmanlaşmış ekibimiz, her müşteriye yüz yapısına ve tarzına uygun kişisel çözümler sunar. Sterilizasyon kurallarına tam uyum, titiz ve detay odaklı çalışma prensibi ile hizmet veriyor; her ziyaretinizde konforlu ve güvenilir bir deneyim yaşamanızı sağlıyoruz. BIRJILET'te amaç sadece kesim değil, size en iyi görünümü kazandırmaktır.";
const DEFAULT_BARBERS = [
  { id: 'barber-mehmetcan-cetiner', name: 'Mehmet Can Çetiner', workStart: 8, workEnd: 20, isActive: true },
  { id: 'barber-halil-unal', name: 'Halil Ünal', workStart: 8, workEnd: 20, isActive: true },
  { id: 'barber-enes-caliskan', name: 'Enes Çalışkan', workStart: 8, workEnd: 20, isActive: true }
];

export async function ensureBootstrap() {
  const settings = await prisma.appSettings.findUnique({ where: { id: 1 } });
  if (!settings) {
    await prisma.appSettings.create({
      data: {
        id: 1,
        businessName: 'BİR JİLET ERKEK KUAFÖRÜ',
        address: DEFAULT_ADDRESS,
        about: DEFAULT_ABOUT,
        mapEmbedUrl: DEFAULT_MAP_EMBED_URL,
        photosJson: JSON.stringify([
          'https://images.unsplash.com/photo-1517837016564-bfcf1de491d7?q=80&w=1200&auto=format&fit=crop',
          'https://images.unsplash.com/photo-1599351431613-18ef1fdd27e1?q=80&w=1200&auto=format&fit=crop',
          'https://images.unsplash.com/photo-1621605815971-fbc98d665033?q=80&w=1200&auto=format&fit=crop'
        ]),
        workStart: 8,
        workEnd: 20,
        slotMinutes: 30,
        maxAppointmentsPerSlot: 1,
        reminderMinutesBefore: 60
      }
    });
  } else {
    // Business rule requested by user: Sunday closed, other days 08:00-20:00, 30-minute single capacity slots.
    await prisma.appSettings.update({
      where: { id: 1 },
      data: {
        businessName: 'BİR JİLET ERKEK KUAFÖRÜ',
        address: DEFAULT_ADDRESS,
        about: DEFAULT_ABOUT,
        mapEmbedUrl: DEFAULT_MAP_EMBED_URL,
        workStart: 8,
        workEnd: 20,
        slotMinutes: 30,
        maxAppointmentsPerSlot: 1
      }
    });
  }

  const admin = await prisma.user.findUnique({ where: { phone: '05000000000' } });
  if (!admin) {
    const pwd = createPassword('admin123');
    await prisma.user.create({
      data: {
        id: 'admin-1',
        name: 'Salon Admin',
        phone: '05000000000',
        role: 'admin',
        ...pwd
      }
    });
  }

  for (const barber of DEFAULT_BARBERS) {
    await prisma.barber.upsert({
      where: { id: barber.id },
      update: { name: barber.name },
      create: barber
    });

    // Keep appointment barber labels in sync after barber name edits.
    await prisma.appointment.updateMany({
      where: { barberId: barber.id },
      data: { barberName: barber.name }
    });
  }

  // Keep older appointments usable after introducing barber support.
  const defaultBarber = DEFAULT_BARBERS[0];
  await prisma.appointment.updateMany({
    where: { barberId: null },
    data: { barberId: defaultBarber.id, barberName: defaultBarber.name }
  });
}
