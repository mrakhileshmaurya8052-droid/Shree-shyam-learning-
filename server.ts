import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  APK_UPLOADS_DIR,
  PRIVATE_UPLOADS_DIR,
  PUBLIC_UPLOADS_DIR,
  computeStats,
  ensureItemServers,
  generateId,
  getAdminSettings,
  getDb,
  getPublicSettings,
  getResolvedPowerControls,
  hashDeviceKey,
  hashSecret,
  isBlockedCommunityUrl,
  isValidCategory,
  isValidLinkType,
  isValidOpenMode,
  resolveConfinedFile,
  sanitizeRelativeOrHttpUrl,
  sanitizeServerList,
  sanitizeUrl,
  saveDataUrlUpload,
  saveDb,
  timingSafeStringMatch,
  toPublicItem,
  toPublicMember,
  verifyHashedSecret,
  type StoredMember,
} from './server/store.ts';
import {
  assertSafeExternalUrl,
  createProxySession,
  handleProxyRequest,
} from './server/proxy.ts';
import type { AdminStoreItem, MemberStatus } from './src/types/app.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Ephemeral in-memory signing secret unless provided via env (never hardcoded).
const SESSION_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');
app.use(express.json({ limit: '14mb' }));

// Baseline security headers (avoid X-Frame-Options so AI Studio preview iframe works seamlessly).
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

// ---------------------------------------------------------------------------
// Signed Bearer Token Helpers (HMAC-SHA256)
// ---------------------------------------------------------------------------

interface AdminTokenPayload {
  role: 'admin';
  iat: number;
  exp: number;
}

interface MemberTokenPayload {
  role: 'member';
  memberId: string;
  mobile: string;
  deviceHash: string;
  sv: number;
  iat: number;
  exp: number;
}

interface OtpVerifiedPayload {
  role: 'otp_verified';
  mobile: string;
  deviceHash: string;
  iat: number;
  exp: number;
}

function signToken(payload: object): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken<T extends { exp?: number }>(token: string): T | null {
  if (!token || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
    if (typeof parsed.exp === 'number' && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function readBearer(req: Request): string {
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) return '';
  return auth.slice(7).trim();
}

const MEMBER_COOKIE_NAME = 'ksl_member_session';

function readCookie(req: Request, name: string): string {
  const header = req.headers.cookie;
  if (!header) return '';
  const pairs = header.split(';');
  for (const part of pairs) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return '';
}

function isHttpsRequest(req: Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return req.secure || proto === 'https';
}

function setMemberSessionCookie(req: Request, res: Response, token: string): void {
  const secure = isHttpsRequest(req);
  res.cookie(MEMBER_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: secure ? 'none' : 'lax',
    secure,
    path: '/',
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
}

function clearMemberSessionCookie(req: Request, res: Response): void {
  const secure = isHttpsRequest(req);
  res.clearCookie(MEMBER_COOKIE_NAME, {
    httpOnly: true,
    sameSite: secure ? 'none' : 'lax',
    secure,
    path: '/',
  });
}

function signScreenshotToken(filename: string): string {
  return signToken({
    role: 'screenshot',
    filename,
    exp: Date.now() + 90 * 1000,
  });
}

// ---------------------------------------------------------------------------
// Rate Limiter (In-Memory Sliding Window)
// ---------------------------------------------------------------------------

const rateBuckets = new Map<string, number[]>();

function createRateLimit(maxRequests: number, windowMs: number, keyPrefix: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    const recent = (rateBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      res.status(429).json({ error: 'Too many attempts. Please wait a moment and try again.' });
      return;
    }
    recent.push(now);
    rateBuckets.set(key, recent);
    next();
  };
}

// ---------------------------------------------------------------------------
// Real-Time SSE Broadcast & Presence Tracking
// ---------------------------------------------------------------------------

interface SseClient {
  id: string;
  visitorKey: string;
  memberId?: string;
  res: Response;
}

const sseClients = new Map<string, SseClient>();

function getUniqueActiveCount(): number {
  const uniqueKeys = new Set<string>();
  for (const client of sseClients.values()) {
    uniqueKeys.add(client.memberId ? `m:${client.memberId}` : `v:${client.visitorKey}`);
  }
  return uniqueKeys.size;
}

function sendSseEvent(res: Response, eventName: string, data: unknown) {
  res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
}

function broadcastStats() {
  const stats = computeStats(getUniqueActiveCount());
  for (const client of sseClients.values()) {
    try {
      sendSseEvent(client.res, 'stats:update', stats);
    } catch {
      // Closed connection cleaned up on 'close'
    }
  }
}

function broadcastStoreUpdated() {
  for (const client of sseClients.values()) {
    try {
      sendSseEvent(client.res, 'store:updated', { at: new Date().toISOString() });
    } catch {
      // Ignore closed stream
    }
  }
}

function notifyMember(member: StoredMember) {
  const payload = toPublicMember(member);
  for (const client of sseClients.values()) {
    if (client.memberId === member.id) {
      try {
        sendSseEvent(client.res, 'member:updated', payload);
      } catch {
        // Ignore closed stream
      }
    }
  }
}

// ---------------------------------------------------------------------------
// OTP Store (In-Memory, Hashed, 5-min TTL)
// ---------------------------------------------------------------------------

interface OtpChallenge {
  mobile: string;
  deviceHash: string;
  codeHash: string;
  expiresAt: number;
  attempts: number;
}

const otpStore = new Map<string, OtpChallenge>();

function normalizeMobile(raw: unknown): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length >= 10 && digits.length <= 13) return digits.slice(-10);
  return '';
}

// ---------------------------------------------------------------------------
// Single-Use Hidden Link Launch Tokens (45s TTL)
// ---------------------------------------------------------------------------

interface LaunchTokenEntry {
  targetUrl: string;
  memberId: string;
  itemId: string;
  expiresAt: number;
}

const launchTokens = new Map<string, LaunchTokenEntry>();

function pruneExpiredTokens() {
  const now = Date.now();
  for (const [key, entry] of launchTokens.entries()) {
    if (now > entry.expiresAt) launchTokens.delete(key);
  }
  for (const [key, otp] of otpStore.entries()) {
    if (now > otp.expiresAt) otpStore.delete(key);
  }
}

// ---------------------------------------------------------------------------
// Auth Middlewares
// ---------------------------------------------------------------------------

function getEnvAdminCode(): string {
  return (process.env.ADMIN_ACCESS_CODE || '').trim();
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const token = readBearer(req);
  const payload = verifyToken<AdminTokenPayload>(token);
  if (!payload || payload.role !== 'admin') {
    res.status(401).json({ error: 'Admin authentication required.' });
    return;
  }
  next();
}

interface MemberRequest extends Request {
  member?: StoredMember;
}

