import { useEffect, useMemo, useState } from 'react';

const BRAND_NAME = 'BİR JİLET ERKEK KUAFÖRÜ';
const BRAND_LOGO_PATH = '/bir-jilet-logo.jpg';
const BRAND_WORDMARK_PATH = '/bir-jilet-wordmark.jpg';
const BRAND_BADGE_PATH = '/bir-jilet-badge.jpg';
const HERO_BG_PATH = '/hero-birjilet.jpg';
const PAGE_KEYS = ['home', 'register', 'login', 'admin-login', 'panel', 'admin', 'members', 'salon-settings'];
const KNOWN_CUSTOMERS_KEY = 'known-customers-v2';
const CONTACT_PHONE = '+90 536 373 00 64';
const HOME_SERVICE_ITEMS = [
  'Klasik Saç Kesimi',
  'Skin Fade / Modern Kesim',
  'Sakal Tıraşı & Şekillendirme',
  'Ense ve Sakal Düzenleme',
  'Saç Yıkama ve Fön',
  'Keratin ve Onarıcı Bakım',
  'Cilt Bakımı ve Maske',
  'Kaş Düzenleme',
  'Çocuk Saç Kesimi',
  'Damat Bakım Paketi'
];

const PRIMARY_API = import.meta.env.VITE_API_URL || 'http://localhost:4001/api';
const API_CANDIDATES = Array.from(
  new Set([PRIMARY_API, 'http://127.0.0.1:4001/api', 'http://localhost:4001/api'])
);
let apiBaseCache = null;

const ROLE_LABELS = {
  admin: 'Berber',
  customer: 'Müşteri'
};

const APPOINTMENT_STATUS_LABELS = {
  booked: 'Onaylandı',
  cancelled: 'İptal Edildi',
  completed: 'Tamamlandı'
};

const MESSAGE_STATUS_LABELS = {
  pending: 'Bekliyor',
  sent: 'Gönderildi',
  failed: 'Başarısız'
};

function trRole(role) {
  return ROLE_LABELS[role] || role || '-';
}

function trAppointmentStatus(status) {
  return APPOINTMENT_STATUS_LABELS[status] || status || '-';
}

function trMessageStatus(status) {
  return MESSAGE_STATUS_LABELS[status] || status || '-';
}

function normalizeTextTR(text) {
  return String(text || '')
    .replace(/olusturuldu/gi, 'oluşturuldu')
    .replace(/guncellendi/gi, 'güncellendi')
    .replace(/Lutfen/gi, 'Lütfen')
    .replace(/Bugun/gi, 'Bugün');
}

function extractBarberNameFromText(text) {
  const raw = String(text || '');
  const m = /Berber:\s*([^.\n|]+)/i.exec(raw);
  return m?.[1]?.trim() || '';
}

function formatDatesInText(text) {
  return String(text || '').replace(/(\d{4})-(\d{2})-(\d{2})/g, (_all, y, m, d) => `${d}.${m}.${y}`);
}

function messageKindLabel(text) {
  const t = String(text || '').toLocaleLowerCase('tr-TR');
  if (t.includes('hatırlatma')) return 'Hatırlatma';
  if (t.includes('iptal')) return 'İptal Bildirimi';
  if (t.includes('güncellendi') || t.includes('guncellendi')) return 'Randevu Güncelleme';
  if (t.includes('oluşturuldu') || t.includes('olusturuldu')) return 'Randevu Onayı';
  return 'Bilgilendirme';
}

function normalizeWhatsAppPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith('90') && digits.length >= 12) return digits;
  if (digits.startsWith('0') && digits.length === 11) return `90${digits.slice(1)}`;
  if (digits.length === 10) return `90${digits}`;
  return digits;
}

function formatDateTR(value) {
  if (!value) return '-';
  const raw = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [y, m, d] = raw.split('-');
    return `${d}.${m}.${y}`;
  }
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) return parsed.toLocaleDateString('tr-TR');
  return raw;
}

function formatDateTimeTR(value) {
  if (!value) return '-';
  const raw = String(value).trim();
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    return `${parsed.toLocaleDateString('tr-TR')} ${parsed.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}`;
  }
  return raw;
}

function readPageFromHash() {
  const hash = (window.location.hash || '').replace('#', '');
  return PAGE_KEYS.includes(hash) ? hash : 'home';
}

function readKnownCustomers() {
  try {
    const raw = localStorage.getItem(KNOWN_CUSTOMERS_KEY);
    const list = JSON.parse(raw || '[]');
    if (!Array.isArray(list)) return [];
    return list
      .filter(v => v && typeof v.phone === 'string' && v.phone.trim())
      .map(v => ({
        id: String(v.id || ''),
        name: String(v.name || '').trim() || '-',
        phone: String(v.phone || '').trim(),
        createdAt: v.createdAt || null
      }));
  } catch {
    return [];
  }
}

function rememberKnownCustomer(user) {
  const phone = String(user?.phone || '').trim();
  if (!phone) return;
  const item = {
    id: String(user?.id || ''),
    name: String(user?.name || '').trim() || '-',
    phone,
    createdAt: new Date().toISOString()
  };
  const list = readKnownCustomers();
  const next = [item, ...list.filter(v => v.phone !== phone)].slice(0, 500);
  localStorage.setItem(KNOWN_CUSTOMERS_KEY, JSON.stringify(next));
}

function useApi(auth, setToast) {
  return async function call(path, options = {}) {
    const { silentError = false, ...fetchOptions } = options;
    const headers = {
      'Content-Type': 'application/json',
      ...(auth?.token ? { Authorization: `Bearer ${auth.token}` } : {}),
      ...(fetchOptions.headers || {})
    };

    const bases = apiBaseCache ? [apiBaseCache, ...API_CANDIDATES.filter(v => v !== apiBaseCache)] : API_CANDIDATES;
    let networkError = null;

    for (const base of bases) {
      try {
        const res = await fetch(`${base}${path}`, { ...fetchOptions, headers });
        const data = await res.json().catch(() => ({}));
        apiBaseCache = base;
        if (!res.ok) {
          const error = data.error || 'İşlem başarısız';
          if (!silentError) setToast(error);
          throw new Error(error);
        }
        return data;
      } catch (error) {
        if (error instanceof TypeError) {
          networkError = error;
          continue;
        }
        throw error;
      }
    }

    const fallbackError = networkError
      ? 'Backend bağlantısı kurulamadı. Backend terminalinde npm start açık olmalı.'
      : 'İşlem başarısız';
    if (!silentError) setToast(fallbackError);
    throw new Error(fallbackError);
  };
}

