import { useState } from 'react';

interface RoxenMarkProps {
  logoUrl?: string;
  size?: number;
  className?: string;
}

export function RoxenMark({ logoUrl, size = 32, className = '' }: RoxenMarkProps) {
  const [imgError, setImgError] = useState(false);

  if (logoUrl && logoUrl.trim() && !imgError) {
    return (
      <img
        src={logoUrl}
        alt="ROXEN logo"
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        style={{ width: size, height: size }}
        className={`rounded-xl object-cover shrink-0 ring-1 ring-cyan-400/50 shadow-[0_0_16px_rgba(0,225,255,0.4)] ${className}`}
      />
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 drop-shadow-[0_0_10px_rgba(0,212,255,0.55)] ${className}`}
    >
      <defs>
        <linearGradient id="roxenPrismGrad" x1="2" y1="2" x2="38" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF3BFF" />
          <stop offset="48%" stopColor="#8B2CFF" />
          <stop offset="100%" stopColor="#00F0FF" />
        </linearGradient>
        <linearGradient id="roxenBgGrad" x1="2" y1="2" x2="38" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1B1052" />
          <stop offset="100%" stopColor="#071B4A" />
        </linearGradient>
      </defs>
      <rect
        x="2"
        y="2"
        width="36"
        height="36"
        rx="11"
        fill="url(#roxenBgGrad)"
        stroke="url(#roxenPrismGrad)"
        strokeWidth="2"
      />
      <path
        d="M12 28V12H21.2C24.4 12 26.6 13.9 26.6 16.9C26.6 19.2 25.1 20.9 22.8 21.5L27.5 28H23.1L18.9 21.9H15.6V28H12ZM15.6 18.8H20.8C22.2 18.8 23.1 18.0 23.1 16.9C23.1 15.7 22.2 15.0 20.8 15.0H15.6V18.8Z"
        fill="url(#roxenPrismGrad)"
      />
    </svg>
  );
}

interface UserAvatarProps {
  photoUrl?: string;
  displayName: string;
  userId?: number;
  sizeClass?: string;
  textClass?: string;
  glowRing?: boolean;
}

export function UserAvatar({
  photoUrl,
  displayName,
  userId,
  sizeClass = 'w-10 h-10',
  textClass = 'text-sm',
  glowRing = true,
}: UserAvatarProps) {
  const [imgError, setImgError] = useState(false);
  const initials = (displayName || (userId ? `U${userId}` : 'R'))
    .trim()
    .slice(0, 2)
    .toUpperCase();

  const inner =
    photoUrl && photoUrl.trim() && !imgError ? (
      <img
        src={photoUrl}
        alt={`${displayName} profile`}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className="w-full h-full rounded-full object-cover bg-[#0B113D]"
      />
    ) : (
      <div
        aria-label={`${displayName} avatar`}
        className={`w-full h-full rounded-full flex items-center justify-center font-display font-bold ${textClass} text-white bg-gradient-to-br from-[#6D28D9] via-[#1D2B7B] to-[#009DFF]`}
      >
        {initials}
      </div>
    );

  if (glowRing) {
    return (
      <div className={`${sizeClass} roxen-avatar-ring shrink-0`}>
        <div className="w-full h-full rounded-full overflow-hidden bg-[#060929] p-[1.5px]">
          {inner}
        </div>
      </div>
    );
  }

  return (
    <div className={`${sizeClass} rounded-full overflow-hidden shrink-0 border border-cyan-300/40`}>
      {inner}
    </div>
  );
}