function resolveMemberFromRequest(req: Request): {
  member: StoredMember | null;
  error: string | null;
  code?: string;
} {
  const token = readBearer(req);
  const payload = verifyToken<MemberTokenPayload>(token);
  if (!payload || payload.role !== 'member') {
    return { member: null, error: 'Please verify your mobile number to continue.', code: 'AUTH_REQUIRED' };
  }
  const db = getDb();
  const member = db.members.find((m) => m.id === payload.memberId);
  if (!member) {
    return { member: null, error: 'Account not found.', code: 'NOT_FOUND' };
  }
  if (member.status === 'blocked') {
    return { member: null, error: 'Your account has been blocked by the administrator.', code: 'BLOCKED' };
  }
  if (member.sessionVersion !== payload.sv) {
    return { member: null, error: 'Session expired. Please verify your mobile number again.', code: 'SESSION_RESET' };
  }
  const pc = getResolvedPowerControls(db.settings);
  if (pc.deviceLockEnabled) {
    const reqDeviceKey = String(req.headers['x-device-key'] || '').trim();
    const reqDeviceHash = reqDeviceKey ? hashDeviceKey(reqDeviceKey) : payload.deviceHash;
    if (!member.deviceHash) {
      return { member: null, error: 'Device reset detected. Please re-verify on this device.', code: 'DEVICE_UNBOUND' };
    }
    if (reqDeviceHash !== member.deviceHash || payload.deviceHash !== member.deviceHash) {
      return {
        member: null,
        error: 'This account is locked to another device. Contact admin for a device reset.',
        code: 'DEVICE_MISMATCH',
      };
    }
  }
  if (member.mobile !== payload.mobile) {
    return { member: null, error: 'Mobile number binding mismatch.', code: 'MOBILE_MISMATCH' };
  }
  return { member, error: null };
}

function requireMember(req: MemberRequest, res: Response, next: NextFunction) {
  const result = resolveMemberFromRequest(req);
  if (!result.member) {
    res.status(401).json({ error: result.error, code: result.code });
    return;
  }
  req.member = result.member;
  next();
}

function requireApprovedMember(req: MemberRequest, res: Response, next: NextFunction) {
  const result = resolveMemberFromRequest(req);
  if (!result.member) {
    res.status(401).json({ error: result.error, code: result.code });
    return;
  }
  if (result.member.status !== 'approved') {
    res.status(403).json({
      error: 'Your membership is waiting for admin approval.',
      code: 'NOT_APPROVED',
      status: result.member.status,
    });
    return;
  }
  req.member = result.member;
  next();
}

// ---------------------------------------------------------------------------
// SSE Real-Time Endpoint
// ---------------------------------------------------------------------------

app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const clientId = generateId('sse');
  const visitorKey = String(req.query.clientId || clientId).slice(0, 64);
  const memberId = typeof req.query.memberId === 'string' && req.query.memberId.trim()
    ? req.query.memberId.trim().slice(0, 64)
    : undefined;

  sseClients.set(clientId, { id: clientId, visitorKey, memberId, res });
  sendSseEvent(res, 'connected', { ok: true });
  broadcastStats();

  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(keepAlive);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    sseClients.delete(clientId);
    broadcastStats();
  });
});

// ---------------------------------------------------------------------------
// Public Config, Media & Hidden Donation/Telegram Redirects
// ---------------------------------------------------------------------------

app.get('/api/config/public', (_req, res) => {
  res.json(getPublicSettings(getUniqueActiveCount()));
});

app.get('/api/media/:filename', (req, res) => {
  const filePath = resolveConfinedFile(PUBLIC_UPLOADS_DIR, req.params.filename);
  if (!filePath) {
    res.status(404).end();
    return;
  }
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(filePath);
});

