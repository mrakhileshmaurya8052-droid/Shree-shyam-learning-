import { useState, type FormEvent } from 'react';
import { Phone, ShieldCheck, X, ArrowRight } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { getDeviceKey, getDeviceLabel } from '../lib/device.ts';
import type { MemberRecord } from '../types/app.ts';

interface StatusCheckModalProps {
  onClose: () => void;
  onAuthenticated: (member: MemberRecord, token: string) => void;
}

export function StatusCheckModal({ onClose, onAuthenticated }: StatusCheckModalProps) {
  const [mobile, setMobile] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [previewOtp, setPreviewOtp] = useState('');
  const [step, setStep] = useState<'mobile' | 'otp'>('mobile');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const handleRequestOtp = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    const digits = mobile.replace(/\D/g, '');
    if (digits.length < 10) {
      setError('Enter your registered 10-digit mobile number.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ sent: boolean; previewCode?: string; notice?: string }>(
        '/api/auth/otp/request',
        {
          method: 'POST',
          body: JSON.stringify({ mobile: digits, deviceKey: getDeviceKey() }),
        },
      );
      setPreviewOtp(res.previewCode || '');
      setInfo(res.notice || 'Verification code generated.');
      setStep('otp');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send verification code.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{
        verified: boolean;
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
        setError(res.error || 'This account is locked to another device. Ask admin for a reset.');
        return;
      }
      if (!res.existingMember || !res.memberToken) {
        setError('No membership request was found for this mobile number yet. Verify your access code to register.');
        return;
      }
      onAuthenticated(res.existingMember, res.memberToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP verification failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
      <div className="w-full max-w-md ksl-panel rounded-3xl overflow-hidden ksl-modal-rise relative">
        <div className="ksl-vip-strip h-[3px] w-full" />
        <div className="p-6">
          <div className="flex items-start justify-between gap-4 mb-5">
            <div>
              <h2
                className="text-xl font-bold text-[#FFE7B3]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Check My Status
              </h2>
              <p className="text-xs text-[#A89786] mt-1">
                Verify your registered mobile number to check approval or enter the store.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close status check"
              className="w-10 h-10 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] flex items-center justify-center text-[#CBBBA7] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {step === 'mobile' ? (
            <form onSubmit={handleRequestOtp} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#D8C7B2] mb-2">
                  Registered Mobile Number
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-[#F5B942] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={12}
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    placeholder="10-digit mobile number"
                    className="w-full h-12 pl-10 pr-4 rounded-xl bg-[#070509] border border-[#F5B942]/28 text-[#FFF5E4] font-mono text-sm focus:outline-none focus:border-[#FF6B1A]"
                  />
                </div>
              </div>
              {error && <p className="text-xs text-[#FF8FA3]">{error}</p>}
              <button
                type="submit"
                disabled={loading}
                className="w-full h-12 rounded-xl ksl-btn-primary text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {loading ? 'Generating Code...' : 'Send Verification Code'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              {previewOtp && (
                <div className="p-3.5 rounded-xl bg-[#1A120A] border border-[#F5B942]/30 text-xs text-[#F5D7A1]">
                  <p className="text-[#CBBBA7] mb-1">{info}</p>
                  <div className="flex items-center justify-between gap-2">
                    <span>Preview OTP:</span>
                    <button
                      type="button"
                      onClick={() => setOtpCode(previewOtp)}
                      className="font-mono font-semibold text-base tracking-[0.2em] text-[#F5B942] hover:underline cursor-pointer"
                    >
                      {previewOtp}
                    </button>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#D8C7B2] mb-2">
                  Enter 6-Digit OTP
                </label>
                <div className="relative">
                  <ShieldCheck className="w-4 h-4 text-[#F5B942] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="------"
                    className="w-full h-12 pl-10 pr-4 rounded-xl bg-[#070509] border border-[#F5B942]/28 text-[#FFF5E4] font-mono text-base tracking-[0.3em] focus:outline-none focus:border-[#FF6B1A]"
                  />
                </div>
              </div>

              {error && <p className="text-xs text-[#FF8FA3]">{error}</p>}

              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setStep('mobile');
                    setError('');
                  }}
                  className="h-12 px-4 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-[#D8C7B2] cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={loading || otpCode.length !== 6}
                  className="flex-1 h-12 rounded-xl ksl-btn-primary text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {loading ? 'Checking...' : 'Verify & Check Status'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
