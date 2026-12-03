import React, { useState } from 'react';
import { initialsOf } from '../../lib/format';

interface AvatarProps {
  memberId?: string;
  memberCode?: string;
  name: string;
  hasPhoto?: boolean;
  photoVersion?: string | number;
  size?: number;
  rounded?: 'full' | 'square';
  className?: string;
}

const RING_COLORS = [
  'rgba(230, 255, 63, 0.45)',
  'rgba(255, 90, 31, 0.48)',
  'rgba(244, 244, 240, 0.25)',
];

function ringColorForCode(code?: string): string {
  if (!code) return RING_COLORS[0];
  let sum = 0;
  for (let i = 0; i < code.length; i++) sum += code.charCodeAt(i);
  return RING_COLORS[sum % RING_COLORS.length];
}

export const Avatar: React.FC<AvatarProps> = ({
  memberId,
  memberCode,
  name,
  hasPhoto = false,
  photoVersion,
  size = 44,
  rounded = 'full',
  className = '',
}) => {
  const [imgError, setImgError] = useState(false);
  const showPhoto = hasPhoto && memberId && !imgError;
  const radiusClass = rounded === 'square' ? 'rounded-[22px]' : 'rounded-full';
  const ringColor = ringColorForCode(memberCode || name);
  const fontSize = Math.max(13, Math.round(size * 0.34));

  return (
    <div
      className={`relative shrink-0 overflow-hidden flex items-center justify-center select-none ${radiusClass} ${className}`}
      style={{
        width: size,
        height: size,
        background: 'linear-gradient(145deg, #222220 0%, #111110 100%)',
        boxShadow: `inset 0 0 0 1px ${ringColor}`,
      }}
    >
      {showPhoto ? (
        <img
          src={`/api/members/${memberId}/photo${photoVersion ? `?v=${photoVersion}` : ''}`}
          alt={name}
          width={size}
          height={size}
          decoding="async"
          onError={() => setImgError(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span
          className="font-semibold tracking-tight text-[#F4F4F0]"
          style={{ fontSize }}
        >
          {initialsOf(name)}
        </span>
      )}
    </div>
  );
};