app.get('/api/apk/:filename', (req, res) => {
  const rawName = String(req.params.filename || '');
  if (!/^[a-zA-Z0-9._-]+\.apk$/i.test(rawName)) {
    res.status(404).end();
    return;
  }
  const filePath = resolveConfinedFile(APK_UPLOADS_DIR, rawName);
  if (!filePath) {
    res.status(404).end();
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  res.setHeader('Content-Disposition', `attachment; filename="${rawName.replace(/["\\\r\n]/g, '')}"`);
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.sendFile(filePath);
});

app.get('/api/donation/launch', (_req, res) => {
  const safeUrl = sanitizeUrl(getDb().settings.donationUrl);
  if (!safeUrl) {
    res.status(404).send('Donation link is not configured yet.');
    return;
  }
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  res.redirect(302, safeUrl);
});

app.get('/api/telegram/launch', (_req, res) => {
  const safeUrl = sanitizeUrl(getDb().settings.telegramUrl);
  if (!safeUrl) {
    res.status(404).send('Telegram link is not configured yet.');
    return;
  }
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  res.redirect(302, safeUrl);
});

// ---------------------------------------------------------------------------
// Access Code Verification
// ---------------------------------------------------------------------------

app.post('/api/access/verify', createRateLimit(30, 60_000, 'access'), (req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  if (!code) {
    res.status(400).json({ valid: false, error: 'Please enter an access code.' });
    return;
  }
  const db = getDb();
  const matched = db.accessCodes.find((c) => c.code.toUpperCase() === code);
  if (!matched) {
    res.status(404).json({ valid: false, error: 'Invalid access code. Please check and try again.' });
    return;
  }
  if (!matched.active) {
    res.status(403).json({ valid: false, error: 'This access code is currently disabled.' });
    return;
  }
  if (matched.maxUses > 0 && matched.usageCount >= matched.maxUses) {
    res.status(403).json({ valid: false, error: 'This access code has reached its usage limit.' });
    return;
  }
  res.json({
    valid: true,
    code: matched.code,
    label: matched.label,
    paymentQrUrl: db.settings.paymentQrUrl,
    paymentInstructions: db.settings.paymentInstructions,
    membershipFeeLabel: db.settings.membershipFeeLabel,
  });
});

// ---------------------------------------------------------------------------
// Mobile OTP Verification (Preview-Friendly Server-Side Flow)
// ---------------------------------------------------------------------------

app.post('/api/auth/otp/request', createRateLimit(12, 60_000, 'otp-req'), (req, res) => {
  pruneExpiredTokens();
  const mobile = normalizeMobile(req.body?.mobile);
  const deviceKey = String(req.body?.deviceKey || '').trim();
  if (!mobile || mobile.length !== 10) {
    res.status(400).json({ error: 'Enter a valid 10-digit mobile number.' });
    return;
  }
  if (deviceKey.length < 8) {
    res.status(400).json({ error: 'Device identifier is missing. Refresh the page and retry.' });
    return;
  }
  const code = String(crypto.randomInt(100000, 999999));
  const deviceHash = hashDeviceKey(deviceKey);
  otpStore.set(mobile, {
    mobile,
    deviceHash,
    codeHash: hashSecret(code),
    expiresAt: Date.now() + 5 * 60 * 1000,
    attempts: 0,
  });
  res.json({
    sent: true,
    mobile,
    expiresInSeconds: 300,
    // Preview OTP returned explicitly because no external SMS gateway is connected.
    previewCode: code,
    notice: 'SMS gateway is not configured in preview; use the verification code shown below.',
  });
});

app.post('/api/auth/otp/verify', createRateLimit(20, 60_000, 'otp-ver'), (req, res) => {
  pruneExpiredTokens();
  const mobile = normalizeMobile(req.body?.mobile);
  const deviceKey = String(req.body?.deviceKey || '').trim();
  const code = String(req.body?.code || '').trim();
  const challenge = otpStore.get(mobile);
  if (!challenge) {
    res.status(400).json({ error: 'OTP expired or not requested. Please request a new code.' });
    return;
  }
  if (Date.now() > challenge.expiresAt) {
    otpStore.delete(mobile);
    res.status(400).json({ error: 'OTP expired. Please request a new code.' });
    return;
  }
  const deviceHash = hashDeviceKey(deviceKey);
  if (challenge.deviceHash !== deviceHash) {
    res.status(403).json({ error: 'OTP must be verified on the same device that requested it.' });
    return;
  }
  challenge.attempts += 1;
  if (challenge.attempts > 5) {
    otpStore.delete(mobile);
    res.status(429).json({ error: 'Too many wrong OTP attempts. Request a new code.' });
    return;
  }
  if (!verifyHashedSecret(code, challenge.codeHash)) {
    res.status(400).json({ error: 'Incorrect OTP code. Please try again.' });
    return;
  }
  otpStore.delete(mobile);

  // Also check if an existing member matches this mobile number for status / login recovery.
  const db = getDb();
  const existing = db.members.find((m) => m.mobile === mobile);
  let memberToken: string | null = null;
  let existingMember = null;
  let deviceConflict = false;

  if (existing) {
    if (existing.status === 'blocked') {
      res.status(403).json({ error: 'This mobile number has been blocked by the administrator.' });
      return;
    }
    if (!existing.deviceHash) {
      // Admin reset the device: safely re-bind to this newly verified device!
      existing.deviceHash = deviceHash;
      existing.deviceLabel = String(req.body?.deviceLabel || 'Verified Device').slice(0, 80);
      existing.mobileVerified = true;
      existing.lastActiveAt = new Date().toISOString();
      saveDb(db);
    } else if (existing.deviceHash !== deviceHash) {
      deviceConflict = true;
    }

    if (!deviceConflict) {
      existing.lastActiveAt = new Date().toISOString();
      saveDb(db);
      memberToken = signToken({
        role: 'member',
        memberId: existing.id,
        mobile: existing.mobile,
        deviceHash: existing.deviceHash,
        sv: existing.sessionVersion,
        iat: Date.now(),
        exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
      });
      setMemberSessionCookie(req, res, memberToken);
      existingMember = toPublicMember(existing);
    }
  }

  const otpVerifiedToken = signToken({
    role: 'otp_verified',
    mobile,
    deviceHash,
    iat: Date.now(),
    exp: Date.now() + 15 * 60 * 1000,
  });

  res.json({
    verified: true,
    mobile,
    otpVerifiedToken,
    existingMember,
    memberToken,
    deviceConflict,
    error: deviceConflict
      ? 'This mobile number is already bound to another device. Ask admin to reset your device.'
      : undefined,
  });
});

// ---------------------------------------------------------------------------
// Payment Request Submission (Duplicate Prevention + Private Screenshot)
// ---------------------------------------------------------------------------

app.post('/api/payments/submit', createRateLimit(10, 60_000, 'pay-submit'), (req, res) => {
  const accessCode = String(req.body?.accessCode || '').trim().toUpperCase();
  const name = String(req.body?.name || '').trim().slice(0, 80);
  const mobile = normalizeMobile(req.body?.mobile);
  const deviceKey = String(req.body?.deviceKey || '').trim();
  const deviceLabel = String(req.body?.deviceLabel || 'Mobile Browser').trim().slice(0, 80);
  const screenshotDataUrl = String(req.body?.screenshotDataUrl || '');
  const otpVerifiedToken = String(req.body?.otpVerifiedToken || '');

  if (name.length < 2) {
    res.status(400).json({ error: 'Please enter your full name.' });
    return;
  }
  if (!mobile || mobile.length !== 10) {
    res.status(400).json({ error: 'Enter a valid 10-digit mobile number.' });
    return;
  }
  if (deviceKey.length < 8) {
    res.status(400).json({ error: 'Device registration failed. Please refresh and retry.' });
    return;
  }

  const otpPayload = verifyToken<OtpVerifiedPayload>(otpVerifiedToken);
  const deviceHash = hashDeviceKey(deviceKey);
  if (!otpPayload || otpPayload.role !== 'otp_verified' || otpPayload.mobile !== mobile || otpPayload.deviceHash !== deviceHash) {
    res.status(403).json({ error: 'Please complete mobile OTP verification before submitting payment.' });
    return;
  }

  const db = getDb();
  const matchedCode = db.accessCodes.find((c) => c.code.toUpperCase() === accessCode && c.active);
  if (!matchedCode) {
    res.status(400).json({ error: 'Access code is invalid or no longer active.' });
    return;
  }

  const duplicateByMobile = db.members.find((m) => m.mobile === mobile);
  if (duplicateByMobile) {
    if (duplicateByMobile.status === 'pending' || duplicateByMobile.status === 'approved') {
      res.status(409).json({
        error:
          duplicateByMobile.status === 'approved'
            ? 'This mobile number is already approved. Use Check My Status to enter the store.'
            : 'A payment request for this mobile number is already pending review.',
        status: duplicateByMobile.status,
      });
      return;
    }
    if (duplicateByMobile.status === 'blocked') {
      res.status(403).json({ error: 'This mobile number has been blocked by admin.' });
      return;
    }
  }

  const duplicateByDevice = db.members.find(
    (m) => m.deviceHash && m.deviceHash === deviceHash && (m.status === 'pending' || m.status === 'approved'),
  );
  if (duplicateByDevice && duplicateByDevice.mobile !== mobile) {
    res.status(409).json({
      error: 'This device already has an active or pending membership request.',
      status: duplicateByDevice.status,
    });
    return;
  }

  let screenshotFile = '';
  try {
    const saved = saveDataUrlUpload(screenshotDataUrl, PRIVATE_UPLOADS_DIR, 'pay', false);
    screenshotFile = saved.filename;
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Please upload a valid payment screenshot.',
    });
    return;
  }

  const now = new Date().toISOString();
  let member: StoredMember;

  if (duplicateByMobile && duplicateByMobile.status === 'rejected') {
    // Allow rejected student to resubmit a clean payment request without duplicating member count.
    duplicateByMobile.name = name;
    duplicateByMobile.status = 'pending';
    duplicateByMobile.accessCodeUsed = matchedCode.code;
    duplicateByMobile.deviceHash = deviceHash;
    duplicateByMobile.deviceLabel = deviceLabel;
    duplicateByMobile.deviceBound = true;
    duplicateByMobile.mobileVerified = true;
    duplicateByMobile.screenshotFile = screenshotFile;
    duplicateByMobile.rejectReason = '';
    duplicateByMobile.requestedAt = now;
    duplicateByMobile.lastActiveAt = now;
    member = duplicateByMobile;
  } else {
    member = {
      id: generateId('mem'),
      name,
      mobile,
      status: 'pending',
      accessCodeUsed: matchedCode.code,
      deviceLabel,
      deviceHash,
      deviceBound: true,
      mobileVerified: true,
      screenshotFile,
      rejectReason: '',
      requestedAt: now,
      approvedAt: null,
      lastActiveAt: now,
      sessionVersion: 1,
    };
    db.members.unshift(member);
    matchedCode.usageCount += 1;
  }

  saveDb(db);
  broadcastStats();

  const memberToken = signToken({
    role: 'member',
    memberId: member.id,
    mobile: member.mobile,
    deviceHash: member.deviceHash,
    sv: member.sessionVersion,
    iat: Date.now(),
    exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
  });
  setMemberSessionCookie(req, res, memberToken);

  res.status(201).json({
    member: toPublicMember(member),
    memberToken,
    stats: computeStats(getUniqueActiveCount()),
  });
});

