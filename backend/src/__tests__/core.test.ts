import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseDate, parseAmount, normalizeMerchant, maskAccount } from '../utils';
import { parseCsvFile } from '../parsers';
import { categorizeWithRules } from '../categorization';
import { CategoryRule } from '../types';

test('parseDate handles multiple formats and flags invalid dates', () => {
  assert.equal(parseDate('2026-11-01').iso, '2026-11-01');
  assert.equal(parseDate('01/11/2026').iso, '2026-11-01');
  assert.equal(parseDate('15 Nov 2026').iso, '2026-11-15');
  assert.equal(parseDate('20261120').iso, '2026-11-20');

  const missing = parseDate('');
  assert.equal(missing.iso, null);
  assert.ok(missing.warning);

  const bad = parseDate('not-a-date');
  assert.equal(bad.iso, null);
  assert.ok(bad.warning);
});

test('parseAmount handles signs, currency symbols, CR/DR, and European/Indian formats', () => {
  assert.equal(parseAmount('1,250.50').value, 1250.5);
  assert.equal(parseAmount('₹ 2,500.00').value, 2500);
  assert.equal(parseAmount('(450.25)').value, -450.25);
  assert.equal(parseAmount('999.00 DR').value, -999);
  assert.equal(parseAmount('999.00 CR').value, 999);
  assert.equal(parseAmount('1.234,56').value, 1234.56);
  assert.equal(parseAmount('-').value, null);
});

test('normalizeMerchant and maskAccount sanitize values properly', () => {
  assert.equal(normalizeMerchant('UPI/SWIGGY/123456'), 'SWIGGY 123456');
  assert.equal(maskAccount('HDFC Savings 123456789012'), 'HDFC Savings XXXXXXXX9012');
  assert.equal(maskAccount('1234'), '****');
});

test('parseCsvFile normalizes schema-agnostic statement layouts and skips noise rows', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartspend-test-'));

  try {
    // Statement A: Date | Description | Withdrawal | Deposit
    const csvA = path.join(tmpDir, 'stmt_a_bank.csv');
    fs.writeFileSync(
      csvA,
      [
        'Date,Description,Withdrawal,Deposit,Balance',
        '01-11-2026,Opening Balance,,,50000.00',
        '02-11-2026,UPI/SWIGGY ORDER,450.00,,49550.00',
        '03-11-2026,NEFT SALARY,,42000.00,91550.00',
        '30-11-2026,Closing Balance,,,91550.00',
      ].join('\n'),
    );
    const resA = await parseCsvFile(csvA, 'stmt_a_bank.csv');
    assert.equal(resA.rows.length, 2);
    assert.equal((resA.rows[0] as any)._parsedAmount, -450);
    assert.equal((resA.rows[1] as any)._parsedAmount, 42000);

    // Statement C: Txn Date | Particulars | Amount | Dr/Cr
    const csvC = path.join(tmpDir, 'stmt_c_bank.csv');
    fs.writeFileSync(
      csvC,
      [
        'Txn Date;Particulars;Amount;Dr/Cr;Reference',
        '2026-11-05;UBER TRIP BANGALORE;320.50;DR;REF1001',
        '2026-11-06;AMAZON REFUND;320.50;CR;REF1002',
      ].join('\n'),
    );
    const resC = await parseCsvFile(csvC, 'stmt_c_bank.csv');
    assert.equal(resC.rows.length, 2);
    assert.equal((resC.rows[0] as any)._parsedDate, '2026-11-05');
    assert.equal((resC.rows[0] as any)._parsedAmount, -320.5);
    assert.equal((resC.rows[1] as any)._parsedAmount, 320.5);
    assert.equal(resC.rows[0].reference_number, 'REF1001');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('categorizeWithRules classifies standard merchants, transfers, and unknown fallback', () => {
  const rules: CategoryRule[] = [
    { id: '1', pattern: 'SWIGGY|ZOMATO', match_field: 'any', category: 'Food & Dining', priority: 100, enabled: true, created_from_correction: false, created_at: '' },
    { id: '2', pattern: 'UBER|INDIAN OIL', match_field: 'any', category: 'Travel & Transportation', priority: 100, enabled: true, created_from_correction: false, created_at: '' },
    { id: '3', pattern: 'NETFLIX', match_field: 'any', category: 'Subscriptions', priority: 100, enabled: true, created_from_correction: false, created_at: '' },
  ];

  assert.equal(categorizeWithRules(rules, 'SWIGGY ORDER', 'SWIGGY', 'debit', -450).category, 'Food & Dining');
  assert.equal(categorizeWithRules(rules, 'INDIAN OIL FUEL', 'INDIAN OIL', 'debit', -1200).category, 'Travel & Transportation');
  assert.equal(categorizeWithRules(rules, 'NETFLIX SUBSCRIPTION', 'NETFLIX', 'debit', -649).category, 'Subscriptions');
  assert.equal(categorizeWithRules(rules, 'HDFC CREDIT CARD PAYMENT', null, 'transfer', -25000).category, 'Credit Card Payment');
  assert.equal(categorizeWithRules(rules, 'REFUND FROM MERCHANT', null, 'refund', 500).category, 'Refunds');

  const unknown = categorizeWithRules(rules, 'RANDOM LOCAL SHOP', null, 'debit', -100);
  assert.equal(unknown.category, 'Others');
  assert.ok(unknown.confidence < 0.6);
});
