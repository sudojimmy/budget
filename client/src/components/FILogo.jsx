import React, { useState, useEffect } from 'react';
import { getLogoUrl, getFallbackLogoUrl } from '../lib/logos.js';

const BRAND_LOGOS = {
  rbc: (
    <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%' }}>
      <rect width="100" height="100" rx="20" fill="#0051a3" />
      <path d="M25,65 L75,65 L70,40 L50,55 L30,40 Z" fill="#FFD700" />
      <circle cx="50" cy="30" r="6" fill="#FFD700" />
      <text x="50" y="82" fill="#FFFFFF" fontSize="16" fontWeight="bold" textAnchor="middle" fontFamily="sans-serif">RBC</text>
    </svg>
  ),
  td: (
    <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%' }}>
      <rect width="100" height="100" rx="20" fill="#008a00" />
      <text x="50" y="65" fill="#FFFFFF" fontSize="42" fontWeight="bold" textAnchor="middle" fontFamily="sans-serif">TD</text>
    </svg>
  ),
  cibc: (
    <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%' }}>
      <rect width="100" height="100" rx="20" fill="#b00c24" />
      <text x="50" y="63" fill="#FFFFFF" fontSize="30" fontWeight="bold" textAnchor="middle" fontFamily="sans-serif">CIBC</text>
    </svg>
  ),
  scotiabank: (
    <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%' }}>
      <rect width="100" height="100" rx="20" fill="#ec111a" />
      <text x="50" y="66" fill="#FFFFFF" fontSize="48" fontWeight="900" textAnchor="middle" fontFamily="sans-serif">S</text>
    </svg>
  ),
  bmo: (
    <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%' }}>
      <rect width="100" height="100" rx="20" fill="#0079c1" />
      <text x="50" y="63" fill="#FFFFFF" fontSize="30" fontWeight="bold" textAnchor="middle" fontFamily="sans-serif">BMO</text>
    </svg>
  ),
  tangerine: (
    <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%' }}>
      <rect width="100" height="100" rx="20" fill="#ff6600" />
      <path d="M30,70 L70,30 M45,70 L75,40" stroke="#FFFFFF" strokeWidth="10" strokeLinecap="round" />
    </svg>
  ),
  amex: (
    <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%' }}>
      <rect width="100" height="100" rx="20" fill="#0076a3" />
      <text x="50" y="62" fill="#FFFFFF" fontSize="28" fontWeight="bold" textAnchor="middle" fontFamily="sans-serif">AMEX</text>
    </svg>
  ),
  rogers: (
    <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%' }}>
      <rect width="100" height="100" rx="20" fill="#e11b22" />
      <text x="50" y="66" fill="#FFFFFF" fontSize="48" fontWeight="900" textAnchor="middle" fontFamily="sans-serif">R</text>
    </svg>
  ),
  questrade: (
    <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%' }}>
      <rect width="100" height="100" rx="20" fill="#18233c" />
      <path d="M50,25 C33,25 25,35 25,50 C25,65 33,75 50,75 C57,75 62,72 65,67 L75,77 L80,72 L70,62 C73,59 75,55 75,50 C75,35 67,25 50,25 Z M50,65 C40,65 35,58 35,50 C35,42 40,35 50,35 C60,35 65,42 65,50 C65,58 60,65 50,65 Z" fill="#76b82a" />
      <path d="M52,37 C43,37 40,43 40,50 C40,57 43,63 52,63 C61,63 64,57 64,50 C64,43 61,37 52,37 Z" fill="#ffcc00" />
    </svg>
  ),
  wealthsimple: (
    <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%' }}>
      <rect width="100" height="100" rx="20" fill="#1e2229" />
      <circle cx="50" cy="50" r="25" stroke="#d4af37" strokeWidth="8" fill="none" />
      <path d="M38,50 L50,38 L62,50 L50,62 Z" fill="#d4af37" />
    </svg>
  ),
  manulife: (
    <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%' }}>
      <rect width="100" height="100" rx="20" fill="#00A758" />
      <text x="50" y="68" fill="#FFFFFF" fontSize="52" fontWeight="bold" textAnchor="middle" fontFamily="sans-serif">M</text>
    </svg>
  ),
  canadalife: (
    <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%' }}>
      <rect width="100" height="100" rx="20" fill="#007934" />
      <path d="M50,25 C60,25 65,35 58,45 C68,40 75,50 65,58 C60,62 55,62 50,65 L50,75 L46,75 L46,65 C41,62 36,62 31,58 C21,50 28,40 38,45 C31,35 36,25 46,25 Z" fill="#FFFFFF" />
    </svg>
  ),
  etrade: (
    <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%' }}>
      <rect width="100" height="100" rx="20" fill="#3f1c5f" />
      <path d="M40,30 L60,50 L40,70 L50,70 L70,50 L50,30 Z" fill="#76b82a" />
      <path d="M20,30 L40,50 L20,70 L30,70 L50,50 L30,30 Z" fill="#76b82a" />
    </svg>
  ),
  shareworks: (
    <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%' }}>
      <rect width="100" height="100" rx="20" fill="#005a9c" />
      <text x="50" y="62" fill="#FFFFFF" fontSize="18" fontWeight="bold" textAnchor="middle" fontFamily="sans-serif">SHARE</text>
    </svg>
  ),
  house: (
    <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%' }}>
      <rect width="100" height="100" rx="20" fill="#334155" />
      <path d="M25,50 L50,25 L75,50 L75,75 L55,75 L55,55 L45,55 L45,75 L25,75 Z" fill="#FFFFFF" />
    </svg>
  ),
  default: (
    <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%' }}>
      <rect width="100" height="100" rx="20" fill="#1e293b" />
      <path d="M20,75 L80,75 L80,70 L20,70 Z M25,65 L32,65 L32,45 L25,45 Z M40,65 L47,65 L47,45 L40,45 Z M55,65 L62,65 L62,45 L55,45 Z M70,65 L77,65 L77,45 L70,45 Z M20,40 L80,40 L50,20 Z" fill="#94a3b8" />
    </svg>
  ),
};

