import { getCheckPreset } from '../components/VerifiedCheck.tsx';
import type { StoreCategoryId } from '../types/app.ts';

interface BannerTheme {
  name: string;
  bgA: string;
  bgB: string;
  glowA: string;
  glowB: string;
  accent: string;
  accentText: string;
  stripA: string;
  stripB: string;
}

const BANNER_THEMES: BannerTheme[] = [
  {
    name: 'Obsidian Gold',
    bgA: '#09070B',
    bgB: '#1E140B',
    glowA: 'rgba(255,107,26,0.42)',
    glowB: 'rgba(245,185,66,0.34)',
    accent: '#F5B942',
    accentText: '#1A1100',
    stripA: '#FF6B1A',
    stripB: '#F5B942',
  },
  {
    name: 'Royal Crimson',
    bgA: '#0A0508',
    bgB: '#2A0B14',
    glowA: 'rgba(220,38,38,0.45)',
    glowB: 'rgba(232,76,136,0.32)',
    accent: '#FB7185',
    accentText: '#1D060D',
    stripA: '#DC2626',
    stripB: '#EC4899',
  },
  {
    name: 'Electric Cyan',
    bgA: '#040912',
    bgB: '#0A1E34',
    glowA: 'rgba(14,165,233,0.42)',
    glowB: 'rgba(34,211,238,0.28)',
    accent: '#38BDF8',
    accentText: '#041E33',
    stripA: '#0284C7',
    stripB: '#22D3EE',
  },
  {
    name: 'Emerald Pro',
    bgA: '#040C09',
    bgB: '#0B241A',
    glowA: 'rgba(16,185,129,0.40)',
    glowB: 'rgba(163,230,53,0.26)',
    accent: '#34D399',
    accentText: '#031E15',
    stripA: '#059669',
    stripB: '#A3E635',
  },
  {
    name: 'Midnight Violet',
    bgA: '#070512',
    bgB: '#1E1138',
    glowA: 'rgba(124,58,237,0.46)',
    glowB: 'rgba(236,72,153,0.28)',
    accent: '#A78BFA',
    accentText: '#140B29',
    stripA: '#7C3AED',
    stripB: '#EC4899',
  },
  {
    name: 'Sunset Saffron',
    bgA: '#0E0705',
    bgB: '#33140A',
    glowA: 'rgba(249,115,22,0.48)',
    glowB: 'rgba(250,204,21,0.30)',
    accent: '#FB923C',
    accentText: '#1F0900',
    stripA: '#EA580C',
    stripB: '#FACC15',
  },
];

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      if (lines.length === maxLines - 1) {
        const rest = words.slice(i).join(' ');
        current =
          ctx.measureText(rest).width <= maxWidth
            ? rest
            : `${rest.slice(0, Math.max(8, Math.floor((maxWidth / ctx.measureText(rest).width) * rest.length) - 1))}…`;
        lines.push(current);
        return lines;
      }
      current = words[i];
    }
  }
  lines.push(current);
  return lines.slice(0, maxLines);
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export async function generateAutoThumbnailDataUrl(options: {
  title: string;
  subtitle?: string;
  category: StoreCategoryId;
  priceLabel?: string;
  brandName?: string;
  logoUrl?: string;
  verifiedColor?: string;
  themeIndex?: number;
}): Promise<{ dataUrl: string; themeName: string }> {
  const width = 1280;
  const height = 720;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not supported on this device.');

  const theme = BANNER_THEMES[(options.themeIndex ?? 0) % BANNER_THEMES.length];

  // Rich diagonal dark gradient background
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, theme.bgA);
  bgGrad.addColorStop(1, theme.bgB);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Ambient lighting spotlights
  const spotA = ctx.createRadialGradient(260, 120, 40, 260, 120, 560);
  spotA.addColorStop(0, theme.glowA);
  spotA.addColorStop(1, 'transparent');
  ctx.fillStyle = spotA;
  ctx.fillRect(0, 0, width, height);

  const spotB = ctx.createRadialGradient(1040, 520, 30, 1040, 520, 520);
  spotB.addColorStop(0, theme.glowB);
  spotB.addColorStop(1, 'transparent');
  ctx.fillStyle = spotB;
  ctx.fillRect(0, 0, width, height);

  // Subtle diagonal luxury grid lines
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.04)';
  ctx.lineWidth = 2;
  for (let x = -height; x < width + height; x += 90) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + height * 0.55, height);
    ctx.stroke();
  }
  ctx.restore();

  // Top luminous accent bar
  const stripGrad = ctx.createLinearGradient(0, 0, width, 0);
  stripGrad.addColorStop(0, theme.stripA);
  stripGrad.addColorStop(0.5, '#FFFFFF');
  stripGrad.addColorStop(1, theme.stripB);
  ctx.fillStyle = stripGrad;
  ctx.fillRect(0, 0, width, 10);

  // Inner subtle border frame
  drawRoundedRect(ctx, 28, 34, width - 56, height - 68, 34);
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Brand tag row with glowing dot
  const brand = (options.brandName || 'KHATU SHYAM LEARNING').toUpperCase();
  ctx.beginPath();
  ctx.arc(92, 108, 9, 0, Math.PI * 2);
  ctx.fillStyle = '#FF5A52';
  ctx.fill();

  ctx.font = '700 24px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = theme.accent;
  ctx.textBaseline = 'middle';
  ctx.fillText(brand, 118, 109);

  // Category tag on top-right
  const catText = options.category.replace('_', ' ').toUpperCase();
  ctx.font = '700 21px "JetBrains Mono", monospace';
  const catWidth = ctx.measureText(catText).width + 44;
  drawRoundedRect(ctx, width - 72 - catWidth, 84, catWidth, 48, 24);
  ctx.fillStyle = 'rgba(255,255,255,0.09)';
  ctx.fill();
  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#FFF7EB';
  ctx.textAlign = 'center';
  ctx.fillText(catText, width - 72 - catWidth / 2, 109);
  ctx.textAlign = 'left';

  // Optional logo card on the right
  const rightImg = await loadImage(options.logoUrl || '');
  const hasLogo = Boolean(rightImg);
  const textMaxW = hasLogo ? 740 : 1120;

  if (rightImg) {
    const lx = 900;
    const ly = 185;
    const ls = 290;
    ctx.save();
    drawRoundedRect(ctx, lx - 12, ly - 12, ls + 24, ls + 24, 52);
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.fill();
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 4;
    ctx.stroke();
    drawRoundedRect(ctx, lx, ly, ls, ls, 42);
    ctx.clip();
    const scale = Math.max(ls / rightImg.width, ls / rightImg.height);
    const dw = rightImg.width * scale;
    const dh = rightImg.height * scale;
    ctx.drawImage(rightImg, lx + (ls - dw) / 2, ly + (ls - dh) / 2, dw, dh);
    ctx.restore();
  }

  // Main bold title
  const rawTitle = (options.title || 'PREMIUM VIP COURSE').toUpperCase();
  ctx.font = '800 72px "Plus Jakarta Sans", system-ui, sans-serif';
  let titleLines = wrapText(ctx, rawTitle, textMaxW, 3);
  if (titleLines.length >= 3) {
    ctx.font = '800 58px "Plus Jakarta Sans", system-ui, sans-serif';
    titleLines = wrapText(ctx, rawTitle, textMaxW, 3);
  }
  const lineH = titleLines.length >= 3 ? 70 : 86;
  const startY = titleLines.length === 1 ? 290 : titleLines.length === 2 ? 255 : 225;

  ctx.fillStyle = '#FFFFFF';
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, 80, startY + idx * lineH);
  });

  // Verified badge drawn beside final line if selected
  const preset = getCheckPreset(options.verifiedColor);
  if (preset && titleLines.length > 0) {
    const lastIdx = titleLines.length - 1;
    const lastW = ctx.measureText(titleLines[lastIdx]).width;
    const bx = Math.min(80 + lastW + 38, 80 + textMaxW + 10);
    const by = startY + lastIdx * lineH;
    const vg = ctx.createLinearGradient(bx - 22, by - 22, bx + 22, by + 22);
    vg.addColorStop(0, preset.from);
    vg.addColorStop(1, preset.to);
    ctx.beginPath();
    ctx.arc(bx, by, 24, 0, Math.PI * 2);
    ctx.fillStyle = vg;
    ctx.fill();
    ctx.strokeStyle = preset.ring;
    ctx.lineWidth = 4.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(bx - 10, by + 1);
    ctx.lineTo(bx - 3, by + 8);
    ctx.lineTo(bx + 11, by - 8);
    ctx.strokeStyle = preset.tick;
    ctx.lineWidth = 5.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  // Subtitle
  const sub = options.subtitle?.trim() || 'HD Classes · Notes · Direct Secure Access';
  ctx.font = '500 30px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = 'rgba(241,235,226,0.82)';
  const subY = startY + titleLines.length * lineH + 22;
  const subLines = wrapText(ctx, sub, textMaxW, 2);
  subLines.forEach((line, idx) => {
    ctx.fillText(line, 80, Math.min(subY + idx * 40, 525));
  });

  // Bottom bar strip
  drawRoundedRect(ctx, 72, 578, width - 144, 78, 22);
  ctx.fillStyle = 'rgba(0,0,0,0.48)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const price = (options.priceLabel || 'VIP INCLUDED').toUpperCase();
  ctx.font = '800 24px "Plus Jakarta Sans", system-ui, sans-serif';
  const pw = ctx.measureText(price).width + 44;
  drawRoundedRect(ctx, 90, 593, pw, 48, 14);
  ctx.fillStyle = theme.accent;
  ctx.fill();
  ctx.fillStyle = theme.accentText;
  ctx.textAlign = 'center';
  ctx.fillText(price, 90 + pw / 2, 618);
  ctx.textAlign = 'left';

  ctx.font = '600 24px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = '#F5EFE6';
  ctx.fillText('Protected Server  •  Fast Access  •  Instant Updates', 90 + pw + 34, 618);

  return { dataUrl: canvas.toDataURL('image/png'), themeName: theme.name };
}
