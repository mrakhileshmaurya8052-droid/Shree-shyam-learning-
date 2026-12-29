import { useState, useRef, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  ImagePlus,
  QrCode,
  ShieldCheck,
  Smartphone,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { getDeviceKey, getDeviceLabel, readFileAsDataUrl } from '../lib/device.ts';
import type { MemberRecord, PublicSettings } from '../types/app.ts';

interface PaymentFlowViewProps {
  accessCode: string;
  settings: PublicSettings | null;
  pendingMember: MemberRecord | null;
  onBackHome: () => void;
  onSubmitted: (member: MemberRecord, memberToken: string) => void;
  onRefreshStatus: () => Promise<void>;
  onExistingAuthenticated: (member: MemberRecord, token: string) => void;
}

export function PaymentFlowView({
  accessCode,
  settings,
  pendingMember,
  onBackHome,
  onSubmitted,
  onRefreshStatus,
  onExistingAuthenticated,
}: PaymentFlowViewProps) {
  const [name, setName] = useState(pendingMember?.name || '');
  const [mobile, setMobile] = useState(pendingMember?.mobile || '');
  const [screenshotDataUrl, setScreenshotDataUrl] = useState('');
  const [screenshotName, setScreenshotName] = useState('');
  const [otpRequested, setOtpRequested] = useState(false);
  const [previewOtp, setPreviewOtp] = useState('');
  const [otpNotice, setOtpNotice] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpVerifiedToken, setOtpVerifiedToken] = useState('');
  const [busyOtp, setBusyOtp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    setError('');
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please select a valid screenshot image (PNG, JPG, WEBP).');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Payment screenshot must be smaller than 5 MB.');
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setScreenshotDataUrl(dataUrl);
      setScreenshotName(file.name);
    } catch {
      setError('Could not read the selected image.');
    }
  };

  const handleRequestOtp = async () => {
    setError('');
    const digits = mobile.replace(/\D/g, '');
    if (digits.length < 10) {
      setError('Enter a valid 10-digit mobile number first.');
      return;
    }
    setBusyOtp(true);
    try {
      const res = await apiRequest<{ sent: boolean; previewCode?: string; notice?: string }>(
        '/api/auth/otp/request',
        {
          method: 'POST',
          body: JSON.stringify({ mobile: digits, deviceKey: getDeviceKey() }),
        },
      );
      setOtpRequested(true);
      setPreviewOtp(res.previewCode || '');
      setOtpNotice(res.notice || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to request OTP.');
    } finally {
      setBusyOtp(false);
    }
  };

  const handleVerifyOtp = async () => {
    setError('');
    if (otpCode.trim().length !== 6) {
      setError('Enter the 6-digit OTP code.');
      return;
    }
    setBusyOtp(true);
    try {
      const res = await apiRequest<{
        verified: boolean;
        otpVerifiedToken: string;
        existingMember: MemberRecord | null;
        memberToken: string | null;
        deviceConflict?: boolean;
        error?: string;
      }>('/api/auth/otp/verify', {
        method: 'POST',
        body: JSON.stringify({
          mobile: mobile.replace(/\D/g, ''),
          code: otpCode.trim(),
          deviceKey: getDeviceKey(),
          deviceLabel: getDeviceLabel(),
        }),
      });
      if (res.deviceConflict) {
        setError(res.error || 'This mobile number is bound to another device.');
        return;
      }
      if (res.existingMember && res.memberToken && (res.existingMember.status === 'approved' || res.existingMember.status === 'pending')) {
        onExistingAuthenticated(res.existingMember, res.memberToken);
        return;
      }
      setOtpVerifiedToken(res.otpVerifiedToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP verification failed.');
    } finally {
      setBusyOtp(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!screenshotDataUrl) {
      setError('Please upload your payment screenshot.');
      return;
    }
    if (!otpVerifiedToken) {
      setError('Please verify your mobile number with OTP before submitting.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{ member: MemberRecord; memberToken: string }>(
        '/api/payments/submit',
        {
          method: 'POST',
          body: JSON.stringify({
            accessCode,
            name: name.trim(),
            mobile: mobile.replace(/\D/g, ''),
            deviceKey: getDeviceKey(),
            deviceLabel: getDeviceLabel(),
            screenshotDataUrl,
            otpVerifiedToken,
          }),
        },
      );
      onSubmitted(res.member, res.memberToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshStatus();
    } finally {
      setRefreshing(false);
    }
  };

  // Show live waiting screen if request is pending / rejected / blocked
  if (pendingMember && pendingMember.status !== 'approved') {
    const isRejected = pendingMember.status === 'rejected';
    const isBlocked = pendingMember.status === 'blocked';

    return (
      <div className="min-h-dvh ksl-ambient-bg flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md ksl-panel rounded-3xl overflow-hidden ksl-modal-rise">
          <div className="ksl-vip-strip h-[3px] w-full" />
          <div className="p-6 sm:p-8 text-center">
            <div
              className={`w-16 h-16 mx-auto rounded-2xl flex items-center justify-center mb-5 border ${
                isRejected || isBlocked
                  ? 'bg-[#2a0f18] border-[#E84C88]/40 text-[#FF7AB0]'
                  : 'bg-[#22160a] border-[#F5B942]/35 text-[#F5B942]'
              }`}
            >
              {isRejected || isBlocked ? <AlertCircle className="w-8 h-8" /> : <Clock className="w-8 h-8" />}
            </div>

            <h1
              className="text-2xl font-bold text-[#FFE7B3]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {isBlocked
                ? 'Account Blocked'
                : isRejected
                  ? 'Payment Rejected'
                  : 'Waiting For Admin Approval'}
            </h1>

            <p className="text-sm text-[#CBBBA7] mt-2.5 leading-relaxed">
              {isBlocked
                ? 'Your account has been blocked by the administrator.'
                : isRejected
                  ? pendingMember.rejectReason || 'Your payment screenshot could not be verified.'
                  : 'Your payment screenshot has been saved securely. The store will unlock automatically the instant admin approves your request.'}
            </p>

            <div className="mt-6 rounded-2xl bg-[#070509] border border-white/[0.08] p-4 text-left space-y-2.5 text-xs">
              <div className="flex justify-between gap-4">
                <span className="text-[#9E8E80]">Status</span>
                <span
                  className={`font-semibold uppercase tracking-wide ${
                    isRejected || isBlocked ? 'text-[#FF7AB0]' : 'text-[#F5B942]'
                  }`}
                >
                  {pendingMember.status}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-[#9E8E80]">Student Name</span>
                <span className="text-[#F5EFE6] font-medium">{pendingMember.name}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-[#9E8E80]">Verified Mobile</span>
                <span className="text-[#F5EFE6] font-mono tabular-nums">{pendingMember.mobile}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-[#9E8E80]">Device Binding</span>
                <span className="text-[#F5EFE6]">{pendingMember.deviceLabel}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-[#9E8E80]">Access Code</span>
                <span className="text-[#F5B942] font-mono">{pendingMember.accessCodeUsed}</span>
              </div>
            </div>

            <div className="mt-6 flex flex-col gap-2.5">
              {!isBlocked && !isRejected && (
                <button
                  type="button"
                  onClick={handleManualRefresh}
                  disabled={refreshing}
                  className="w-full h-12 rounded-xl ksl-btn-primary text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
                  {refreshing ? 'Checking...' : 'Check Approval Status'}
                </button>
              )}
              <button
                type="button"
                onClick={onBackHome}
                className="w-full h-11 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-[#D8C7B2] cursor-pointer"
              >
                Back to Home
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh ksl-ambient-bg py-5 px-4 sm:px-6">
      <div className="max-w-3xl mx-auto">
        <header className="flex items-center justify-between gap-4 mb-6">
          <button
            type="button"
            onClick={onBackHome}
            className="h-11 px-3.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-medium text-[#E8D7C3] flex items-center gap-2 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-[#F5B942]" />
            Back
          </button>
          <span className="text-xs font-mono text-[#F5B942] tracking-widest">
            CODE: {accessCode}
          </span>
        </header>

        <div className="ksl-panel rounded-3xl overflow-hidden">
          <div className="ksl-vip-strip h-[3px] w-full" />
          <div className="p-5 sm:p-8">
            <div className="mb-6">
              <h1
                className="text-2xl sm:text-3xl font-bold text-[#FFE7B3]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Complete VIP Verification
              </h1>
              <p className="text-sm text-[#CBBBA7] mt-1.5">
                {settings?.membershipFeeLabel || 'One-Time VIP Membership'} · Verified mobile &amp; device bound access
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
              {/* Left: Payment QR & Instructions */}
              <div className="md:col-span-5 flex flex-col gap-4">
                <div className="rounded-2xl bg-[#070509] border border-[#F5B942]/24 p-4 flex flex-col items-center text-center">
                  {settings?.paymentQrUrl ? (
                    <img
                      src={settings.paymentQrUrl}
                      alt="Official Membership Payment QR Code"
                      referrerPolicy="no-referrer"
                      className="w-48 h-48 object-contain rounded-xl bg-white p-2"
                    />
                  ) : (
                    <div className="w-48 h-48 rounded-xl bg-gradient-to-br from-[#1d120c] to-[#0d0a10] border border-dashed border-[#F5B942]/35 flex flex-col items-center justify-center p-4 text-center">
                      <QrCode className="w-12 h-12 text-[#F5B942] mb-2" />
                      <span className="text-xs font-medium text-[#E8D7C3]">
                        Official Payment QR
                      </span>
                      <span className="text-[11px] text-[#9E8E80] mt-1">
                        Admin can upload QR from Settings
                      </span>
                    </div>
                  )}
                  <p className="text-xs text-[#F5B942] font-semibold mt-3">
                    {settings?.membershipFeeLabel || '₹199 One-Time VIP Pass'}
                  </p>
                </div>

                <div className="rounded-2xl bg-white/[0.03] border border-white/[0.06] p-4">
                  <h2 className="text-xs font-semibold text-[#FFE7B3] mb-1.5">
                    Payment Instructions
                  </h2>
                  <p className="text-xs text-[#CBBBA7] leading-relaxed">
                    {settings?.paymentInstructions}
                  </p>
                </div>
              </div>

              {/* Right: Student Details, OTP & Screenshot Upload */}
              <form onSubmit={handleSubmit} className="md:col-span-7 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#D8C7B2] mb-1.5">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Enter your full name"
                    className="w-full h-12 px-4 rounded-xl bg-[#070509] border border-[#F5B942]/24 text-[#FFF5E4] text-sm focus:outline-none focus:border-[#FF6B1A]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#D8C7B2] mb-1.5">
                    Mobile Number (Device-Bound)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={12}
                      required
                      disabled={Boolean(otpVerifiedToken)}
                      value={mobile}
                      onChange={(e) => {
                        setMobile(e.target.value);
                        setOtpRequested(false);
                        setPreviewOtp('');
                      }}
                      placeholder="10-digit mobile number"
                      className="flex-1 h-12 px-4 rounded-xl bg-[#070509] border border-[#F5B942]/24 text-[#FFF5E4] font-mono text-sm focus:outline-none focus:border-[#FF6B1A] disabled:opacity-65"
                    />
                    {!otpVerifiedToken ? (
                      <button
                        type="button"
                        onClick={handleRequestOtp}
                        disabled={busyOtp}
                        className="h-12 px-4 rounded-xl bg-[#1F150E] hover:bg-[#2C1D13] border border-[#F5B942]/35 text-[#F5B942] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                      >
                        {busyOtp ? 'Sending...' : otpRequested ? 'Resend OTP' : 'Send OTP'}
                      </button>
                    ) : (
                      <div className="h-12 px-3.5 rounded-xl bg-[#12261a] border border-emerald-500/40 text-emerald-300 text-xs font-medium flex items-center gap-1.5 shrink-0">
                        <CheckCircle2 className="w-4 h-4" />
                        Verified
                      </div>
                    )}
                  </div>

                  {otpRequested && !otpVerifiedToken && (
                    <div className="mt-3 p-3.5 rounded-xl bg-[#160F09] border border-[#F5B942]/25 space-y-2.5">
                      {previewOtp && (
                        <div className="text-[11px] text-[#D8C7B2] flex items-center justify-between gap-2">
                          <span>{otpNotice || 'Preview OTP:'}</span>
                          <button
                            type="button"
                            onClick={() => setOtpCode(previewOtp)}
                            className="font-mono text-sm font-semibold text-[#F5B942] tracking-widest hover:underline cursor-pointer shrink-0"
                          >
                            {previewOtp}
                          </button>
                        </div>
                      )}
                      <div className="flex gap-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={otpCode}
                          onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                          placeholder="6-digit OTP"
                          className="flex-1 h-11 px-3.5 rounded-lg bg-[#070509] border border-[#F5B942]/30 text-[#FFF5E4] font-mono text-sm tracking-[0.25em] focus:outline-none focus:border-[#FF6B1A]"
                        />
                        <button
                          type="button"
                          onClick={handleVerifyOtp}
                          disabled={busyOtp || otpCode.length !== 6}
                          className="h-11 px-4 rounded-lg bg-[#FF6B1A] hover:bg-[#ff7f36] text-white text-xs font-semibold cursor-pointer disabled:opacity-60 whitespace-nowrap"
                        >
                          Verify OTP
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Upload Screenshot */}
                <div>
                  <label className="block text-xs font-medium text-[#D8C7B2] mb-1.5">
                    Payment Screenshot (Stored Privately)
                  </label>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="w-full min-h-[104px] rounded-xl bg-[#070509] hover:bg-[#100C12] border border-dashed border-[#F5B942]/35 p-4 flex items-center justify-center gap-3 transition-colors cursor-pointer"
                  >
                    {screenshotDataUrl ? (
                      <div className="flex items-center gap-3 w-full text-left">
                        <img
                          src={screenshotDataUrl}
                          alt="Payment screenshot preview"
                          className="w-16 h-16 rounded-lg object-cover border border-[#F5B942]/30 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-[#FFE7B3] truncate">
                            {screenshotName || 'Screenshot attached'}
                          </div>
                          <div className="text-[11px] text-[#9E8E80] mt-0.5">
                            Tap to replace image
                          </div>
                        </div>
                        <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                      </div>
                    ) : (
                      <div className="text-center">
                        <ImagePlus className="w-7 h-7 text-[#F5B942] mx-auto mb-1.5" />
                        <div className="text-xs font-semibold text-[#FFE7B3]">
                          Upload Payment Screenshot
                        </div>
                        <div className="text-[11px] text-[#9E8E80] mt-0.5">
                          PNG, JPG or WEBP · Max 5 MB
                        </div>
                      </div>
                    )}
                  </button>
                </div>

                <div className="flex items-center gap-2 text-[11px] text-[#9E8E80] px-1">
                  <Smartphone className="w-3.5 h-3.5 text-[#F5B942] shrink-0" />
                  <span>This device ({getDeviceLabel()}) will be locked to your account.</span>
                </div>

                {error && (
                  <div className="p-3 rounded-xl bg-[#2a0f18] border border-[#E84C88]/35 text-xs text-[#FF9EB2]">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || !otpVerifiedToken || !screenshotDataUrl}
                  className="w-full h-13 rounded-xl ksl-btn-primary text-white text-sm font-semibold tracking-wide flex items-center justify-center gap-2 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {submitting ? 'Submitting Request...' : 'SUBMIT PAYMENT REQUEST'}
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
