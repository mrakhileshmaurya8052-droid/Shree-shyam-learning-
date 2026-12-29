import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Bell,
  Eye,
  SearchCheck,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import type { LiveStats, PublicSettings } from '../types/app.ts';

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  time: string;
  read: boolean;
}

interface HomeViewProps {
  settings: PublicSettings | null;
  stats: LiveStats;
  accessCode: string;
  onAccessCodeChange: (value: string) => void;
  onVerify: (code: string) => Promise<void>;
  onCheckStatus: () => void;
  onEnterDemo: () => void;
  notifications: AppNotification[];
  onMarkAllNotificationsRead: () => void;
  approvedMemberName?: string | null;
  onOpenStore?: () => void;
  verifying: boolean;
  verifyError: string;
}

export function HomeView({
  settings,
  stats,
  accessCode,
  onAccessCodeChange,
  onVerify,
  onCheckStatus,
  onEnterDemo,
  notifications,
  onMarkAllNotificationsRead,
  approvedMemberName,
  onOpenStore,
  verifying,
  verifyError,
}: HomeViewProps) {
  const [heroFailed, setHeroFailed] = useState(false);
  const [tgNotice, setTgNotice] = useState('');
  const [showNotifications, setShowNotifications] = useState(false);
  const [pushStatus, setPushStatus] = useState<'idle' | 'granted' | 'denied' | 'unsupported'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    if (Notification.permission === 'granted') return 'granted';
    if (Notification.permission === 'denied') return 'denied';
    return 'idle';
  });

  const heroSrc = settings?.heroImageUrl || '/src/assets/images/khatu_shyam_hero_1798568970427.jpg';
  const showTelegramCard = settings?.telegramEnabled ?? true;
  const liveJoinedCount = stats.totalRegistered;
  const unreadCount = notifications.filter((n) => !n.read).length;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await onVerify(accessCode);
  };

  const handleToggleNotifications = () => {
    setShowNotifications((prev) => {
      const next = !prev;
      if (next && unreadCount > 0) {
        onMarkAllNotificationsRead();
      }
      return next;
    });
  };

  const handleEnableBrowserAlerts = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setPushStatus('unsupported');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      setPushStatus(perm === 'granted' ? 'granted' : 'denied');
    } catch {
      setPushStatus('denied');
    }
  };

  const telegramCardInner = (
    <>
      <span
        aria-hidden="true"
        className="absolute top-0 left-3 right-3 h-[3px] rounded-full bg-gradient-to-r from-[#EC4899] via-[#F8FAFC] to-[#A3E635]"
      />
      <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-[#06090F] border border-cyan-400/35 shadow-[0_0_24px_rgba(34,211,238,0.22)] flex items-center justify-center shrink-0">
        <Send className="w-5 h-5 sm:w-6 sm:h-6 text-cyan-400" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-base sm:text-lg font-extrabold text-white tracking-tight truncate">
          {settings?.telegramTitle || 'Join Our Telegram'}
        </div>
        <div className="mt-0.5 flex items-center gap-2 text-xs sm:text-[13px] font-mono font-semibold tracking-[0.14em] text-[#CBD5E1] uppercase tabular-nums">
          <span
            aria-hidden="true"
            className="w-2.5 h-2.5 rounded-full bg-[#65A30D] shadow-[0_0_8px_rgba(132,204,22,0.75)] animate-pulse shrink-0"
          />
          <span className="truncate">{liveJoinedCount.toLocaleString()} JOINED</span>
        </div>
      </div>
      <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[#1C212A] group-hover:bg-white/[0.16] border border-white/[0.14] flex items-center justify-center text-white shrink-0 transition-all group-hover:translate-x-0.5">
        <ArrowRight className="w-4 h-4 sm:w-5 sm:h-5" />
      </div>
    </>
  );

  return (
    <div className="min-h-dvh ksl-ambient-bg flex flex-col justify-between relative overflow-x-hidden">
      {/* Clean Top Bar: Notification Bell (Left) + Install App Button (Right) — Admin Panel Separated */}
      <header className="w-full max-w-6xl mx-auto px-4 sm:px-8 pt-5 pb-2 flex items-center justify-between gap-4 relative z-20">
        <button
          type="button"
          onClick={handleToggleNotifications}
          aria-label="Open notifications"
          className="relative w-10 h-10 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-[#F5B942]/28 flex items-center justify-center text-[#FFE7B3] transition-colors cursor-pointer shrink-0"
        >
          <Bell className="w-5 h-5 text-[#F5B942]" />
          {unreadCount > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#FF5A52] text-white text-[10px] font-bold flex items-center justify-center shadow-[0_0_10px_rgba(255,90,82,0.8)]">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </button>

        <PWAInstallButton />
      </header>

      {/* Main Hero Section */}
      <main className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-3 sm:py-6 flex-1 flex flex-col lg:grid lg:grid-cols-12 lg:gap-12 lg:items-center relative z-10">
        {/* Title ABOVE Banner + Devotional Hero Artwork */}
        <div className="lg:col-span-6 flex flex-col items-center justify-center mb-6 lg:mb-0">
          <h1
            className="mb-5 sm:mb-6 text-center text-[clamp(1.6rem,4.5vw,2.6rem)] font-bold leading-[1.12] tracking-[0.06em] text-transparent bg-clip-text bg-gradient-to-r from-[#FFE7B3] via-[#F5B942] to-[#FF7A1A]"
            style={{ fontFamily: 'var(--font-display)', textWrap: 'balance' }}
          >
            {settings?.appName || 'KHATU SHYAM LEARNING'}
          </h1>

          <div className="relative w-[224px] h-[224px] sm:w-[286px] sm:h-[286px] lg:w-[360px] lg:h-[360px] flex items-center justify-center">
            {/* Layered divine orange/gold/pink halo glow */}
            <div
              aria-hidden="true"
              className="absolute -inset-6 rounded-full ksl-aura-ring blur-3xl opacity-75"
              style={{
                background:
                  'conic-gradient(from 40deg, rgba(255,107,26,0.52), rgba(245,185,66,0.46), rgba(232,76,136,0.45), rgba(255,107,26,0.52))',
              }}
            />
            <div
              aria-hidden="true"
              className="absolute -inset-1 rounded-full border border-[#F5B942]/35 shadow-[0_0_50px_rgba(255,107,26,0.34),inset_0_0_30px_rgba(232,76,136,0.22)]"
            />
            <div className="relative w-full h-full rounded-full overflow-hidden bg-[#060507] border-2 border-[#FF6B1A]/60 shadow-[0_24px_60px_rgba(0,0,0,0.95)]">
              {!heroFailed ? (
                <img
                  src={heroSrc}
                  alt="Shree Khatu Shyam Ji in devotional dancing pose"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroFailed(true)}
                  className="w-full h-full object-cover object-center scale-[1.03]"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-gradient-to-b from-[#2b1409] via-[#120b12] to-[#060507] text-[#F5B942]">
                  <ShieldCheck className="w-16 h-16" />
                </div>
              )}
            </div>
          </div>

          <p className="mt-5 text-[11px] sm:text-xs tracking-[0.22em] text-[#F5B942]/90 font-medium text-center uppercase">
            Jai Shree Shyam · Hare Ka Sahara
          </p>
        </div>

        {/* Access Card — Join Our Telegram Placed Directly Inside Where Private VIP Text Was */}
        <div className="lg:col-span-6 w-full max-w-md mx-auto lg:max-w-none">
          <div className="ksl-panel rounded-3xl overflow-hidden relative">
            {/* Thin VIP top light bar */}
            <div className="ksl-vip-strip h-[3px] w-full" />

            <div className="p-5 sm:p-8">
              {/* Join Our Telegram Live Card */}
              {showTelegramCard && (
                <div className="mb-5">
                  {settings?.telegramConfigured ? (
                    <a
                      href="/api/telegram/launch"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group relative flex items-center gap-3.5 sm:gap-4 rounded-[22px] bg-[#0B0E14] border border-white/[0.16] hover:border-white/[0.28] px-4 py-3.5 sm:px-5 sm:py-4 overflow-hidden shadow-[0_14px_38px_rgba(0,0,0,0.72)] transition-all duration-200 hover:-translate-y-0.5"
                    >
                      {telegramCardInner}
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        setTgNotice('Telegram link will be active once added in the Admin Panel.')
                      }
                      className="w-full text-left group relative flex items-center gap-3.5 sm:gap-4 rounded-[22px] bg-[#0B0E14] border border-white/[0.16] hover:border-white/[0.28] px-4 py-3.5 sm:px-5 sm:py-4 overflow-hidden shadow-[0_14px_38px_rgba(0,0,0,0.72)] transition-all duration-200 cursor-pointer"
                    >
                      {telegramCardInner}
                    </button>
                  )}
                  {tgNotice && !settings?.telegramConfigured && (
                    <p className="mt-2 text-center text-[11px] text-[#A89786]">{tgNotice}</p>
                  )}
                </div>
              )}

              {/* Real-Time Member Statistics */}
              <div className="grid grid-cols-3 gap-3 mb-5 text-center">
                <div className="py-2.5 px-2 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                  <div className="text-lg sm:text-xl font-semibold text-[#FFF4E0] font-mono tabular-nums">
                    {stats.totalRegistered}
                  </div>
                  <div className="text-[11px] text-[#A89786] mt-0.5">Registered</div>
                </div>
                <div className="py-2.5 px-2 rounded-xl bg-white/[0.03] border border-[#F5B942]/18">
                  <div className="text-lg sm:text-xl font-semibold text-[#F5B942] font-mono tabular-nums">
                    {stats.totalApproved}
                  </div>
                  <div className="text-[11px] text-[#A89786] mt-0.5">Approved</div>
                </div>
                <div className="py-2.5 px-2 rounded-xl bg-white/[0.03] border border-[#E84C88]/22">
                  <div className="text-lg sm:text-xl font-semibold text-[#FF7AB0] font-mono tabular-nums">
                    {stats.totalActive}
                  </div>
                  <div className="text-[11px] text-[#A89786] mt-0.5">Active Now</div>
                </div>
              </div>

              {approvedMemberName && onOpenStore && (
                <button
                  type="button"
                  onClick={onOpenStore}
                  className="w-full mb-4 h-12 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-semibold tracking-[0.06em] flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-[0_8px_24px_rgba(16,185,129,0.28)]"
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>OPEN MY STORE ({approvedMemberName})</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              )}

              {/* Access Code Form */}
              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="ksl-access-code"
                    className="block text-xs font-medium text-[#D8C7B2] mb-2"
                  >
                    Access Code
                  </label>
                  <input
                    id="ksl-access-code"
                    type="text"
                    value={accessCode}
                    onChange={(e) => onAccessCodeChange(e.target.value.toUpperCase())}
                    placeholder="Enter access code"
                    autoComplete="off"
                    className="w-full h-12 sm:h-13 px-4 rounded-xl bg-[#070509] border border-[#F5B942]/30 text-[#FFF5E4] font-mono text-base tracking-[0.14em] placeholder:text-[#6B5D52] placeholder:tracking-normal focus:outline-none focus:border-[#FF6B1A] focus:ring-2 focus:ring-[#FF6B1A]/30 transition-all"
                  />
                  {verifyError && (
                    <p className="mt-2 text-xs text-[#FF8FA3] font-medium">{verifyError}</p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={verifying}
                  className="w-full h-12 sm:h-13 rounded-xl ksl-btn-primary text-[#FFFDF8] font-semibold text-sm tracking-[0.08em] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  {verifying ? 'Verifying...' : 'VERIFY ACCESS CODE'}
                  {!verifying && <ArrowRight className="w-4 h-4" />}
                </button>
              </form>

              {/* Secondary Actions */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
                <button
                  type="button"
                  onClick={onCheckStatus}
                  className="h-12 px-4 rounded-xl bg-[#161118] hover:bg-[#201721] border border-[#F5B942]/24 text-[#F5E4C8] text-xs sm:text-sm font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <SearchCheck className="w-4 h-4 text-[#F5B942]" />
                  CHECK MY STATUS
                </button>

                <button
                  type="button"
                  onClick={onEnterDemo}
                  className="h-12 px-4 rounded-xl bg-[#4B0D16] hover:bg-[#64121E] border border-[#991B1B]/80 text-[#FFE4E6] text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap shadow-[0_6px_22px_rgba(127,29,29,0.48)]"
                >
                  <Eye className="w-4 h-4 text-[#FCA5A5]" />
                  DEMO PREVIEW
                </button>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Quiet Footer */}
      <footer className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-5 text-center text-xs text-[#7D6D62] relative z-10">
        <span>{settings?.appName || 'KHATU SHYAM LEARNING'}</span>
      </footer>

      {/* Notifications Drawer / Modal */}
      {showNotifications && (
        <div
          className="fixed inset-0 z-[75] flex items-start justify-start p-4 pt-16 bg-black/75 backdrop-blur-sm"
          onClick={() => setShowNotifications(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm ksl-panel rounded-2xl overflow-hidden shadow-2xl ksl-modal-rise"
          >
            <div className="ksl-vip-strip h-[3px] w-full" />
            <div className="px-4 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#F5B942]" />
                <h2 className="text-sm font-bold text-[#FFE7B3]">Notifications</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowNotifications(false)}
                aria-label="Close notifications"
                className="w-8 h-8 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-[#CBBBA7] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-[55dvh] overflow-y-auto divide-y divide-white/[0.06]">
              {notifications.length > 0 ? (
                notifications.map((n) => (
                  <div key={n.id} className="p-4 text-left space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#FFF4E0]">{n.title}</span>
                      <span className="text-[10px] font-mono text-[#8A7B6F] shrink-0">
                        {n.time}
                      </span>
                    </div>
                    <p className="text-xs text-[#CBBBA7] leading-relaxed">{n.message}</p>
                  </div>
                ))
              ) : (
                <div className="p-6 text-center text-xs text-[#9E8E80]">
                  No notifications yet. Live updates will appear here.
                </div>
              )}
            </div>

            {pushStatus === 'idle' && (
              <div className="p-3.5 border-t border-white/[0.08] bg-white/[0.02]">
                <button
                  type="button"
                  onClick={() => void handleEnableBrowserAlerts()}
                  className="w-full h-10 rounded-xl bg-[#1A130C] hover:bg-[#281C11] border border-[#F5B942]/35 text-[#FFE7B3] text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Bell className="w-3.5 h-3.5 text-[#F5B942]" />
                  Enable Live Alerts on Device
                </button>
              </div>
            )}
            {pushStatus === 'granted' && (
              <div className="px-4 py-2.5 border-t border-white/[0.08] text-[11px] text-emerald-400 text-center">
                Live browser alerts are enabled
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