// ---------------------------------------------------------------------------
// Member Status, Store & Hidden Server-Side Link Launch
// ---------------------------------------------------------------------------

// Securely resumes an approved or pending member session via HttpOnly signed cookie + device binding
app.get('/api/member/session', (req, res) => {
  const cookieToken = readCookie(req, MEMBER_COOKIE_NAME);
  if (!cookieToken) {
    res.json({ authenticated: false });
    return;
  }
  const payload = verifyToken<MemberTokenPayload>(cookieToken);
  if (!payload || payload.role !== 'member') {
    clearMemberSessionCookie(req, res);
    res.json({ authenticated: false });
    return;
  }
  const db = getDb();
  const member = db.members.find((m) => m.id === payload.memberId);
  if (
    !member ||
    member.status === 'blocked' ||
    member.sessionVersion !== payload.sv ||
    member.mobile !== payload.mobile
  ) {
    clearMemberSessionCookie(req, res);
    res.json({ authenticated: false });
    return;
  }
  const pc = getResolvedPowerControls(db.settings);
  if (pc.deviceLockEnabled) {
    const reqDeviceKey = String(req.headers['x-device-key'] || '').trim();
    if (!reqDeviceKey || !member.deviceHash) {
      res.json({ authenticated: false });
      return;
    }
    const reqDeviceHash = hashDeviceKey(reqDeviceKey);
    if (reqDeviceHash !== member.deviceHash || payload.deviceHash !== member.deviceHash) {
      clearMemberSessionCookie(req, res);
      res.json({ authenticated: false });
      return;
    }
  }
  member.lastActiveAt = new Date().toISOString();
  saveDb(db);
  const memberToken = signToken({
    role: 'member',
    memberId: member.id,
    mobile: member.mobile,
    deviceHash: member.deviceHash,
    sv: member.sessionVersion,
    iat: Date.now(),
    exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
  });
  setMemberSessionCookie(req, res, memberToken);
  res.json({
    authenticated: true,
    member: toPublicMember(member),
    memberToken,
  });
});

app.get('/api/member/me', requireMember, (req: MemberRequest, res) => {
  res.json({ member: toPublicMember(req.member!) });
});

app.get('/api/store/demo', (_req, res) => {
  const db = getDb();
  res.json({
    demo: true,
    items: db.items.map((item) => toPublicItem(item, true)),
    settings: getPublicSettings(getUniqueActiveCount()),
  });
});

app.get('/api/store/catalog', requireApprovedMember, (req: MemberRequest, res) => {
  const db = getDb();
  const pc = getResolvedPowerControls(db.settings);
  if (pc.maintenanceMode) {
    res.status(503).json({
      error: 'App is currently in maintenance mode. Please check back shortly.',
      code: 'MAINTENANCE',
    });
    return;
  }
  req.member!.lastActiveAt = new Date().toISOString();
  saveDb(db);
  res.json({
    demo: false,
    member: toPublicMember(req.member!),
    items: db.items.map((item) => toPublicItem(item, false)),
    settings: getPublicSettings(getUniqueActiveCount()),
  });
});

app.post('/api/open/:itemId', requireApprovedMember, async (req: MemberRequest, res) => {
  pruneExpiredTokens();
  const db = getDb();
  const pc = getResolvedPowerControls(db.settings);
  if (pc.maintenanceMode) {
    res.status(503).json({
      error: 'App is currently in maintenance mode. Please try again later.',
      code: 'MAINTENANCE',
    });
    return;
  }
  const rawItem = db.items.find((i) => i.id === req.params.itemId);
  if (!rawItem) {
    res.status(404).json({ error: 'Item not found.' });
    return;
  }
  const item = ensureItemServers(rawItem);
  const requestedServerId = String(req.body?.serverId || '').trim();
  const activeServers = (item.servers || []).filter((s) => s.active);
  const selectedServer = requestedServerId
    ? activeServers.find((s) => s.id === requestedServerId)
    : activeServers.find((s) => Boolean(s.targetUrl.trim())) || activeServers[0];

  const chosenUrl = selectedServer?.targetUrl || item.targetUrl || '';
  const safeTarget = sanitizeUrl(chosenUrl);
  if (!safeTarget) {
    res.status(404).json({ error: 'This server does not have a valid link configured yet.' });
    return;
  }

  // Enforce Admin "Block Telegram / WhatsApp" power control!
  const effectiveLinkType = selectedServer?.linkType || item.linkType;
  if (
    pc.blockExternalCommunities &&
    (effectiveLinkType === 'telegram' ||
      effectiveLinkType === 'whatsapp' ||
      isBlockedCommunityUrl(safeTarget))
  ) {
    res.status(403).json({
      error: 'Community links (Telegram / WhatsApp) are currently blocked by admin policy.',
      code: 'COMMUNITY_BLOCKED',
    });
    return;
  }

  const isDirectRequest = Boolean(req.body?.direct);
  const isHttpWeb = safeTarget.startsWith('http://') || safeTarget.startsWith('https://');
  const shouldUseProxy =
    isHttpWeb &&
    !isDirectRequest &&
    effectiveLinkType !== 'telegram' &&
    effectiveLinkType !== 'whatsapp' &&
    effectiveLinkType !== 'apk';

  if (shouldUseProxy) {
    try {
      await assertSafeExternalUrl(safeTarget);
    } catch (err) {
      res.status(403).json({
        error: err instanceof Error ? err.message : 'This link target is not allowed.',
      });
      return;
    }

    item.clickCount = (item.clickCount || 0) + 1;
    saveDb(db);

    const session = createProxySession({
      targetUrl: safeTarget,
      memberId: req.member!.id,
      itemId: item.id,
      blockCommunities: pc.blockExternalCommunities,
    });

    res.json({
      launchUrl: `/api/srv/${session.token}`,
      serverId: selectedServer?.id || `${item.id}_srv_1`,
      serverLabel: selectedServer?.label || 'Server',
      linkType: effectiveLinkType,
      openMode: 'protected_viewer',
      title: item.title,
      expiresInSeconds: 7200,
    });
    return;
  }

  item.clickCount = (item.clickCount || 0) + 1;
  saveDb(db);

  const token = crypto.randomBytes(24).toString('base64url');
  launchTokens.set(token, {
    targetUrl: safeTarget,
    memberId: req.member!.id,
    itemId: item.id,
    expiresAt: Date.now() + 45 * 1000,
  });

  res.json({
    launchUrl: `/api/launch/${token}`,
    serverId: selectedServer?.id || `${item.id}_srv_1`,
    serverLabel: selectedServer?.label || 'Server',
    linkType: effectiveLinkType,
    openMode: item.openMode,
    title: item.title,
    expiresInSeconds: 45,
  });
});

