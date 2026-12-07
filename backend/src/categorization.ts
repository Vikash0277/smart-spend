import { db } from './db';
import { uid, normalizeMerchant } from './utils';
import { CategoryRule, TxType } from './types';

export const DEFAULT_CATEGORIES = [
  'Food & Dining',
  'Travel & Transportation',
  'Shopping',
  'Entertainment',
  'Utilities & Bills',
  'Healthcare',
  'Subscriptions',
  'Rent & Housing',
  'Financial Charges',
  'Cash Withdrawals',
  'Transfers',
  'Income',
  'Credit Card Payment',
  'Refunds',
  'Others'
];

type RuleSeed = { pattern: string; category: string; match_field?: 'description' | 'merchant' | 'any'; priority?: number };

const SEED_RULES: RuleSeed[] = [
  { pattern: 'SWIGGY|ZOMATO|EATFIT|DOMINOS|PIZZA|RESTAURANT|CAFE|FOOD|HOTEL DINING|BLINKIT', category: 'Food & Dining' },
  { pattern: 'UBER|OLA|RAPIDO|IRCTC|METRO|RAILWAY|AIR INDIA|INDIGO|MAKEMYTRIP|REDBUS|PETROL|INDIAN OIL|HPCL|BPCL|FUEL|TOLL|FASTAG|PARKING', category: 'Travel & Transportation' },
  { pattern: 'AMAZON|FLIPKART|MYNTRA|AJIO|NYKAA|MEESHO|MALL|RELIANCE RETAIL|DECATHLON|CROMA|STORE', category: 'Shopping' },
  { pattern: 'NETFLIX|SPOTIFY|PRIME VIDEO|HOTSTAR|DISNEY|YOUTUBE|SONY LIV|APPLE.COM/BILL|GOOGLE PLAY', category: 'Subscriptions' },
  { pattern: 'BOOKMYSHOW|PVR|INOX|MOVIE|GAME|STEAM|PLAYSTATION', category: 'Entertainment' },
  { pattern: 'ELECTRIC|BESCOM|TATA POWER|WATER BILL|GAS BILL|BROADBAND|AIRTEL|JIO|VI |VODAFONE|BSNL|DTH|INTERNET|MOBILE RECHARGE|UTILITY', category: 'Utilities & Bills' },
  { pattern: 'HOSPITAL|PHARMA|MEDICAL|CLINIC|APOLLO|1MG|PHARMEASY|DIAGNOSTIC|HEALTH', category: 'Healthcare' },
  { pattern: 'RENT|NOBROKER|HOUSING|MAINTENANCE CHARGE', category: 'Rent & Housing' },
  { pattern: 'ATM WDL|ATM WITHDRAWAL|CASH WITHDRAWAL|CASH WDL|ATM', category: 'Cash Withdrawals' },
  { pattern: 'FEE|CHARGE|GST|INTEREST|FINANCE CHARGE|LATE FEE|ANNUAL FEE|SERVICE CHARGE', category: 'Financial Charges' },
  { pattern: 'CREDIT CARD PAYMENT|CC PAYMENT|CARD PAYMENT|BILLDESK CC|AUTOPAY CC|CC BILL|CARD BILL', category: 'Credit Card Payment' },
  { pattern: 'SALARY|PAYROLL|CREDIT INTEREST|INTEREST CREDIT', category: 'Income' },
  { pattern: 'REFUND|REVERSAL|CHARGEBACK', category: 'Refunds' },
  { pattern: 'NEFT|IMPS|RTGS|TRANSFER|TRF|UPI-.*-.*@|SELF TRANSFER|TO SELF|FROM SELF', category: 'Transfers', priority: 120 },
];

export async function seedDefaultRules() {
  const row = await db.prepare('SELECT COUNT(*) as c FROM category_rules').get() as any;
  const count = Number(row?.c || 0);
  if (count > 0) return;
  await db.transaction(async (tx) => {
    const insert = tx.prepare(
      `INSERT INTO category_rules (id, pattern, match_field, category, priority, enabled, created_from_correction, created_at)
       VALUES (@id, @pattern, @match_field, @category, @priority, true, false, NOW())
       ON CONFLICT (id) DO NOTHING`
    );
    for (const r of SEED_RULES) {
      await insert.run({ id: uid(), pattern: r.pattern, match_field: r.match_field || 'any', category: r.category, priority: r.priority ?? 100 });
    }
  });
}

export async function listRules(): Promise<CategoryRule[]> {
  return await db.prepare('SELECT * FROM category_rules ORDER BY priority ASC, created_at DESC').all() as CategoryRule[];
}

export async function getEnabledRules(): Promise<CategoryRule[]> {
  return await db.prepare('SELECT * FROM category_rules WHERE enabled = true ORDER BY priority ASC').all() as CategoryRule[];
}

export function categorizeWithRules(rules: CategoryRule[], description: string, merchant: string | null, txType: TxType, amount: number): { category: string | null; confidence: number; reason: string } {
  const desc = (description || '').toUpperCase();
  const merch = (merchant || '').toUpperCase();

  // hard signals from type/amount
  if (txType === 'refund') return { category: 'Refunds', confidence: 0.95, reason: 'transaction type is refund' };
  if (txType === 'transfer') {
    // distinguish CC payment
    if (/CREDIT CARD|CC PAYMENT|CARD BILL|CC BILL/.test(desc)) return { category: 'Credit Card Payment', confidence: 0.96, reason: 'credit card payment keywords' };
    return { category: 'Transfers', confidence: 0.9, reason: 'transaction type is transfer' };
  }
  if (amount > 0 && /SALARY|PAYROLL/.test(desc)) return { category: 'Income', confidence: 0.95, reason: 'salary keyword' };

  for (const rule of rules) {
    let re: RegExp;
    try { re = new RegExp(rule.pattern, 'i'); } catch { continue; }
    const hayDesc = rule.match_field === 'merchant' ? merch : rule.match_field === 'description' ? desc : `${desc} ${merch}`;
    if (re.test(hayDesc)) {
      // avoid categorizing obvious income as expense categories
      if (amount > 0 && !['Income', 'Refunds', 'Transfers', 'Credit Card Payment'].includes(rule.category)) {
        continue;
      }
      return { category: rule.category, confidence: 0.88, reason: `rule: ${rule.pattern}` };
    }
  }

  // heuristics
  if (amount > 0) return { category: 'Income', confidence: 0.55, reason: 'positive amount default' };
  return { category: 'Others', confidence: 0.35, reason: 'no rule matched' };
}

export async function learnRuleFromCorrection(description: string, category: string) {
  const merch = normalizeMerchant(description);
  const token = merch.split(' ').find((t) => t.length >= 4) || merch.slice(0, 20);
  if (!token || token.length < 3) return null;
  const pattern = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const exists = await db.prepare('SELECT id FROM category_rules WHERE pattern = ? AND category = ?').get(pattern, category);
  if (exists) return null;
  const id = uid();
  await db.prepare(
    `INSERT INTO category_rules (id, pattern, match_field, category, priority, enabled, created_from_correction, created_at)
     VALUES (?, ?, 'description', ?, 80, true, true, NOW())
     ON CONFLICT (id) DO NOTHING`
  ).run(id, pattern, category);
  return id;
}
