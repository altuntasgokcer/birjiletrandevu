export async function sendWhatsApp(phone, text) {
  const provider = process.env.WHATSAPP_PROVIDER || 'mock';

  if (provider === 'mock') {
    return { ok: true, provider, detail: 'Mock gönderim' };
  }

  if (provider === 'twilio') {
    const sid = process.env.TWILIO_ACCOUNT_SID;
    const token = process.env.TWILIO_AUTH_TOKEN;
    const from = process.env.TWILIO_WHATSAPP_FROM;

    if (!sid || !token || !from) {
      return { ok: false, provider, detail: 'Twilio env eksik' };
    }

    const url = `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`;
    const body = new URLSearchParams({
      To: `whatsapp:${phone}`,
      From: `whatsapp:${from}`,
      Body: text
    });

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body
    });

    if (!res.ok) {
      const raw = await res.text();
      return { ok: false, provider, detail: raw.slice(0, 260) };
    }

    return { ok: true, provider, detail: 'Twilio gönderildi' };
  }

  return { ok: false, provider, detail: 'Bilinmeyen provider' };
}
