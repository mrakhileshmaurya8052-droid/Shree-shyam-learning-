import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { HomeView, type AppNotification } from './components/HomeView.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { PaymentFlowView } from './components/PaymentFlowView.tsx';
import { StatusCheckModal } from './components/StatusCheckModal.tsx';
import { StoreView } from './components/StoreView.tsx';
import { apiRequest } from './lib/api.ts';
import { getVisitorId } from './lib/device.ts';
import type {
  LiveStats,
  MemberRecord,
  PublicSettings,
  PublicStoreItem,
} from './types/app.ts';

type AppRoute = 'home' | 'payment' | 'demo' | 'store' | 'admin';

const INITIAL_STATS: LiveStats = {
  totalRegistered: 0,
  totalApproved: 0,
  totalPending: 0,
  totalRejected: 0,
  totalBlocked: 0,
  totalActive: 1,
};

function readInitialRoute(): AppRoute {
  const path = window.location.pathname.toLowerCase();
  if (path.startsWith('/admin')) return 'admin';
  if (path.startsWith('/demo')) return 'demo';
  return 'home';
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(readInitialRoute);
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [stats, setStats] = useState<LiveStats>(INITIAL_STATS);
  const [accessCode, setAccessCode] = useState('POOJA8528');
  const [verifiedCode, setVerifiedCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState('');

  // Member session kept strictly in memory (never localStorage).
  const [member, setMember] = useState<MemberRecord | null>(null);
  const [memberToken, setMemberToken] = useState<string | null>(null);
  const [storeItems, setStoreItems] = useState<PublicStoreItem[]>([]);
  const [demoItems, setDemoItems] = useState<PublicStoreItem[]>([]);
  const [showStatusModal, setShowStatusModal] = useState(false);
  const [approvalBanner, setApprovalBanner] = useState('');
  const [notifications, setNotifications] = useState<AppNotification[]>([
    {
      id: 'welcome',
      title: 'Welcome to KHATU SHYAM LEARNING',
      message: 'Live approvals, new batches, and store updates will appear here in real time.',
      time: 'Now',
      read: false,
    },
  ]);
  const memberTokenRef = useRef<string | null>(null);
  const sessionCheckedRef = useRef(false);

  const pushNotification = useCallback((title: string, message: string) => {
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setNotifications((prev) => [
      {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title,
        message,
        time,
        read: false,
      },
      ...prev.slice(0, 19),
    ]);
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification(title, { body: message, icon: '/pwa-192x192.png' });
      } catch {
        // Ignore restricted notification context
      }
    }
  }, []);

  useEffect(() => {
    memberTokenRef.current = memberToken;
  }, [memberToken]);

  const navigate = useCallback((next: AppRoute) => {
    setRoute(next);
    const targetPath =
      next === 'admin'
        ? '/admin'
        : next === 'demo'
          ? '/demo'
          : next === 'store'
            ? '/store'
            : next === 'payment'
              ? '/verify'
              : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
  }, []);

  useEffect(() => {
    const onPop = () => setRoute(readInitialRoute());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Load public configuration & prefilled code
  const loadPublicConfig = useCallback(async () => {
    try {
      const cfg = await apiRequest<PublicSettings>('/api/config/public', {
        includeDevice: false,
      });
      setSettings(cfg);
      setStats(cfg.stats);
      if (cfg.defaultAccessCodePrefill) {
        setAccessCode((prev) => prev || cfg.defaultAccessCodePrefill);
      }
    } catch {
      // Keep graceful defaults
    }
  }, []);

  const loadDemoStore = useCallback(async () => {
    try {
      const res = await apiRequest<{ items: PublicStoreItem[]; settings: PublicSettings }>(
        '/api/store/demo',
        { includeDevice: false },
      );
      setDemoItems(res.items);
      setSettings(res.settings);
      setStats(res.settings.stats);
    } catch {
      // Ignore error
    }
  }, []);

  const loadMemberStore = useCallback(async (token: string) => {
    try {
      const res = await apiRequest<{
        member: MemberRecord;
        items: PublicStoreItem[];
        settings: PublicSettings;
      }>('/api/store/catalog', { token });
      setMember(res.member);
      setStoreItems(res.items);
      setSettings(res.settings);
      setStats(res.settings.stats);
      navigate('store');
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Unable to open store.');
    }
  }, [navigate]);

  useEffect(() => {
    void loadPublicConfig();
    if (route === 'demo') {
      void loadDemoStore();
    }
  }, [loadPublicConfig, loadDemoStore, route]);

  // Automatically enter the store on launch/refresh if this device has an approved session
  useEffect(() => {
    if (sessionCheckedRef.current || route === 'admin' || route === 'demo') return;
    sessionCheckedRef.current = true;

    let active = true;
    (async () => {
      try {
        const res = await apiRequest<{
          authenticated: boolean;
          member?: MemberRecord;
          memberToken?: string;
        }>('/api/member/session');
        if (!active || !res.authenticated || !res.member || !res.memberToken) return;
        setMember(res.member);
        setMemberToken(res.memberToken);
        memberTokenRef.current = res.memberToken;
        if (res.member.status === 'approved') {
          await loadMemberStore(res.memberToken);
        }
      } catch {
        // Stay gracefully on Home screen so Check My Status / Verify remain available
      }
    })();

    return () => {
      active = false;
    };
  }, [route, loadMemberStore]);

  // Real-time Server-Sent Events (deduplicated live counts + instant approval push!)
  useEffect(() => {
    const visitorId = getVisitorId();
    const memberParam = member?.id ? `&memberId=${encodeURIComponent(member.id)}` : '';
    const source = new EventSource(`/api/events?clientId=${encodeURIComponent(visitorId)}${memberParam}`);

    source.addEventListener('stats:update', (event) => {
      try {
        const next = JSON.parse((event as MessageEvent).data) as LiveStats;
        setStats(next);
      } catch {
        // Ignore malformed frame
      }
    });

    source.addEventListener('member:updated', (event) => {
      try {
        const updated = JSON.parse((event as MessageEvent).data) as MemberRecord;
        setMember(updated);
        const activeToken = memberTokenRef.current;
        if (updated.status === 'approved' && activeToken) {
          setApprovalBanner('Your membership has been approved. Store unlocked!');
          pushNotification('Membership Approved', 'Your store access is now unlocked.');
          void loadMemberStore(activeToken);
          window.setTimeout(() => setApprovalBanner(''), 4500);
        } else if (updated.status === 'blocked') {
          setStoreItems([]);
          pushNotification('Account Notice', 'Your account access was updated.');
          navigate('payment');
        }
      } catch {
        // Ignore malformed frame
      }
    });

    source.addEventListener('store:updated', () => {
      void loadPublicConfig();
      pushNotification('Store Updated', 'New apps, batches, or settings have been updated.');
      if (route === 'demo') void loadDemoStore();
      if (route === 'store' && memberToken) void loadMemberStore(memberToken);
    });

    return () => {
      source.close();
    };
  }, [member?.id, memberToken, route, loadPublicConfig, loadDemoStore, loadMemberStore, navigate, pushNotification]);

  const handleVerifyAccessCode = async (rawCode: string) => {
    setVerifyError('');
    if (member?.status === 'approved' && memberToken) {
      await loadMemberStore(memberToken);
      return;
    }
    setVerifying(true);
    try {
      const res = await apiRequest<{
        valid: boolean;
        code: string;
        paymentQrUrl: string;
        paymentInstructions: string;
        membershipFeeLabel: string;
      }>('/api/access/verify', {
        method: 'POST',
        includeDevice: false,
        body: JSON.stringify({ code: rawCode.trim().toUpperCase() }),
      });
      setVerifiedCode(res.code);
      setSettings((prev) =>
        prev
          ? {
              ...prev,
              paymentQrUrl: res.paymentQrUrl,
              paymentInstructions: res.paymentInstructions,
              membershipFeeLabel: res.membershipFeeLabel,
            }
          : prev,
      );
      navigate('payment');
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Invalid access code.');
    } finally {
      setVerifying(false);
    }
  };

  const handleEnterDemo = async () => {
    await loadDemoStore();
    navigate('demo');
  };

  const handleMemberAuthenticated = (nextMember: MemberRecord, token: string) => {
    setShowStatusModal(false);
    setMember(nextMember);
    setMemberToken(token);
    if (nextMember.status === 'approved') {
      void loadMemberStore(token);
    } else {
      navigate('payment');
    }
  };

  const handleRefreshMemberStatus = async () => {
    if (!memberToken) return;
    try {
      const res = await apiRequest<{ member: MemberRecord }>('/api/member/me', {
        token: memberToken,
      });
      setMember(res.member);
      if (res.member.status === 'approved') {
        await loadMemberStore(memberToken);
      }
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Status check failed.');
      setMember(null);
      setMemberToken(null);
      navigate('home');
    }
  };

  // Silent Anti-Copy & Inspect Shield on student views (never blocks /admin)
  const antiCopyOn = settings?.powerControls?.antiCopyEnabled ?? true;
  useEffect(() => {
    if (route === 'admin' || !antiCopyOn) return;
    const blockEvent = (e: Event) => {
      e.preventDefault();
    };
    const blockKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (
        e.key === 'F12' ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && (key === 'i' || key === 'j' || key === 'c')) ||
        ((e.ctrlKey || e.metaKey) && key === 'u')
      ) {
        e.preventDefault();
      }
    };
    document.addEventListener('contextmenu', blockEvent);
    document.addEventListener('copy', blockEvent);
    document.addEventListener('cut', blockEvent);
    document.addEventListener('keydown', blockKey);
    return () => {
      document.removeEventListener('contextmenu', blockEvent);
      document.removeEventListener('copy', blockEvent);
      document.removeEventListener('cut', blockEvent);
      document.removeEventListener('keydown', blockKey);
    };
  }, [route, antiCopyOn]);

  const maintenanceOn = Boolean(settings?.powerControls?.maintenanceMode);

  if (maintenanceOn && route !== 'admin') {
    return (
      <div className="min-h-dvh ksl-ambient-bg flex items-center justify-center p-6 text-center">
        <div className="max-w-md w-full ksl-panel rounded-3xl overflow-hidden">
          <div className="ksl-vip-strip h-[3px] w-full" />
          <div className="p-8 space-y-4">
            <h1
              className="text-2xl font-bold text-[#FFE7B3]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Under Maintenance
            </h1>
            <p className="text-sm text-[#CBBBA7] leading-relaxed">
              {settings?.appName || 'KHATU SHYAM LEARNING'} is currently undergoing a quick upgrade. Please check back in a few minutes.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      {approvalBanner && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[60] px-5 py-2.5 rounded-xl bg-emerald-950/95 border border-emerald-400/50 text-emerald-200 text-xs font-semibold shadow-2xl">
          {approvalBanner}
        </div>
      )}

      {route === 'home' && (
        <HomeView
          settings={settings}
          stats={stats}
          accessCode={accessCode}
          onAccessCodeChange={(v) => {
            setAccessCode(v);
            setVerifyError('');
          }}
          onVerify={handleVerifyAccessCode}
          onCheckStatus={() => setShowStatusModal(true)}
          onEnterDemo={handleEnterDemo}
          notifications={notifications}
          onMarkAllNotificationsRead={() =>
            setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
          }
          approvedMemberName={member?.status === 'approved' ? member.name : null}
          onOpenStore={
            member?.status === 'approved' && memberToken
              ? () => void loadMemberStore(memberToken)
              : undefined
          }
          verifying={verifying}
          verifyError={verifyError}
        />
      )}

      {route === 'payment' && (
        <PaymentFlowView
          accessCode={verifiedCode || accessCode}
          settings={settings}
          pendingMember={member}
          onBackHome={() => navigate('home')}
          onSubmitted={(nextMember, token) => {
            setMember(nextMember);
            setMemberToken(token);
          }}
          onRefreshStatus={handleRefreshMemberStatus}
          onExistingAuthenticated={handleMemberAuthenticated}
        />
      )}

      {route === 'demo' && (
        <StoreView
          demoMode
          items={demoItems}
          settings={settings}
          stats={stats}
          member={null}
          memberToken={null}
          onExitStore={() => navigate('home')}
          onUnlockFromDemo={() => navigate('home')}
          onSessionRevoked={() => navigate('home')}
        />
      )}

      {route === 'store' && (
        <StoreView
          demoMode={false}
          items={storeItems}
          settings={settings}
          stats={stats}
          member={member}
          memberToken={memberToken}
          onExitStore={() => navigate('home')}
          onUnlockFromDemo={() => navigate('home')}
          onSessionRevoked={(msg) => {
            setVerifyError(msg);
            setMember(null);
            setMemberToken(null);
            setStoreItems([]);
            navigate('home');
          }}
        />
      )}

      {route === 'admin' && (
        <AdminDashboard
          liveStats={stats}
          onExitAdmin={() => navigate('home')}
        />
      )}

      {showStatusModal && (
        <StatusCheckModal
          onClose={() => setShowStatusModal(false)}
          onAuthenticated={handleMemberAuthenticated}
        />
      )}

      <OfflineIndicator />
    </>
  );
}
