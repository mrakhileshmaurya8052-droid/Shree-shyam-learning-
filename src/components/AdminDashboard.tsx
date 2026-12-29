import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  Eye,
  KeyRound,
  LayoutDashboard,
  Layers,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shield,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
  XCircle,
  Edit3,
  ExternalLink,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { readFileAsDataUrl } from '../lib/device.ts';
import { generateAutoThumbnailDataUrl } from '../lib/thumbnailGenerator.ts';
import { CategoryIcon, ResilientMedia } from './CategoryArt.tsx';
import { VERIFIED_CHECK_PRESETS, VerifiedCheck } from './VerifiedCheck.tsx';
import {
  STORE_CATEGORIES,
  type AccessCodeRecord,
  type AdminServerEntry,
  type AdminSettings,
  type AdminStoreItem,
  type LinkType,
  type LiveStats,
  type MemberRecord,
  type PowerControls,
  type StoreCategoryId,
} from '../types/app.ts';

type AdminTab = 'overview' | 'requests' | 'devices' | 'codes' | 'store' | 'settings';

interface AdminDashboardProps {
  liveStats: LiveStats;
  onExitAdmin: () => void;
}

const makeBlankServer = (num = 1): AdminServerEntry => ({
  id: `srv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}_${num}`,
  label: 'Server',
  subtitle: 'Ready · secure in-app player',
  linkType: 'website',
  active: true,
  targetUrl: '',
});

const EMPTY_ITEM_FORM = {
  id: '',
  category: 'app' as StoreCategoryId,
  title: '',
  subtitle: '',
  description: '',
  priceLabel: 'VIP Included',
  isVip: true,
  verifiedColor: '',
  featured: false,
  logoUrl: '',
  thumbnailUrl: '',
  mediaType: 'image' as 'image' | 'video',
  linkType: 'website' as LinkType,
  openMode: 'protected_viewer' as 'redirect' | 'protected_viewer',
  targetUrl: '',
  servers: [makeBlankServer(1)] as AdminServerEntry[],
};