// Hidden SSRF-safe server-side web proxy (origin-pinned per admin-configured URL)
app.all('/api/srv/:token', (req, res) => {
  const token = req.params.token;
  const pc = getResolvedPowerControls(getDb().settings);
  const queryIndex = req.originalUrl.indexOf('?');
  const queryPart = queryIndex >= 0 ? req.originalUrl.slice(queryIndex) : '';
  void handleProxyRequest(req, res, token, queryPart ? `/${queryPart}` : '/', pc.blockExternalCommunities);
});

app.all('/api/srv/:token/*', (req, res) => {
  const token = req.params.token;
  const pc = getResolvedPowerControls(getDb().settings);
  const prefix = `/api/srv/${token}`;
  const rawRest = req.originalUrl.startsWith(prefix) ? req.originalUrl.slice(prefix.length) : '/';
  void handleProxyRequest(req, res, token, rawRest || '/', pc.blockExternalCommunities);
});

app.get('/api/launch/:token', (req, res) => {
  pruneExpiredTokens();
  const token = req.params.token;
  const entry = launchTokens.get(token);
  if (!entry) {
    res.status(410).send('This protected link has expired or was already used. Please open it again from the store.');
    return;
  }
  // Single-use token: delete immediately so it cannot be shared or replayed.
  launchTokens.delete(token);

  const safeTarget = sanitizeUrl(entry.targetUrl);
  if (!safeTarget) {
    res.status(400).send('Destination link is invalid.');
    return;
  }
  const pc = getResolvedPowerControls(getDb().settings);
  if (pc.blockExternalCommunities && isBlockedCommunityUrl(safeTarget)) {
    res.status(403).send('Blocked by admin policy: external Telegram, WhatsApp, or community link.');
    return;
  }
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store, private');
  res.redirect(302, safeTarget);
});

// ---------------------------------------------------------------------------
// Admin Authentication (First-Run Claim OR Env Passcode Override)
// ---------------------------------------------------------------------------

app.get('/api/admin/auth/status', (_req, res) => {
  const envCode = getEnvAdminCode();
  const db = getDb();
  if (envCode) {
    res.json({ configured: true, mode: 'env' });
    return;
  }
  if (db.adminCredentialHash) {
    res.json({ configured: true, mode: 'claimed' });
    return;
  }
  res.json({ configured: false, mode: 'unclaimed' });
});

app.post('/api/admin/auth/setup', createRateLimit(10, 60_000, 'admin-setup'), (req, res) => {
  const envCode = getEnvAdminCode();
  const db = getDb();
  if (envCode || db.adminCredentialHash) {
    res.status(409).json({ error: 'Admin passcode is already configured. Please sign in.' });
    return;
  }
  const passcode = String(req.body?.passcode || '').trim();
  if (passcode.length < 6) {
    res.status(400).json({ error: 'Choose an admin access code of at least 6 characters.' });
    return;
  }
  db.adminCredentialHash = hashSecret(passcode);
  saveDb(db);

  const token = signToken({
    role: 'admin',
    iat: Date.now(),
    exp: Date.now() + 8 * 60 * 60 * 1000,
  });
  res.status(201).json({ token, mode: 'claimed' });
});

app.post('/api/admin/auth/login', createRateLimit(12, 60_000, 'admin-login'), (req, res) => {
  const passcode = String(req.body?.passcode || '').trim();
  if (!passcode) {
    res.status(400).json({ error: 'Enter your admin access code.' });
    return;
  }
  const envCode = getEnvAdminCode();
  const db = getDb();

  let ok = false;
  if (envCode) {
    ok = timingSafeStringMatch(passcode, envCode);
  } else if (db.adminCredentialHash) {
    ok = verifyHashedSecret(passcode, db.adminCredentialHash);
  } else {
    res.status(409).json({ error: 'Admin passcode has not been set up yet.' });
    return;
  }

  if (!ok) {
    res.status(401).json({ error: 'Incorrect admin access code.' });
    return;
  }

  const token = signToken({
    role: 'admin',
    iat: Date.now(),
    exp: Date.now() + 8 * 60 * 60 * 1000,
  });
  res.json({ token });
});

// ---------------------------------------------------------------------------
// Protected Admin Screenshot Route (Signed Short-Lived Token for <img>)
// ---------------------------------------------------------------------------

app.get('/api/admin/screenshots/:filename', (req, res) => {
  const filename = req.params.filename;
  const queryToken = String(req.query.t || '');
  const bearer = readBearer(req);

  let authorized = false;
  if (bearer) {
    const adminPayload = verifyToken<AdminTokenPayload>(bearer);
    if (adminPayload?.role === 'admin') authorized = true;
  }
  if (!authorized && queryToken) {
    const shotPayload = verifyToken<{ role: string; filename: string; exp: number }>(queryToken);
    if (shotPayload?.role === 'screenshot' && shotPayload.filename === filename) {
      authorized = true;
    }
  }
  if (!authorized) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const filePath = resolveConfinedFile(PRIVATE_UPLOADS_DIR, filename);
  if (!filePath) {
    res.status(404).end();
    return;
  }
  res.setHeader('Cache-Control', 'no-store, private');
  res.sendFile(filePath);
});

// ---------------------------------------------------------------------------
// Protected Admin Dashboard Endpoints
// ---------------------------------------------------------------------------

app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  const db = getDb();
  const stats = computeStats(getUniqueActiveCount());
  const categoryCounts: Record<string, number> = {};
  let totalClicks = 0;
  for (const item of db.items) {
    categoryCounts[item.category] = (categoryCounts[item.category] || 0) + 1;
    totalClicks += item.clickCount || 0;
  }
  const recentMembers = db.members.slice(0, 6).map((m) => ({
    ...toPublicMember(m),
    screenshotUrl: m.screenshotFile
      ? `/api/admin/screenshots/${encodeURIComponent(m.screenshotFile)}?t=${encodeURIComponent(signScreenshotToken(m.screenshotFile))}`
      : '',
  }));
  res.json({
    stats,
    totalItems: db.items.length,
    totalClicks,
    totalAccessCodes: db.accessCodes.length,
    categoryCounts,
    recentMembers,
  });
});

