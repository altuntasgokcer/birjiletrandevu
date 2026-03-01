import crypto from 'node:crypto';

const TOKEN_SECRET = process.env.TOKEN_SECRET || 'local-v2-dev-secret';
const TOKEN_TTL_HOURS = Number(process.env.TOKEN_TTL_HOURS || 168);

export function hashPassword(password, salt) {
  return crypto.pbkdf2Sync(password, salt, 120000, 32, 'sha256').toString('hex');
}

export function createPassword(password) {
  const passwordSalt = crypto.randomBytes(16).toString('hex');
  const passwordHash = hashPassword(password, passwordSalt);
  return { passwordSalt, passwordHash };
}

function b64Encode(value) {
  return Buffer.from(value).toString('base64url');
}

function b64Decode(value) {
  return Buffer.from(value, 'base64url').toString('utf8');
}

function signRaw(payloadEncoded) {
  return crypto.createHmac('sha256', TOKEN_SECRET).update(payloadEncoded).digest('base64url');
}

export function issueToken(user) {
  const payload = {
    sub: user.id,
    role: user.role,
    exp: Date.now() + TOKEN_TTL_HOURS * 60 * 60 * 1000
  };
  const encoded = b64Encode(JSON.stringify(payload));
  return `${encoded}.${signRaw(encoded)}`;
}

export function verifyToken(token) {
  const [payloadEncoded, signature] = String(token || '').split('.');
  if (!payloadEncoded || !signature) return null;
  if (signRaw(payloadEncoded) !== signature) return null;

  try {
    const payload = JSON.parse(b64Decode(payloadEncoded));
    if (!payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    phone: user.phone,
    role: user.role
  };
}

export function generateId(prefix) {
  return `${prefix}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
}
