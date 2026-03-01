# Lokal Çalıştırma

## A) Hızlı çalışan sürüm (v1 - bağımlılıksız)

1. Backend:
```bash
cd backend
npm run dev
```

2. Frontend:
```bash
cd frontend
npm run dev
```

- Frontend: `http://localhost:5173`
- Backend: `http://localhost:4000`

## B) Yeni mimari sürüm (v2 - önerilen)

### 1) Backend-v2 (Express + Prisma + SQLite)

```bash
cd backend-v2
cp .env.example .env
npm install
npm run prisma:generate
npm run prisma:migrate
npm run seed
npm run dev
```

- Backend-v2: `http://localhost:4001`

### 2) Frontend-react (Vite + React)

```bash
cd frontend-react
cp .env.example .env
npm install
npm run dev
```

- Frontend-react: `http://localhost:5174`

## Demo hesap

- Admin telefon: `05000000000`
- Admin şifre: `admin123`

## WhatsApp

- Güvenli test: `WHATSAPP_PROVIDER=mock`
- Gerçek gönderim: `WHATSAPP_PROVIDER=twilio` + Twilio env değişkenleri