export default function App() {
  const [auth, setAuth] = useState(() => JSON.parse(localStorage.getItem('auth-v2') || 'null'));
  const [page, setPage] = useState(() => readPageFromHash());
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [authError, setAuthError] = useState('');
  const [logoBroken, setLogoBroken] = useState(false);
  const [wordmarkBroken, setWordmarkBroken] = useState(false);
  const [badgeBroken, setBadgeBroken] = useState(false);
  const [heroBroken, setHeroBroken] = useState(false);

  const [info, setInfo] = useState({ businessName: BRAND_NAME, photos: [], barbers: [] });
  const [slots, setSlots] = useState([]);
  const [myAppointments, setMyAppointments] = useState([]);
  const [adminAppointments, setAdminAppointments] = useState([]);
  const [adminDaySlots, setAdminDaySlots] = useState([]);
  const [messages, setMessages] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [settings, setSettings] = useState(null);

  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [adminDate, setAdminDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [selectedBarberId, setSelectedBarberId] = useState('');
  const [adminBarberId, setAdminBarberId] = useState('');
  const [adminMessageBarberId, setAdminMessageBarberId] = useState('all');
  const [form, setForm] = useState({ name: '', phone: '', email: '' });
  const [login, setLogin] = useState({ phone: '' });
  const [adminLogin, setAdminLogin] = useState({ phone: '', password: '' });
  const [appointment, setAppointment] = useState({ time: '', note: '' });
  const [block, setBlock] = useState({ date: new Date().toISOString().slice(0, 10), time: '09:00', barberId: '' });

  const api = useApi(auth, setToast);
  const isAdmin = auth?.user?.role === 'admin';
  const isSunday = new Date(`${date}T00:00:00`).getDay() === 0;
  const hasAvailableSlot = slots.some(s => s.available);
  const activeBarbers = info.barbers || [];
  const selectedBarber = activeBarbers.find(v => v.id === selectedBarberId) || activeBarbers[0] || null;
  const isEntryPage = page === 'register' || page === 'login' || page === 'admin-login';
  const shouldShowRegisterShortcut = page === 'login' && Boolean(authError);

  function navigate(nextPage) {
    window.location.hash = nextPage;
    setPage(nextPage);
  }

  function persistAuth(next) {
    setAuth(next);
    setAuthError('');
    if (next) localStorage.setItem('auth-v2', JSON.stringify(next));
    else localStorage.removeItem('auth-v2');
  }

  async function loadPublic() {
    const data = await api('/public/info');
    setInfo(data);
    if (!selectedBarberId && (data.barbers || []).length) {
      const first = data.barbers[0].id;
      setSelectedBarberId(first);
      setBlock(prev => ({ ...prev, barberId: prev.barberId || first }));
    }
  }

  async function loadSlots() {
    if (!selectedBarberId) {
      setSlots([]);
      setAppointment(prev => ({ ...prev, time: '' }));
      return;
    }
    const data = await api(`/appointments/slots?date=${date}&barberId=${selectedBarberId}`);
    setSlots(data.slots || []);
    if ((data.slots || []).length > 0 && !data.slots.find(s => s.time === appointment.time && s.available)) {
      const open = data.slots.find(s => s.available);
      setAppointment(prev => ({ ...prev, time: open?.time || '' }));
    }
    if ((data.slots || []).length === 0) {
      setAppointment(prev => ({ ...prev, time: '' }));
    }
  }

  async function loadMine() {
    if (!auth || auth.user.role !== 'customer') return setMyAppointments([]);
    const data = await api('/appointments/me');
    setMyAppointments(data.appointments || []);
  }

  async function loadAdmin() {
    if (!isAdmin) {
      setAdminAppointments([]);
      setAdminDaySlots([]);
      setMessages([]);
      setCustomers([]);
      setSettings(null);
      return;
    }

    const barberQuery = adminBarberId ? `&barberId=${adminBarberId}` : '';
    const messageBarberQuery =
      adminMessageBarberId && adminMessageBarberId !== 'all' ? `?barberId=${adminMessageBarberId}` : '';
    const [a, m, s] = await Promise.all([
      api(`/admin/appointments?date=${adminDate}${barberQuery}`),
      api(`/admin/messages${messageBarberQuery}`),
      api('/admin/settings')
    ]);
    let customersRes = { customers: [] };
    try {
      customersRes = await api('/admin/customers', { silentError: true });
    } catch (_error) {
      // Fallback for older backend runtime without /admin/customers route.
      try {
        const legacy = await api('/admin/appointments', { silentError: true });
        const byPhone = new Map();
        for (const apt of legacy.appointments || []) {
          const key = String(apt.customerPhone || apt.customerName || apt.id);
          const current = byPhone.get(key) || {
            id: `legacy-${key}`,
            name: apt.customerName || '-',
            phone: apt.customerPhone || '-',
            createdAt: null,
            totalAppointments: 0,
            bookedCount: 0,
            cancelledCount: 0,
            completedCount: 0,
            lastAppointment: null,
            _lastKey: ''
          };
          current.totalAppointments += 1;
          if (apt.status === 'booked') current.bookedCount += 1;
          if (apt.status === 'cancelled') current.cancelledCount += 1;
          if (apt.status === 'completed') current.completedCount += 1;

          const currentKey = `${apt.date || ''} ${apt.time || ''}`;
          if (!current._lastKey || currentKey > current._lastKey) {
            current._lastKey = currentKey;
            current.lastAppointment = {
              date: apt.date,
              time: apt.time,
              barberName: apt.barberName || '-'
            };
          }
          byPhone.set(key, current);
        }
        customersRes = {
          customers: Array.from(byPhone.values())
            .map(v => {
              const { _lastKey, ...rest } = v;
              return rest;
            })
            .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'tr'))
        };
      } catch (_legacyError) {
        customersRes = { customers: [] };
      }
    }
    const knownCustomers = readKnownCustomers().map(v => ({
      id: v.id || `known-${v.phone}`,
      name: v.name,
      phone: v.phone,
      createdAt: v.createdAt,
      totalAppointments: 0,
      bookedCount: 0,
      cancelledCount: 0,
      completedCount: 0,
      lastAppointment: null
    }));
    const mergedCustomers = new Map();
    for (const customer of customersRes.customers || []) {
      const key = String(customer.phone || customer.id || Math.random());
      mergedCustomers.set(key, customer);
    }
    for (const known of knownCustomers) {
      const key = String(known.phone || known.id);
      if (!mergedCustomers.has(key)) {
        mergedCustomers.set(key, known);
      }
    }

    const settingBarbers = s.settings?.barbers || [];
    const firstBarberId = settingBarbers[0]?.id || '';
    const targetBarberId = adminBarberId || firstBarberId;
    let daySlots = [];
    if (targetBarberId) {
      const slotRes = await api(`/appointments/slots?date=${adminDate}&barberId=${targetBarberId}`);
      daySlots = slotRes.slots || [];
    }
    setAdminAppointments(a.appointments || []);
    setAdminDaySlots(daySlots);
    setMessages(m.messages || []);
    setCustomers(Array.from(mergedCustomers.values()));
    setSettings(s.settings || null);
    const first = firstBarberId;
    const hasValidAdminBarber = settingBarbers.some(v => v.id === adminBarberId);
    if (first && (!adminBarberId || !hasValidAdminBarber)) {
      setAdminBarberId(first);
    }
    const hasValidBlockBarber = settingBarbers.some(v => v.id === block.barberId);
    if (first && (!block.barberId || !hasValidBlockBarber)) {
      setBlock(prev => ({ ...prev, barberId: first }));
    }
  }

  useEffect(() => {
    const syncPage = () => {
      setPage(readPageFromHash());
      setMenuOpen(false);
    };
    window.addEventListener('hashchange', syncPage);
    return () => window.removeEventListener('hashchange', syncPage);
  }, []);

  useEffect(() => {
    document.body.style.overflow = menuOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [menuOpen]);

  useEffect(() => {
    loadPublic().catch(() => {});
  }, []);

  useEffect(() => {
    if (!activeBarbers.length) return;
    if (!selectedBarberId || !activeBarbers.some(v => v.id === selectedBarberId)) {
      setSelectedBarberId(activeBarbers[0].id);
    }
  }, [activeBarbers, selectedBarberId]);

  useEffect(() => {
    loadSlots().catch(() => {});
  }, [date, selectedBarberId]);

  useEffect(() => {
    if (adminBarberId) {
      setBlock(prev => ({ ...prev, barberId: prev.barberId || adminBarberId }));
    }
  }, [adminBarberId]);

  useEffect(() => {
    loadMine().catch(() => {});
    loadAdmin().catch(() => {});
  }, [auth, adminDate, adminBarberId, adminMessageBarberId]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 2400);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const probe = new Image();
    probe.onload = () => setHeroBroken(false);
    probe.onerror = () => setHeroBroken(true);
    probe.src = HERO_BG_PATH;
  }, []);

  const whoami = useMemo(() => (auth ? `${auth.user.name} (${trRole(auth.user.role)})` : 'Giriş yapılmadı'), [auth]);
  const adminSelectedBarberId = adminBarberId || settings?.barbers?.[0]?.id || '';
  const selectedAdminBarber =
    (settings?.barbers || []).find(v => v.id === adminSelectedBarberId) || (settings?.barbers || [])[0] || null;
  const adminMessagesResolved = useMemo(
    () =>
      messages.map(m => {
        const parsedBarber = extractBarberNameFromText(m.text);
        const resolvedBarberName = m.barberName && m.barberName !== '-' ? m.barberName : parsedBarber || '-';
        const normalizedText = normalizeTextTR(m.text);
        const prettyText = formatDatesInText(normalizedText);
        return {
          ...m,
          resolvedBarberName,
          prettyText,
          kindLabel: messageKindLabel(normalizedText)
        };
      }),
    [messages]
  );
  const filteredAdminMessages = useMemo(() => {
    if (!adminMessageBarberId || adminMessageBarberId === 'all') return adminMessagesResolved;
    const selectedName = (settings?.barbers || []).find(v => v.id === adminMessageBarberId)?.name || '';
    return adminMessagesResolved.filter(m => {
      if (m.barberId && m.barberId === adminMessageBarberId) return true;
      if (selectedName && m.resolvedBarberName === selectedName) return true;
      return false;
    });
  }, [adminMessageBarberId, adminMessagesResolved, settings]);
  const adminBookedByTime = useMemo(() => {
    const map = new Map();
    for (const appointment of adminAppointments) {
      if (adminSelectedBarberId && appointment.barberId !== adminSelectedBarberId) continue;
      if (appointment.status !== 'booked') continue;
      const list = map.get(appointment.time) || [];
      list.push(appointment);
      map.set(appointment.time, list);
    }
    return map;
  }, [adminAppointments, adminSelectedBarberId]);
  const adminCancelledByTime = useMemo(() => {
    const map = new Map();
    for (const appointment of adminAppointments) {
      if (adminSelectedBarberId && appointment.barberId !== adminSelectedBarberId) continue;
      if (appointment.status !== 'cancelled') continue;
      const list = map.get(appointment.time) || [];
      list.push(appointment);
      map.set(appointment.time, list);
    }
    return map;
  }, [adminAppointments, adminSelectedBarberId]);
  const homeHeroStyle = useMemo(
    () => ({
      backgroundImage: `url(${HERO_BG_PATH})`,
      backgroundPosition: 'center center',
      backgroundRepeat: 'no-repeat',
      backgroundSize: 'cover'
    }),
    []
  );
  function goToHomeDetails() {
    const el = document.getElementById('home-details');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function scrollToHomeSection(id) {
    if (page !== 'home') {
      navigate('home');
      setTimeout(() => {
        const el = document.getElementById(id);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
      return;
    }
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function menuNavigate(nextPage) {
    setMenuOpen(false);
    navigate(nextPage);
  }

  function menuScroll(id) {
    setMenuOpen(false);
    scrollToHomeSection(id);
  }

  return (
    <div className={page === 'home' ? 'page page-home' : 'page'}>
      <button
        className={`menu-trigger-fab ${menuOpen ? 'open' : ''}`}
        type="button"
        onClick={() => setMenuOpen(v => !v)}
        aria-label={menuOpen ? 'Menüyü kapat' : 'Menüyü aç'}
        aria-expanded={menuOpen}
      >
        <MenuIcon />
      </button>

      <div
        className={`drawer-backdrop ${menuOpen ? 'open' : ''}`}
        onClick={() => setMenuOpen(false)}
        aria-hidden={!menuOpen}
      />

      <aside className={`drawer-panel ${menuOpen ? 'open' : ''}`} aria-hidden={!menuOpen}>
        <div className="drawer-header">
          <div className="drawer-brand">
            {!logoBroken ? (
              <img className="mini-logo" src={BRAND_LOGO_PATH} alt={`${BRAND_NAME} logosu`} onError={() => setLogoBroken(true)} />
            ) : (
              <div className="mini-logo mini-logo-fallback" aria-hidden="true">BJ</div>
            )}
            <div>
              <strong>{info.businessName || BRAND_NAME}</strong>
              <p>{whoami}</p>
            </div>
          </div>
          <button className="drawer-close" type="button" onClick={() => setMenuOpen(false)}>Kapat</button>
        </div>

        <div className="drawer-section">
          <p className="drawer-title">Site</p>
          <button onClick={() => menuNavigate('home')}>Ana Sayfa</button>
          <button onClick={() => menuScroll('about-section')}>Hakkımızda</button>
          <button onClick={() => menuScroll('team-section')}>Ekibimiz</button>
          <button onClick={() => menuScroll('location-section')}>Konum</button>
        </div>

        <div className="drawer-section">
          <p className="drawer-title">Müşteri</p>
          <button onClick={() => menuNavigate('register')}>Üye Ol</button>
          <button onClick={() => menuNavigate('login')}>Giriş Yap</button>
        </div>

        <div className="drawer-section">
          <p className="drawer-title">Berber</p>
          {!isAdmin ? <button onClick={() => menuNavigate('admin-login')}>Berber Girişi</button> : null}
          {isAdmin ? <button onClick={() => menuNavigate('admin')}>Berber Paneli</button> : null}
          {isAdmin ? <button onClick={() => menuNavigate('members')}>Kayıtlı Üyeler</button> : null}
          {isAdmin ? <button onClick={() => menuNavigate('salon-settings')}>Salon Ayarları</button> : null}
        </div>

        <div className="drawer-section">
          <p className="drawer-title">Bağlantılarımız</p>
          <a href="https://www.instagram.com/birjileet/" target="_blank" rel="noreferrer">Instagram</a>
          <a href="https://wa.me/905363730064" target="_blank" rel="noreferrer">WhatsApp</a>
          {auth ? (
            <button
              className="drawer-danger"
              onClick={() => {
                persistAuth(null);
                setMenuOpen(false);
                navigate('home');
              }}
            >
              Çıkış Yap
            </button>
          ) : null}
        </div>
      </aside>

      {page === 'home' ? (
        <section className={page === 'home' ? 'hero hero-landing' : 'hero hero-portal'} style={page === 'home' ? homeHeroStyle : undefined}>
          {page === 'home' ? (
            <>
              <div className="home-cinematic">
                <header className="home-glass-nav">
                  <div className="home-logo-lockup">
                    {!wordmarkBroken ? (
                      <img
                        className="home-wordmark"
                        src={BRAND_WORDMARK_PATH}
                        alt="Bir Jilet logo"
                        onError={() => setWordmarkBroken(true)}
                      />
                    ) : null}
                    <div className="home-brand-text">
                      <strong>BİR JİLET</strong>
                      <p className="home-logo-sub">ERKEK KUAFÖRÜ</p>
                    </div>
                  </div>

                  <nav className="home-top-links" aria-label="Ana menü">
                    <button onClick={() => scrollToHomeSection('about-section')}><AboutNavIcon />Hakkımızda</button>
                    <button onClick={() => scrollToHomeSection('pricing-section')}><ServicesNavIcon />Hizmetler</button>
                    <button onClick={() => scrollToHomeSection('team-section')}><TeamNavIcon />Ekibimiz</button>
                    <button onClick={() => scrollToHomeSection('location-section')}><ContactNavIcon />İletişim</button>
                    <button className="menu-link-btn" onClick={() => setMenuOpen(true)}>☰</button>
                  </nav>
                </header>

                <div className="home-hero-content">
                  <h1>BİR JİLET</h1>
                  <p>MODERN ERKEK BAKIMI</p>
                  {heroBroken ? (
                    <p className="hero-file-warning">
                      Arka plan için dosyayı ekle: <code>frontend-react/public/hero-birjilet.jpg</code>
                    </p>
                  ) : null}
                  <div className="home-hero-actions">
                    <button className="hero-main-btn" onClick={() => navigate('login')}>RANDEVU AL</button>
                    <button className="hero-main-btn" onClick={() => scrollToHomeSection('pricing-section')}>HİZMETLERİMİZ</button>
                    <button className="hero-main-btn" onClick={() => scrollToHomeSection('about-section')}>HAKKIMIZDA</button>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="hero-top">
              <div className="brand-lockup">
                {!logoBroken ? (
                  <img
                    className="brand-logo"
                    src={BRAND_LOGO_PATH}
                    alt={`${BRAND_NAME} logosu`}
                    onError={() => setLogoBroken(true)}
                  />
                ) : (
                  <div className="brand-logo-fallback" aria-hidden="true">BJ</div>
                )}
                <div>
                  <p className="small hero-kicker">Erkek Kuaförü Randevu Sistemi</p>
                  <h1>{info.businessName || BRAND_NAME}</h1>
                  <p className="small hero-address">{info.address || 'Konum yükleniyor...'}</p>
                </div>
              </div>
              <div className="actions">
                <span>{whoami}</span>
                <button className="berber-login-btn" onClick={() => setMenuOpen(true)}>
                  Menü
                </button>
              </div>
            </div>
          )}
        </section>
      ) : null}

      <div className={page === 'home' ? 'grid' : `grid portal-grid${isEntryPage ? ' auth-grid-center' : ''}`}>
        {page === 'home' ? (
          <div id="home-details" className="home-sections">
            <section id="reservation-section" className="home-section home-section-reserve home-section-cinematic">
              <div className="home-section-inner reserve-panel reserve-panel-cinematic">
                <p className="section-eyebrow dark">Rezervasyon</p>
                <h3 className="section-title dark">Randevunuzu Hemen Oluşturun</h3>
                <div className="reserve-buttons">
                  <button onClick={() => navigate('register')}>Üye Ol</button>
                  <button className="alt" onClick={() => navigate('login')}>Giriş Yap</button>
                </div>
              </div>
            </section>

            <section id="about-section" className="home-section home-section-about-cinematic home-section-cinematic">
              <div className="home-section-inner home-about-grid">
                <div className="about-copy-panel">
                  <p className="section-eyebrow">Hakkımızda</p>
                  <h3 className="section-title">BİRJİLET Erkek Kuaförü</h3>
                  <p className="section-text">{info.about}</p>
                </div>

                <div id="gallery-section" className="about-logo-stage">
                  <div className="about-logo-frame">
                    <div className="about-logo-inner">
                      {!badgeBroken ? (
                        <img
                          className="about-logo-image"
                          src={BRAND_BADGE_PATH}
                          alt="Bir Jilet amblem"
                          onError={() => setBadgeBroken(true)}
                        />
                      ) : !wordmarkBroken ? (
                        <img className="about-logo-image" src={BRAND_WORDMARK_PATH} alt="Bir Jilet logo" />
                      ) : (
                        <div className="about-logo-fallback">BİR JİLET</div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </section>

            <section id="team-section" className="home-section home-section-dark">
              <div className="home-section-inner">
                <h3 className="section-title">Berber Kadromuz</h3>
                <div className="team-grid">
                  {activeBarbers.map(barber => (
                    <div key={barber.id} className="team-card">
                      <strong>{barber.name}</strong>
                      <p>
                        Çalışma: {String(barber.workStart).padStart(2, '0')}:00 - {String(barber.workEnd).padStart(2, '0')}:00
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            <section id="pricing-section" className="home-section home-section-light">
              <div className="home-section-inner">
                <p className="section-eyebrow dark">Hizmetlerimiz</p>
                <h3 className="section-title dark">Hizmetlerimiz</h3>
                <div className="service-grid">
                  {HOME_SERVICE_ITEMS.map(item => (
                    <div key={item} className="service-card">
                      <h4 className="service-name">{item}</h4>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            <section id="location-section" className="home-section home-section-dark alt">
              <div className="home-section-inner home-location-grid">
                <div className="location-panel">
                  <p className="section-eyebrow">Konum</p>
                  <h3 className="section-title">Bize Ulaşın</h3>
                  <p className="section-text">{info.address}</p>
                  <div className="contact-lines">
                    <a href="https://wa.me/905363730064" target="_blank" rel="noreferrer">
                      WhatsApp: {CONTACT_PHONE}
                    </a>
                    <a href="https://www.instagram.com/birjileet/" target="_blank" rel="noreferrer">
                      Instagram: @birjileet
                    </a>
                  </div>
                  <div className="section-actions">
                    <button onClick={() => navigate(auth ? 'panel' : 'register')}>Randevu Al</button>
                    <button className="alt" onClick={() => window.open('https://wa.me/905363730064', '_blank')}>WhatsApp Yaz</button>
                  </div>
                </div>

                <div className="map-panel">
                  <iframe src={info.mapEmbedUrl} title="map" />
                </div>
              </div>
            </section>

          </div>
        ) : null}

        {page === 'register' ? (
          <section className="card page-card narrow">
            <h3>Üye Ol</h3>
            {auth ? <ActiveSessionCard auth={auth} /> : null}
            <form
              className="form"
              onSubmit={async e => {
                e.preventDefault();
                setAuthError('');
                try {
                  const data = await api('/auth/register', { method: 'POST', body: JSON.stringify(form) });
                  rememberKnownCustomer(data?.user);
                  persistAuth(data);
                  setToast('Kayıt başarılı, giriş yapıldı');
                  setForm({ name: '', phone: '', email: '' });
                  await loadMine();
                  navigate('panel');
                } catch (error) {
                  setAuthError(error.message);
                }
              }}
            >
              <input required placeholder="Ad Soyad" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
              <input required placeholder="Telefon" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} />
              <input
                required
                type="email"
                placeholder="Gmail adresi"
                value={form.email}
                onChange={e => setForm({ ...form, email: e.target.value })}
              />
              <button>Üye Ol ve Devam Et</button>
            </form>
            {authError ? <p className="small error-text">{authError}</p> : null}
          </section>
        ) : null}

        {page === 'login' ? (
          <section className="card page-card narrow">
            <h3>Giriş Yap</h3>
            {auth ? <ActiveSessionCard auth={auth} /> : null}
            <form
              className="form"
              onSubmit={async e => {
                e.preventDefault();
                setAuthError('');
                try {
                  const data = await api('/auth/login', { method: 'POST', body: JSON.stringify(login) });
                  persistAuth(data);
                  setToast('Giriş başarılı');
                  navigate('panel');
                } catch (error) {
                  const msg = String(error?.message || '');
                  const normalized = msg.toLocaleLowerCase('tr-TR');
                  if (normalized.includes('müşteri hesabı bulunamadı') || normalized.includes('musteri hesabi bulunamadi')) {
                    setAuthError('Üyelik bulunamadı, lütfen randevu almak için üye olunuz.');
                  } else {
                    setAuthError(msg);
                  }
                }
              }}
            >
              <input required placeholder="Telefon" value={login.phone} onChange={e => setLogin({ ...login, phone: e.target.value })} />
              <button>Giriş Yap</button>
            </form>
            {authError ? <p className="small error-text">{authError}</p> : null}
            {shouldShowRegisterShortcut ? (
              <div className="login-register-cta">
                <button
                  type="button"
                  className="alt login-register-btn"
                  onClick={() => {
                    setAuthError('');
                    navigate('register');
                  }}
                >
                  Üye Ol
                </button>
              </div>
            ) : null}
          </section>
        ) : null}

        {page === 'admin-login' ? (
          <section className="card page-card narrow">
            <h3>Giriş Yap</h3>
            {auth ? <ActiveSessionCard auth={auth} /> : null}
            <form
              className="form"
              onSubmit={async e => {
                e.preventDefault();
                setAuthError('');
                try {
                  const data = await api('/auth/admin-login', { method: 'POST', body: JSON.stringify(adminLogin) });
                  persistAuth(data);
                  setToast('Admin girişi başarılı');
                  navigate('admin');
                } catch (error) {
                  setAuthError(error.message);
                }
              }}
            >
              <input
                required
                placeholder="Admin Telefon"
                value={adminLogin.phone}
                onChange={e => setAdminLogin({ ...adminLogin, phone: e.target.value })}
              />
              <input
                required
                placeholder="Admin Şifre"
                type="password"
                value={adminLogin.password}
                onChange={e => setAdminLogin({ ...adminLogin, password: e.target.value })}
              />
              <button>Admin Giriş</button>
            </form>
            {authError ? <p className="small error-text">{authError}</p> : null}
          </section>
        ) : null}

        {page === 'panel' ? (
          !auth ? (
            <section className="card page-card">
              <h3>Müşteri Paneli</h3>
              <p className="small">Paneli kullanmak için önce giriş yap veya üye ol.</p>
              <div className="inline">
                <button onClick={() => navigate('register')}>Üye Ol Sayfasına Git</button>
                <button className="alt" onClick={() => navigate('login')}>Giriş Sayfasına Git</button>
              </div>
            </section>
          ) : (
            <>
              <section className="card">
                <h3>Randevu Al</h3>
                {selectedBarber ? <p className="small">Seçili Berber: {selectedBarber.name}</p> : null}
                <form
                  className="inline"
                  onSubmit={async e => {
                    e.preventDefault();
                    if (auth?.user?.role !== 'customer') {
                      setToast('Randevu almak için müşteri hesabı gerekli');
                      return;
                    }
                    await api('/appointments', {
                      method: 'POST',
                      body: JSON.stringify({ date, barberId: selectedBarberId, time: appointment.time, note: appointment.note })
                    });
                    setToast('Randevu alındı');
                    await loadSlots();
                    await loadMine();
                  }}
                >
                  <input type="date" value={date} onChange={e => setDate(e.target.value)} />
                  <select value={selectedBarberId} onChange={e => setSelectedBarberId(e.target.value)}>
                    {activeBarbers.map(b => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({String(b.workStart).padStart(2, '0')}:00-{String(b.workEnd).padStart(2, '0')}:00)
                      </option>
                    ))}
                  </select>
                  <select value={appointment.time} onChange={e => setAppointment({ ...appointment, time: e.target.value })}>
                    {slots.length ? (
                      slots.map(s => (
                        <option key={s.time} value={s.time} disabled={!s.available}>
                          {s.time} {s.blocked ? '(KAPALI)' : s.available ? '' : '(DOLU)'}
                        </option>
                      ))
                    ) : (
                      <option value="">Slot yok</option>
                    )}
                  </select>
                  <input
                    placeholder="Almak istediğiniz hizmet"
                    value={appointment.note}
                    onChange={e => setAppointment({ ...appointment, note: e.target.value })}
                  />
                  <button disabled={!selectedBarberId || !hasAvailableSlot || isSunday || auth.user.role !== 'customer'}>
                    Randevu Oluştur
                  </button>
                </form>
                {isSunday ? <p className="small error-text">Pazar günleri kapalıyız.</p> : null}
                {!isSunday && !hasAvailableSlot ? <p className="small">Bu tarihte uygun slot kalmadı.</p> : null}
              </section>

              <section className="card">
                <h3>Randevularım</h3>
                {myAppointments.length === 0 ? <p className="small">Randevu yok</p> : null}
                {myAppointments.map(a => (
                    <div key={a.id} className="row my-appointment-row">
                    <div className="my-appointment-main">
                      <span className="appt-date">{formatDateTR(a.date)}</span>
                      <span className="appt-sep">•</span>
                      <span className="appt-time">{a.time}</span>
                      <span className="appt-sep">•</span>
                      <span className="appt-barber">{a.barberName || '-'}</span>
                    </div>
                    <div className={`appt-status appt-status-${a.status}`}>{trAppointmentStatus(a.status)}</div>
                    {a.status === 'booked' ? (
                      <button
                        className="alt"
                        onClick={async () => {
                          await api(`/appointments/me/${a.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'cancelled' }) });
                          setToast('İptal edildi');
                          await loadMine();
                          await loadSlots();
                        }}
                      >
                        İptal Et
                      </button>
                    ) : null}
                  </div>
                ))}
              </section>

              {auth?.user?.role === 'admin' ? (
                <section className="card">
                  <h3>Admin Hesabı Algılandı</h3>
                  <p className="small">Bu sekme müşteri panelidir. Admin işlemleri için "Admin Sayfası" sekmesine geç.</p>
                  <button onClick={() => navigate('admin')}>Admin Sayfasına Git</button>
                </section>
              ) : null}
            </>
          )
        ) : null}

        {page === 'members' ? (
          !auth || !isAdmin ? (
            <section className="card page-card">
              <h3>Kayıtlı Üyeler</h3>
              <p className="small">Bu alanı görmek için berber hesabı ile giriş yapmalısınız.</p>
              <button onClick={() => navigate('admin-login')}>Berber Giriş Sayfasına Git</button>
            </section>
          ) : (
            <section className="card">
              <h3>Kayıtlı Üyeler</h3>
              <p className="small">Toplam kayıtlı müşteri: {customers.length}</p>

              {customers.length === 0 ? <p className="small">Henüz kayıtlı müşteri yok.</p> : null}
              <div className="member-grid">
                {customers.map(customer => (
                  <article key={customer.id} className="member-card">
                    <div className="member-head">
                      <h4>{customer.name}</h4>
                      <span className="member-pill">{customer.totalAppointments || 0} randevu</span>
                    </div>
                    <p className="member-line"><strong>Telefon:</strong> {customer.phone}</p>
                    <p className="member-line"><strong>Kayıt Tarihi:</strong> {formatDateTimeTR(customer.createdAt)}</p>
                    <p className="member-line">
                      <strong>Son Randevu:</strong>{' '}
                      {customer.lastAppointment
                        ? `${formatDateTR(customer.lastAppointment.date)} ${customer.lastAppointment.time} • ${customer.lastAppointment.barberName || '-'}`
                        : '-'}
                    </p>
                    <div className="member-stats">
                      <span className="member-stat booked">Aktif: {customer.bookedCount || 0}</span>
                      <span className="member-stat completed">Tamamlanan: {customer.completedCount || 0}</span>
                      <span className="member-stat cancelled">İptal: {customer.cancelledCount || 0}</span>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )
        ) : null}

        {page === 'salon-settings' ? (
          !auth || !isAdmin ? (
            <section className="card page-card">
              <h3>Salon Ayarları</h3>
              <p className="small">Bu alanı görmek için berber hesabı ile giriş yapmalısınız.</p>
              <button onClick={() => navigate('admin-login')}>Berber Giriş Sayfasına Git</button>
            </section>
          ) : (
            <section className="card page-card">
              <h3>Salon Ayarları</h3>
              {settings ? (
                <SettingsForm
                  settings={settings}
                  api={api}
                  setToast={setToast}
                  reloadAll={async () => {
                    await loadAdmin();
                    await loadPublic();
                    await loadSlots();
                  }}
                />
              ) : (
                <p className="small">Ayarlar yükleniyor...</p>
              )}
            </section>
          )
        ) : null}

        {page === 'admin' ? (
          !auth || !isAdmin ? (
            <section className="card page-card">
              <h3>Admin Sayfası</h3>
              <p className="small">Bu alana sadece admin girişi ile ulaşılır.</p>
              <button onClick={() => navigate('admin-login')}>Admin Giriş Sayfasına Git</button>
            </section>
          ) : (
            <section className="card">
              <h3>Admin Panel</h3>
              <div className="admin-layout">
                <div className="admin-main">
              <div className="inline">
                <input type="date" value={adminDate} onChange={e => setAdminDate(e.target.value)} />
                <select value={adminBarberId} onChange={e => setAdminBarberId(e.target.value)}>
                  {(settings?.barbers || []).map(b => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <button onClick={() => loadAdmin()}>Randevuları Yenile</button>
                <button
                  className="alt"
                  onClick={async () => {
                    const ok = window.confirm(
                      `${formatDateTR(adminDate)} tarihindeki tüm randevular için toplu WhatsApp yönlendirmesi açılsın mı?`
                    );
                    if (!ok) return;
                    const dayResult = await api(`/admin/appointments?date=${adminDate}`, { silentError: true });
                    const rawAppointments = dayResult.appointments || [];
                    const byPhone = new Map();
                    for (const appointment of rawAppointments) {
                      if (appointment.status !== 'booked') continue;
                      const phoneKey = normalizeWhatsAppPhone(appointment.customerPhone || '');
                      if (!phoneKey) continue;
                      if (!byPhone.has(phoneKey)) {
                        byPhone.set(phoneKey, appointment);
                      }
                    }
                    const dayAppointments = Array.from(byPhone.values());
                    if (dayAppointments.length === 0) {
                      setToast('Bu gün için gönderilecek aktif randevu yok');
                      return;
                    }
                    const links = dayAppointments
                      .map(appointment => {
                        const barberName = appointment.barberName || '-';
                        const message =
                          'Bugün randevunuz bulunmaktadır. Randevu saatinizi sistemden takip edebilirsiniz. ' +
                          'Daha iyi bir hizmet alabilmek için lütfen randevu saatinizde geliniz iyi günler dileriz. ' +
                          `Berber: ${barberName}.`;
                        const phone = normalizeWhatsAppPhone(appointment.customerPhone);
                        if (!phone) return null;
                        return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
                      })
                      .filter(Boolean);

                    if (!links.length) {
                      setToast('WhatsApp için geçerli müşteri telefonu bulunamadı');
                      return;
                    }

                    let opened = 0;
                    for (const link of links) {
                      const popup = window.open(link, '_blank', 'noopener,noreferrer');
                      if (popup) opened += 1;
                    }

                    if (opened === 0) {
                      setToast('WhatsApp sekmesi açılamadı. Pop-up engelleyiciyi kapatıp tekrar deneyin.');
                    } else {
                      setToast(`WhatsApp yönlendirme: ${opened}/${links.length} sohbet açıldı`);
                    }
                  }}
                >
                  Toplu Mesaj Gönder
                </button>
              </div>

              <h4>Salon Saati Kapat</h4>
              <form
                className="inline"
                onSubmit={async e => {
                  e.preventDefault();
                  await api('/admin/blocked-slots', { method: 'POST', body: JSON.stringify(block) });
                  setToast('Slot kapatıldı');
                  await loadAdmin();
                  await loadSlots();
                }}
              >
                <input type="date" value={block.date} onChange={e => setBlock({ ...block, date: e.target.value })} />
                <input type="time" value={block.time} onChange={e => setBlock({ ...block, time: e.target.value })} />
                <select value={block.barberId} onChange={e => setBlock({ ...block, barberId: e.target.value })}>
                  {(settings?.barbers || []).map(b => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <button>Kapat</button>
              </form>

              {(settings?.blockedSlots || []).map(b => (
                <div key={b.id} className="row">
                  <div>{formatDateTR(b.date)} {b.time} | {b.barberName || '-'}</div>
                  <button
                    className="alt"
                    onClick={async () => {
                      await api(`/admin/blocked-slots/${b.id}`, { method: 'DELETE' });
                      setToast('Slot açıldı');
                      await loadAdmin();
                      await loadSlots();
                    }}
                  >
                    Aç
                  </button>
                </div>
              ))}

              <h4>Mesajlar</h4>
              <div className="inline">
                <select value={adminMessageBarberId} onChange={e => setAdminMessageBarberId(e.target.value)}>
                  <option value="all">Tüm Berberler</option>
                  {(settings?.barbers || []).map(b => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              {filteredAdminMessages.map(m => (
                <div key={m.id} className="row admin-message-row">
                  <div className="admin-message-head">
                    <div className="admin-message-meta">
                      <span className="admin-message-date">{formatDateTimeTR(m.sentAt)}</span>
                      <span className="appt-sep">•</span>
                      <span className="admin-message-phone">{m.phone}</span>
                      <span className="appt-sep">•</span>
                      <span className="admin-message-phone">{m.resolvedBarberName || '-'}</span>
                    </div>
                    <span className={`admin-message-status admin-message-status-${m.status || 'pending'}`}>
                      {trMessageStatus(m.status)}
                    </span>
                  </div>
                  <div className="admin-message-subhead">
                    <span className="admin-message-kind">{m.kindLabel}</span>
                  </div>
                  <p className="admin-message-text">{m.prettyText}</p>
                </div>
              ))}
                </div>

                <aside className="admin-side-panel">
                  <h4>Günlük Saat Kutuları</h4>
                  <p className="small">
                    {selectedAdminBarber ? `${selectedAdminBarber.name} • ${formatDateTR(adminDate)}` : formatDateTR(adminDate)}
                  </p>
                  {!selectedAdminBarber ? <p className="small error-text">Saat planı için berber seçin.</p> : null}
                  {selectedAdminBarber && adminDaySlots.length === 0 ? <p className="small">Bu gün için saat yok.</p> : null}
                  <div className="admin-slot-grid">
                    {adminDaySlots.map(slot => {
                      const bookedList = adminBookedByTime.get(slot.time) || [];
                      const cancelledList = adminCancelledByTime.get(slot.time) || [];
                      const maxPerSlot = Number(settings?.maxAppointmentsPerSlot || 1);
                      const isBlocked = Boolean(slot.blocked);
                      const isFull = isBlocked || slot.bookedCount >= maxPerSlot;
                      const canCancel = !isBlocked && bookedList.length > 0;
                      const primaryAppointment = bookedList[0] || cancelledList[0] || null;
                      const customerLabel = bookedList.length
                        ? `${bookedList[0].customerName}${bookedList.length > 1 ? ` +${bookedList.length - 1}` : ''}`
                        : cancelledList.length
                        ? `${cancelledList[0].customerName} (İptal)`
                        : 'Boş';
                      const customerPhone = primaryAppointment?.customerPhone || '';
                      const stateLabel = isBlocked ? 'Kapalı' : isFull ? 'Dolu' : 'Boş';

                      return (
                        <div
                          key={slot.time}
                          className={`admin-slot-cell ${isFull ? 'is-full' : ''} ${isBlocked ? 'is-blocked' : ''} ${cancelledList.length && !bookedList.length ? 'is-cancelled' : ''}`}
                        >
                          {canCancel ? (
                            <button
                              type="button"
                              className="admin-slot-cancel-hit"
                              onClick={async () => {
                                const ok = window.confirm(
                                  `${formatDateTR(adminDate)} ${slot.time} randevusu iptal edilsin mi?`
                                );
                                if (!ok) return;
                                await api(`/admin/appointments/${bookedList[0].id}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ status: 'cancelled' })
                                });
                                setToast('Randevu iptal edildi');
                                await loadAdmin();
                                await loadSlots();
                              }}
                              aria-label={`${slot.time} randevusunu iptal et`}
                              title="Randevuyu iptal et"
                            />
                          ) : null}
                          <div className="admin-slot-time">{slot.time}</div>
                          <div className="admin-slot-name">{customerLabel}</div>
                          <div className="admin-slot-phone">{customerPhone || '—'}</div>
                          <div className="admin-slot-state">{stateLabel}</div>
                        </div>
                      );
                    })}
                  </div>
                </aside>
              </div>
            </section>
          )
        ) : null}
      </div>

      <div className="floating-links" aria-label="Sosyal bağlantılar">
        <a
          className="float-link instagram"
          href="https://www.instagram.com/birjileet/"
          target="_blank"
          rel="noreferrer"
          aria-label="Instagram"
          title="Instagram"
        >
          <InstagramIcon />
        </a>
        <a
          className="float-link whatsapp"
          href="https://wa.me/905363730064"
          target="_blank"
          rel="noreferrer"
          aria-label="WhatsApp"
          title="WhatsApp"
        >
          <WhatsAppIcon />
        </a>
      </div>

      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  );
}

function InstagramIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="social-icon">
      <path
        fill="currentColor"
        d="M7.75 2h8.5A5.75 5.75 0 0 1 22 7.75v8.5A5.75 5.75 0 0 1 16.25 22h-8.5A5.75 5.75 0 0 1 2 16.25v-8.5A5.75 5.75 0 0 1 7.75 2Zm0 1.75A4 4 0 0 0 3.75 7.75v8.5a4 4 0 0 0 4 4h8.5a4 4 0 0 0 4-4v-8.5a4 4 0 0 0-4-4h-8.5Zm8.88 1.37a1.12 1.12 0 1 1 0 2.25 1.12 1.12 0 0 1 0-2.25ZM12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10Zm0 1.75A3.25 3.25 0 1 0 12 15.25 3.25 3.25 0 0 0 12 8.75Z"
      />
    </svg>
  );
}

function AboutNavIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="nav-icon">
      <rect x="4" y="4" width="16" height="16" rx="5" ry="5" fill="none" stroke="currentColor" strokeWidth="1.7" />
      <circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" strokeWidth="1.7" />
      <circle cx="17.2" cy="6.8" r="1.1" fill="currentColor" />
    </svg>
  );
}

function ServicesNavIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="nav-icon">
      <path d="M4 7h9M16.5 7H20M10.5 7a1.5 1.5 0 1 1 0 0ZM4 12h4.5M11 12H20M8.5 12a1.5 1.5 0 1 1 0 0ZM4 17h11M18 17h2M15.5 17a1.5 1.5 0 1 1 0 0Z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function TeamNavIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="nav-icon">
      <circle cx="9" cy="9" r="2.6" fill="none" stroke="currentColor" strokeWidth="1.7" />
      <circle cx="16.5" cy="9.8" r="2.2" fill="none" stroke="currentColor" strokeWidth="1.7" />
      <path d="M4.5 18c.7-2.5 2.8-4 5.2-4h.3c2.4 0 4.5 1.5 5.2 4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M13.9 17.6c.5-1.7 1.9-2.7 3.5-2.7h.2c1.6 0 2.9 1 3.4 2.7" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function ContactNavIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="nav-icon">
      <path d="M7.1 3.8h2.5c.5 0 1 .3 1.2.8l1 2.4c.2.5.1 1.1-.3 1.5L10 10c1 2.1 2.6 3.7 4.7 4.7l1.5-1.5c.4-.4 1-.5 1.5-.3l2.4 1c.5.2.8.7.8 1.2v2.5c0 .7-.5 1.2-1.2 1.3C10.3 19.5 4.5 13.7 3.9 5c0-.7.6-1.2 1.3-1.2Z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function MenuIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="menu-icon">
      <path
        fill="currentColor"
        d="M4 6.75A.75.75 0 0 1 4.75 6h14.5a.75.75 0 0 1 0 1.5H4.75A.75.75 0 0 1 4 6.75Zm0 5.25a.75.75 0 0 1 .75-.75h14.5a.75.75 0 0 1 0 1.5H4.75A.75.75 0 0 1 4 12Zm.75 4.5a.75.75 0 0 0 0 1.5h9.5a.75.75 0 0 0 0-1.5h-9.5Z"
      />
    </svg>
  );
}

