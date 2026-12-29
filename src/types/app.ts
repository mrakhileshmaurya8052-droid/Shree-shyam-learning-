export type StoreCategoryId =
  | 'app'
  | 'batch'
  | 'book'
  | 'test'
  | 'quiz'
  | 'newspaper'
  | 'current_affairs'
  | 'movie'
  | 'cricket'
  | 'khatu_number'
  | 'social_media'
  | 'ticket_booking';

export type LinkType =
  | 'website'
  | 'telegram'
  | 'whatsapp'
  | 'apk'
  | 'video'
  | 'pdf'
  | 'browser';

export type OpenMode = 'redirect' | 'protected_viewer';

export type MemberStatus = 'pending' | 'approved' | 'rejected' | 'blocked';

export interface PublicServerEntry {
  id: string;
  label: string;
  subtitle: string;
  linkType: LinkType;
  active: boolean;
  hasLink: boolean;
}

export interface AdminServerEntry {
  id: string;
  label: string;
  subtitle: string;
  linkType: LinkType;
  active: boolean;
  targetUrl: string;
}

export interface CategoryMeta {
  id: StoreCategoryId;
  label: string;
  shortLabel: string;
  description: string;
  accentHex: string;
}

export const STORE_CATEGORIES: CategoryMeta[] = [
  { id: 'app', label: 'APP', shortLabel: 'Apps', description: 'Premium VIP learning & utility apps', accentHex: '#FF6B1A' },
  { id: 'batch', label: 'BATCH', shortLabel: 'Batch', description: 'Live & recorded exam preparation batches', accentHex: '#F5B942' },
  { id: 'book', label: 'BOOK', shortLabel: 'Books', description: 'Curated e-books, notes & study guides', accentHex: '#F97316' },
  { id: 'test', label: 'TEST', shortLabel: 'Tests', description: 'Full-length mock tests & answer keys', accentHex: '#E84C88' },
  { id: 'quiz', label: 'QUIZ', shortLabel: 'Quiz', description: 'Daily practice quizzes & rapid fire sets', accentHex: '#F59E0B' },
  { id: 'newspaper', label: 'NEWSPAPER', shortLabel: 'Paper', description: 'Morning editions & editorial PDFs', accentHex: '#FB923C' },
  { id: 'current_affairs', label: 'CURRENT AFFAIRS', shortLabel: 'Affairs', description: 'Monthly digests & daily headlines', accentHex: '#FBBF24' },
  { id: 'movie', label: 'MOVIE', shortLabel: 'Movies', description: 'Entertainment & devotional cinema hub', accentHex: '#E84C88' },
  { id: 'cricket', label: 'CRICKET', shortLabel: 'Cricket', description: 'Live match updates & sports channels', accentHex: '#FF7A1A' },
  { id: 'khatu_number', label: 'PREMIUM KHATU NUMBER', shortLabel: 'VIP No.', description: 'Exclusive VIP Khatu number directory', accentHex: '#F5B942' },
  { id: 'social_media', label: 'SOCIAL MEDIA SERVICE', shortLabel: 'Social', description: 'Creator growth & digital media tools', accentHex: '#EC4899' },
  { id: 'ticket_booking', label: 'TICKET BOOKING', shortLabel: 'Tickets', description: 'Fast darshan, travel & event passes', accentHex: '#FB923C' },
];

export interface PublicStoreItem {
  id: string;
  category: StoreCategoryId;
  title: string;
  subtitle: string;
  description: string;
  priceLabel: string;
  isVip: boolean;
  verifiedColor?: string;
  featured: boolean;
  logoUrl: string;
  thumbnailUrl: string;
  mediaType: 'image' | 'video';
  linkType: LinkType;
  openMode: OpenMode;
  hasLink: boolean;
  servers: PublicServerEntry[];
  locked?: boolean;
  clickCount?: number;
  createdAt: string;
}

export interface AdminStoreItem {
  id: string;
  category: StoreCategoryId;
  title: string;
  subtitle: string;
  description: string;
  priceLabel: string;
  isVip: boolean;
  verifiedColor?: string;
  featured: boolean;
  logoUrl: string;
  thumbnailUrl: string;
  mediaType: 'image' | 'video';
  linkType: LinkType;
  openMode: OpenMode;
  hasLink: boolean;
  targetUrl: string;
  servers?: AdminServerEntry[];
  clickCount?: number;
  createdAt: string;
}

export interface LiveStats {
  totalRegistered: number;
  totalApproved: number;
  totalPending: number;
  totalRejected: number;
  totalBlocked: number;
  totalActive: number;
}

export interface PowerControls {
  entryGateEnabled: boolean;
  deviceLockEnabled: boolean;
  blockExternalCommunities: boolean;
  maintenanceMode: boolean;
  telegramStripEnabled: boolean;
  antiCopyEnabled: boolean;
  smoothZeroOverlay: boolean;
}

export interface PublicSettings {
  appName: string;
  heroImageUrl: string;
  defaultAccessCodePrefill: string;
  paymentQrUrl: string;
  paymentInstructions: string;
  membershipFeeLabel: string;
  donationTitle: string;
  donationSubtitle: string;
  donationImageUrl: string;
  donationQrUrl: string;
  donationButtonLabel: string;
  donationConfigured: boolean;
  telegramTitle: string;
  telegramMessage: string;
  telegramButtonLabel: string;
  telegramEnabled: boolean;
  telegramConfigured: boolean;
  powerControls: PowerControls;
  stats: LiveStats;
}

export interface AdminSettings extends PublicSettings {
  donationUrl: string;
  telegramUrl: string;
  autoPrefillEnabled: boolean;
}

export interface AccessCodeRecord {
  id: string;
  code: string;
  label: string;
  active: boolean;
  autoPrefill: boolean;
  usageCount: number;
  maxUses: number;
  createdAt: string;
}

export interface MemberRecord {
  id: string;
  name: string;
  mobile: string;
  status: MemberStatus;
  accessCodeUsed: string;
  deviceLabel: string;
  deviceBound: boolean;
  mobileVerified: boolean;
  screenshotFile: string;
  screenshotUrl?: string;
  rejectReason: string;
  requestedAt: string;
  approvedAt: string | null;
  lastActiveAt: string;
}

export interface LaunchResponse {
  launchUrl: string;
  serverId: string;
  serverLabel: string;
  linkType: LinkType;
  openMode: OpenMode;
  title: string;
  expiresInSeconds: number;
}
