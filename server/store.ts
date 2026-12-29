import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AccessCodeRecord,
  AdminServerEntry,
  AdminSettings,
  AdminStoreItem,
  LinkType,
  LiveStats,
  MemberRecord,
  MemberStatus,
  OpenMode,
  PowerControls,
  PublicServerEntry,
  PublicSettings,
  PublicStoreItem,
  StoreCategoryId,
} from '../src/types/app.ts';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const PRIVATE_UPLOADS_DIR = path.join(DATA_DIR, 'private_uploads');
export const PUBLIC_UPLOADS_DIR = path.join(DATA_DIR, 'public_uploads');
export const APK_UPLOADS_DIR = path.join(DATA_DIR, 'apk_uploads');
const STORE_FILE = path.join(DATA_DIR, 'store.json');

const HERO_IMAGE = '/src/assets/images/khatu_shyam_hero_1798568970427.jpg';
const DONATION_IMAGE = '/src/assets/images/shyam_donation_emblem_1798568969720.jpg';
const BATCH_THUMB = '/src/assets/images/store_batch_thumb_1798568969954.jpg';
const BOOKS_THUMB = '/src/assets/images/store_books_thumb_1798568968795.jpg';
const CRICKET_THUMB = '/src/assets/images/store_cricket_thumb_1798568970512.jpg';
const MOVIE_THUMB = '/src/assets/images/store_movie_thumb_1798568969660.jpg';

export interface StoredMember extends MemberRecord {
  deviceHash: string;
  sessionVersion: number;
}

export interface StoredSettings {
  appName: string;
  heroImageUrl: string;
  paymentQrUrl: string;
  paymentInstructions: string;
  membershipFeeLabel: string;
  autoPrefillEnabled: boolean;
  donationTitle: string;
  donationSubtitle: string;
  donationImageUrl: string;
  donationQrUrl: string;
  donationButtonLabel: string;
  donationUrl: string;
  telegramTitle: string;
  telegramMessage: string;
  telegramButtonLabel: string;
  telegramUrl: string;
  telegramEnabled: boolean;
  powerControls?: Partial<PowerControls>;
}

export const DEFAULT_POWER_CONTROLS: PowerControls = {
  entryGateEnabled: true,
  deviceLockEnabled: true,
  blockExternalCommunities: true,
  maintenanceMode: false,
  telegramStripEnabled: true,
  antiCopyEnabled: true,
  smoothZeroOverlay: true,
};

export function getResolvedPowerControls(settings: StoredSettings): PowerControls {
  return {
    entryGateEnabled: settings.powerControls?.entryGateEnabled ?? DEFAULT_POWER_CONTROLS.entryGateEnabled,
    deviceLockEnabled: settings.powerControls?.deviceLockEnabled ?? DEFAULT_POWER_CONTROLS.deviceLockEnabled,
    blockExternalCommunities:
      settings.powerControls?.blockExternalCommunities ?? DEFAULT_POWER_CONTROLS.blockExternalCommunities,
    maintenanceMode: settings.powerControls?.maintenanceMode ?? DEFAULT_POWER_CONTROLS.maintenanceMode,
    telegramStripEnabled:
      settings.powerControls?.telegramStripEnabled ?? DEFAULT_POWER_CONTROLS.telegramStripEnabled,
    antiCopyEnabled: settings.powerControls?.antiCopyEnabled ?? DEFAULT_POWER_CONTROLS.antiCopyEnabled,
    smoothZeroOverlay:
      settings.powerControls?.smoothZeroOverlay ?? DEFAULT_POWER_CONTROLS.smoothZeroOverlay,
  };
}

const BLOCKED_COMMUNITY_PROTOCOLS = new Set(['tg:', 'whatsapp:']);
const BLOCKED_COMMUNITY_HOSTS = [
  't.me',
  'telegram.me',
  'telegram.org',
  'web.telegram.org',
  'wa.me',
  'whatsapp.com',
  'chat.whatsapp.com',
  'api.whatsapp.com',
  'discord.gg',
  'discord.com',
];