function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="social-icon">
      <path
        fill="currentColor"
        d="M12.04 2a9.93 9.93 0 0 0-8.47 15.12L2 22l5.04-1.52A9.95 9.95 0 1 0 12.04 2Zm0 18.14a8.16 8.16 0 0 1-4.16-1.14l-.3-.18-2.99.9.91-2.92-.19-.3a8.17 8.17 0 1 1 6.73 3.64Zm4.48-6.13c-.24-.12-1.4-.69-1.62-.76-.22-.08-.38-.12-.54.12-.16.24-.61.76-.75.91-.14.16-.27.18-.51.06a6.64 6.64 0 0 1-1.95-1.2 7.28 7.28 0 0 1-1.35-1.68c-.14-.24-.02-.36.1-.48.1-.1.24-.27.36-.4.12-.14.16-.24.24-.4.08-.16.04-.3-.02-.42-.06-.12-.54-1.3-.74-1.78-.2-.48-.4-.4-.54-.4h-.46c-.16 0-.42.06-.64.3-.22.24-.84.82-.84 2s.86 2.32.98 2.48c.12.16 1.68 2.56 4.06 3.59.57.24 1.01.39 1.36.5.57.18 1.09.15 1.5.09.46-.07 1.4-.57 1.6-1.12.2-.55.2-1.02.14-1.12-.06-.1-.22-.16-.46-.28Z"
      />
    </svg>
  );
}