export function AdminDashboard({ liveStats, onExitAdmin }: AdminDashboardProps) {
  const [authStatus, setAuthStatus] = useState<'loading' | 'unclaimed' | 'login' | 'authenticated'>('loading');
  const [authMode, setAuthMode] = useState<'env' | 'claimed' | 'unclaimed'>('unclaimed');
  const [passcodeInput, setPasscodeInput] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  // Admin session token held strictly in React memory (never localStorage).
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [toast, setToast] = useState('');

  // Overview state
  const [overviewStats, setOverviewStats] = useState<LiveStats>(liveStats);
  const [overviewMeta, setOverviewMeta] = useState<{
    totalItems: number;
    totalClicks: number;
    totalAccessCodes: number;
    categoryCounts: Record<string, number>;
    recentMembers: MemberRecord[];
  }>({
    totalItems: 0,
    totalClicks: 0,
    totalAccessCodes: 0,
    categoryCounts: {},
    recentMembers: [],
  });

  // Members / requests state
  const [members, setMembers] = useState<MemberRecord[]>([]);
  const [memberFilter, setMemberFilter] = useState<'all' | 'pending' | 'approved' | 'rejected' | 'blocked'>('all');
  const [memberSearch, setMemberSearch] = useState('');
  const [screenshotModalUrl, setScreenshotModalUrl] = useState('');
  const [rejectTarget, setRejectTarget] = useState<MemberRecord | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Access Codes state
  const [codes, setCodes] = useState<AccessCodeRecord[]>([]);
  const [newCode, setNewCode] = useState('');
  const [newCodeLabel, setNewCodeLabel] = useState('');
  const [newCodeMax, setNewCodeMax] = useState('1000');

  // Store Manager state
  const [storeCategory, setStoreCategory] = useState<'all' | StoreCategoryId>('app');
  const [storeItems, setStoreItems] = useState<AdminStoreItem[]>([]);
  const [editingItem, setEditingItem] = useState<typeof EMPTY_ITEM_FORM | null>(null);
  const [uploadingField, setUploadingField] = useState<string | null>(null);
  const [thumbThemeIdx, setThumbThemeIdx] = useState(0);
  const logoUploadRef = useRef<HTMLInputElement>(null);
  const thumbUploadRef = useRef<HTMLInputElement>(null);
  const apkUploadRef = useRef<HTMLInputElement>(null);
  const apkTargetIndexRef = useRef<number>(0);

  // Settings state
  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [newAdminPasscode, setNewAdminPasscode] = useState('');
  const heroImgRef = useRef<HTMLInputElement>(null);
  const payQrRef = useRef<HTMLInputElement>(null);
  const donateImgRef = useRef<HTMLInputElement>(null);
  const donateQrRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? '' : prev));
    }, 3200);
  }, []);

  useEffect(() => {
    setOverviewStats(liveStats);
  }, [liveStats]);

  // Initial auth mode check
  useEffect(() => {
    let active = true;
    apiRequest<{ configured: boolean; mode: 'env' | 'claimed' | 'unclaimed' }>('/api/admin/auth/status', {
      includeDevice: false,
    })
      .then((res) => {
        if (!active) return;
        setAuthMode(res.mode);
        setAuthStatus(res.configured ? 'login' : 'unclaimed');
      })
      .catch(() => {
        if (!active) return;
        setAuthStatus('login');
      });
    return () => {
      active = false;
    };
  }, []);

  const loadAllAdminData = useCallback(async (token: string) => {
    try {
      const [ov, reqs, cd, itms, cfg] = await Promise.all([
        apiRequest<{
          stats: LiveStats;
          totalItems: number;
          totalClicks: number;
          totalAccessCodes: number;
          categoryCounts: Record<string, number>;
          recentMembers: MemberRecord[];
        }>('/api/admin/overview', { token, includeDevice: false }),
        apiRequest<{ members: MemberRecord[]; stats: LiveStats }>(
          `/api/admin/requests?status=${memberFilter}&q=${encodeURIComponent(memberSearch)}`,
          { token, includeDevice: false },
        ),
        apiRequest<{ codes: AccessCodeRecord[] }>('/api/admin/access-codes', {
          token,
          includeDevice: false,
        }),
        apiRequest<{ items: AdminStoreItem[] }>('/api/admin/items?category=all', {
          token,
          includeDevice: false,
        }),
        apiRequest<AdminSettings>('/api/admin/settings', { token, includeDevice: false }),
      ]);

      setOverviewStats(ov.stats);
      setOverviewMeta({
        totalItems: ov.totalItems,
        totalClicks: ov.totalClicks,
        totalAccessCodes: ov.totalAccessCodes,
        categoryCounts: ov.categoryCounts,
        recentMembers: ov.recentMembers,
      });
      setMembers(reqs.members);
      setCodes(cd.codes);
      setStoreItems(itms.items);
      setSettings(cfg);
    } catch (err) {
      if (err instanceof Error && err.message.toLowerCase().includes('auth')) {
        setAdminToken(null);
        setAuthStatus('login');
      }
    }
  }, [memberFilter, memberSearch]);

  useEffect(() => {
    if (adminToken) {
      void loadAllAdminData(adminToken);
    }
  }, [adminToken, loadAllAdminData]);

  // Refetch members whenever filter/search changes
  useEffect(() => {
    if (!adminToken) return;
    const t = window.setTimeout(async () => {
      try {
        const res = await apiRequest<{ members: MemberRecord[]; stats: LiveStats }>(
          `/api/admin/requests?status=${memberFilter}&q=${encodeURIComponent(memberSearch)}`,
          { token: adminToken, includeDevice: false },
        );
        setMembers(res.members);
        setOverviewStats(res.stats);
      } catch {
        // Ignore transient filter error
      }
    }, 180);
    return () => window.clearTimeout(t);
  }, [adminToken, memberFilter, memberSearch]);

  const handleFirstRunSetup = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (passcodeInput.trim().length < 6) {
      setAuthError('Choose a passcode with at least 6 characters.');
      return;
    }
    if (passcodeInput.trim() !== confirmPasscode.trim()) {
      setAuthError('Passcodes do not match.');
      return;
    }
    setAuthBusy(true);
    try {
      const res = await apiRequest<{ token: string }>('/api/admin/auth/setup', {
        method: 'POST',
        includeDevice: false,
        body: JSON.stringify({ passcode: passcodeInput.trim() }),
      });
      setAdminToken(res.token);
      setAuthMode('claimed');
      setAuthStatus('authenticated');
      setPasscodeInput('');
      setConfirmPasscode('');
      showToast('Admin passcode claimed securely.');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Setup failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthBusy(true);
    try {
      const res = await apiRequest<{ token: string }>('/api/admin/auth/login', {
        method: 'POST',
        includeDevice: false,
        body: JSON.stringify({ passcode: passcodeInput.trim() }),
      });
      setAdminToken(res.token);
      setAuthStatus('authenticated');
      setPasscodeInput('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Invalid admin access code.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleUploadMedia = async (
    file: File | undefined,
    kind: string,
    onDone: (url: string, mediaType: 'image' | 'video') => void,
  ) => {
    if (!file || !adminToken) return;
    setUploadingField(kind);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await apiRequest<{ url: string; mediaType: 'image' | 'video' }>(
        '/api/admin/upload',
        {
          method: 'POST',
          token: adminToken,
          includeDevice: false,
          body: JSON.stringify({ dataUrl, kind }),
        },
      );
      onDone(res.url, res.mediaType);
      showToast('Media uploaded successfully.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploadingField(null);
    }
  };

  const handleUploadApk = async (file: File | undefined, serverIndex: number) => {
    if (!file || !adminToken) return;
    if (!/\.apk$/i.test(file.name)) {
      showToast('Please select a valid .apk file.');
      return;
    }
    const fieldKey = `apk_${serverIndex}`;
    setUploadingField(fieldKey);
    try {
      const response = await fetch('/api/admin/upload-apk', {
        method: 'POST',
        credentials: 'include',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/octet-stream',
          'X-Apk-Filename': encodeURIComponent(file.name),
        },
        body: file,
      });
      const data = (await response.json().catch(() => ({}))) as {
        url?: string;
        sizeBytes?: number;
        error?: string;
      };
      if (!response.ok || !data.url) {
        throw new Error(data.error || 'APK upload failed.');
      }
      const mb = ((data.sizeBytes || file.size) / (1024 * 1024)).toFixed(1);
      setEditingItem((prev) => {
        if (!prev) return prev;
        const nextServers = [...prev.servers];
        if (!nextServers[serverIndex]) return prev;
        nextServers[serverIndex] = {
          ...nextServers[serverIndex],
          targetUrl: data.url!,
          linkType: 'apk',
          subtitle: `Direct APK · ${mb} MB`,
        };
        return {
          ...prev,
          servers: nextServers,
          targetUrl: serverIndex === 0 ? data.url! : prev.targetUrl,
          linkType: serverIndex === 0 ? 'apk' : prev.linkType,
        };
      });
      showToast(`APK uploaded (${mb} MB) and linked to Server ${String(serverIndex + 1).padStart(2, '0')}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'APK upload failed.');
    } finally {
      setUploadingField(null);
      if (apkUploadRef.current) apkUploadRef.current.value = '';
    }
  };

  const handleAutoGenerateThumbnail = async () => {
    if (!adminToken || !editingItem) return;
    setUploadingField('autogen');
    try {
      const themeIndex = thumbThemeIdx;
      const { dataUrl, themeName } = await generateAutoThumbnailDataUrl({
        title: editingItem.title.trim() || 'PREMIUM VIP COURSE',
        subtitle: editingItem.subtitle.trim(),
        category: editingItem.category,
        priceLabel: editingItem.priceLabel.trim() || 'VIP INCLUDED',
        brandName: settings?.appName || 'KHATU SHYAM LEARNING',
        logoUrl: editingItem.logoUrl,
        verifiedColor: editingItem.verifiedColor,
        themeIndex,
      });
      const res = await apiRequest<{ url: string; mediaType: 'image' | 'video' }>(
        '/api/admin/upload',
        {
          method: 'POST',
          token: adminToken,
          includeDevice: false,
          body: JSON.stringify({ dataUrl, kind: 'thumb' }),
        },
      );
      setEditingItem((prev) =>
        prev ? { ...prev, thumbnailUrl: res.url, mediaType: 'image' } : prev,
      );
      setThumbThemeIdx((idx) => idx + 1);
      showToast(`Generated "${themeName}" thumbnail! Click again for next theme.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not auto-generate thumbnail.');
    } finally {
      setUploadingField(null);
    }
  };

  // Member actions
  const handleApprove = async (id: string) => {
    if (!adminToken) return;
    try {
      await apiRequest(`/api/admin/requests/${id}/approve`, {
        method: 'POST',
        token: adminToken,
        includeDevice: false,
      });
      showToast('Member approved and notified live.');
      void loadAllAdminData(adminToken);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Approval failed.');
    }
  };

  const handleConfirmReject = async () => {
    if (!adminToken || !rejectTarget) return;
    try {
      await apiRequest(`/api/admin/requests/${rejectTarget.id}/reject`, {
        method: 'POST',
        token: adminToken,
        includeDevice: false,
        body: JSON.stringify({ reason: rejectReason.trim() || 'Payment could not be verified.' }),
      });
      setRejectTarget(null);
      setRejectReason('');
      showToast('Request rejected.');
      void loadAllAdminData(adminToken);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Reject failed.');
    }
  };

  const handleTogglePowerControl = async (key: keyof PowerControls) => {
    if (!adminToken || !settings) return;
    const currentVal = settings.powerControls[key];
    const nextVal = !currentVal;
    const nextControls: PowerControls = {
      ...settings.powerControls,
      [key]: nextVal,
    };
    setSettings({ ...settings, powerControls: nextControls });
    try {
      const res = await apiRequest<{ powerControls: PowerControls }>(
        '/api/admin/power-controls',
        {
          method: 'PATCH',
          token: adminToken,
          includeDevice: false,
          body: JSON.stringify({ [key]: nextVal }),
        },
      );
      setSettings((prev) => (prev ? { ...prev, powerControls: res.powerControls } : prev));
      showToast(`Power control updated.`);
    } catch (err) {
      setSettings((prev) =>
        prev ? { ...prev, powerControls: { ...prev.powerControls, [key]: currentVal } } : prev,
      );
      showToast(err instanceof Error ? err.message : 'Failed to update power control.');
    }
  };

  const handleToggleBlock = async (member: MemberRecord) => {
    if (!adminToken) return;
    const nextBlocked = member.status !== 'blocked';
    try {
      await apiRequest(`/api/admin/members/${member.id}/block`, {
        method: 'POST',
        token: adminToken,
        includeDevice: false,
        body: JSON.stringify({ blocked: nextBlocked }),
      });
      showToast(nextBlocked ? 'Member blocked.' : 'Member unblocked.');
      void loadAllAdminData(adminToken);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleResetDevice = async (id: string) => {
    if (!adminToken) return;
    try {
      await apiRequest(`/api/admin/members/${id}/reset-device`, {
        method: 'POST',
        token: adminToken,
        includeDevice: false,
      });
      showToast('Device binding reset. Member can verify on a new device.');
      void loadAllAdminData(adminToken);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Device reset failed.');
    }
  };

  // Access codes actions
  const handleCreateCode = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    try {
      await apiRequest('/api/admin/access-codes', {
        method: 'POST',
        token: adminToken,
        includeDevice: false,
        body: JSON.stringify({
          code: newCode.trim().toUpperCase(),
          label: newCodeLabel.trim() || 'VIP Access Code',
          maxUses: Number(newCodeMax) || 1000,
        }),
      });
      setNewCode('');
      setNewCodeLabel('');
      showToast('Access code added.');
      void loadAllAdminData(adminToken);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create code.');
    }
  };

  const handlePatchCode = async (id: string, patch: Partial<AccessCodeRecord>) => {
    if (!adminToken) return;
    try {
      await apiRequest(`/api/admin/access-codes/${id}`, {
        method: 'PATCH',
        token: adminToken,
        includeDevice: false,
        body: JSON.stringify(patch),
      });
      showToast('Access code updated.');
      void loadAllAdminData(adminToken);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update code.');
    }
  };

  const handleDeleteCode = async (id: string) => {
    if (!adminToken) return;
    try {
      await apiRequest(`/api/admin/access-codes/${id}`, {
        method: 'DELETE',
        token: adminToken,
        includeDevice: false,
      });
      showToast('Access code removed.');
      void loadAllAdminData(adminToken);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete code.');
    }
  };

  // Store Item save/delete
  const handleSaveItem = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminToken || !editingItem) return;
    try {
      const payload = { ...editingItem };
      if (editingItem.id) {
        await apiRequest(`/api/admin/items/${editingItem.id}`, {
          method: 'PATCH',
          token: adminToken,
          includeDevice: false,
          body: JSON.stringify(payload),
        });
        showToast('Store item updated.');
      } else {
        await apiRequest('/api/admin/items', {
          method: 'POST',
          token: adminToken,
          includeDevice: false,
          body: JSON.stringify(payload),
        });
        showToast('New store item added.');
      }
      setEditingItem(null);
      void loadAllAdminData(adminToken);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save item.');
    }
  };

  const handleDeleteItem = async (id: string) => {
    if (!adminToken) return;
    try {
      await apiRequest(`/api/admin/items/${id}`, {
        method: 'DELETE',
        token: adminToken,
        includeDevice: false,
      });
      showToast('Item deleted.');
      void loadAllAdminData(adminToken);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete item.');
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminToken || !settings) return;
    try {
      const updated = await apiRequest<AdminSettings>('/api/admin/settings', {
        method: 'PATCH',
        token: adminToken,
        includeDevice: false,
        body: JSON.stringify({
          ...settings,
          newAdminPasscode: newAdminPasscode.trim() || undefined,
        }),
      });
      setSettings(updated);
      setNewAdminPasscode('');
      showToast('Settings saved.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save settings.');
    }
  };

  // Auth Screens
  if (authStatus !== 'authenticated') {
    return (
      <div className="min-h-dvh ksl-ambient-bg flex items-center justify-center p-4">
        <div className="w-full max-w-md ksl-panel rounded-3xl overflow-hidden ksl-modal-rise">
          <div className="ksl-vip-strip h-[3px] w-full" />
          <div className="p-6 sm:p-8">
            <button
              type="button"
              onClick={onExitAdmin}
              className="text-xs text-[#CBBBA7] hover:text-[#F5B942] flex items-center gap-1.5 mb-5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to App
            </button>

            <div className="w-12 h-12 rounded-2xl bg-[#1F120A] border border-[#F5B942]/35 flex items-center justify-center text-[#F5B942] mb-4">
              <Shield className="w-6 h-6" />
            </div>

            <h1
              className="text-2xl font-bold text-[#FFE7B3]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {authStatus === 'unclaimed' ? 'Claim Admin Console' : 'Admin Access'}
            </h1>
            <p className="text-xs text-[#A89786] mt-1.5 leading-relaxed">
              {authStatus === 'unclaimed'
                ? 'First-run setup: create your private admin access code. It will be hashed on the server and locked after claiming.'
                : 'Enter your server-protected admin access code to open the management console.'}
            </p>

            {authStatus === 'loading' ? (
              <div className="py-10 text-center text-xs text-[#9E8E80]">Checking security state...</div>
            ) : authStatus === 'unclaimed' ? (
              <form onSubmit={handleFirstRunSetup} className="mt-6 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#D8C7B2] mb-1.5">
                    Create Admin Access Code
                  </label>
                  <input
                    type="password"
                    required
                    value={passcodeInput}
                    onChange={(e) => setPasscodeInput(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full h-12 px-4 rounded-xl bg-[#070509] border border-[#F5B942]/30 text-[#FFF5E4] text-sm focus:outline-none focus:border-[#FF6B1A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#D8C7B2] mb-1.5">
                    Confirm Access Code
                  </label>
                  <input
                    type="password"
                    required
                    value={confirmPasscode}
                    onChange={(e) => setConfirmPasscode(e.target.value)}
                    placeholder="Re-enter access code"
                    className="w-full h-12 px-4 rounded-xl bg-[#070509] border border-[#F5B942]/30 text-[#FFF5E4] text-sm focus:outline-none focus:border-[#FF6B1A]"
                  />
                </div>
                {authError && <p className="text-xs text-[#FF8FA3]">{authError}</p>}
                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full h-12 rounded-xl ksl-btn-primary text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {authBusy ? 'Saving...' : 'Claim & Open Admin Panel'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleLogin} className="mt-6 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#D8C7B2] mb-1.5">
                    Admin Access Code
                  </label>
                  <input
                    type="password"
                    required
                    value={passcodeInput}
                    onChange={(e) => setPasscodeInput(e.target.value)}
                    placeholder="Enter admin access code"
                    className="w-full h-12 px-4 rounded-xl bg-[#070509] border border-[#F5B942]/30 text-[#FFF5E4] text-sm focus:outline-none focus:border-[#FF6B1A]"
                  />
                </div>
                {authError && <p className="text-xs text-[#FF8FA3]">{authError}</p>}
                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full h-12 rounded-xl ksl-btn-primary text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {authBusy ? 'Verifying...' : 'Sign In to Admin Panel'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    );
  }

  const visibleStoreItems =
    storeCategory === 'all' ? storeItems : storeItems.filter((i) => i.category === storeCategory);

  const navItems: { id: AdminTab; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'requests', label: 'Approvals', icon: Users },
    { id: 'devices', label: 'Devices', icon: Smartphone },
    { id: 'codes', label: 'Access Codes', icon: KeyRound },
    { id: 'store', label: 'Store Manager', icon: Layers },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="min-h-dvh bg-[#060507] text-[#F5EFE6] flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="lg:w-64 shrink-0 bg-[#0A080C] border-b lg:border-b-0 lg:border-r border-[#F5B942]/14 flex flex-col">
        <div className="p-4 sm:p-5 flex items-center justify-between lg:block border-b border-white/[0.06]">
          <div>
            <div
              className="text-sm font-bold text-[#F5B942] tracking-wider"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              ADMIN CONSOLE
            </div>
            <div className="text-[11px] text-[#9E8E80] mt-0.5">KHATU SHYAM LEARNING</div>
          </div>
          <button
            type="button"
            onClick={onExitAdmin}
            className="lg:hidden h-9 px-3 rounded-lg bg-white/[0.05] text-xs text-[#D8C7B2] cursor-pointer"
          >
            App
          </button>
        </div>

        <nav className="flex lg:flex-col gap-1 p-2.5 overflow-x-auto no-scrollbar flex-1">
          {navItems.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`h-10 px-3 rounded-xl text-xs font-medium flex items-center gap-2.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#FF6B1A]/18 text-[#FFE7B3] border border-[#FF6B1A]/40'
                    : 'text-[#A89786] hover:text-white hover:bg-white/[0.04]'
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? 'text-[#FF6B1A]' : ''}`} />
                <span>{tab.label}</span>
                {tab.id === 'requests' && overviewStats.totalPending > 0 && (
                  <span className="ml-auto font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#FF6B1A] text-white">
                    {overviewStats.totalPending}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="hidden lg:flex flex-col gap-2 p-4 border-t border-white/[0.06]">
          <button
            type="button"
            onClick={onExitAdmin}
            className="h-10 px-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] text-xs text-[#D8C7B2] flex items-center justify-center gap-2 cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            View Student App
          </button>
          <button
            type="button"
            onClick={() => {
              setAdminToken(null);
              setAuthStatus('login');
            }}
            className="h-10 px-3 rounded-xl bg-[#240f17] hover:bg-[#31131f] text-xs text-[#FF9EB2] flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1
              className="text-xl sm:text-2xl font-bold text-[#FFE7B3]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {navItems.find((n) => n.id === activeTab)?.label}
            </h1>
            <p className="text-xs text-[#9E8E80] mt-0.5">
              Real-time backend control · Hidden destination URLs never leave the server
            </p>
          </div>
          <button
            type="button"
            onClick={() => adminToken && void loadAllAdminData(adminToken)}
            className="h-10 px-3.5 rounded-xl bg-[#120E15] border border-white/[0.08] hover:border-[#F5B942]/35 text-xs text-[#E8D7C3] flex items-center gap-2 cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#F5B942]" />
            Refresh
          </button>
        </div>

        {/* OVERVIEW */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {[
                { label: 'Total Members', value: overviewStats.totalRegistered, color: 'text-[#FFF4E0]' },
                { label: 'Approved', value: overviewStats.totalApproved, color: 'text-emerald-400' },
                { label: 'Pending', value: overviewStats.totalPending, color: 'text-[#F5B942]' },
                { label: 'Rejected', value: overviewStats.totalRejected, color: 'text-[#FF8FA3]' },
                { label: 'Active Live', value: overviewStats.totalActive, color: 'text-[#FF7AB0]' },
                { label: 'Link Opens', value: overviewMeta.totalClicks, color: 'text-[#FF7A1A]' },
              ].map((stat) => (
                <div key={stat.label} className="ksl-panel rounded-2xl p-4">
                  <div className="text-[11px] text-[#9E8E80]">{stat.label}</div>
                  <div className={`text-2xl font-bold font-mono tabular-nums mt-1 ${stat.color}`}>
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>

            {/* ONE-TAP POWER CONTROLS (Matches User Screenshot!) */}
            {settings?.powerControls && (
              <section className="space-y-3">
                <h2 className="text-xs sm:text-sm font-bold tracking-[0.14em] text-[#F5B942] uppercase">
                  One-Tap Power Controls
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {(
                    [
                      {
                        key: 'entryGateEnabled',
                        title: 'Entry Gate & Payment Flow',
                        onDesc: 'Access Code → QR → Approval active',
                        offDesc: 'Entry gate paused for quick access',
                      },
                      {
                        key: 'deviceLockEnabled',
                        title: 'Device Fetch & Lock Bot',
                        onDesc: '1 Number ↔ 1 Device strictly locked',
                        offDesc: 'Multi-device login allowed temporarily',
                      },
                      {
                        key: 'blockExternalCommunities',
                        title: 'Block Telegram / WhatsApp',
                        onDesc: 'Community links blocked inside opened apps',
                        offDesc: 'External community links permitted',
                      },
                      {
                        key: 'maintenanceMode',
                        title: 'Maintenance Mode',
                        onDesc: 'Maintenance screen shown to students',
                        offDesc: 'App is Live for all students',
                      },
                      {
                        key: 'telegramStripEnabled',
                        title: 'Telegram Strip in App',
                        onDesc: 'Shows official Telegram CTA',
                        offDesc: 'Official Telegram CTA hidden in store',
                      },
                      {
                        key: 'antiCopyEnabled',
                        title: 'Silent Anti-Copy Shield',
                        onDesc: 'Silent anti-copy & inspect block ON (zero popups/overlays)',
                        offDesc: 'Copy & inspect restrictions paused',
                      },
                      {
                        key: 'smoothZeroOverlay',
                        title: 'Smooth Zero-Overlay Mode',
                        onDesc: 'No blackout screen, no popup & no watermark during use',
                        offDesc: 'Standard preview popups allowed',
                      },
                    ] as const
                  ).map((ctrl) => {
                    const isOn = Boolean(settings.powerControls[ctrl.key]);
                    return (
                      <button
                        key={ctrl.key}
                        type="button"
                        onClick={() => void handleTogglePowerControl(ctrl.key)}
                        className={`w-full rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-4 text-left transition-all cursor-pointer border ${
                          isOn
                            ? 'bg-gradient-to-r from-[#072619] via-[#061D14] to-[#051811] border-emerald-500/45 shadow-[0_8px_28px_-14px_rgba(16,185,129,0.45)]'
                            : 'bg-[#0C0A0E] border-white/[0.08] hover:border-white/[0.16]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-sm sm:text-base font-bold text-[#FFF4E0]">
                            {ctrl.title}
                          </div>
                          <div className="text-xs text-[#A9B8B0] mt-1 leading-snug">
                            {isOn ? ctrl.onDesc : ctrl.offDesc}
                          </div>
                        </div>
                        <span
                          className={`px-3.5 py-1 rounded-full text-xs font-bold tracking-wider whitespace-nowrap shrink-0 transition-colors ${
                            isOn
                              ? 'bg-[#10C480] text-[#041810] shadow-[0_0_16px_rgba(16,196,128,0.45)]'
                              : 'bg-[#262328] text-[#9A959E]'
                          }`}
                        >
                          {isOn ? 'ON' : 'OFF'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 ksl-panel rounded-2xl p-5">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-sm font-semibold text-[#FFE7B3]">Recent Member Requests</h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('requests')}
                    className="text-xs text-[#F5B942] hover:underline cursor-pointer"
                  >
                    Manage all
                  </button>
                </div>
                {overviewMeta.recentMembers.length === 0 ? (
                  <p className="text-xs text-[#8E7F72] py-8 text-center">
                    No student payment requests yet. Share access code POOJA8528 to start receiving registrations.
                  </p>
                ) : (
                  <div className="divide-y divide-white/[0.06]">
                    {overviewMeta.recentMembers.map((m) => (
                      <div key={m.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <div className="font-semibold text-[#FFF4E0] truncate">{m.name}</div>
                          <div className="text-[#9E8E80] font-mono">
                            {m.mobile} · {m.accessCodeUsed}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="uppercase text-[10px] font-semibold text-[#F5B942]">
                            {m.status}
                          </span>
                          {m.status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => handleApprove(m.id)}
                              className="h-8 px-2.5 rounded-lg bg-emerald-600/25 border border-emerald-500/40 text-emerald-300 font-medium cursor-pointer"
                            >
                              Approve
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 ksl-panel rounded-2xl p-5">
                <h2 className="text-sm font-semibold text-[#FFE7B3] mb-4">
                  Store Inventory ({overviewMeta.totalItems} items)
                </h2>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  {STORE_CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        setStoreCategory(cat.id);
                        setActiveTab('store');
                      }}
                      className="p-2.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06] flex items-center justify-between gap-2 text-left cursor-pointer"
                    >
                      <span className="truncate text-[#D8C7B2]">{cat.shortLabel}</span>
                      <span className="font-mono text-[#F5B942] tabular-nums">
                        {overviewMeta.categoryCounts[cat.id] || 0}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* REQUESTS & APPROVALS */}
        {activeTab === 'requests' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-3 justify-between">
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                {(['all', 'pending', 'approved', 'rejected', 'blocked'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setMemberFilter(st)}
                    className={`h-9 px-3.5 rounded-lg text-xs font-medium capitalize whitespace-nowrap cursor-pointer ${
                      memberFilter === st
                        ? 'bg-[#FF6B1A] text-white'
                        : 'bg-[#120E15] text-[#CBBBA7] border border-white/[0.06]'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
              <div className="relative sm:w-64">
                <Search className="w-4 h-4 text-[#9E8E80] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Search name, mobile..."
                  className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#0D0A10] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-[#FF6B1A]"
                />
              </div>
            </div>

            {members.length === 0 ? (
              <div className="ksl-panel rounded-2xl p-10 text-center text-xs text-[#9E8E80]">
                No member records match this filter.
              </div>
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {members.map((m) => (
                  <div key={m.id} className="ksl-panel rounded-2xl p-4 flex flex-col gap-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#FFF4E0]">{m.name}</div>
                        <div className="text-xs text-[#CBBBA7] font-mono mt-0.5">
                          {m.mobile} · Code: {m.accessCodeUsed}
                        </div>
                        <div className="text-[11px] text-[#8E7F72] mt-1">
                          Device: {m.deviceLabel} · {m.deviceBound ? 'Locked' : 'Unbound'}
                        </div>
                      </div>
                      <span
                        className={`text-[11px] font-semibold uppercase tracking-wider shrink-0 ${
                          m.status === 'approved'
                            ? 'text-emerald-400'
                            : m.status === 'pending'
                              ? 'text-[#F5B942]'
                              : 'text-[#FF7AB0]'
                        }`}
                      >
                        {m.status}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-white/[0.06]">
                      {m.screenshotUrl && (
                        <button
                          type="button"
                          onClick={() => setScreenshotModalUrl(m.screenshotUrl!)}
                          className="h-9 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-[#FFE7B3] flex items-center gap-1.5 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Screenshot
                        </button>
                      )}
                      {m.status !== 'approved' && m.status !== 'blocked' && (
                        <button
                          type="button"
                          onClick={() => handleApprove(m.id)}
                          className="h-9 px-3 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-500/40 text-xs text-emerald-300 flex items-center gap-1.5 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Approve
                        </button>
                      )}
                      {m.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => {
                            setRejectTarget(m);
                            setRejectReason('');
                          }}
                          className="h-9 px-3 rounded-lg bg-[#2a0f18] hover:bg-[#3a1522] border border-[#E84C88]/35 text-xs text-[#FF8FA3] flex items-center gap-1.5 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Reject
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleToggleBlock(m)}
                        className="h-9 px-3 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] text-xs text-[#D8C7B2] flex items-center gap-1.5 cursor-pointer"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        {m.status === 'blocked' ? 'Unblock' : 'Block'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleResetDevice(m.id)}
                        className="h-9 px-3 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] text-xs text-[#F5B942] flex items-center gap-1.5 cursor-pointer"
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                        Reset Device
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* DEVICES */}
        {activeTab === 'devices' && (
          <div className="ksl-panel rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/[0.08] text-[#9E8E80]">
                  <tr>
                    <th className="py-3 px-4 font-medium">Member</th>
                    <th className="py-3 px-4 font-medium">Mobile</th>
                    <th className="py-3 px-4 font-medium">Device</th>
                    <th className="py-3 px-4 font-medium">Binding</th>
                    <th className="py-3 px-4 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {members.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-[#8E7F72]">
                        No registered devices yet.
                      </td>
                    </tr>
                  ) : (
                    members.map((m) => (
                      <tr key={m.id} className="hover:bg-white/[0.02]">
                        <td className="py-3 px-4 font-medium text-[#FFF4E0]">{m.name}</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-[#CBBBA7]">{m.mobile}</td>
                        <td className="py-3 px-4 text-[#CBBBA7]">{m.deviceLabel}</td>
                        <td className="py-3 px-4 text-[#F5B942]">
                          {m.deviceBound ? 'Bound & Locked' : 'Unbound'}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => handleResetDevice(m.id)}
                            className="h-8 px-3 rounded-lg bg-[#1F150E] border border-[#F5B942]/30 text-[#F5B942] hover:bg-[#2C1D13] cursor-pointer"
                          >
                            Reset Device
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ACCESS CODES */}
        {activeTab === 'codes' && (
          <div className="space-y-5">
            <form onSubmit={handleCreateCode} className="ksl-panel rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <div>
                <label className="block text-[11px] text-[#9E8E80] mb-1">Access Code</label>
                <input
                  type="text"
                  required
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value.toUpperCase())}
                  placeholder="e.g. SHYAM2027"
                  className="w-full h-10 px-3 rounded-lg bg-[#070509] border border-white/[0.12] text-xs font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#9E8E80] mb-1">Label</label>
                <input
                  type="text"
                  value={newCodeLabel}
                  onChange={(e) => setNewCodeLabel(e.target.value)}
                  placeholder="Batch / campaign name"
                  className="w-full h-10 px-3 rounded-lg bg-[#070509] border border-white/[0.12] text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#9E8E80] mb-1">Max Uses</label>
                <input
                  type="number"
                  min={1}
                  value={newCodeMax}
                  onChange={(e) => setNewCodeMax(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-[#070509] border border-white/[0.12] text-xs font-mono text-white"
                />
              </div>
              <button
                type="submit"
                className="h-10 px-4 rounded-lg ksl-btn-primary text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add Code
              </button>
            </form>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {codes.map((c) => (
                <div key={c.id} className="ksl-panel rounded-2xl p-4 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="font-mono text-base font-bold text-[#F5B942]">{c.code}</div>
                    <div className="text-xs text-[#CBBBA7] truncate">{c.label}</div>
                    <div className="text-[11px] text-[#8E7F72] font-mono tabular-nums mt-1">
                      Used {c.usageCount} / {c.maxUses} · {c.active ? 'Active' : 'Disabled'}
                      {c.autoPrefill ? ' · Prefilled on Home' : ''}
                    </div>
                  </div>
                  <div className="flex flex-col gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handlePatchCode(c.id, { active: !c.active })}
                      className="h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-[#FFE7B3] cursor-pointer"
                    >
                      {c.active ? 'Disable' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePatchCode(c.id, { autoPrefill: true })}
                      className="h-8 px-2.5 rounded-lg bg-[#1F150E] border border-[#F5B942]/30 text-[11px] text-[#F5B942] cursor-pointer"
                    >
                      Set Prefill
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteCode(c.id)}
                      className="h-8 px-2.5 rounded-lg bg-[#2a0f18] text-[11px] text-[#FF8FA3] cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* STORE MANAGER (ALL 12 CATEGORIES) */}
        {activeTab === 'store' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
                <button
                  type="button"
                  onClick={() => setStoreCategory('all')}
                  className={`h-9 px-3 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                    storeCategory === 'all' ? 'bg-[#FF6B1A] text-white' : 'bg-[#120E15] text-[#CBBBA7]'
                  }`}
                >
                  All
                </button>
                {STORE_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setStoreCategory(cat.id)}
                    className={`h-9 px-3 rounded-lg text-xs font-medium whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                      storeCategory === cat.id
                        ? 'bg-[#FF6B1A] text-white'
                        : 'bg-[#120E15] text-[#CBBBA7]'
                    }`}
                  >
                    <CategoryIcon category={cat.id} className="w-3.5 h-3.5" />
                    {cat.shortLabel}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() =>
                  setEditingItem({
                    ...EMPTY_ITEM_FORM,
                    category: storeCategory === 'all' ? 'app' : storeCategory,
                    servers: [makeBlankServer(1)],
                  })
                }
                className="h-10 px-4 rounded-xl ksl-btn-primary text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add Item
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {visibleStoreItems.map((item) => {
                const srvCount = item.servers?.length || (item.targetUrl ? 1 : 0);
                return (
                <div key={item.id} className="ksl-panel rounded-2xl overflow-hidden flex flex-col">
                  <div className="flex items-center gap-3 p-4">
                    <div className="w-14 h-14 rounded-xl overflow-hidden bg-[#070509] border border-[#F5B942]/24 shrink-0">
                      <ResilientMedia
                        src={item.logoUrl || item.thumbnailUrl}
                        alt={item.title}
                        category={item.category}
                        className="w-full h-full"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-[#FFF4E0] flex items-center gap-1.5 min-w-0">
                        <span className="truncate">{item.title}</span>
                        <VerifiedCheck colorId={item.verifiedColor} size={15} />
                      </div>
                      <div className="text-[11px] text-[#9E8E80] truncate">
                        {item.category.replace('_', ' ').toUpperCase()} · {srvCount} {srvCount === 1 ? 'Server' : 'Servers'} · {item.clickCount || 0} opens
                      </div>
                      <div className="text-[11px] text-[#F5B942] truncate font-mono mt-0.5">
                        {item.targetUrl || 'No hidden link set'}
                      </div>
                    </div>
                  </div>
                  <div className="px-4 pb-3.5 flex gap-2 border-t border-white/[0.06] pt-3 mt-auto">
                    <button
                      type="button"
                      onClick={() =>
                        setEditingItem({
                          ...item,
                          verifiedColor: item.verifiedColor || '',
                          servers:
                            item.servers && item.servers.length > 0
                              ? item.servers.map((s) => ({ ...s }))
                              : [
                                  {
                                    ...makeBlankServer(1),
                                    linkType: item.linkType,
                                    targetUrl: item.targetUrl || '',
                                  },
                                ],
                        })
                      }
                      className="flex-1 h-9 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-[#FFE7B3] flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit &amp; Servers
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteItem(item.id)}
                      className="h-9 px-3 rounded-lg bg-[#2a0f18] hover:bg-[#3a1522] text-xs text-[#FF8FA3] flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                );
              })}
            </div>
          </div>
        )}

        {/* SETTINGS */}
        {activeTab === 'settings' && settings && (
          <form onSubmit={handleSaveSettings} className="space-y-6 max-w-3xl">
            {/* Front Hero Logo & App Title */}
            <div className="ksl-panel rounded-2xl p-5 space-y-4">
              <h2 className="text-sm font-semibold text-[#FFE7B3]">
                Front Hero Logo &amp; App Title
              </h2>
              <div className="flex flex-col sm:flex-row gap-4 items-start">
                <div className="w-24 h-24 rounded-full bg-[#070509] border-2 border-[#F5B942]/45 overflow-hidden flex items-center justify-center shrink-0">
                  <img
                    src={
                      settings.heroImageUrl ||
                      '/src/assets/images/khatu_shyam_hero_1798568970427.jpg'
                    }
                    alt="Front Hero Logo"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex-1 space-y-3 w-full">
                  <input
                    ref={heroImgRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e: ChangeEvent<HTMLInputElement>) =>
                      handleUploadMedia(e.target.files?.[0], 'hero', (url) =>
                        setSettings((s) => (s ? { ...s, heroImageUrl: url } : s)),
                      )
                    }
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => heroImgRef.current?.click()}
                      className="h-10 px-4 rounded-lg bg-[#1F150E] border border-[#F5B942]/35 text-xs text-[#F5B942] flex items-center gap-2 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {uploadingField === 'hero' ? 'Uploading...' : 'Upload Hero Logo'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSettings((s) =>
                          s
                            ? {
                                ...s,
                                heroImageUrl:
                                  '/src/assets/images/khatu_shyam_hero_1798568970427.jpg',
                              }
                            : s,
                        )
                      }
                      className="h-10 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-[#CBBBA7] cursor-pointer"
                    >
                      Reset Default
                    </button>
                  </div>
                  <input
                    type="text"
                    value={settings.appName}
                    onChange={(e) => setSettings({ ...settings, appName: e.target.value })}
                    placeholder="App Name (e.g. KHATU SHYAM LEARNING)"
                    className="w-full h-10 px-3 rounded-lg bg-[#070509] border border-white/[0.12] text-xs text-white"
                  />
                  <p className="text-[11px] text-[#9E8E80]">
                    Save settings below to update Shree Khatu Shyam Ji front logo and app name live.
                  </p>
                </div>
              </div>
            </div>

            {/* Payment QR */}
            <div className="ksl-panel rounded-2xl p-5 space-y-4">
              <h2 className="text-sm font-semibold text-[#FFE7B3]">Payment QR &amp; Instructions</h2>
              <div className="flex flex-col sm:flex-row gap-4 items-start">
                <div className="w-28 h-28 rounded-xl bg-[#070509] border border-[#F5B942]/24 overflow-hidden flex items-center justify-center shrink-0">
                  {settings.paymentQrUrl ? (
                    <img src={settings.paymentQrUrl} alt="Payment QR" className="w-full h-full object-contain bg-white p-1" />
                  ) : (
                    <span className="text-[10px] text-[#7D6D62] text-center p-2">No QR uploaded</span>
                  )}
                </div>
                <div className="flex-1 space-y-3 w-full">
                  <input
                    ref={payQrRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e: ChangeEvent<HTMLInputElement>) =>
                      handleUploadMedia(e.target.files?.[0], 'payqr', (url) =>
                        setSettings((s) => (s ? { ...s, paymentQrUrl: url } : s)),
                      )
                    }
                  />
                  <button
                    type="button"
                    onClick={() => payQrRef.current?.click()}
                    className="h-10 px-4 rounded-lg bg-[#1F150E] border border-[#F5B942]/35 text-xs text-[#F5B942] flex items-center gap-2 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingField === 'payqr' ? 'Uploading...' : 'Upload Payment QR'}
                  </button>
                  <input
                    type="text"
                    value={settings.membershipFeeLabel}
                    onChange={(e) => setSettings({ ...settings, membershipFeeLabel: e.target.value })}
                    placeholder="Fee label (e.g. ₹199 One-Time VIP Pass)"
                    className="w-full h-10 px-3 rounded-lg bg-[#070509] border border-white/[0.12] text-xs text-white"
                  />
                  <textarea
                    rows={3}
                    value={settings.paymentInstructions}
                    onChange={(e) => setSettings({ ...settings, paymentInstructions: e.target.value })}
                    className="w-full p-3 rounded-lg bg-[#070509] border border-white/[0.12] text-xs text-white"
                  />
                </div>
              </div>
            </div>

            {/* Donation Settings */}
            <div className="ksl-panel rounded-2xl p-5 space-y-4">
              <h2 className="text-sm font-semibold text-[#FFE7B3]">Shree Shyam Donation Settings</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={settings.donationTitle}
                  onChange={(e) => setSettings({ ...settings, donationTitle: e.target.value })}
                  placeholder="Donation title"
                  className="h-10 px-3 rounded-lg bg-[#070509] border border-white/[0.12] text-xs text-white"
                />
                <input
                  type="text"
                  value={settings.donationButtonLabel}
                  onChange={(e) => setSettings({ ...settings, donationButtonLabel: e.target.value })}
                  placeholder="Button label"
                  className="h-10 px-3 rounded-lg bg-[#070509] border border-white/[0.12] text-xs text-white"
                />
                <input
                  type="text"
                  value={settings.donationUrl}
                  onChange={(e) => setSettings({ ...settings, donationUrl: e.target.value })}
                  placeholder="Hidden donation link (https://...)"
                  className="sm:col-span-2 h-10 px-3 rounded-lg bg-[#070509] border border-white/[0.12] text-xs font-mono text-white"
                />
                <textarea
                  rows={2}
                  value={settings.donationSubtitle}
                  onChange={(e) => setSettings({ ...settings, donationSubtitle: e.target.value })}
                  placeholder="Subtitle"
                  className="sm:col-span-2 p-3 rounded-lg bg-[#070509] border border-white/[0.12] text-xs text-white"
                />
              </div>
              <div className="flex flex-wrap gap-3">
                <input
                  ref={donateImgRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) =>
                    handleUploadMedia(e.target.files?.[0], 'donateimg', (url) =>
                      setSettings((s) => (s ? { ...s, donationImageUrl: url } : s)),
                    )
                  }
                />
                <input
                  ref={donateQrRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) =>
                    handleUploadMedia(e.target.files?.[0], 'donateqr', (url) =>
                      setSettings((s) => (s ? { ...s, donationQrUrl: url } : s)),
                    )
                  }
                />
                <button
                  type="button"
                  onClick={() => donateImgRef.current?.click()}
                  className="h-9 px-3 rounded-lg bg-white/[0.06] text-xs text-[#FFE7B3] cursor-pointer"
                >
                  Upload Donation Image
                </button>
                <button
                  type="button"
                  onClick={() => donateQrRef.current?.click()}
                  className="h-9 px-3 rounded-lg bg-white/[0.06] text-xs text-[#FFE7B3] cursor-pointer"
                >
                  Upload Donation QR
                </button>
              </div>
            </div>

            {/* Telegram Popup Settings */}
            <div className="ksl-panel rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#FFE7B3]">Telegram Popup (Demo Mode)</h2>
                <label className="flex items-center gap-2 text-xs text-[#CBBBA7] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.telegramEnabled}
                    onChange={(e) => setSettings({ ...settings, telegramEnabled: e.target.checked })}
                  />
                  Enabled
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={settings.telegramTitle}
                  onChange={(e) => setSettings({ ...settings, telegramTitle: e.target.value })}
                  placeholder="Popup title"
                  className="h-10 px-3 rounded-lg bg-[#070509] border border-white/[0.12] text-xs text-white"
                />
                <input
                  type="text"
                  value={settings.telegramButtonLabel}
                  onChange={(e) => setSettings({ ...settings, telegramButtonLabel: e.target.value })}
                  placeholder="Button label"
                  className="h-10 px-3 rounded-lg bg-[#070509] border border-white/[0.12] text-xs text-white"
                />
                <input
                  type="text"
                  value={settings.telegramUrl}
                  onChange={(e) => setSettings({ ...settings, telegramUrl: e.target.value })}
                  placeholder="Hidden Telegram link (https://t.me/...)"
                  className="sm:col-span-2 h-10 px-3 rounded-lg bg-[#070509] border border-white/[0.12] text-xs font-mono text-white"
                />
                <textarea
                  rows={2}
                  value={settings.telegramMessage}
                  onChange={(e) => setSettings({ ...settings, telegramMessage: e.target.value })}
                  placeholder="Popup message"
                  className="sm:col-span-2 p-3 rounded-lg bg-[#070509] border border-white/[0.12] text-xs text-white"
                />
              </div>
            </div>

            {/* Security Passcode */}
            {authMode !== 'env' && (
              <div className="ksl-panel rounded-2xl p-5 space-y-3">
                <h2 className="text-sm font-semibold text-[#FFE7B3]">Change Admin Access Code</h2>
                <input
                  type="password"
                  value={newAdminPasscode}
                  onChange={(e) => setNewAdminPasscode(e.target.value)}
                  placeholder="Leave blank to keep current passcode"
                  className="w-full h-10 px-3 rounded-lg bg-[#070509] border border-white/[0.12] text-xs text-white"
                />
              </div>
            )}

            <button
              type="submit"
              className="h-12 px-8 rounded-xl ksl-btn-primary text-white text-sm font-semibold cursor-pointer"
            >
              Save All Settings
            </button>
          </form>
        )}
      </main>

      {/* Edit / Create Store Item Modal */}
      {editingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className="w-full max-w-lg max-h-[90dvh] overflow-y-auto ksl-panel rounded-3xl">
            <div className="ksl-vip-strip h-[3px] w-full" />
            <form onSubmit={handleSaveItem} className="p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-[#FFE7B3]">
                  {editingItem.id ? 'Edit Store Item' : 'Add Store Item'}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className="w-9 h-9 rounded-lg bg-white/[0.06] flex items-center justify-center text-[#CBBBA7] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-[#9E8E80] mb-1">Category</label>
                  <select
                    value={editingItem.category}
                    onChange={(e) =>
                      setEditingItem({ ...editingItem, category: e.target.value as StoreCategoryId })
                    }
                    className="w-full h-10 px-3 rounded-lg bg-[#070509] border border-white/[0.14] text-xs text-white"
                  >
                    {STORE_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-[#9E8E80] mb-1">Link Type</label>
                  <select
                    value={editingItem.linkType}
                    onChange={(e) =>
                      setEditingItem({ ...editingItem, linkType: e.target.value as LinkType })
                    }
                    className="w-full h-10 px-3 rounded-lg bg-[#070509] border border-white/[0.14] text-xs text-white"
                  >
                    <option value="website">Website</option>
                    <option value="telegram">Telegram</option>
                    <option value="whatsapp">WhatsApp</option>
                    <option value="apk">APK Download</option>
                    <option value="video">Video</option>
                    <option value="pdf">PDF</option>
                    <option value="browser">Browser</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-[#9E8E80] mb-1">Title</label>
                <input
                  type="text"
                  required
                  value={editingItem.title}
                  onChange={(e) => setEditingItem({ ...editingItem, title: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg bg-[#070509] border border-white/[0.14] text-xs text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-[#9E8E80] mb-1">Subtitle</label>
                  <input
                    type="text"
                    value={editingItem.subtitle}
                    onChange={(e) => setEditingItem({ ...editingItem, subtitle: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg bg-[#070509] border border-white/[0.14] text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#9E8E80] mb-1">Price Label</label>
                  <input
                    type="text"
                    value={editingItem.priceLabel}
                    onChange={(e) => setEditingItem({ ...editingItem, priceLabel: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg bg-[#070509] border border-white/[0.14] text-xs text-white"
                  />
                </div>
              </div>

              {/* Multi-Server Hidden Link Editor */}
              <div className="rounded-2xl bg-[#0B080E] border border-[#F5B942]/24 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-[#FFE7B3]">
                      Hidden Servers (01, 02, ...)
                    </div>
                    <div className="text-[11px] text-[#9E8E80]">
                      Students see &quot;01 Server&quot;, &quot;02 Server&quot; — links remain completely hidden.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingItem({
                        ...editingItem,
                        servers: [...editingItem.servers, makeBlankServer(editingItem.servers.length + 1)],
                      })
                    }
                    className="h-8 px-3 rounded-lg bg-[#FF6B1A]/20 hover:bg-[#FF6B1A]/35 border border-[#FF6B1A]/45 text-[11px] font-semibold text-[#FFB27A] flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Server
                  </button>
                </div>

                <div className="space-y-3">
                  {editingItem.servers.map((srv, idx) => (
                    <div
                      key={srv.id}
                      className="rounded-xl bg-[#130E17] border border-white/[0.08] p-3 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-[#F5B942]">
                          {String(idx + 1).padStart(2, '0')} · {srv.label || 'Server'}
                        </span>
                        <div className="flex items-center gap-2">
                          <label className="flex items-center gap-1 text-[11px] text-[#CBBBA7] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={srv.active}
                              onChange={(e) => {
                                const next = [...editingItem.servers];
                                next[idx] = { ...srv, active: e.target.checked };
                                setEditingItem({ ...editingItem, servers: next });
                              }}
                            />
                            Active
                          </label>
                          {editingItem.servers.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                const next = editingItem.servers.filter((_, i) => i !== idx);
                                setEditingItem({ ...editingItem, servers: next });
                              }}
                              className="w-7 h-7 rounded-lg bg-[#2a0f18] text-[#FF8FA3] flex items-center justify-center cursor-pointer"
                              aria-label="Remove server"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={srv.label}
                          onChange={(e) => {
                            const next = [...editingItem.servers];
                            next[idx] = { ...srv, label: e.target.value };
                            setEditingItem({ ...editingItem, servers: next });
                          }}
                          placeholder="Label (e.g. Server)"
                          className="h-9 px-2.5 rounded-lg bg-[#070509] border border-white/[0.12] text-xs text-white"
                        />
                        <select
                          value={srv.linkType}
                          onChange={(e) => {
                            const next = [...editingItem.servers];
                            next[idx] = { ...srv, linkType: e.target.value as LinkType };
                            setEditingItem({ ...editingItem, servers: next });
                          }}
                          className="h-9 px-2.5 rounded-lg bg-[#070509] border border-white/[0.12] text-xs text-white"
                        >
                          <option value="website">In-App Web</option>
                          <option value="video">Video Player</option>
                          <option value="pdf">PDF Viewer</option>
                          <option value="browser">Browser</option>
                          <option value="telegram">Telegram App</option>
                          <option value="whatsapp">WhatsApp App</option>
                          <option value="apk">APK Download</option>
                        </select>
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={srv.targetUrl}
                          onChange={(e) => {
                            const next = [...editingItem.servers];
                            next[idx] = { ...srv, targetUrl: e.target.value };
                            setEditingItem({
                              ...editingItem,
                              servers: next,
                              targetUrl: idx === 0 ? e.target.value : editingItem.targetUrl,
                            });
                          }}
                          placeholder="Any link (https://... or upload APK)"
                          className="flex-1 min-w-0 h-9 px-3 rounded-lg bg-[#070509] border border-[#F5B942]/30 text-xs font-mono text-[#F5B942]"
                        />
                        <button
                          type="button"
                          disabled={uploadingField === `apk_${idx}`}
                          onClick={() => {
                            apkTargetIndexRef.current = idx;
                            apkUploadRef.current?.click();
                          }}
                          className="h-9 px-3 rounded-lg bg-[#1F150E] hover:bg-[#2C1D13] border border-[#F5B942]/40 text-[11px] font-semibold text-[#F5B942] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          {uploadingField === `apk_${idx}` ? 'Uploading...' : 'Upload APK'}
                        </button>
                      </div>

                      <input
                        type="text"
                        value={srv.subtitle}
                        onChange={(e) => {
                          const next = [...editingItem.servers];
                          next[idx] = { ...srv, subtitle: e.target.value };
                          setEditingItem({ ...editingItem, servers: next });
                        }}
                        placeholder="Ready · secure in-app player"
                        className="w-full h-8 px-2.5 rounded-lg bg-[#070509] border border-white/[0.08] text-[11px] text-[#CBBBA7]"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-[#9E8E80] mb-1">Description</label>
                <textarea
                  rows={2}
                  value={editingItem.description}
                  onChange={(e) => setEditingItem({ ...editingItem, description: e.target.value })}
                  className="w-full p-3 rounded-lg bg-[#070509] border border-white/[0.14] text-xs text-white"
                />
              </div>

              <input
                ref={apkUploadRef}
                type="file"
                accept=".apk,application/vnd.android.package-archive,application/octet-stream"
                className="hidden"
                onChange={(e) =>
                  handleUploadApk(e.target.files?.[0], apkTargetIndexRef.current)
                }
              />

              <div className="space-y-3">
                <div className="flex flex-wrap gap-2.5">
                  <input
                    ref={logoUploadRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) =>
                      handleUploadMedia(e.target.files?.[0], 'logo', (url) =>
                        setEditingItem((prev) => (prev ? { ...prev, logoUrl: url } : prev)),
                      )
                    }
                  />
                  <input
                    ref={thumbUploadRef}
                    type="file"
                    accept="image/*,video/mp4,video/webm"
                    className="hidden"
                    onChange={(e) =>
                      handleUploadMedia(e.target.files?.[0], 'thumb', (url, mediaType) =>
                        setEditingItem((prev) =>
                          prev ? { ...prev, thumbnailUrl: url, mediaType } : prev,
                        ),
                      )
                    }
                  />
                  <button
                    type="button"
                    onClick={() => logoUploadRef.current?.click()}
                    className="h-9 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-[#FFE7B3] flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingField === 'logo' ? 'Uploading...' : 'Upload Logo'}
                  </button>
                  <button
                    type="button"
                    onClick={() => thumbUploadRef.current?.click()}
                    className="h-9 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-[#FFE7B3] flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingField === 'thumb' ? 'Uploading...' : 'Upload Thumbnail/Video'}
                  </button>
                  <button
                    type="button"
                    disabled={uploadingField === 'autogen'}
                    onClick={handleAutoGenerateThumbnail}
                    className="h-9 px-3.5 rounded-lg bg-gradient-to-r from-[#FF6B1A]/25 to-[#F5B942]/25 hover:from-[#FF6B1A]/40 hover:to-[#F5B942]/40 border border-[#F5B942]/45 text-xs font-semibold text-[#FFE7B3] flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#F5B942]" />
                    {uploadingField === 'autogen' ? 'Generating...' : 'Auto Generate Thumbnail'}
                  </button>
                </div>

                {editingItem.thumbnailUrl && (
                  <div className="rounded-xl overflow-hidden border border-white/[0.1] bg-[#070509] aspect-video max-w-xs">
                    {editingItem.mediaType === 'video' ? (
                      <video
                        src={editingItem.thumbnailUrl}
                        controls
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <img
                        src={editingItem.thumbnailUrl}
                        alt="Thumbnail preview"
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 text-xs text-[#D8C7B2] cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingItem.isVip}
                  onChange={(e) => setEditingItem({ ...editingItem, isVip: e.target.checked })}
                />
                Mark as VIP Badge item
              </label>

              {/* Verified Checkmark Badge Picker (24 Colors + None) */}
              <div className="rounded-2xl bg-[#0B080F] border border-white/[0.09] p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#FFE7B3]">
                    Verified Check Badge (24 Colors)
                  </span>
                  <div className="flex items-center gap-1.5 text-[11px] text-[#CBBBA7] min-w-0">
                    <span className="truncate max-w-[140px]">
                      {editingItem.title || 'App Name'}
                    </span>
                    <VerifiedCheck colorId={editingItem.verifiedColor} size={16} />
                  </div>
                </div>

                <div className="grid grid-cols-5 sm:grid-cols-9 gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingItem({ ...editingItem, verifiedColor: '' })}
                    className={`h-9 rounded-xl border text-[10px] font-semibold cursor-pointer transition-all ${
                      !editingItem.verifiedColor
                        ? 'border-[#F5B942] bg-[#F5B942]/15 text-[#FFE7B3]'
                        : 'border-white/[0.1] bg-white/[0.03] text-[#9E8E80] hover:border-white/[0.25]'
                    }`}
                  >
                    None
                  </button>
                  {VERIFIED_CHECK_PRESETS.map((preset) => {
                    const selected = editingItem.verifiedColor === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        title={preset.label}
                        aria-label={`Select ${preset.label} checkmark`}
                        onClick={() => setEditingItem({ ...editingItem, verifiedColor: preset.id })}
                        className={`h-9 rounded-xl border flex items-center justify-center cursor-pointer transition-all ${
                          selected
                            ? 'border-white bg-white/[0.14] scale-105 shadow-[0_0_12px_rgba(255,255,255,0.2)]'
                            : 'border-white/[0.08] bg-white/[0.02] hover:border-white/[0.25]'
                        }`}
                      >
                        <VerifiedCheck colorId={preset.id} size={22} />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className="flex-1 h-11 rounded-xl bg-white/[0.06] text-xs text-[#D8C7B2] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 h-11 rounded-xl ksl-btn-primary text-white text-xs font-semibold cursor-pointer"
                >
                  Save Item
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Private Screenshot Lightbox */}
      {screenshotModalUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/90 backdrop-blur-md"
          onClick={() => setScreenshotModalUrl('')}
        >
          <div className="relative max-w-2xl w-full" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setScreenshotModalUrl('')}
              className="absolute -top-12 right-0 h-9 px-3 rounded-lg bg-white/10 text-white text-xs flex items-center gap-1 cursor-pointer"
            >
              <X className="w-4 h-4" />
              Close
            </button>
            <img
              src={screenshotModalUrl}
              alt="Payment Screenshot"
              className="w-full max-h-[82dvh] object-contain rounded-2xl border border-[#F5B942]/35 bg-[#09070B]"
            />
          </div>
        </div>
      )}

      {/* Reject Reason Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className="w-full max-w-sm ksl-panel rounded-3xl p-6 space-y-4">
            <h3 className="text-base font-bold text-[#FFE7B3]">
              Reject {rejectTarget.name}?
            </h3>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Optional reason shown to student (e.g. Blurry screenshot)"
              className="w-full p-3 rounded-xl bg-[#070509] border border-white/[0.14] text-xs text-white"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="flex-1 h-10 rounded-xl bg-white/[0.06] text-xs text-[#CBBBA7] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmReject}
                className="flex-1 h-10 rounded-xl bg-[#E84C88] text-white text-xs font-semibold cursor-pointer"
              >
                Reject Request
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-[#1A1318] border border-[#F5B942]/45 text-xs text-[#FFE7B3] shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
