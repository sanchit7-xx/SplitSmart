import { CurrencyCode } from '../types';

const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
};

export function getCurrencySymbol(currency: CurrencyCode = 'INR'): string {
  return CURRENCY_SYMBOLS[currency] ?? '₹';
}

export function formatCurrency(
  amount: number,
  currency: CurrencyCode = 'INR',
  options?: { showDecimals?: boolean; signed?: boolean }
): string {
  const symbol = getCurrencySymbol(currency);
  const absAmount = Math.abs(amount);
  const hasDecimals = options?.showDecimals ?? Math.round(absAmount * 100) % 100 !== 0;

  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  const formattedNumber = absAmount.toLocaleString(locale, {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  });

  if (options?.signed) {
    if (amount > 0) return `+${symbol}${formattedNumber}`;
    if (amount < 0) return `-${symbol}${formattedNumber}`;
  } else if (amount < 0) {
    return `-${symbol}${formattedNumber}`;
  }

  return `${symbol}${formattedNumber}`;
}

export function formatDateTime(isoString: string, referenceDate: Date = new Date('2026-12-15T14:55:00+05:30')): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;

  const startOfRef = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffDays = Math.round((startOfRef.getTime() - startOfDate.getTime()) / (1000 * 60 * 60 * 24));

  const timeLabel = date.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });

  if (diffDays === 0) return `Today, ${timeLabel}`;
  if (diffDays === 1) return `Yesterday, ${timeLabel}`;

  const dateLabel = date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
  });
  return `${dateLabel}, ${timeLabel}`;
}

export function formatShortDate(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