function getBrandLogo(name) {
  if (!name) return null;
  const key = name.toLowerCase().trim();

  if (key.includes('rbc') || key.includes('royal bank')) return BRAND_LOGOS.rbc;
  if (key.includes('td')) return BRAND_LOGOS.td;
  if (key.includes('cibc')) return BRAND_LOGOS.cibc;
  if (key.includes('scotia')) return BRAND_LOGOS.scotiabank;
  if (key.includes('bmo') || key.includes('bank of montreal')) return BRAND_LOGOS.bmo;
  if (key.includes('tangerine')) return BRAND_LOGOS.tangerine;
  if (key.includes('amex') || key.includes('american express')) return BRAND_LOGOS.amex;
  if (key.includes('rogers')) return BRAND_LOGOS.rogers;
  if (key.includes('questrade')) return BRAND_LOGOS.questrade;
  if (key.includes('wealthsimple')) return BRAND_LOGOS.wealthsimple;
  if (key.includes('manulife') || key.includes('manual life')) return BRAND_LOGOS.manulife;
  if (key.includes('canada life')) return BRAND_LOGOS.canadalife;
  if (key.includes('etrade') || key.includes('e*trade')) return BRAND_LOGOS.etrade;
  if (key.includes('sharework') || key.includes('shareworks')) return BRAND_LOGOS.shareworks;
  if (
    key.includes('house') ||
    key.includes('home') ||
    key.includes('property') ||
    key.includes('real estate')
  ) {
    return BRAND_LOGOS.house;
  }

  return null;
}

export default function FILogo({ name, type, size = 36 }) {
  const brandSvg = getBrandLogo(name);

  // Load order:
  //  1. Clearbit Logo API (real app/brand logo from internet)
  //  2. Google high-res favicon (reliable fallback image)
  //  3. Offline Brand SVG vectors (pre-designed premium SVG paths)
  //  4. Default generic bank/house SVGs
  const primary = getLogoUrl(name);
  const fallback = getFallbackLogoUrl(name);

  const [src, setSrc] = useState(primary);
  const [triedFallback, setTriedFallback] = useState(false);
  const [failed, setFailed] = useState(!primary);

  // Reset logo states when the name changes
  useEffect(() => {
    const freshPrimary = getLogoUrl(name);
    setSrc(freshPrimary);
    setTriedFallback(false);
    setFailed(!freshPrimary);
  }, [name]);

  function handleError() {
    if (!triedFallback && fallback && src !== fallback) {
      setTriedFallback(true);
      setSrc(fallback);
    } else {
      setFailed(true);
    }
  }

  const radius = Math.round(size * 0.25);
  const imgSize = Math.round(size * 0.70);
  const hasSrc = !failed && src;

  return (
    <div
      style={{
        width: size,
        height: size,
        minWidth: size,
        borderRadius: radius,
        background: hasSrc ? '#ffffff' : 'var(--bg-elevated, #f4f4ef)',
        border: hasSrc
          ? '1px solid #e6e5de'
          : '1px solid var(--border, #e6e5de)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        flexShrink: 0,
        transition: 'background 0.2s ease',
      }}
    >
      {hasSrc ? (
        <img
          src={src}
          alt={name}
          onError={handleError}
          style={{
            width: imgSize,
            height: imgSize,
            objectFit: 'contain',
            display: 'block',
          }}
        />
      ) : brandSvg ? (
        <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {brandSvg}
        </div>
      ) : (
        <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {type === 'real_estate' ? BRAND_LOGOS.house : BRAND_LOGOS.default}
        </div>
      )}
    </div>
  );
}