app.get('/api/admin/requests', requireAdmin, (req, res) => {
  const db = getDb();
  const statusFilter = String(req.query.status || 'all');
  const q = String(req.query.q || '').trim().toLowerCase();

  let list = db.members;
  if (statusFilter !== 'all') {
    list = list.filter((m) => m.status === statusFilter);
  }
  if (q) {
    list = list.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.mobile.includes(q) ||
        m.accessCodeUsed.toLowerCase().includes(q) ||
        m.deviceLabel.toLowerCase().includes(q),
    );
  }

  const enriched = list.map((m) => ({
    ...toPublicMember(m),
    screenshotUrl: m.screenshotFile
      ? `/api/admin/screenshots/${encodeURIComponent(m.screenshotFile)}?t=${encodeURIComponent(signScreenshotToken(m.screenshotFile))}`
      : '',
  }));
  res.json({ members: enriched, stats: computeStats(getUniqueActiveCount()) });
});

app.post('/api/admin/requests/:id/approve', requireAdmin, (req, res) => {
  const db = getDb();
  const member = db.members.find((m) => m.id === req.params.id);
  if (!member) {
    res.status(404).json({ error: 'Member not found.' });
    return;
  }
  member.status = 'approved';
  member.rejectReason = '';
  member.approvedAt = new Date().toISOString();
  saveDb(db);
  broadcastStats();
  notifyMember(member);
  res.json({ member: toPublicMember(member), stats: computeStats(getUniqueActiveCount()) });
});

app.post('/api/admin/requests/:id/reject', requireAdmin, (req, res) => {
  const db = getDb();
  const member = db.members.find((m) => m.id === req.params.id);
  if (!member) {
    res.status(404).json({ error: 'Member not found.' });
    return;
  }
  member.status = 'rejected';
  member.rejectReason = String(req.body?.reason || 'Payment could not be verified.').slice(0, 200);
  saveDb(db);
  broadcastStats();
  notifyMember(member);
  res.json({ member: toPublicMember(member), stats: computeStats(getUniqueActiveCount()) });
});

app.post('/api/admin/members/:id/block', requireAdmin, (req, res) => {
  const db = getDb();
  const member = db.members.find((m) => m.id === req.params.id);
  if (!member) {
    res.status(404).json({ error: 'Member not found.' });
    return;
  }
  const nextBlocked = typeof req.body?.blocked === 'boolean' ? req.body.blocked : member.status !== 'blocked';
  const nextStatus: MemberStatus = nextBlocked ? 'blocked' : 'approved';
  member.status = nextStatus;
  if (nextBlocked) {
    member.sessionVersion += 1;
  }
  saveDb(db);
  broadcastStats();
  notifyMember(member);
  res.json({ member: toPublicMember(member), stats: computeStats(getUniqueActiveCount()) });
});

app.post('/api/admin/members/:id/reset-device', requireAdmin, (req, res) => {
  const db = getDb();
  const member = db.members.find((m) => m.id === req.params.id);
  if (!member) {
    res.status(404).json({ error: 'Member not found.' });
    return;
  }
  member.deviceHash = '';
  member.deviceBound = false;
  member.deviceLabel = 'Reset — awaiting new device';
  member.sessionVersion += 1;
  saveDb(db);
  notifyMember(member);
  res.json({ member: toPublicMember(member) });
});

// Access Codes CRUD
app.get('/api/admin/access-codes', requireAdmin, (_req, res) => {
  res.json({ codes: getDb().accessCodes });
});

app.post('/api/admin/access-codes', requireAdmin, (req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  const label = String(req.body?.label || 'VIP Code').trim().slice(0, 60);
  const maxUses = Math.max(0, Number(req.body?.maxUses ?? 1000) || 1000);
  const autoPrefill = Boolean(req.body?.autoPrefill);
  if (code.length < 4 || code.length > 32) {
    res.status(400).json({ error: 'Access code must be 4–32 characters.' });
    return;
  }
  const db = getDb();
  if (db.accessCodes.some((c) => c.code.toUpperCase() === code)) {
    res.status(409).json({ error: 'That access code already exists.' });
    return;
  }
  if (autoPrefill) {
    for (const c of db.accessCodes) c.autoPrefill = false;
  }
  const record = {
    id: generateId('code'),
    code,
    label,
    active: true,
    autoPrefill,
    usageCount: 0,
    maxUses,
    createdAt: new Date().toISOString(),
  };
  db.accessCodes.unshift(record);
  saveDb(db);
  res.status(201).json({ code: record });
});

app.patch('/api/admin/access-codes/:id', requireAdmin, (req, res) => {
  const db = getDb();
  const record = db.accessCodes.find((c) => c.id === req.params.id);
  if (!record) {
    res.status(404).json({ error: 'Access code not found.' });
    return;
  }
  if (typeof req.body?.code === 'string') {
    const nextCode = req.body.code.trim().toUpperCase();
    if (nextCode.length < 4) {
      res.status(400).json({ error: 'Code must be at least 4 characters.' });
      return;
    }
    if (db.accessCodes.some((c) => c.id !== record.id && c.code.toUpperCase() === nextCode)) {
      res.status(409).json({ error: 'Another entry already uses that code.' });
      return;
    }
    record.code = nextCode;
  }
  if (typeof req.body?.label === 'string') record.label = req.body.label.trim().slice(0, 60);
  if (typeof req.body?.active === 'boolean') record.active = req.body.active;
  if (typeof req.body?.maxUses === 'number' && Number.isFinite(req.body.maxUses)) {
    record.maxUses = Math.max(0, Math.floor(req.body.maxUses));
  }
  if (typeof req.body?.autoPrefill === 'boolean') {
    if (req.body.autoPrefill) {
      for (const c of db.accessCodes) c.autoPrefill = false;
    }
    record.autoPrefill = req.body.autoPrefill;
  }
  saveDb(db);
  res.json({ code: record });
});

app.delete('/api/admin/access-codes/:id', requireAdmin, (req, res) => {
  const db = getDb();
  db.accessCodes = db.accessCodes.filter((c) => c.id !== req.params.id);
  saveDb(db);
  res.json({ ok: true });
});

// Store Items CRUD (All 12 Categories)
app.get('/api/admin/items', requireAdmin, (req, res) => {
  const db = getDb();
  const cat = String(req.query.category || 'all');
  const items = cat === 'all' ? db.items : db.items.filter((i) => i.category === cat);
  res.json({ items });
});

