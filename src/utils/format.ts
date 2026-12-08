import type { Language } from '../i18n';

export function formatNumber(value: number, language: Language, maxDecimals = 0): string {
  if (!Number.isFinite(value)) return '0';
  const locale = language === 'hi' ? 'hi-IN' : 'en-IN';
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits: maxDecimals,
    minimumFractionDigits: 0,
  }).format(value);
}

export function formatLitres(value: number, language: Language, maxDecimals = 0): string {
  const num = formatNumber(value, language, maxDecimals);
  return language === 'hi' ? `${num} ली.` : `${num} L`;
}

export function formatDateTime(iso: string | null | undefined, language: Language): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  const locale = language === 'hi' ? 'hi-IN' : 'en-IN';
  try {
    return new Intl.DateTimeFormat(locale, {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Kolkata',
    }).format(new Date(ms)) + (language === 'hi' ? ' IST' : ' IST');
  } catch {
    return new Date(ms).toLocaleString(locale);
  }
}

export function formatDateOnly(iso: string | null | undefined, language: Language): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  const locale = language === 'hi' ? 'hi-IN' : 'en-IN';
  try {
    return new Intl.DateTimeFormat(locale, {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleDateString(locale);
  }
}
