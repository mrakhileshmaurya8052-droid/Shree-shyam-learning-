import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  Crown,
  ExternalLink,
  Heart,
  Home,
  Lock,
  Play,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
  X,
  QrCode,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import {
  CategoryIcon,
  ResilientMedia,
  getLinkTypeLabel,
} from './CategoryArt.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import { VerifiedCheck } from './VerifiedCheck.tsx';
import {
  STORE_CATEGORIES,
  type LaunchResponse,
  type LiveStats,
  type MemberRecord,
  type PublicServerEntry,
  type PublicSettings,
  type PublicStoreItem,
  type StoreCategoryId,
} from '../types/app.ts';

interface StoreViewProps {
  demoMode: boolean;
  items: PublicStoreItem[];
  settings: PublicSettings | null;
  stats: LiveStats;
  member: MemberRecord | null;
  memberToken: string | null;
  onExitStore: () => void;
  onUnlockFromDemo: () => void;
  onSessionRevoked: (message: string) => void;
}

export function StoreView({
  demoMode,
  items,
  settings,
  stats,
  member,
  memberToken,
  onExitStore,
  onUnlockFromDemo,
  onSessionRevoked,
}: StoreViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<'all' | StoreCategoryId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const pc = settings?.powerControls;
  const blockCommunities = pc?.blockExternalCommunities ?? true;
  const showTgStrip = pc?.telegramStripEnabled ?? true;
  const smoothZeroOverlay = pc?.smoothZeroOverlay ?? true;
  const antiCopy = pc?.antiCopyEnabled ?? true;

  const [showTelegramPopup, setShowTelegramPopup] = useState(
    demoMode && Boolean(settings?.telegramEnabled ?? true) && !smoothZeroOverlay,
  );
  const [showDonationModal, setShowDonationModal] = useState(false);
  const [lockedPreviewItem, setLockedPreviewItem] = useState<PublicStoreItem | null>(null);

  // Server picker bottom sheet state (matches screen recording)
  const [serverPickerItem, setServerPickerItem] = useState<PublicStoreItem | null>(null);
  const [openingServerId, setOpeningServerId] = useState<string | null>(null);
  const [launchError, setLaunchError] = useState('');

  // Full-screen protected in-app server viewer state (no URL ever shown!)
  const [viewer, setViewer] = useState<{
    item: PublicStoreItem;
    serverId: string;
    serverLabel: string;
    launchUrl: string;
    linkType: LaunchResponse['linkType'];
    reloadKey: number;
    loading: boolean;
  } | null>(null);

  const [bottomNavTab, setBottomNavTab] = useState<'home' | 'apps' | 'soon'>('home');
  const appsSectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (demoMode && settings?.telegramEnabled && !smoothZeroOverlay) {
      setShowTelegramPopup(true);
    }
  }, [demoMode, settings?.telegramEnabled, smoothZeroOverlay]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (selectedCategory !== 'all' && item.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [items, selectedCategory, searchQuery]);

  const appItems = useMemo(
    () => filteredItems.filter((item) => item.category === 'app'),
    [filteredItems],
  );

  const otherItems = useMemo(
    () => filteredItems.filter((item) => item.category !== 'app'),
    [filteredItems],
  );

  const groupedOtherCategories = useMemo(() => {
    const groups: { id: StoreCategoryId; label: string; description: string; items: PublicStoreItem[] }[] = [];
    for (const meta of STORE_CATEGORIES) {
      if (meta.id === 'app') continue;
      const list = otherItems.filter((i) => i.category === meta.id);
      if (list.length > 0) {
        groups.push({
          id: meta.id,
          label: meta.label,
          description: meta.description,
          items: list,
        });
      }
    }
    return groups;
  }, [otherItems]);

  const handleCardClick = (item: PublicStoreItem) => {
    setLaunchError('');
    if (demoMode) {
      setLockedPreviewItem(item);
      return;
    }
    setServerPickerItem(item);
  };

  const requestServerTicket = async (
    item: PublicStoreItem,
    serverId: string,
    openExternally = false,
  ) => {
    setLaunchError('');
    if (!memberToken) {
      onSessionRevoked('Please verify your mobile number again to access protected links.');
      return;
    }
    setOpeningServerId(serverId);
    try {
      const res = await apiRequest<LaunchResponse>(`/api/open/${item.id}`, {
        method: 'POST',
        token: memberToken,
        body: JSON.stringify({ serverId, direct: openExternally }),
      });

      if (openExternally || res.linkType === 'telegram' || res.linkType === 'whatsapp' || res.linkType === 'apk') {
        const a = document.createElement('a');
        a.href = res.launchUrl;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setServerPickerItem(null);
        return;
      }

      // Open inside the full-screen hidden "Server — <TITLE>" in-app player!
      setServerPickerItem(null);
      setViewer({
        item,
        serverId: res.serverId,
        serverLabel: res.serverLabel || 'Server',
        launchUrl: res.launchUrl,
        linkType: res.linkType,
        reloadKey: Date.now(),
        loading: true,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to open server.';
      if (msg.toLowerCase().includes('device') || msg.toLowerCase().includes('blocked') || msg.toLowerCase().includes('session')) {
        onSessionRevoked(msg);
      } else {
        setLaunchError(msg);
      }
    } finally {
      setOpeningServerId(null);
    }
  };

  const handleRefreshViewer = () => {
    if (!viewer) return;
    void requestServerTicket(viewer.item, viewer.serverId, false);
  };

  const handleOpenViewerExternally = () => {
    if (!viewer) return;
    void requestServerTicket(viewer.item, viewer.serverId, true);
  };

  const donationImg = settings?.donationImageUrl || '/src/assets/images/shyam_donation_emblem_1798568969720.jpg';

  // Full-Screen Protected In-App Server Viewer (Matches Screen Recording — URL Completely Hidden!)
  if (viewer) {
    return (
      <div className="fixed inset-0 z-[70] bg-[#060507] flex flex-col">
        {/* Compact Viewer Bar — Shows ONLY "Server — <Title>" (no raw link ever shown!) */}
        <header className="h-14 px-3 sm:px-5 bg-[#0C090F] border-b border-[#F5B942]/16 flex items-center justify-between gap-3 shrink-0 relative">
          <button
            type="button"
            onClick={() => setViewer(null)}
            aria-label="Close server viewer"
            className="w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.08] flex items-center justify-center text-[#FFE7B3] cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <div className="flex-1 min-w-0 text-center">
            <div className="text-sm font-semibold text-[#FFF4E0] flex items-center justify-center gap-1.5 min-w-0">
              <span className="truncate">{viewer.serverLabel} — {viewer.item.title}</span>
              <VerifiedCheck colorId={viewer.item.verifiedColor} size={15} />
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!blockCommunities && (
              <button
                type="button"
                onClick={handleOpenViewerExternally}
                title="Open externally if site blocks preview"
                aria-label="Open externally"
                className="w-9 h-9 rounded-full bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.08] flex items-center justify-center text-[#CBBBA7] cursor-pointer"
              >
                <ExternalLink className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={handleRefreshViewer}
              title="Reload server"
              aria-label="Reload server"
              className="w-9 h-9 rounded-full bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.08] flex items-center justify-center text-[#F5B942] cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${viewer.loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {/* Thin Animated Loading Indicator */}
          {viewer.loading && (
            <div className="absolute bottom-0 left-0 right-0 h-[2px] overflow-hidden bg-white/[0.05]">
              <div className="h-full w-1/2 bg-gradient-to-r from-[#FF6B1A] via-[#F5B942] to-[#E84C88] ksl-server-progress" />
            </div>
          )}
        </header>

        {/* Protected Frame Viewport (No URL exposed to user) */}
        <div className="flex-1 relative bg-[#060507]">
          <iframe
            key={viewer.reloadKey}
            src={viewer.launchUrl}
            title={`${viewer.serverLabel} — ${viewer.item.title}`}
            referrerPolicy="no-referrer"
            sandbox={
              blockCommunities
                ? 'allow-same-origin allow-scripts allow-forms allow-downloads'
                : 'allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads'
            }
            onLoad={() => setViewer((prev) => (prev ? { ...prev, loading: false } : null))}
            className="w-full h-full border-0 bg-[#060507]"
          />
        </div>
      </div>
    );
  }

  return (
    <div className={`min-h-dvh ksl-ambient-bg pb-28 ${antiCopy ? 'select-none' : ''}`}>
      {/* Compact Sticky Top Bar */}
      <header className="sticky top-0 z-30 bg-[#08060A]/92 backdrop-blur-md border-b border-[#F5B942]/18">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onExitStore}
              aria-label="Back to home"
              className="w-9 h-9 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] flex items-center justify-center text-[#FFE7B3] cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <span
              className="text-sm sm:text-base font-bold tracking-[0.06em] text-[#FFE7B3] truncate whitespace-nowrap"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {settings?.appName || 'KHATU SHYAM LEARNING'}
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <span className="hidden sm:inline text-xs font-mono tabular-nums text-[#CBBBA7] whitespace-nowrap">
              {stats.totalActive} live · {stats.totalApproved} VIP
            </span>
            <PWAInstallButton compact />
            {demoMode ? (
              <button
                type="button"
                onClick={onUnlockFromDemo}
                className="h-9 px-3.5 rounded-lg ksl-btn-primary text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                Unlock VIP
              </button>
            ) : (
              <span className="text-xs font-medium text-[#F5B942] whitespace-nowrap flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" />
                {member?.name ? member.name.split(' ')[0] : 'VIP'}
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 space-y-6">
        {/* Demo Mode Notice Strip */}
        {demoMode && (
          <div className="rounded-2xl bg-[#1C1019] border border-[#E84C88]/35 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs sm:text-sm text-[#FFD2E2] flex items-center gap-2.5">
              <Lock className="w-4 h-4 text-[#E84C88] shrink-0" />
              <span>
                Demo preview — all VIP apps &amp; categories are visible, servers remain locked.
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {settings?.telegramEnabled && (
                <button
                  type="button"
                  onClick={() => setShowTelegramPopup(true)}
                  className="h-9 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-[#FFE7B3] whitespace-nowrap cursor-pointer"
                >
                  Telegram
                </button>
              )}
              <button
                type="button"
                onClick={onUnlockFromDemo}
                className="h-9 px-3.5 rounded-lg bg-[#E84C88] hover:bg-[#f05c96] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                Verify Access
              </button>
            </div>
          </div>
        )}

        {/* Top Shree Shyam Donation Section */}
        <section className="rounded-2xl overflow-hidden border border-[#F5B942]/24 bg-gradient-to-r from-[#190F0B] via-[#130D14] to-[#1A0E17] p-4 sm:p-5 flex items-center justify-between gap-4 shadow-[0_14px_40px_-20px_rgba(255,107,26,0.42)]">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl overflow-hidden border border-[#F5B942]/50 shadow-[0_0_24px_rgba(255,107,26,0.35)] shrink-0 bg-[#060507]">
              <img
                src={donationImg}
                alt="Shree Khatu Shyam Ji Sewa Donation"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <h2
                className="text-sm sm:text-base font-bold text-[#FFE7B3] truncate"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {settings?.donationTitle || 'Shree Shyam Sewa Donation'}
              </h2>
              <p className="text-xs text-[#CBBBA7] line-clamp-2 mt-0.5">
                {settings?.donationSubtitle || 'Support free learning PDFs and devotional resources.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowDonationModal(true)}
            className="h-10 sm:h-11 px-4 rounded-xl ksl-btn-primary text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Heart className="w-3.5 h-3.5" />
            {settings?.donationButtonLabel || 'Donate'}
          </button>
        </section>

        {/* Admin-Controlled Official Telegram Strip in App */}
        {showTgStrip && settings?.telegramEnabled && settings?.telegramConfigured && (
          <section className="rounded-xl bg-[#0D1A26]/90 border border-sky-400/28 px-4 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0 text-xs text-sky-100">
              <Send className="w-4 h-4 text-sky-400 shrink-0" />
              <span className="truncate font-medium">
                {settings.telegramTitle || 'Join Official Telegram Channel'}
              </span>
            </div>
            <a
              href="/api/telegram/launch"
              target="_blank"
              rel="noopener noreferrer"
              className="h-8 px-3 rounded-lg bg-sky-500/25 hover:bg-sky-500/40 border border-sky-400/40 text-sky-200 text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              Join
              <ArrowRight className="w-3 h-3" />
            </a>
          </section>
        )}

        {/* Search Bar + Category Filter Strip */}
        <section className="space-y-3">
          <div className="relative max-w-lg">
            <Search className="w-4 h-4 text-[#4ADE80] absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="SEARCH APP..."
              className="w-full h-12 pl-11 pr-4 rounded-2xl bg-[#0D0B11] border border-[#F5B942]/24 text-sm tracking-wide text-[#FFF5E4] placeholder:text-[#7D6D62] focus:outline-none focus:border-[#FF6B1A] shadow-[inset_0_2px_10px_rgba(0,0,0,0.85)]"
            />
          </div>

          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`h-9 px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                selectedCategory === 'all'
                  ? 'bg-[#FF6B1A] text-white shadow-[0_6px_20px_-6px_rgba(255,107,26,0.7)]'
                  : 'bg-[#120E15] text-[#CBBBA7] hover:text-white border border-white/[0.06]'
              }`}
            >
              All ({items.length})
            </button>
            {STORE_CATEGORIES.map((cat) => {
              const count = items.filter((i) => i.category === cat.id).length;
              const active = selectedCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`h-9 px-3.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#FF6B1A] text-white font-semibold shadow-[0_6px_20px_-6px_rgba(255,107,26,0.7)]'
                      : 'bg-[#120E15] text-[#CBBBA7] hover:text-white border border-white/[0.06]'
                  }`}
                >
                  <CategoryIcon category={cat.id} className="w-3.5 h-3.5" />
                  <span>{cat.shortLabel}</span>
                  <span className="opacity-65 font-mono text-[10px]">{count}</span>
                </button>
              );
            })}
          </div>
        </section>

        {launchError && (
          <div className="p-3.5 rounded-xl bg-[#2a0f18] border border-[#E84C88]/35 text-xs text-[#FF9EB2] flex items-center justify-between gap-2">
            <span>{launchError}</span>
            <button
              type="button"
              onClick={() => setLaunchError('')}
              className="text-xs underline cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* SPECIAL APP SECTION — Matches User's Screenshot (2-Col Orange Glowing Cards + Floating Top VIP Crown + OPEN THIS APP Pill Button) */}
        {appItems.length > 0 && (
          <section ref={appsSectionRef} className="space-y-4">
            <div className="flex items-end justify-between gap-4 border-b border-[#F5B942]/14 pb-2.5">
              <div>
                <h2
                  className="text-lg sm:text-xl font-bold text-[#FFE7B3] tracking-wide"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  VIP App Store
                </h2>
                <p className="text-xs text-[#9E8E80] mt-0.5">
                  Multi-server launcher · All links stay hidden on the server
                </p>
              </div>
              <span className="text-xs font-mono text-[#F5B942] tabular-nums">
                {appItems.length} apps
              </span>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-3.5 gap-y-6 sm:gap-x-5 sm:gap-y-7 pt-3">
              {appItems.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleCardClick(item)}
                  style={{ animationDelay: `${Math.min(idx * 65, 390)}ms` }}
                  className="ksl-vip-app-card relative rounded-[20px] pt-8 pb-4 px-3 sm:px-4 flex flex-col items-center text-center cursor-pointer group"
                >
                  {/* Floating Top-Center VIP Crown Badge (Exact Screenshot Motif) */}
                  <div className="ksl-vip-top-badge absolute -top-3 left-1/2 -translate-x-1/2 h-6 px-3 rounded-full flex items-center gap-1 text-[10px] font-bold tracking-[0.12em] text-white whitespace-nowrap">
                    <Crown className="w-3 h-3" />
                    {item.isVip ? 'VIP' : 'APP'}
                  </div>

                  {/* Lock indicator in Demo mode */}
                  {demoMode && (
                    <span className="absolute top-2.5 right-2.5 text-[#FF7AB0]">
                      <Lock className="w-3.5 h-3.5" />
                    </span>
                  )}

                  {/* Rounded Square App Logo with Subtle Glowing Frame */}
                  <div className="w-16 h-16 sm:w-[74px] sm:h-[74px] rounded-2xl overflow-hidden bg-[#0D0A10] border border-[#9B82F0]/45 shadow-[0_8px_22px_rgba(0,0,0,0.85)] mb-3.5 flex items-center justify-center shrink-0 group-hover:scale-[1.04] transition-transform">
                    <ResilientMedia
                      src={item.logoUrl || item.thumbnailUrl}
                      alt={item.title}
                      category="app"
                      className="w-full h-full"
                      imgClassName="w-full h-full object-cover"
                    />
                  </div>

                  {/* Bold Uppercase App Name + Optional Verified Check */}
                  <h3 className="text-[13px] sm:text-sm font-bold tracking-[0.06em] text-[#FFF4E0] uppercase leading-snug min-h-[2.4em] flex items-center justify-center gap-1.5 max-w-full">
                    <span className="line-clamp-2">{item.title}</span>
                    <VerifiedCheck colorId={item.verifiedColor} size={16} />
                  </h3>

                  {/* Full-Width "OPEN THIS APP →" Pill Button */}
                  <div className="ksl-open-app-btn mt-3.5 w-full h-9 sm:h-10 rounded-full px-3 flex items-center justify-center gap-1.5 text-[10px] sm:text-[11px] font-semibold tracking-[0.06em] text-[#F2ECFF] whitespace-nowrap">
                    <span>{demoMode ? 'LOCKED' : 'OPEN THIS APP'}</span>
                    {demoMode ? (
                      <Lock className="w-3 h-3 shrink-0" />
                    ) : (
                      <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                    )}
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* OTHER 11 STORE SECTIONS */}
        {groupedOtherCategories.map((group) => (
          <section key={group.id} className="space-y-4">
            <div className="flex items-end justify-between gap-4 border-b border-white/[0.08] pb-2.5">
              <div>
                <h2
                  className="text-base sm:text-lg font-bold text-[#FFE7B3] tracking-wide"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {group.label}
                </h2>
                <p className="text-xs text-[#9E8E80] mt-0.5">{group.description}</p>
              </div>
              <span className="text-xs font-mono text-[#A89786] tabular-nums">
                {group.items.length}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
              {group.items.map((item) => {
                const ctaLabel = (() => {
                  switch (item.category) {
                    case 'batch':
                      return 'Enter Batch';
                    case 'book':
                      return 'Open Book';
                    case 'test':
                      return 'Start Test';
                    case 'quiz':
                      return 'Play Quiz';
                    case 'newspaper':
                      return 'Read Paper';
                    case 'current_affairs':
                      return 'Read Now';
                    case 'movie':
                      return 'Watch Now';
                    case 'cricket':
                      return 'Watch Live';
                    case 'khatu_number':
                      return 'Open Sewa';
                    case 'social_media':
                      return 'Open Toolkit';
                    case 'ticket_booking':
                      return 'Open Desk';
                    default:
                      return 'Enter Now';
                  }
                })();
                const brandText = settings?.appName || 'KHATU SHYAM LEARNING';

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleCardClick(item)}
                    className="rounded-[24px] bg-[#0E0F13] border border-white/[0.11] hover:border-[#FF6B1A]/45 p-3.5 sm:p-4 text-center group cursor-pointer flex flex-col gap-3.5 shadow-[0_14px_38px_rgba(0,0,0,0.72)] transition-all duration-200 hover:-translate-y-0.5"
                  >
                    {/* Top Brand Header: Coral Live Dot + KHATU SHYAM LEARNING */}
                    <div className="flex items-center justify-between gap-2 px-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          aria-hidden="true"
                          className="w-2 h-2 rounded-full bg-[#FF5A52] shadow-[0_0_8px_rgba(255,90,82,0.85)] shrink-0"
                        />
                        <span className="text-[11px] font-bold tracking-[0.2em] text-[#E5927B] uppercase truncate">
                          {brandText}
                        </span>
                      </div>
                      {demoMode && (
                        <Lock className="w-3.5 h-3.5 text-[#FF7AB0] shrink-0" />
                      )}
                    </div>

                    {/* Clean Inset Rounded Thumbnail (Zero overlays covering banner text) */}
                    <div className="relative aspect-[16/9] w-full rounded-2xl overflow-hidden bg-[#15171E]">
                      <ResilientMedia
                        src={item.thumbnailUrl || item.logoUrl}
                        alt={item.title}
                        category={item.category}
                        isVideo={item.mediaType === 'video'}
                        className="w-full h-full"
                        imgClassName="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    </div>

                    {/* Centered Bold Uppercase Title + Optional Verified Check */}
                    <h3 className="text-base sm:text-[17px] font-extrabold tracking-[0.03em] text-white uppercase leading-snug min-h-[2.4em] flex items-center justify-center gap-2 px-1">
                      <span className="line-clamp-2">{item.title}</span>
                      <VerifiedCheck colorId={item.verifiedColor} size={18} />
                    </h3>

                    {/* Full-Width Crisp Solid White CTA Button */}
                    <div className="w-full h-12 rounded-2xl bg-white group-hover:bg-[#F3F4F6] text-[#0A0A0D] font-bold text-sm sm:text-[15px] flex items-center justify-center gap-2 transition-colors shadow-[0_6px_18px_rgba(255,255,255,0.08)]">
                      {demoMode ? (
                        <>
                          <Lock className="w-3.5 h-3.5 shrink-0" />
                          <span>Locked Preview</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3 h-3 fill-[#0A0A0D] text-[#0A0A0D] shrink-0" />
                          <span>{ctaLabel}</span>
                        </>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        ))}

        {filteredItems.length === 0 && (
          <div className="ksl-panel rounded-2xl p-10 text-center">
            <p className="text-sm text-[#CBBBA7]">No resources match your current filter.</p>
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('all');
                setSearchQuery('');
              }}
              className="mt-4 h-10 px-4 rounded-xl bg-[#FF6B1A] text-white text-xs font-semibold cursor-pointer"
            >
              Show All Categories
            </button>
          </div>
        )}
      </main>

      {/* Floating Bottom Navigation Bar (Matches Screenshot Aesthetic) */}
      <nav
        aria-label="Store quick navigation"
        className="fixed bottom-3 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-24px)] max-w-md rounded-2xl bg-[#0F0C13]/92 backdrop-blur-lg border border-[#F5B942]/24 px-2 py-1.5 flex items-center justify-between gap-1 shadow-[0_18px_40px_rgba(0,0,0,0.95)]"
      >
        <button
          type="button"
          onClick={() => {
            setBottomNavTab('home');
            setSelectedCategory('all');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className={`flex-1 h-11 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold tracking-wider transition-colors cursor-pointer ${
            bottomNavTab === 'home'
              ? 'bg-[#3C2B0E]/80 border border-[#F5B942]/45 text-[#F5B942]'
              : 'text-[#A89786] hover:text-white'
          }`}
        >
          <Home className="w-4 h-4" />
          HOME
        </button>

        <button
          type="button"
          onClick={() => {
            setBottomNavTab('apps');
            setSelectedCategory('app');
            appsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          className={`flex-1 h-11 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold tracking-wider transition-colors cursor-pointer ${
            bottomNavTab === 'apps'
              ? 'bg-[#3C2B0E]/80 border border-[#F5B942]/45 text-[#F5B942]'
              : 'text-[#A89786] hover:text-white'
          }`}
        >
          <Smartphone className="w-4 h-4" />
          APPS
        </button>

        <button
          type="button"
          onClick={() => setShowDonationModal(true)}
          className="flex-1 h-11 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold tracking-wider text-[#A89786] hover:text-[#FFE7B3] transition-colors cursor-pointer"
        >
          <Heart className="w-4 h-4 text-[#FF6B1A]" />
          SEWA
        </button>

        <button
          type="button"
          onClick={() => {
            setBottomNavTab('soon');
            setShowTelegramPopup(true);
          }}
          className={`flex-1 h-11 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold tracking-wider transition-colors cursor-pointer ${
            bottomNavTab === 'soon'
              ? 'bg-[#3C2B0E]/80 border border-[#F5B942]/45 text-[#F5B942]'
              : 'text-[#A89786] hover:text-white'
          }`}
        >
          <Clock className="w-4 h-4" />
          UPDATES
        </button>
      </nav>

      {/* MULTI-SERVER SELECTOR BOTTOM SHEET (Exact Screen Recording Workflow!) */}
      {serverPickerItem && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-md"
          onClick={() => setServerPickerItem(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#110D14] border-t sm:border border-[#F5B942]/30 shadow-[0_-18px_50px_rgba(0,0,0,0.95)] overflow-hidden ksl-modal-rise"
          >
            <div className="ksl-vip-strip h-[3px] w-full" />
            <div className="p-5 sm:p-6">
              {/* Mobile Drag Handle */}
              <div className="sm:hidden w-10 h-1 rounded-full bg-white/15 mx-auto -mt-1 mb-4" />

              <div className="flex items-start gap-3.5 mb-4">
                <div className="w-12 h-12 rounded-2xl overflow-hidden bg-[#070509] border border-[#F5B942]/35 shrink-0">
                  <ResilientMedia
                    src={serverPickerItem.logoUrl || serverPickerItem.thumbnailUrl}
                    alt={serverPickerItem.title}
                    category={serverPickerItem.category}
                    className="w-full h-full"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-base font-bold text-[#FFF4E0] uppercase tracking-wide flex items-center gap-1.5 min-w-0">
                    <span className="truncate">{serverPickerItem.title}</span>
                    <VerifiedCheck colorId={serverPickerItem.verifiedColor} size={16} />
                  </h3>
                  <div className="text-[11px] font-medium mt-1 flex items-center gap-2">
                    <span className="text-[#F5B942] uppercase">
                      {serverPickerItem.category.replace('_', ' ')}
                    </span>
                    <span aria-hidden="true" className="text-[#6B5D52]">·</span>
                    <span className="text-emerald-400 font-semibold">UNLOCKED</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setServerPickerItem(null)}
                  aria-label="Close server picker"
                  className="w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-[#CBBBA7] cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs text-[#A89786] leading-relaxed mb-4">
                Pick a server below — a short-lived secure ticket opens the in-app server viewer. Links remain completely hidden.
              </p>

              {/* Numbered Server Rows: 01 Server, 02 Server, ... */}
              <div className="space-y-2.5 max-h-[50dvh] overflow-y-auto pr-0.5">
                {((serverPickerItem.servers && serverPickerItem.servers.length > 0)
                  ? serverPickerItem.servers
                  : [
                      {
                        id: `${serverPickerItem.id}_srv_1`,
                        label: 'Server',
                        subtitle: 'Ready · secure in-app player',
                        linkType: serverPickerItem.linkType,
                        active: true,
                        hasLink: serverPickerItem.hasLink,
                      },
                    ]
                ).map((srv: PublicServerEntry, idx: number) => {
                  const num = String(idx + 1).padStart(2, '0');
                  const isOpening = openingServerId === srv.id;
                  return (
                    <button
                      key={srv.id}
                      type="button"
                      disabled={isOpening || !srv.hasLink}
                      onClick={() => void requestServerTicket(serverPickerItem, srv.id, false)}
                      className="w-full p-3.5 rounded-2xl bg-[#18121D] hover:bg-[#221828] border border-white/[0.09] hover:border-[#FF6B1A]/50 flex items-center gap-3.5 text-left transition-all cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
                    >
                      <div className="w-10 h-10 rounded-xl bg-[#0D0A10] border border-[#F5B942]/30 flex items-center justify-center font-mono text-sm font-bold text-[#F5B942] shrink-0">
                        {num}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold text-[#FFF4E0] truncate">
                          {srv.label || 'Server'}
                        </div>
                        <div className="text-[11px] text-[#9E8E80] truncate mt-0.5">
                          {srv.hasLink
                            ? srv.subtitle || `Ready · ${getLinkTypeLabel(srv.linkType)}`
                            : 'Link not added by admin yet'}
                        </div>
                      </div>
                      <span className="text-xs font-semibold text-[#FF7A1A] whitespace-nowrap shrink-0 flex items-center gap-1">
                        {isOpening ? 'Opening...' : 'Open'}
                        {!isOpening && <ArrowRight className="w-3.5 h-3.5" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Join Our Telegram Popup */}
      {showTelegramPopup && settings?.telegramEnabled && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className="w-full max-w-sm ksl-panel rounded-3xl overflow-hidden ksl-modal-rise">
            <div className="ksl-vip-strip h-[3px] w-full" />
            <div className="p-6 text-center relative">
              <button
                type="button"
                onClick={() => setShowTelegramPopup(false)}
                aria-label="Close Telegram popup"
                className="w-9 h-9 rounded-xl bg-white/[0.05] hover:bg-white/[0.12] flex items-center justify-center text-[#CBBBA7] absolute top-4 right-4 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="w-14 h-14 mx-auto rounded-2xl bg-[#10202e] border border-sky-400/35 flex items-center justify-center text-sky-400 mb-4 shadow-[0_0_24px_rgba(56,189,248,0.28)]">
                <Send className="w-7 h-7" />
              </div>

              <h3
                className="text-lg font-bold text-[#FFE7B3]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {settings.telegramTitle || 'Join Our Telegram'}
              </h3>
              <p className="text-xs text-[#CBBBA7] mt-2 leading-relaxed">
                {settings.telegramMessage}
              </p>

              <div className="mt-5 space-y-2.5">
                {!demoMode && settings.telegramConfigured ? (
                  <a
                    href="/api/telegram/launch"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full h-11 rounded-xl ksl-btn-primary text-white text-xs font-semibold flex items-center justify-center gap-2"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {settings.telegramButtonLabel || 'Join Telegram'}
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setShowTelegramPopup(false);
                      if (demoMode) onUnlockFromDemo();
                    }}
                    className="w-full h-11 rounded-xl ksl-btn-primary text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {demoMode ? 'Verify Access to Join' : 'Telegram Link Not Set'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowTelegramPopup(false)}
                  className="w-full h-10 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-[#CBBBA7] cursor-pointer"
                >
                  Continue
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Locked Preview Modal (Demo Mode) */}
      {lockedPreviewItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className="w-full max-w-sm ksl-panel rounded-3xl overflow-hidden ksl-modal-rise">
            <div className="ksl-vip-strip h-[3px] w-full" />
            <div className="p-6 text-center">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-[#26111e] border border-[#E84C88]/40 flex items-center justify-center text-[#FF7AB0] mb-4">
                <Lock className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-[#FFE7B3] flex items-center justify-center gap-1.5">
                <span>{lockedPreviewItem.title}</span>
                <VerifiedCheck colorId={lockedPreviewItem.verifiedColor} size={16} />
              </h3>
              <p className="text-xs text-[#CBBBA7] mt-2 leading-relaxed">
                This app and its protected servers are locked in demo preview mode. Verify your VIP access code to unlock.
              </p>
              <div className="mt-5 space-y-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setLockedPreviewItem(null);
                    onUnlockFromDemo();
                  }}
                  className="w-full h-11 rounded-xl ksl-btn-primary text-white text-xs font-semibold cursor-pointer"
                >
                  Unlock Full VIP Access
                </button>
                <button
                  type="button"
                  onClick={() => setLockedPreviewItem(null)}
                  className="w-full h-10 rounded-xl bg-white/[0.05] text-xs font-medium text-[#CBBBA7] cursor-pointer"
                >
                  Close Preview
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Shree Shyam Sewa Donation Modal */}
      {showDonationModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className="w-full max-w-sm ksl-panel rounded-3xl overflow-hidden ksl-modal-rise">
            <div className="ksl-vip-strip h-[3px] w-full" />
            <div className="p-6 text-center relative">
              <button
                type="button"
                onClick={() => setShowDonationModal(false)}
                aria-label="Close donation dialog"
                className="w-9 h-9 rounded-xl bg-white/[0.05] flex items-center justify-center text-[#CBBBA7] absolute top-4 right-4 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="w-16 h-16 mx-auto rounded-2xl overflow-hidden border border-[#F5B942]/50 mb-3 shadow-[0_0_24px_rgba(255,107,26,0.3)]">
                <img
                  src={donationImg}
                  alt="Shree Shyam Ji"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>

              <h3
                className="text-lg font-bold text-[#FFE7B3]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {settings?.donationTitle || 'Shree Shyam Sewa Donation'}
              </h3>
              <p className="text-xs text-[#CBBBA7] mt-1.5 leading-relaxed">
                {settings?.donationSubtitle}
              </p>

              {settings?.donationQrUrl ? (
                <div className="my-4 p-3 rounded-2xl bg-white inline-block">
                  <img
                    src={settings.donationQrUrl}
                    alt="Donation QR Code"
                    referrerPolicy="no-referrer"
                    className="w-44 h-44 object-contain"
                  />
                </div>
              ) : (
                <div className="my-4 rounded-xl bg-[#070509] border border-dashed border-[#F5B942]/30 p-5 flex flex-col items-center">
                  <QrCode className="w-10 h-10 text-[#F5B942] mb-1.5" />
                  <span className="text-[11px] text-[#9E8E80]">
                    Use the official Sewa link below
                  </span>
                </div>
              )}

              <div className="space-y-2.5">
                {settings?.donationConfigured && (
                  <a
                    href="/api/donation/launch"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full h-11 rounded-xl ksl-btn-primary text-white text-xs font-semibold flex items-center justify-center gap-2"
                  >
                    <Heart className="w-3.5 h-3.5" />
                    {settings.donationButtonLabel || 'Open Donation Link'}
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setShowDonationModal(false)}
                  className="w-full h-10 rounded-xl bg-white/[0.05] text-xs font-medium text-[#CBBBA7] cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
