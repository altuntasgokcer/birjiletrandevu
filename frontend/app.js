const API = 'http://localhost:4000/api';
let auth = JSON.parse(localStorage.getItem('auth') || 'null');

const toast = document.getElementById('toast');
const whoami = document.getElementById('whoami');
const aboutText = document.getElementById('aboutText');
const gallery = document.getElementById('gallery');
const address = document.getElementById('address');
const mapFrame = document.getElementById('mapFrame');
const appointmentDate = document.getElementById('appointmentDate');
const appointmentTime = document.getElementById('appointmentTime');
const myAppointments = document.getElementById('myAppointments');
const adminSection = document.getElementById('adminSection');
const adminAppointments = document.getElementById('adminAppointments');
const adminMessages = document.getElementById('adminMessages');
const adminDate = document.getElementById('adminDate');
const blockedSlots = document.getElementById('blockedSlots');

function showToast(message) {
  toast.textContent = message;
  toast.style.display = 'block';
  setTimeout(() => {
    toast.style.display = 'none';
  }, 2500);
}

function saveAuth(data) {
  auth = data;
  localStorage.setItem('auth', JSON.stringify(data));
  renderRoleSections();
}

function logout() {
  auth = null;
  localStorage.removeItem('auth');
  renderRoleSections();
}

function headers() {
  return {
    'Content-Type': 'application/json',
    ...(auth?.token ? { Authorization: `Bearer ${auth.token}` } : {})
  };
}

async function api(path, options = {}) {
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      ...headers(),
      ...(options.headers || {})
    }
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Bir hata oluştu');
  return data;
}

async function loadPublicInfo() {
  const info = await api('/public/info');
  aboutText.textContent = info.about;
  address.textContent = info.address;
  mapFrame.src = info.mapEmbedUrl;
  gallery.innerHTML = info.photos.map(src => `<img src="${src}" alt="Salon fotoğrafı" />`).join('');
}

function formatAppointment(a) {
  return `${a.date} ${a.time} | ${a.customerName || ''} ${a.customerPhone || ''} | ${a.status}`;
}

async function loadSlots() {
  if (!appointmentDate.value) return;
  const data = await api(`/appointments/slots?date=${appointmentDate.value}`);
  appointmentTime.innerHTML = data.slots
    .map(s => {
      const suffix = s.blocked ? '(KAPALI)' : s.available ? '' : '(DOLU)';
      const disabled = s.available ? '' : 'disabled';
      return `<option value="${s.time}" ${disabled}>${s.time} ${suffix}</option>`;
    })
    .join('');
}

async function loadMyAppointments() {
  if (!auth || auth.user.role !== 'customer') {
    myAppointments.innerHTML = '<p class="muted">Müşteri girişi yapınca görünür.</p>';
    return;
  }

  const data = await api('/appointments/me');
  if (data.appointments.length === 0) {
    myAppointments.innerHTML = '<p class="muted">Henüz randevun yok.</p>';
    return;
  }

  myAppointments.innerHTML = data.appointments
    .map(
      a =>
        `<div class="row"><div>${formatAppointment(a)}</div><div></div><div>${
          a.status === 'booked'
            ? `<button class="secondary" onclick="cancelMine('${a.id}')">Randevumu İptal Et</button>`
            : ''
        }</div></div>`
    )
    .join('');
}

window.cancelMine = async function cancelMine(id) {
  try {
    await api(`/appointments/me/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'cancelled' })
    });
    showToast('Randevun iptal edildi');
    await loadMyAppointments();
    await loadSlots();
  } catch (error) {
    showToast(error.message);
  }
};

function adminRow(a) {
  return `
    <div class="row">
      <div>${formatAppointment(a)}</div>
      <div class="form-inline">
        <input type="date" id="date-${a.id}" value="${a.date}" />
        <input type="time" id="time-${a.id}" value="${a.time}" />
      </div>
      <div class="form-inline">
        <button onclick="updateAppointment('${a.id}')">Saati Güncelle</button>
        <button class="secondary" onclick="cancelAppointment('${a.id}')">İptal Et</button>
        <button class="secondary" onclick="sendMessage('${a.id}')">WhatsApp Mesaj</button>
      </div>
    </div>
  `;
}

window.updateAppointment = async function updateAppointment(id) {
  try {
    const date = document.getElementById(`date-${id}`).value;
    const time = document.getElementById(`time-${id}`).value;
    await api(`/admin/appointments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ date, time })
    });
    showToast('Randevu güncellendi');
    await loadAdminAppointments();
    await loadSlots();
  } catch (error) {
    showToast(error.message);
  }
};

