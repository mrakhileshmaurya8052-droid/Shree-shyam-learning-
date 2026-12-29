import { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        aria-label="Download and install app"
        className={
          compact
            ? 'h-9 px-3 rounded-xl bg-[#1A130C] hover:bg-[#281C11] border border-[#F5B942]/35 text-[#FFE7B3] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0'
            : 'h-10 px-3.5 rounded-xl bg-[#1A130C] hover:bg-[#281C11] border border-[#F5B942]/35 text-[#FFE7B3] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0'
        }
      >
        <Download className="w-3.5 h-3.5 text-[#F5B942] shrink-0" />
        <span>Install App</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
          onClick={() => setShowGuide(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm ksl-panel rounded-3xl overflow-hidden ksl-modal-rise"
          >
            <div className="ksl-vip-strip h-[3px] w-full" />
            <div className="p-6 text-center relative">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install instructions"
                className="w-9 h-9 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-[#CBBBA7] absolute top-4 right-4 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="w-12 h-12 mx-auto rounded-2xl bg-[#1A130C] border border-[#F5B942]/40 flex items-center justify-center text-[#F5B942] mb-4">
                <Smartphone className="w-6 h-6" />
              </div>

              <h3
                className="text-lg font-bold text-[#FFE7B3]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Install KHATU SHYAM LEARNING
              </h3>

              {isIOS ? (
                <p className="mt-2.5 text-xs text-[#CBBBA7] leading-relaxed">
                  1. Open this app in Safari.<br />
                  2. Tap the <strong className="text-white">Share</strong> button.<br />
                  3. Select <strong className="text-white">Add to Home Screen</strong>.
                </p>
              ) : (
                <p className="mt-2.5 text-xs text-[#CBBBA7] leading-relaxed">
                  1. Open the browser menu (<strong className="text-white">⋮</strong>) in the top corner.<br />
                  2. Tap <strong className="text-white">Install app</strong> or <strong className="text-white">Add to Home screen</strong>.<br />
                  3. Launch it directly from your phone just like a native app.
                </p>
              )}

              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="mt-5 w-full h-11 rounded-xl ksl-btn-primary text-white text-xs font-semibold cursor-pointer"
              >
                Got It
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
