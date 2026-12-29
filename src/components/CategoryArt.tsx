import { useState } from 'react';
import {
  BookOpen,
  ClipboardCheck,
  Film,
  Flame,
  GraduationCap,
  HelpCircle,
  Newspaper,
  PhoneCall,
  Share2,
  Smartphone,
  Ticket,
  Trophy,
  Globe,
  Send,
  MessageCircle,
  Download,
  Play,
  FileText,
} from 'lucide-react';
import type { LinkType, StoreCategoryId } from '../types/app.ts';

export function CategoryIcon({
  category,
  className = 'w-5 h-5',
}: {
  category: StoreCategoryId;
  className?: string;
}) {
  switch (category) {
    case 'app':
      return <Smartphone className={className} />;
    case 'batch':
      return <GraduationCap className={className} />;
    case 'book':
      return <BookOpen className={className} />;
    case 'test':
      return <ClipboardCheck className={className} />;
    case 'quiz':
      return <HelpCircle className={className} />;
    case 'newspaper':
      return <Newspaper className={className} />;
    case 'current_affairs':
      return <Flame className={className} />;
    case 'movie':
      return <Film className={className} />;
    case 'cricket':
      return <Trophy className={className} />;
    case 'khatu_number':
      return <PhoneCall className={className} />;
    case 'social_media':
      return <Share2 className={className} />;
    case 'ticket_booking':
      return <Ticket className={className} />;
  }
}

export function LinkTypeIcon({
  linkType,
  className = 'w-3.5 h-3.5',
}: {
  linkType: LinkType;
  className?: string;
}) {
  switch (linkType) {
    case 'telegram':
      return <Send className={className} />;
    case 'whatsapp':
      return <MessageCircle className={className} />;
    case 'apk':
      return <Download className={className} />;
    case 'video':
      return <Play className={className} />;
    case 'pdf':
      return <FileText className={className} />;
    case 'browser':
    case 'website':
    default:
      return <Globe className={className} />;
  }
}

export function getLinkTypeLabel(linkType: LinkType): string {
  switch (linkType) {
    case 'telegram':
      return 'Telegram';
    case 'whatsapp':
      return 'WhatsApp';
    case 'apk':
      return 'APK App';
    case 'video':
      return 'Video';
    case 'pdf':
      return 'PDF';
    case 'browser':
      return 'Browser';
    default:
      return 'Web Link';
  }
}

export function ResilientMedia({
  src,
  alt,
  category,
  className = '',
  imgClassName = 'w-full h-full object-cover',
  isVideo = false,
}: {
  src: string;
  alt: string;
  category: StoreCategoryId;
  className?: string;
  imgClassName?: string;
  isVideo?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`relative overflow-hidden flex flex-col items-center justify-center bg-gradient-to-br from-[#1d1216] via-[#0e0a11] to-[#1a1019] ${className}`}
      >
        <div
          className="absolute inset-0 opacity-45"
          style={{
            backgroundImage:
              'radial-gradient(circle at 25% 20%, rgba(255,107,26,0.38), transparent 55%), radial-gradient(circle at 80% 80%, rgba(232,76,136,0.28), transparent 52%)',
          }}
        />
        <div className="relative z-10 w-12 h-12 rounded-2xl border border-[#F5B942]/30 bg-black/50 flex items-center justify-center text-[#F5B942] shadow-[0_0_24px_rgba(255,107,26,0.28)]">
          <CategoryIcon category={category} className="w-6 h-6" />
        </div>
      </div>
    );
  }

  if (isVideo) {
    return (
      <video
        src={src}
        className={imgClassName}
        muted
        playsInline
        loop
        autoPlay
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={imgClassName}
    />
  );
}