window.cancelAppointment = async function cancelAppointment(id) {
  try {
    await api(`/admin/appointments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'cancelled' })
    });
    showToast('Randevu iptal edildi');
    await loadAdminAppointments();
    await loadSlots();
  } catch (error) {
    showToast(error.message);
  }
};

window.sendMessage = async function sendMessage(id) {
  const message = prompt('Müşteriye gönderilecek mesaj:');
  if (!message) return;

  try {
    const result = await api('/admin/whatsapp/send', {
      method: 'POST',
      body: JSON.stringify({ appointmentId: id, message })
    });
    showToast(`Mesaj durumu: ${result.message.status}`);
    await loadAdminAppointments();
  } catch (error) {
    showToast(error.message);
  }
};

window.unblockSlot = async function unblockSlot(id) {
  try {
    await api(`/admin/blocked-slots/${id}`, { method: 'DELETE' });
    showToast('Slot tekrar açıldı');
    await loadAdminSettings();
    await loadSlots();
  } catch (error) {
    showToast(error.message);
  }
};

function renderRoleSections() {
  const role = auth?.user?.role;
  adminSection.style.display = role === 'admin' ? 'block' : 'none';
  whoami.textContent = auth ? `${auth.user.name} (${auth.user.role})` : 'Giriş yapılmadı';
  document.getElementById('logoutBtn').style.display = auth ? 'inline-block' : 'none';
}

async function loadAdminSettings() {
  if (!auth || auth.user.role !== 'admin') return;

  const data = await api('/admin/settings');
  const s = data.settings;

  document.getElementById('businessName').value = s.businessName || '';
  document.getElementById('businessAddress').value = s.address || '';
  document.getElementById('mapEmbedUrl').value = s.mapEmbedUrl || '';
  document.getElementById('workStart').value = s.workingHours?.start ?? 9;
  document.getElementById('workEnd').value = s.workingHours?.end ?? 20;
  document.getElementById('slotMinutes').value = s.slotMinutes ?? 60;
  document.getElementById('maxAppointmentsPerSlot').value = s.maxAppointmentsPerSlot ?? 1;
  document.getElementById('reminderMinutesBefore').value = s.reminderMinutesBefore ?? 60;
  document.getElementById('aboutInput').value = s.about || '';
  document.getElementById('photosInput').value = (s.photos || []).join('\n');

  blockedSlots.innerHTML = (s.blockedSlots || []).length
    ? s.blockedSlots
        .map(
          b =>
            `<div class="row"><div>${b.date} ${b.time}</div><div></div><div><button class="secondary" onclick="unblockSlot('${b.id}')">Aç</button></div></div>`
        )
        .join('')
    : '<p class="muted">Kapatılmış slot yok.</p>';
}

async function loadAdminAppointments() {
  if (!auth || auth.user.role !== 'admin') {
    adminAppointments.innerHTML = '<p class="muted">Admin girişi yapınca görünür.</p>';
    adminMessages.innerHTML = '';
    blockedSlots.innerHTML = '';
    return;
  }

  const query = adminDate.value ? `?date=${adminDate.value}` : '';
  const data = await api(`/admin/appointments${query}`);
  adminAppointments.innerHTML = data.appointments.length
    ? data.appointments.map(adminRow).join('')
    : '<p class="muted">Randevu bulunamadı.</p>';

  const messages = await api('/admin/messages');
  adminMessages.innerHTML = messages.messages.length
    ? messages.messages
        .slice(0, 15)
        .map(
          m =>
            `<div class="row"><div>${m.sentAt}</div><div>${m.phone}</div><div>${m.text} | ${m.status} (${m.provider})</div></div>`
        )
        .join('')
    : '<p class="muted">Henüz mesaj yok.</p>';

  await loadAdminSettings();
}

document.getElementById('registerForm').addEventListener('submit', async e => {
  e.preventDefault();
  const formData = new FormData(e.target);

  try {
    const result = await api('/auth/register', {
      method: 'POST',
      body: JSON.stringify(Object.fromEntries(formData.entries()))
    });
    saveAuth(result);
    showToast('Kayıt başarılı, giriş yapıldı');
    await loadMyAppointments();
    await loadSlots();
  } catch (error) {
    showToast(error.message);
  }
});

document.getElementById('loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const formData = new FormData(e.target);

  try {
    const result = await api('/auth/login', {
      method: 'POST',
      body: JSON.stringify(Object.fromEntries(formData.entries()))
    });
    saveAuth(result);
    showToast(`Giriş başarılı (${result.user.role})`);
    await loadMyAppointments();
    await loadAdminAppointments();
  } catch (error) {
    showToast(error.message);
  }
});

document.getElementById('appointmentForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (!auth || auth.user.role !== 'customer') {
    showToast('Randevu almak için müşteri olarak giriş yap');
    return;
  }

  try {
    await api('/appointments', {
      method: 'POST',
      body: JSON.stringify({
        date: appointmentDate.value,
        time: appointmentTime.value,
        note: document.getElementById('appointmentNote').value
      })
    });
    showToast('Randevu alındı');
    await loadSlots();
    await loadMyAppointments();
  } catch (error) {
    showToast(error.message);
  }
});

document.getElementById('settingsForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (!auth || auth.user.role !== 'admin') return;

  const photos = document
    .getElementById('photosInput')
    .value.split('\n')
    .map(v => v.trim())
    .filter(Boolean);

  try {
    await api('/admin/settings', {
      method: 'PATCH',
      body: JSON.stringify({
        businessName: document.getElementById('businessName').value,
        address: document.getElementById('businessAddress').value,
        mapEmbedUrl: document.getElementById('mapEmbedUrl').value,
        about: document.getElementById('aboutInput').value,
        workingHours: {
          start: Number(document.getElementById('workStart').value),
          end: Number(document.getElementById('workEnd').value)
        },
        slotMinutes: Number(document.getElementById('slotMinutes').value),
        maxAppointmentsPerSlot: Number(document.getElementById('maxAppointmentsPerSlot').value),
        reminderMinutesBefore: Number(document.getElementById('reminderMinutesBefore').value),
        photos
      })
    });
    showToast('Ayarlar kaydedildi');
    await loadPublicInfo();
    await loadSlots();
    await loadAdminSettings();
  } catch (error) {
    showToast(error.message);
  }
});

document.getElementById('blockSlotForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (!auth || auth.user.role !== 'admin') return;

  try {
    await api('/admin/blocked-slots', {
      method: 'POST',
      body: JSON.stringify({
        date: document.getElementById('blockDate').value,
        time: document.getElementById('blockTime').value
      })
    });
    showToast('Slot kapatıldı');
    await loadAdminSettings();
    await loadSlots();
  } catch (error) {
    showToast(error.message);
  }
});

document.getElementById('runReminders').addEventListener('click', async () => {
  if (!auth || auth.user.role !== 'admin') return;
  try {
    const result = await api('/admin/reminders/run', { method: 'POST' });
    showToast(`Hatırlatma tetiklendi: ${result.triggered}`);
    await loadAdminAppointments();
  } catch (error) {
    showToast(error.message);
  }
});

appointmentDate.addEventListener('change', loadSlots);
document.getElementById('refreshAdmin').addEventListener('click', loadAdminAppointments);
document.getElementById('logoutBtn').addEventListener('click', async () => {
  logout();
  showToast('Çıkış yapıldı');
  await loadMyAppointments();
  await loadAdminAppointments();
});

(async function init() {
  const today = new Date().toISOString().slice(0, 10);
  appointmentDate.value = today;
  adminDate.value = today;
  document.getElementById('blockDate').value = today;
  document.getElementById('blockTime').value = '09:00';

  try {
    renderRoleSections();
    await loadPublicInfo();
    await loadSlots();
    await loadMyAppointments();
    await loadAdminAppointments();
  } catch (error) {
    showToast(error.message);
  }
})();