export function isBlockedCommunityUrl(raw: string): boolean {
  const trimmed = (raw || '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (BLOCKED_COMMUNITY_PROTOCOLS.has(parsed.protocol.toLowerCase())) {
      return true;
    }
    const host = parsed.hostname.toLowerCase();
    for (const blocked of BLOCKED_COMMUNITY_HOSTS) {
      if (host === blocked || host.endsWith(`.${blocked}`)) {
        return true;
      }
    }
    // Block Facebook/Instagram group invites if present
    if (host.endsWith('instagram.com') && parsed.pathname.toLowerCase().includes('/channel/')) {
      return true;
    }
    if (host.endsWith('facebook.com') && parsed.pathname.toLowerCase().includes('/groups/')) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export interface StoredDatabase {
  adminCredentialHash: string; // scrypt "salt:hash" — empty until claimed or overridden by process.env.ADMIN_ACCESS_CODE
  settings: StoredSettings;
  accessCodes: AccessCodeRecord[];
  members: StoredMember[];
  items: AdminStoreItem[];
}

export function ensureDirectories() {
  for (const dir of [DATA_DIR, PRIVATE_UPLOADS_DIR, PUBLIC_UPLOADS_DIR, APK_UPLOADS_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

export function hashSecret(value: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(value, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyHashedSecret(value: string, stored: string): boolean {
  if (!stored || !stored.includes(':')) return false;
  const [salt, keyHex] = stored.split(':');
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(value, salt, keyBuf.length);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

export function timingSafeStringMatch(input: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

export function hashDeviceKey(deviceKey: string): string {
  return crypto.createHash('sha256').update(deviceKey.trim()).digest('hex');
}

export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function seedInitialDatabase(): StoredDatabase {
  const now = new Date().toISOString();
  return {
    adminCredentialHash: '',
    settings: {
      appName: 'KHATU SHYAM LEARNING',
      heroImageUrl: HERO_IMAGE,
      paymentQrUrl: '',
      paymentInstructions:
        'Scan the official QR code with any UPI app (PhonePe, GPay, Paytm), complete your VIP membership payment, upload a clear payment screenshot below, and verify your mobile number.',
      membershipFeeLabel: '₹199 One-Time VIP Pass',
      autoPrefillEnabled: true,
      donationTitle: 'Shree Shyam Sewa Donation',
      donationSubtitle: 'Optional devotional contribution to support free study PDFs & server upkeep.',
      donationImageUrl: DONATION_IMAGE,
      donationQrUrl: '',
      donationButtonLabel: 'Offer Sewa',
      donationUrl: 'https://www.shrishyamdarshan.in/',
      telegramTitle: 'Join Our Official Telegram',
      telegramMessage:
        'Get instant VIP batch updates, daily current affairs PDFs, test schedules, and direct approval alerts right on Telegram.',
      telegramButtonLabel: 'Join Telegram Channel',
      telegramUrl: 'https://t.me/telegram',
      telegramEnabled: true,
    },
    accessCodes: [
      {
        id: 'code_pooja8528',
        code: 'POOJA8528',
        label: 'Default VIP Entry Code',
        active: true,
        autoPrefill: true,
        usageCount: 0,
        maxUses: 10000,
        createdAt: now,
      },
    ],
    members: [],
    items: [
      // APP (6 items — displayed in special 2-column recessed/khacha slots)
      {
        id: 'item_app_1',
        category: 'app',
        title: 'Shyam Study Pro',
        subtitle: 'VIP Learning App',
        description: 'HD video classes, offline PDF reader, and live doubt solver for competitive exams.',
        priceLabel: 'VIP Included',
        isVip: true,
        featured: true,
        logoUrl: '',
        thumbnailUrl: '',
        mediaType: 'image',
        linkType: 'apk',
        openMode: 'redirect',
        hasLink: true,
        targetUrl: 'https://example.org/shyam-study-pro',
        clickCount: 0,
        createdAt: now,
      },
      {
        id: 'item_app_2',
        category: 'app',
        title: 'Khatu Live Classes',
        subtitle: 'Interactive Player',
        description: 'Smooth low-data streaming client with chapter timestamps and night mode.',
        priceLabel: 'VIP Included',
        isVip: true,
        featured: true,
        logoUrl: '',
        thumbnailUrl: '',
        mediaType: 'image',
        linkType: 'website',
        openMode: 'redirect',
        hasLink: true,
        targetUrl: 'https://example.org/khatu-live',
        clickCount: 0,
        createdAt: now,
      },
      {
        id: 'item_app_3',
        category: 'app',
        title: 'Smart Notes Vault',
        subtitle: 'PDF Reader',
        description: 'Instant access to annotated handwritten notes, bookmarks, and quick revision sheets.',
        priceLabel: 'VIP Included',
        isVip: true,
        featured: false,
        logoUrl: '',
        thumbnailUrl: '',
        mediaType: 'image',
        linkType: 'pdf',
        openMode: 'redirect',
        hasLink: true,
        targetUrl: 'https://example.org/notes-vault',
        clickCount: 0,
        createdAt: now,
      },
      {
        id: 'item_app_4',
        category: 'app',
        title: 'Exam Timer Hub',
        subtitle: 'Speed Trainer',
        description: 'OMR simulator, sectional timers, and accuracy tracker for SSC & Railway.',
        priceLabel: 'VIP Included',
        isVip: false,
        featured: false,
        logoUrl: '',
        thumbnailUrl: '',
        mediaType: 'image',
        linkType: 'website',
        openMode: 'redirect',
        hasLink: true,
        targetUrl: 'https://example.org/exam-timer',
        clickCount: 0,
        createdAt: now,
      },
      {
        id: 'item_app_5',
        category: 'app',
        title: 'Telegram VIP Bot',
        subtitle: 'Official Channel',
        description: 'Connect with our official community channel for daily alerts and fast updates.',
        priceLabel: 'VIP Included',
        isVip: true,
        featured: false,
        logoUrl: '',
        thumbnailUrl: '',
        mediaType: 'image',
        linkType: 'telegram',
        openMode: 'redirect',
        hasLink: true,
        targetUrl: 'https://t.me/telegram',
        clickCount: 0,
        createdAt: now,
      },
      {
        id: 'item_app_6',
        category: 'app',
        title: 'WhatsApp Desk',
        subtitle: 'Member Support',
        description: 'Reach official community announcements and support directly in WhatsApp.',
        priceLabel: 'VIP Included',
        isVip: false,
        featured: false,
        logoUrl: '',
        thumbnailUrl: '',
        mediaType: 'image',
        linkType: 'whatsapp',
        openMode: 'redirect',
        hasLink: true,
        targetUrl: 'https://whatsapp.com/channel/0029Va0000000000000000',
        clickCount: 0,
        createdAt: now,
      },
      // BATCH
      {
        id: 'item_batch_1',
        category: 'batch',
        title: 'Sankalp SSC CGL 2027 Batch',
        subtitle: 'Full Foundation + Tier II',
        description: 'Structured daily live classes covering Quant, Reasoning, English, and General Studies with DPPs.',
        priceLabel: 'Included in VIP',
        isVip: true,
        featured: true,
        logoUrl: '',
        thumbnailUrl: BATCH_THUMB,
        mediaType: 'image',
        linkType: 'website',
        openMode: 'redirect',
        hasLink: true,
        targetUrl: 'https://example.org/sankalp-batch',
        clickCount: 0,
        createdAt: now,
      },
      {
        id: 'item_batch_2',
        category: 'batch',
        title: 'Railway NTPC Target Batch',
        subtitle: 'Bilingual Recorded + Live',
        description: 'Fast-track CBT 1 & CBT 2 preparation with previous year marathon sessions.',
        priceLabel: 'Included in VIP',
        isVip: true,
        featured: false,
        logoUrl: '',
        thumbnailUrl: BATCH_THUMB,
        mediaType: 'image',
        linkType: 'video',
        openMode: 'redirect',
        hasLink: true,
        targetUrl: 'https://example.org/ntpc-batch',
        clickCount: 0,
        createdAt: now,
      },
      // BOOK
      {
        id: 'item_book_1',
        category: 'book',
        title: 'Golden Static GK Compendium',
        subtitle: '640 Pages · Illustrated PDF',
        description: 'High-retention revision volume with memory maps, tables, and exam-tested facts.',
        priceLabel: 'VIP Library',
        isVip: true,
        featured: true,
        logoUrl: '',
        thumbnailUrl: BOOKS_THUMB,
        mediaType: 'image',
        linkType: 'pdf',
        openMode: 'redirect',
        hasLink: true,
        targetUrl: 'https://example.org/gk-compendium',
        clickCount: 0,
        createdAt: now,
      },
      {
        id: 'item_book_2',
        category: 'book',
        title: 'Quant Formula Blackbook',
        subtitle: 'Arithmetic & Advance Maths',
        description: 'Clean shortcut derivations, topic-wise PYQ sets, and speed calculation drills.',
        priceLabel: 'VIP Library',
        isVip: false,
        featured: false,
        logoUrl: '',
        thumbnailUrl: BOOKS_THUMB,
        mediaType: 'image',
        linkType: 'pdf',
        openMode: 'redirect',
        hasLink: true,
        targetUrl: 'https://example.org/quant-blackbook',
        clickCount: 0,
        createdAt: now,
      },
      // TEST
      {
        id: 'item_test_1',
        category: 'test',
        title: 'All-India Mega Mock Series',
        subtitle: '50 Full Tests · Solutions',
        description: 'Real exam-pattern mock papers with detailed step-by-step explanations and percentile guide.',
        priceLabel: 'VIP Access',
        isVip: true,
        featured: true,
        logoUrl: '',
        thumbnailUrl: '',
        mediaType: 'image',
        linkType: 'website',
        openMode: 'redirect',
        hasLink: true,
        targetUrl: 'https://example.org/mega-mock',
        clickCount: 0,
        createdAt: now,
      },
      // QUIZ
      {
        id: 'item_quiz_1',
        category: 'quiz',
        title: 'Daily Rapid-Fire GK Quiz',
        subtitle: '25 Questions · Updated Daily',
        description: 'Quick 10-minute streak builder focused on polity, geography, and static trivia.',
        priceLabel: 'Open for VIP',
        isVip: false,
        featured: false,
        logoUrl: '',
        thumbnailUrl: '',
        mediaType: 'image',
        linkType: 'telegram',
        openMode: 'redirect',
        hasLink: true,
        targetUrl: 'https://t.me/telegram',
        clickCount: 0,
        createdAt: now,
      },
      // NEWSPAPER
      {
        id: 'item_news_1',
        category: 'newspaper',
        title: 'Morning National & Editorial Pack',
        subtitle: '6:00 AM Daily Digest',
        description: 'Curated bilingual newspaper PDFs and editorial vocabulary highlights every morning.',
        priceLabel: 'Daily VIP',
        isVip: true,
        featured: false,
        logoUrl: '',
        thumbnailUrl: '',
        mediaType: 'image',
        linkType: 'pdf',
        openMode: 'redirect',
        hasLink: true,
        targetUrl: 'https://example.org/newspaper-pack',
        clickCount: 0,
        createdAt: now,
      },
      // CURRENT AFFAIRS
      {
        id: 'item_ca_1',
        category: 'current_affairs',
        title: 'Monthly One-Liner Magazine',
        subtitle: 'Bilingual · Exam Capsule',
        description: 'Concise coverage of national schemes, appointments, awards, science, and summits.',
        priceLabel: 'VIP Edition',
        isVip: true,
        featured: false,
        logoUrl: '',
        thumbnailUrl: '',
        mediaType: 'image',
        linkType: 'pdf',
        openMode: 'redirect',
        hasLink: true,
        targetUrl: 'https://example.org/current-affairs',
        clickCount: 0,
        createdAt: now,
      },
      // MOVIE
      {
        id: 'item_movie_1',
        category: 'movie',
        title: 'Devotional & Cinema Hub',
        subtitle: 'HD Collection · Curated',
        description: 'Handpicked devotional dramas, motivational documentaries, and classic entertainment.',
        priceLabel: 'VIP Lounge',
        isVip: true,
        featured: true,
        logoUrl: '',
        thumbnailUrl: MOVIE_THUMB,
        mediaType: 'image',
        linkType: 'browser',
        openMode: 'redirect',
        hasLink: true,
        targetUrl: 'https://example.org/cinema-hub',
        clickCount: 0,
        createdAt: now,
      },
      // CRICKET
      {
        id: 'item_cricket_1',
        category: 'cricket',
        title: 'Live Match Centre & Highlights',
        subtitle: 'Scores · Commentary',
        description: 'Follow ball-by-ball updates, tournament schedules, and official sports streams.',
        priceLabel: 'VIP Sports',
        isVip: true,
        featured: true,
        logoUrl: '',
        thumbnailUrl: CRICKET_THUMB,
        mediaType: 'image',
        linkType: 'website',
        openMode: 'redirect',
        hasLink: true,
        targetUrl: 'https://example.org/cricket-hub',
        clickCount: 0,
        createdAt: now,
      },
      // PREMIUM KHATU NUMBER
      {
        id: 'item_khatu_1',
        category: 'khatu_number',
        title: 'VIP Khatu Sewa & Helpline Desk',
        subtitle: 'Priority Directory',
        description: 'Verified devotional contact directory and priority guidance numbers curated by admin.',
        priceLabel: 'VIP Directory',
        isVip: true,
        featured: false,
        logoUrl: '',
        thumbnailUrl: DONATION_IMAGE,
        mediaType: 'image',
        linkType: 'whatsapp',
        openMode: 'redirect',
        hasLink: true,
        targetUrl: 'https://whatsapp.com/channel/0029Va0000000000000000',
        clickCount: 0,
        createdAt: now,
      },
      // SOCIAL MEDIA SERVICE
      {
        id: 'item_social_1',
        category: 'social_media',
        title: 'Creator Growth Toolkit',
        subtitle: 'Templates & Analytics',
        description: 'Caption packs, thumbnail presets, and social media scheduling resources for creators.',
        priceLabel: 'VIP Service',
        isVip: true,
        featured: false,
        logoUrl: '',
        thumbnailUrl: '',
        mediaType: 'image',
        linkType: 'website',
        openMode: 'redirect',
        hasLink: true,
        targetUrl: 'https://example.org/social-toolkit',
        clickCount: 0,
        createdAt: now,
      },
      // TICKET BOOKING
      {
        id: 'item_ticket_1',
        category: 'ticket_booking',
        title: 'Shyam Darshan & Travel Pass Desk',
        subtitle: 'Official Booking Portals',
        description: 'Quick links to official train, bus, and temple darshan booking destinations.',
        priceLabel: 'Direct Desk',
        isVip: true,
        featured: false,
        logoUrl: '',
        thumbnailUrl: '',
        mediaType: 'image',
        linkType: 'website',
        openMode: 'redirect',
        hasLink: true,
        targetUrl: 'https://www.shrishyamdarshan.in/',
        clickCount: 0,
        createdAt: now,
      },
    ],
  };
}

let dbCache: StoredDatabase | null = null;

export function ensureItemServers(item: AdminStoreItem): AdminStoreItem {
  const existing = Array.isArray(item.servers) ? item.servers : [];
  if (existing.length > 0) {
    const cleaned = existing.map((srv, idx) => ({
      id: srv.id || `srv_${idx + 1}`,
      label: srv.label || 'Server',
      subtitle: srv.subtitle || 'Ready · secure in-app player',
      linkType: isValidLinkType(srv.linkType) ? srv.linkType : item.linkType,
      active: srv.active !== false,
      targetUrl: typeof srv.targetUrl === 'string' ? srv.targetUrl : '',
    }));
    item.servers = cleaned;
    const primary = cleaned.find((s) => s.active && s.targetUrl.trim()) || cleaned[0];
    if (primary) {
      item.targetUrl = primary.targetUrl;
      item.hasLink = cleaned.some((s) => s.active && Boolean(s.targetUrl.trim()));
    }
    return item;
  }

  // Backward-compatible migration: wrap legacy targetUrl into default Server 01 (& Server 02 mirror for apps).
  const legacyUrl = typeof item.targetUrl === 'string' ? item.targetUrl : '';
  const servers: AdminServerEntry[] = [
    {
      id: `${item.id}_srv_1`,
      label: 'Server',
      subtitle: 'Ready · secure in-app player',
      linkType: item.linkType,
      active: true,
      targetUrl: legacyUrl,
    },
  ];
  if (item.category === 'app' && legacyUrl) {
    servers.push({
      id: `${item.id}_srv_2`,
      label: 'Server',
      subtitle: 'Ready · backup in-app player',
      linkType: item.linkType,
      active: true,
      targetUrl: legacyUrl,
    });
  }
  item.servers = servers;
  item.hasLink = Boolean(legacyUrl.trim());
  return item;
}

export function sanitizeServerList(rawServers: unknown, fallbackLinkType: LinkType): AdminServerEntry[] {
  if (!Array.isArray(rawServers)) return [];
  const result: AdminServerEntry[] = [];
  for (let i = 0; i < Math.min(rawServers.length, 10); i++) {
    const entry = rawServers[i] as Record<string, unknown> | null;
    if (!entry || typeof entry !== 'object') continue;
    const rawUrl = String(entry.targetUrl || '').trim();
    const safeUrl = rawUrl ? sanitizeUrl(rawUrl) : '';
    if (rawUrl && !safeUrl) {
      throw new Error(`Server ${String(i + 1).padStart(2, '0')} link must start with https://, http://, tg://, or whatsapp://.`);
    }
    result.push({
      id: String(entry.id || generateId('srv')).slice(0, 64),
      label: String(entry.label || 'Server').trim().slice(0, 40) || 'Server',
      subtitle: String(entry.subtitle || 'Ready · secure in-app player').trim().slice(0, 80) || 'Ready · secure in-app player',
      linkType: isValidLinkType(entry.linkType) ? entry.linkType : fallbackLinkType,
      active: entry.active !== false,
      targetUrl: safeUrl,
    });
  }
  return result;
}

export function getDb(): StoredDatabase {
  ensureDirectories();
  if (dbCache) {
    dbCache.items = dbCache.items.map(ensureItemServers);
    return dbCache;
  }
  if (fs.existsSync(STORE_FILE)) {
    try {
      const raw = fs.readFileSync(STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as StoredDatabase;
      parsed.items = (parsed.items || []).map(ensureItemServers);
      dbCache = parsed;
      return dbCache;
    } catch (err) {
      console.error('Failed to read store.json, reseeding clean store:', err);
    }
  }
  dbCache = seedInitialDatabase();
  dbCache.items = dbCache.items.map(ensureItemServers);
  saveDb(dbCache);
  return dbCache;
}

export function saveDb(next: StoredDatabase): void {
  ensureDirectories();
  dbCache = next;
  const tmpFile = `${STORE_FILE}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(tmpFile, STORE_FILE);
}

export function sanitizeUrl(raw: string): string {
  let trimmed = (raw || '').trim();
  if (!trimmed) return '';
  // Allow direct server-hosted APK downloads uploaded via Admin Panel
  if (/^\/api\/apk\/[a-zA-Z0-9._-]+\.apk$/i.test(trimmed) && !trimmed.includes('..')) {
    return trimmed;
  }
  // Allow bare domains pasted from browsers (e.g. www.gbstudys.cc.cd/app/...)
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(\/|$)/.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    const allowed = new Set(['http:', 'https:', 'tg:', 'whatsapp:']);
    if (!allowed.has(parsed.protocol)) return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function sanitizeRelativeOrHttpUrl(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/api/media/') || trimmed.startsWith('/src/assets/images/')) {
    return trimmed;
  }
  return sanitizeUrl(trimmed);
}

export function toPublicItem(item: AdminStoreItem, locked = false): PublicStoreItem {
  const normalized = ensureItemServers(item);
  // NEVER expose targetUrl in public or member API responses!
  const publicServers: PublicServerEntry[] = (normalized.servers || [])
    .filter((s) => s.active)
    .map((s) => ({
      id: s.id,
      label: s.label,
      subtitle: s.subtitle,
      linkType: s.linkType,
      active: s.active,
      hasLink: Boolean(s.targetUrl && s.targetUrl.trim()),
    }));

  return {
    id: normalized.id,
    category: normalized.category,
    title: normalized.title,
    subtitle: normalized.subtitle,
    description: normalized.description,
    priceLabel: normalized.priceLabel,
    isVip: normalized.isVip,
    verifiedColor: normalized.verifiedColor || '',
    featured: normalized.featured,
    logoUrl: normalized.logoUrl,
    thumbnailUrl: normalized.thumbnailUrl,
    mediaType: normalized.mediaType,
    linkType: normalized.linkType,
    openMode: normalized.openMode,
    hasLink: publicServers.some((s) => s.hasLink),
    servers: publicServers,
    locked,
    clickCount: locked ? undefined : normalized.clickCount || 0,
    createdAt: normalized.createdAt,
  };
}

export function computeStats(activeCount: number): LiveStats {
  const db = getDb();
  let totalApproved = 0;
  let totalPending = 0;
  let totalRejected = 0;
  let totalBlocked = 0;
  for (const m of db.members) {
    if (m.status === 'approved') totalApproved += 1;
    else if (m.status === 'pending') totalPending += 1;
    else if (m.status === 'rejected') totalRejected += 1;
    else if (m.status === 'blocked') totalBlocked += 1;
  }
  return {
    totalRegistered: db.members.length,
    totalApproved,
    totalPending,
    totalRejected,
    totalBlocked,
    totalActive: activeCount,
  };
}

export function getPublicSettings(activeCount: number): PublicSettings {
  const db = getDb();
  const s = db.settings;
  const prefillCode =
    s.autoPrefillEnabled
      ? db.accessCodes.find((c) => c.active && c.autoPrefill)?.code || ''
      : '';
  return {
    appName: s.appName,
    heroImageUrl: s.heroImageUrl,
    defaultAccessCodePrefill: prefillCode,
    paymentQrUrl: s.paymentQrUrl,
    paymentInstructions: s.paymentInstructions,
    membershipFeeLabel: s.membershipFeeLabel,
    donationTitle: s.donationTitle,
    donationSubtitle: s.donationSubtitle,
    donationImageUrl: s.donationImageUrl,
    donationQrUrl: s.donationQrUrl,
    donationButtonLabel: s.donationButtonLabel,
    donationConfigured: Boolean(sanitizeUrl(s.donationUrl) || s.donationQrUrl),
    telegramTitle: s.telegramTitle,
    telegramMessage: s.telegramMessage,
    telegramButtonLabel: s.telegramButtonLabel,
    telegramEnabled: s.telegramEnabled,
    telegramConfigured: Boolean(sanitizeUrl(s.telegramUrl)),
    powerControls: getResolvedPowerControls(s),
    stats: computeStats(activeCount),
  };
}

export function getAdminSettings(activeCount: number): AdminSettings {
  const db = getDb();
  return {
    ...getPublicSettings(activeCount),
    donationUrl: db.settings.donationUrl,
    telegramUrl: db.settings.telegramUrl,
    autoPrefillEnabled: db.settings.autoPrefillEnabled,
  };
}

export function toPublicMember(member: StoredMember): MemberRecord {
  const { deviceHash: _dh, sessionVersion: _sv, ...rest } = member;
  return rest;
}

const MIME_TO_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
};

export function saveDataUrlUpload(
  dataUrl: string,
  targetDir: string,
  prefix: string,
  allowVideo = false,
): { filename: string; mime: string } {
  ensureDirectories();
  const match = /^data:([a-zA-Z0-9/+.-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl || '');
  if (!match) {
    throw new Error('Invalid file format. Please upload a valid image.');
  }
  const mime = match[1].toLowerCase();
  const ext = MIME_TO_EXT[mime];
  if (!ext) {
    throw new Error('Unsupported file type. Use PNG, JPG, WEBP, or GIF.');
  }
  if (mime.startsWith('video/') && !allowVideo) {
    throw new Error('Video uploads are not allowed here.');
  }
  const rawBuffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  const maxBytes = mime.startsWith('video/') ? 8 * 1024 * 1024 : 5 * 1024 * 1024;
  if (rawBuffer.length === 0 || rawBuffer.length > maxBytes) {
    throw new Error(
      mime.startsWith('video/')
        ? 'Video must be under 8 MB.'
        : 'Image must be under 5 MB.',
    );
  }
  const filename = `${prefix}_${Date.now()}_${crypto.randomBytes(5).toString('hex')}${ext}`;
  const resolved = path.resolve(targetDir, filename);
  if (!resolved.startsWith(targetDir + path.sep)) {
    throw new Error('Invalid upload path.');
  }
  fs.writeFileSync(resolved, rawBuffer);
  return { filename, mime };
}

export function resolveConfinedFile(baseDir: string, filename: string): string | null {
  if (!filename || typeof filename !== 'string') return null;
  if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) return null;
  const resolved = path.resolve(baseDir, path.basename(filename));
  if (!resolved.startsWith(baseDir + path.sep)) return null;
  if (!fs.existsSync(resolved)) return null;
  return resolved;
}

export function isValidCategory(value: unknown): value is StoreCategoryId {
  return (
    typeof value === 'string' &&
    [
      'app',
      'batch',
      'book',
      'test',
      'quiz',
      'newspaper',
      'current_affairs',
      'movie',
      'cricket',
      'khatu_number',
      'social_media',
      'ticket_booking',
    ].includes(value)
  );
}

export function isValidLinkType(value: unknown): value is LinkType {
  return (
    typeof value === 'string' &&
    ['website', 'telegram', 'whatsapp', 'apk', 'video', 'pdf', 'browser'].includes(value)
  );
}

export function isValidOpenMode(value: unknown): value is OpenMode {
  return value === 'redirect' || value === 'protected_viewer';
}

export function isValidStatus(value: unknown): value is MemberStatus {
  return value === 'pending' || value === 'approved' || value === 'rejected' || value === 'blocked';
}
