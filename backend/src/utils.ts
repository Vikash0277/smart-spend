import crypto from 'crypto';
import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';

dayjs.extend(customParseFormat);

export function uid(): string {
  return crypto.randomUUID();
}

export function sha256(buf: Buffer | string): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function contentHash(parts: (string | number | null | undefined)[]): string {
  return sha256(parts.map((p) => (p ?? '')).toString());
}

const DATE_FORMATS = [
  'YYYY-MM-DD', 'DD-MM-YYYY', 'DD/MM/YYYY', 'MM/DD/YYYY', 'DD.MM.YYYY',
  'YYYY/MM/DD', 'DD MMM YYYY', 'DD MMM YY', 'D MMM YYYY', 'D MMM YY',
  'MMM DD, YYYY', 'YYYY-MM-DD HH:mm:ss', 'DD-MM-YYYY HH:mm:ss', 'DD/MM/YYYY HH:mm:ss',
  'DD/MM/YY', 'DD-MM-YY', 'MM/DD/YY', 'D/M/YYYY', 'D-M-YYYY', 'YYYYMMDD'
];

export function parseDate(input: string | null | undefined): { iso: string | null; warning?: string } {
  if (!input) return { iso: null, warning: 'missing date' };
  const s = String(input).trim().replace(/\s+/g, ' ');
  if (!s) return { iso: null, warning: 'missing date' };
  // native ISO first
  const native = dayjs(s);
  if (native.isValid() && /^\d{4}-\d{2}-\d{2}/.test(s)) return { iso: native.format('YYYY-MM-DD') };
  for (const fmt of DATE_FORMATS) {
    const d = dayjs(s, fmt, true);
    if (d.isValid() && d.year() > 1990 && d.year() < 2100) return { iso: d.format('YYYY-MM-DD') };
  }
  // loose fallback
  const loose = new Date(s);
  if (!isNaN(loose.getTime()) && loose.getFullYear() > 1990) {
    return { iso: dayjs(loose).format('YYYY-MM-DD'), warning: `loosely parsed date: ${s}` };
  }
  return { iso: null, warning: `unparseable date: ${s}` };
}

export function parseAmount(input: string | number | null | undefined): { value: number | null; warning?: string } {
  if (input === null || input === undefined || input === '') return { value: null, warning: 'missing amount' };
  if (typeof input === 'number') return { value: round2(input) };
  let s = String(input).trim();
  if (!s || /^-+$/.test(s) || s.toLowerCase() === 'nil') return { value: null };
  const negative = /^\(.*\)$/.test(s) || /^-/.test(s) || /dr$/i.test(s);
  const positive = /cr$/i.test(s);
  s = s.replace(/[()]/g, '').replace(/cr$|dr$/i, '').trim();
  s = s.replace(/[₹$€£\s]/g, '');
  // handle 1.234,56 (eu) vs 1,234.56
  if (/^\d{1,3}(\.\d{3})+,\d{2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d+,\d{2}$/.test(s)) s = s.replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  if (isNaN(n)) return { value: null, warning: `unparseable amount: ${input}` };
  let val = Math.abs(n);
  if (negative && !positive) val = -val;
  return { value: round2(val) };
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function normalizeMerchant(desc: string): string {
  return desc
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .replace(/\b(UPI|NEFT|IMPS|POS|ATM|NFS|ECOM|TXN|REF|NO|TRF|TO|FROM|INB|MB)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}

export function maskAccount(name: string | null | undefined): string | null {
  if (!name) return null;
  const s = String(name).trim();
  if (s.length <= 4) return '****';
  const digits = s.replace(/\D/g, '');
  if (digits.length >= 4) {
    const last4 = digits.slice(-4);
    return s.replace(digits, 'X'.repeat(Math.max(0, digits.length - 4)) + last4).slice(0, 40);
  }
  return 'XXXX' + s.slice(-4);
}

export function detectCurrency(text: string): string {
  if (/₹|INR|RS\.?/i.test(text)) return 'INR';
  if (/\$|USD/i.test(text)) return 'USD';
  if (/€|EUR/i.test(text)) return 'EUR';
  if (/£|GBP/i.test(text)) return 'GBP';
  return 'INR';
}
