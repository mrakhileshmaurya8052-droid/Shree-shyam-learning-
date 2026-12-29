export interface VerifiedCheckPreset {
  id: string;
  label: string;
  ring: string;
  from: string;
  to: string;
  tick: string;
}

// 24 luminous two-tone circular verified checkmarks (starting with exact screenshot lime-emerald)
export const VERIFIED_CHECK_PRESETS: VerifiedCheckPreset[] = [
  { id: 'lime_emerald', label: 'Lime Emerald', ring: '#CFF78A', from: '#A6F26D', to: '#07C896', tick: '#071B14' },
  { id: 'mint_teal', label: 'Mint Teal', ring: '#A7F3D0', from: '#6EE7B7', to: '#0D9488', tick: '#04231F' },
  { id: 'neon_green', label: 'Neon Green', ring: '#BBF7D0', from: '#4ADE80', to: '#16A34A', tick: '#052E16' },
  { id: 'emerald_forest', label: 'Emerald', ring: '#86EFAC', from: '#34D399', to: '#059669', tick: '#022C22' },
  { id: 'lemon_lime', label: 'Lemon Lime', ring: '#FEF08A', from: '#D9F99D', to: '#65A30D', tick: '#1A2E05' },
  { id: 'aqua_glow', label: 'Aqua Glow', ring: '#A5F3FC', from: '#67E8F9', to: '#06B6D4', tick: '#083344' },
  { id: 'turquoise', label: 'Turquoise', ring: '#99F6E4', from: '#2DD4BF', to: '#0284C7', tick: '#06283D' },
  { id: 'sky_cyan', label: 'Sky Cyan', ring: '#BAE6FD', from: '#38BDF8', to: '#0284C7', tick: '#082F49' },
  { id: 'electric_blue', label: 'Electric Blue', ring: '#93C5FD', from: '#60A5FA', to: '#2563EB', tick: '#FFFFFF' },
  { id: 'ice_blue', label: 'Ice Blue', ring: '#E0F2FE', from: '#BAE6FD', to: '#3B82F6', tick: '#0F172A' },
  { id: 'royal_indigo', label: 'Royal Indigo', ring: '#C7D2FE', from: '#818CF8', to: '#4F46E5', tick: '#FFFFFF' },
  { id: 'violet_pulse', label: 'Violet Pulse', ring: '#DDD6FE', from: '#A78BFA', to: '#7C3AED', tick: '#FFFFFF' },
  { id: 'neon_purple', label: 'Neon Purple', ring: '#E9D5FF', from: '#C084FC', to: '#9333EA', tick: '#FFFFFF' },
  { id: 'magenta_pink', label: 'Magenta Pink', ring: '#FBCFE8', from: '#F472B6', to: '#DB2777', tick: '#FFFFFF' },
  { id: 'rose_gold', label: 'Rose Gold', ring: '#FECDD3', from: '#FDA4AF', to: '#E11D48', tick: '#FFFFFF' },
  { id: 'ruby_red', label: 'Ruby Red', ring: '#FECACA', from: '#FB7185', to: '#DC2626', tick: '#FFFFFF' },
  { id: 'crimson_fire', label: 'Crimson Fire', ring: '#FCA5A5', from: '#F87171', to: '#B91C1C', tick: '#FFFFFF' },
  { id: 'sunset_coral', label: 'Sunset Coral', ring: '#FED7AA', from: '#FB923C', to: '#EC4899', tick: '#FFFFFF' },
  { id: 'saffron_orange', label: 'Saffron Orange', ring: '#FED7AA', from: '#FDBA74', to: '#EA580C', tick: '#1C0A00' },
  { id: 'amber_gold', label: 'Amber Gold', ring: '#FDE68A', from: '#FCD34D', to: '#D97706', tick: '#1F1300' },
  { id: 'royal_gold', label: 'Royal Gold', ring: '#FEF08A', from: '#FDE047', to: '#CA8A04', tick: '#1A1200' },
  { id: 'peach_glow', label: 'Peach Glow', ring: '#FFEDD5', from: '#FDBA74', to: '#F43F5E', tick: '#1F0909' },
  { id: 'bronze_copper', label: 'Bronze Copper', ring: '#FDE68A', from: '#E2A463', to: '#9A3412', tick: '#FFFFFF' },
  { id: 'pearl_silver', label: 'Pearl Silver', ring: '#F8FAFC', from: '#E2E8F0', to: '#64748B', tick: '#0F172A' },
];

const PRESET_MAP = new Map(VERIFIED_CHECK_PRESETS.map((p) => [p.id, p]));

export function getCheckPreset(colorId?: string | null): VerifiedCheckPreset | null {
  if (!colorId) return null;
  return PRESET_MAP.get(colorId) || null;
}

export function VerifiedCheck({
  colorId,
  size = 16,
  className = '',
}: {
  colorId?: string | null;
  size?: number;
  className?: string;
}) {
  const preset = getCheckPreset(colorId);
  if (!preset) return null;
  const gradId = `ksl-vc-${preset.id}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      aria-label={`${preset.label} verified badge`}
      className={`inline-block shrink-0 ${className}`}
    >
      <defs>
        <linearGradient id={gradId} x1="4" y1="4" x2="24" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={preset.from} />
          <stop offset="100%" stopColor={preset.to} />
        </linearGradient>
      </defs>
      <circle cx="14" cy="14" r="12.2" fill={`url(#${gradId})`} stroke={preset.ring} strokeWidth="2.4" />
      <path
        d="M9.4 14.3L12.5 17.4L18.8 11.1"
        stroke={preset.tick}
        strokeWidth="2.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
