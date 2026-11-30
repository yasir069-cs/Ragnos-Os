import React, { useEffect, useState } from 'react';
import { GYM_LOGO_PATH } from '../../data/mockData';
import { getGymInitials, resolveLogoBackdrop } from '../../lib/branding';

export function BrandLogo({
  src,
  alt,
  backdrop,
  className = 'h-10 w-16 rounded-lg',
  imgClassName = 'p-1',
  initialsClassName = 'text-xs',
}: {
  src?: string;
  alt: string;
  backdrop?: 'dark' | 'light';
  className?: string;
  imgClassName?: string;
  initialsClassName?: string;
}) {
  const effectiveSrc = src?.trim() || GYM_LOGO_PATH;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [effectiveSrc]);

  const resolvedBackdrop = resolveLogoBackdrop({
    logoUrl: effectiveSrc,
    logoBackdrop: backdrop,
  });

  const frameCls =
    resolvedBackdrop === 'light'
      ? 'bg-white border border-slate-200/90 text-slate-900'
      : 'bg-[#0B0F17] border border-slate-700/80 text-white';

  return (
    <div
      className={`overflow-hidden shrink-0 flex items-center justify-center ${frameCls} ${className}`}
    >
      {failed ? (
        <span
          aria-label={alt}
          className={`font-extrabold tracking-tight select-none ${initialsClassName}`}
        >
          {getGymInitials(alt)}
        </span>
      ) : (
        <img
          src={effectiveSrc}
          alt={alt}
          onError={() => setFailed(true)}
          className={`h-full w-full object-contain ${imgClassName}`}
        />
      )}
    </div>
  );
}