function ActiveSessionCard({ auth }) {
  const roleLabel = auth?.user?.role === 'admin' ? 'Berber Hesabı' : 'Müşteri Hesabı';
  return (
    <div className="active-session-box" role="status" aria-live="polite">
      <p className="active-session-title">Aktif Giriş</p>
      <p className="active-session-name">{auth?.user?.name || '-'}</p>
      <p className="active-session-meta">
        {roleLabel}
        {auth?.user?.phone ? ` • ${auth.user.phone}` : ''}
      </p>
    </div>
  );
}

function AdminAppointmentRow({ appointment, barbers, api, setToast, reload, reloadSlots }) {
  const [date, setDate] = useState(appointment.date);
  const [time, setTime] = useState(appointment.time);
  const [barberId, setBarberId] = useState(appointment.barberId || barbers[0]?.id || '');

  useEffect(() => {
    if (!barberId && barbers[0]?.id) {
      setBarberId(barbers[0].id);
    }
  }, [barberId, barbers]);

  return (
    <div className="row">
      <div className="inline">
        <input type="date" value={date} onChange={e => setDate(e.target.value)} />
        <input type="time" value={time} onChange={e => setTime(e.target.value)} />
        <select value={barberId} onChange={e => setBarberId(e.target.value)}>
          {barbers.map(b => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </div>
      <div className="inline">
        <button
          onClick={async () => {
            await api(`/admin/appointments/${appointment.id}`, { method: 'PATCH', body: JSON.stringify({ date, time, barberId }) });
            setToast('Randevu güncellendi');
            await reload();
            await reloadSlots();
          }}
        >
          Güncelle
        </button>
        <button
          className="alt"
          onClick={async () => {
            await api(`/admin/appointments/${appointment.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'cancelled' }) });
            setToast('Randevu iptal edildi');
            await reload();
            await reloadSlots();
          }}
        >
          İptal
        </button>
        <button
          className="alt"
          onClick={async () => {
            const text = window.prompt('Mesaj içeriği');
            if (!text) return;
            await api('/admin/whatsapp/send', {
              method: 'POST',
              body: JSON.stringify({ appointmentId: appointment.id, message: text })
            });
            setToast('Mesaj gönderildi');
            await reload();
          }}
        >
          WhatsApp
        </button>
      </div>
    </div>
  );
}

function SettingsForm({ settings, api, setToast, reloadAll }) {
  const [form, setForm] = useState(() => ({
    about: settings.about,
    photosText: (settings.photos || []).join('\n')
  }));

  return (
    <form
      className="form"
      onSubmit={async e => {
        e.preventDefault();
        await api('/admin/settings', {
          method: 'PATCH',
          body: JSON.stringify({
            about: form.about,
            photos: form.photosText.split('\n').map(v => v.trim()).filter(Boolean)
          })
        });
        setToast('Ayarlar kaydedildi');
        await reloadAll();
      }}
    >
      <textarea value={form.about} onChange={e => setForm({ ...form, about: e.target.value })} placeholder="Hakkımızda" />
      <textarea value={form.photosText} onChange={e => setForm({ ...form, photosText: e.target.value })} placeholder="Foto URL (satır satır)" />
      <button>Ayarları Kaydet</button>
    </form>
  );
}