app.post('/api/admin/items', requireAdmin, (req, res) => {
  const body = req.body || {};
  if (!isValidCategory(body.category)) {
    res.status(400).json({ error: 'Invalid store category.' });
    return;
  }
  const title = String(body.title || '').trim().slice(0, 100);
  if (!title) {
    res.status(400).json({ error: 'Title is required.' });
    return;
  }
  const safeTarget = sanitizeUrl(String(body.targetUrl || ''));
  if (body.targetUrl && !safeTarget) {
    res.status(400).json({ error: 'Destination link must start with https://, http://, tg://, or whatsapp://.' });
    return;
  }
  const linkType = isValidLinkType(body.linkType) ? body.linkType : 'website';
  let servers;
  try {
    servers = sanitizeServerList(body.servers, linkType);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid server list.' });
    return;
  }
  if (servers.length === 0) {
    servers = [
      {
        id: generateId('srv'),
        label: 'Server',
        subtitle: 'Ready · secure in-app player',
        linkType,
        active: true,
        targetUrl: safeTarget,
      },
    ];
  }
  const primaryUrl = servers.find((s) => s.active && s.targetUrl)?.targetUrl || safeTarget;

  const item: AdminStoreItem = {
    id: generateId('item'),
    category: body.category,
    title,
    subtitle: String(body.subtitle || '').trim().slice(0, 80),
    description: String(body.description || '').trim().slice(0, 500),
    priceLabel: String(body.priceLabel || 'VIP Included').trim().slice(0, 40),
    isVip: Boolean(body.isVip),
    verifiedColor:
      typeof body.verifiedColor === 'string'
        ? body.verifiedColor.replace(/[^a-z0-9_]/gi, '').slice(0, 32)
        : '',
    featured: Boolean(body.featured),
    logoUrl: sanitizeRelativeOrHttpUrl(String(body.logoUrl || '')),
    thumbnailUrl: sanitizeRelativeOrHttpUrl(String(body.thumbnailUrl || '')),
    mediaType: body.mediaType === 'video' ? 'video' : 'image',
    linkType,
    openMode: isValidOpenMode(body.openMode) ? body.openMode : 'protected_viewer',
    hasLink: servers.some((s) => s.active && Boolean(s.targetUrl)),
    targetUrl: primaryUrl,
    servers,
    clickCount: 0,
    createdAt: new Date().toISOString(),
  };

  const db = getDb();
  db.items.unshift(item);
  saveDb(db);
  broadcastStoreUpdated();
  res.status(201).json({ item });
});

app.patch('/api/admin/items/:id', requireAdmin, (req, res) => {
  const db = getDb();
  const item = db.items.find((i) => i.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Item not found.' });
    return;
  }
  const body = req.body || {};
  if (body.category !== undefined && isValidCategory(body.category)) item.category = body.category;
  if (typeof body.title === 'string' && body.title.trim()) item.title = body.title.trim().slice(0, 100);
  if (typeof body.subtitle === 'string') item.subtitle = body.subtitle.trim().slice(0, 80);
  if (typeof body.description === 'string') item.description = body.description.trim().slice(0, 500);
  if (typeof body.priceLabel === 'string') item.priceLabel = body.priceLabel.trim().slice(0, 40);
  if (typeof body.isVip === 'boolean') item.isVip = body.isVip;
  if (typeof body.verifiedColor === 'string') {
    item.verifiedColor = body.verifiedColor.replace(/[^a-z0-9_]/gi, '').slice(0, 32);
  }
  if (typeof body.featured === 'boolean') item.featured = body.featured;
  if (typeof body.logoUrl === 'string') item.logoUrl = sanitizeRelativeOrHttpUrl(body.logoUrl);
  if (typeof body.thumbnailUrl === 'string') item.thumbnailUrl = sanitizeRelativeOrHttpUrl(body.thumbnailUrl);
  if (body.mediaType === 'video' || body.mediaType === 'image') item.mediaType = body.mediaType;
  if (isValidLinkType(body.linkType)) item.linkType = body.linkType;
  if (isValidOpenMode(body.openMode)) item.openMode = body.openMode;
  if (Array.isArray(body.servers)) {
    try {
      const cleaned = sanitizeServerList(body.servers, item.linkType);
      item.servers = cleaned;
      const primary = cleaned.find((s) => s.active && s.targetUrl);
      item.targetUrl = primary?.targetUrl || '';
      item.hasLink = cleaned.some((s) => s.active && Boolean(s.targetUrl));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid server list.' });
      return;
    }
  } else if (typeof body.targetUrl === 'string') {
    const trimmed = body.targetUrl.trim();
    if (!trimmed) {
      item.targetUrl = '';
      item.hasLink = false;
    } else {
      const safe = sanitizeUrl(trimmed);
      if (!safe) {
        res.status(400).json({ error: 'Invalid destination link URL scheme.' });
        return;
      }
      item.targetUrl = safe;
      item.hasLink = true;
      if (item.servers && item.servers[0]) {
        item.servers[0].targetUrl = safe;
      }
    }
  }
  ensureItemServers(item);
  saveDb(db);
  broadcastStoreUpdated();
  res.json({ item });
});

app.delete('/api/admin/items/:id', requireAdmin, (req, res) => {
  const db = getDb();
  const before = db.items.length;
  db.items = db.items.filter((i) => i.id !== req.params.id);
  if (db.items.length === before) {
    res.status(404).json({ error: 'Item not found.' });
    return;
  }
  saveDb(db);
  broadcastStoreUpdated();
  res.json({ ok: true });
});

// Admin Settings & Media Upload
app.get('/api/admin/settings', requireAdmin, (_req, res) => {
  res.json(getAdminSettings(getUniqueActiveCount()));
});

app.patch('/api/admin/power-controls', requireAdmin, (req, res) => {
  const db = getDb();
  const current = getResolvedPowerControls(db.settings);
  const b = req.body || {};
  const next = {
    entryGateEnabled: typeof b.entryGateEnabled === 'boolean' ? b.entryGateEnabled : current.entryGateEnabled,
    deviceLockEnabled: typeof b.deviceLockEnabled === 'boolean' ? b.deviceLockEnabled : current.deviceLockEnabled,
    blockExternalCommunities:
      typeof b.blockExternalCommunities === 'boolean'
        ? b.blockExternalCommunities
        : current.blockExternalCommunities,
    maintenanceMode: typeof b.maintenanceMode === 'boolean' ? b.maintenanceMode : current.maintenanceMode,
    telegramStripEnabled:
      typeof b.telegramStripEnabled === 'boolean'
        ? b.telegramStripEnabled
        : current.telegramStripEnabled,
    antiCopyEnabled: typeof b.antiCopyEnabled === 'boolean' ? b.antiCopyEnabled : current.antiCopyEnabled,
    smoothZeroOverlay:
      typeof b.smoothZeroOverlay === 'boolean' ? b.smoothZeroOverlay : current.smoothZeroOverlay,
  };
  db.settings.powerControls = next;
  saveDb(db);
  broadcastStoreUpdated();
  res.json({ powerControls: next });
});

app.patch('/api/admin/settings', requireAdmin, (req, res) => {
  const db = getDb();
  const b = req.body || {};
  const s = db.settings;

  if (typeof b.appName === 'string' && b.appName.trim()) s.appName = b.appName.trim().slice(0, 60);
  if (typeof b.heroImageUrl === 'string') s.heroImageUrl = sanitizeRelativeOrHttpUrl(b.heroImageUrl);
  if (typeof b.paymentQrUrl === 'string') s.paymentQrUrl = sanitizeRelativeOrHttpUrl(b.paymentQrUrl);
  if (typeof b.paymentInstructions === 'string') s.paymentInstructions = b.paymentInstructions.trim().slice(0, 600);
  if (typeof b.membershipFeeLabel === 'string') s.membershipFeeLabel = b.membershipFeeLabel.trim().slice(0, 60);
  if (typeof b.autoPrefillEnabled === 'boolean') s.autoPrefillEnabled = b.autoPrefillEnabled;

  if (typeof b.donationTitle === 'string') s.donationTitle = b.donationTitle.trim().slice(0, 80);
  if (typeof b.donationSubtitle === 'string') s.donationSubtitle = b.donationSubtitle.trim().slice(0, 200);
  if (typeof b.donationImageUrl === 'string') s.donationImageUrl = sanitizeRelativeOrHttpUrl(b.donationImageUrl);
  if (typeof b.donationQrUrl === 'string') s.donationQrUrl = sanitizeRelativeOrHttpUrl(b.donationQrUrl);
  if (typeof b.donationButtonLabel === 'string') s.donationButtonLabel = b.donationButtonLabel.trim().slice(0, 40);
  if (typeof b.donationUrl === 'string') s.donationUrl = b.donationUrl.trim() ? sanitizeUrl(b.donationUrl) : '';

  if (typeof b.telegramTitle === 'string') s.telegramTitle = b.telegramTitle.trim().slice(0, 80);
  if (typeof b.telegramMessage === 'string') s.telegramMessage = b.telegramMessage.trim().slice(0, 320);
  if (typeof b.telegramButtonLabel === 'string') s.telegramButtonLabel = b.telegramButtonLabel.trim().slice(0, 40);
  if (typeof b.telegramUrl === 'string') s.telegramUrl = b.telegramUrl.trim() ? sanitizeUrl(b.telegramUrl) : '';
  if (typeof b.telegramEnabled === 'boolean') s.telegramEnabled = b.telegramEnabled;
  if (b.powerControls && typeof b.powerControls === 'object') {
    const current = getResolvedPowerControls(s);
    s.powerControls = {
      entryGateEnabled:
        typeof b.powerControls.entryGateEnabled === 'boolean'
          ? b.powerControls.entryGateEnabled
          : current.entryGateEnabled,
      deviceLockEnabled:
        typeof b.powerControls.deviceLockEnabled === 'boolean'
          ? b.powerControls.deviceLockEnabled
          : current.deviceLockEnabled,
      blockExternalCommunities:
        typeof b.powerControls.blockExternalCommunities === 'boolean'
          ? b.powerControls.blockExternalCommunities
          : current.blockExternalCommunities,
      maintenanceMode:
        typeof b.powerControls.maintenanceMode === 'boolean'
          ? b.powerControls.maintenanceMode
          : current.maintenanceMode,
      telegramStripEnabled:
        typeof b.powerControls.telegramStripEnabled === 'boolean'
          ? b.powerControls.telegramStripEnabled
          : current.telegramStripEnabled,
      antiCopyEnabled:
        typeof b.powerControls.antiCopyEnabled === 'boolean'
          ? b.powerControls.antiCopyEnabled
          : current.antiCopyEnabled,
      smoothZeroOverlay:
        typeof b.powerControls.smoothZeroOverlay === 'boolean'
          ? b.powerControls.smoothZeroOverlay
          : current.smoothZeroOverlay,
    };
  }

  if (typeof b.newAdminPasscode === 'string' && b.newAdminPasscode.trim()) {
    if (getEnvAdminCode()) {
      res.status(409).json({
        error: 'ADMIN_ACCESS_CODE environment secret is active and overrides dashboard passcodes.',
      });
      return;
    }
    if (b.newAdminPasscode.trim().length < 6) {
      res.status(400).json({ error: 'New admin passcode must be at least 6 characters.' });
      return;
    }
    db.adminCredentialHash = hashSecret(b.newAdminPasscode.trim());
  }

  saveDb(db);
  broadcastStoreUpdated();
  res.json(getAdminSettings(getUniqueActiveCount()));
});

app.post('/api/admin/upload', requireAdmin, (req, res) => {
  try {
    const dataUrl = String(req.body?.dataUrl || '');
    const kind = String(req.body?.kind || 'media').replace(/[^a-z0-9_-]/gi, '').slice(0, 16) || 'media';
    const saved = saveDataUrlUpload(dataUrl, PUBLIC_UPLOADS_DIR, kind, true);
    res.status(201).json({
      url: `/api/media/${saved.filename}`,
      filename: saved.filename,
      mediaType: saved.mime.startsWith('video/') ? 'video' : 'image',
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Upload failed.' });
  }
});

app.post(
  '/api/admin/upload-apk',
  requireAdmin,
  express.raw({
    type: ['application/vnd.android.package-archive', 'application/octet-stream'],
    limit: '150mb',
  }),
  (req, res) => {
    try {
      const buf = req.body;
      if (!Buffer.isBuffer(buf) || buf.length < 4) {
        res.status(400).json({ error: 'No APK binary received. Please select a valid .apk file.' });
        return;
      }
      // Verify ZIP/APK signature (PK\x03\x04)
      if (buf[0] !== 0x50 || buf[1] !== 0x4b || buf[2] !== 0x03 || buf[3] !== 0x04) {
        res.status(400).json({ error: 'Invalid file format. Only genuine Android .apk files are allowed.' });
        return;
      }
      const headerName = String(req.headers['x-apk-filename'] || req.query.filename || 'app.apk');
      let decodedName = headerName;
      try {
        decodedName = decodeURIComponent(headerName);
      } catch {
        // Keep raw header if malformed percent encoding
      }
      const baseOnly = path.basename(decodedName);
      if (!/\.apk$/i.test(baseOnly)) {
        res.status(400).json({ error: 'File name must end with .apk' });
        return;
      }
      const stem = baseOnly
        .replace(/\.apk$/i, '')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 42) || 'app';
      const uniqueName = `${stem}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.apk`;
      const dest = path.resolve(APK_UPLOADS_DIR, uniqueName);
      const root = path.resolve(APK_UPLOADS_DIR);
      if (!dest.startsWith(root + path.sep)) {
        res.status(400).json({ error: 'Invalid destination path.' });
        return;
      }
      if (!fs.existsSync(APK_UPLOADS_DIR)) {
        fs.mkdirSync(APK_UPLOADS_DIR, { recursive: true });
      }
      fs.writeFileSync(dest, buf);
      res.status(201).json({
        url: `/api/apk/${uniqueName}`,
        filename: uniqueName,
        originalName: baseOnly.slice(0, 80),
        sizeBytes: buf.length,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'APK upload failed.' });
    }
  },
);

// ---------------------------------------------------------------------------
// Vite Dev Middleware / Production Static Assets
// ---------------------------------------------------------------------------

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Endpoint not found.' });
        return;
      }
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(503).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KHATU SHYAM LEARNING server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
