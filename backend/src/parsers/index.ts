import { RawExtraction, DocumentType } from '../types';
import { uid, sha256, parseDate, parseAmount, detectCurrency } from '../utils';
import { parse as parseCsv } from 'csv-parse/sync';
import ExcelJS from 'exceljs';
import fs from 'fs';
import path from 'path';

export interface ParseResult {
  rows: Omit<RawExtraction, 'document_id'>[];
  detectedType: DocumentType;
  parser: string;
  accountName: string | null;
  paymentMethod: string | null;
  currency: string;
  warnings: string[];
}

const DATE_KEYS = ['date', 'transaction date', 'txn date', 'value date', 'posting date', 'trans date', 'posted date', 'tran date'];
const DESC_KEYS = ['description', 'narration', 'particulars', 'details', 'transaction details', 'merchant', 'name', 'remarks', 'transaction description'];
const AMOUNT_KEYS = ['amount', 'amt', 'transaction amount', 'txn amount', 'value', 'debit credit', 'withdrawal deposit'];
const DEBIT_KEYS = ['debit', 'withdrawal', 'withdrawals', 'debit amount', 'dr', 'withdrawal amt', 'debit inr', 'debit (inr)', 'spent', 'withdrawal amount'];
const CREDIT_KEYS = ['credit', 'deposit', 'deposits', 'credit amount', 'cr', 'deposit amt', 'credit inr', 'credit (inr)', 'received', 'deposit amount'];
const REF_KEYS = ['reference', 'ref', 'ref no', 'reference no', 'reference number', 'txn id', 'transaction id', 'utr', 'cheque no', 'cheque/ref no', 'cheque no ref no', 'chq ref no'];
const BAL_KEYS = ['balance', 'closing balance', 'running balance', 'available balance', 'balance inr'];

function normKey(k: string) {
  return k
    .replace(/^\uFEFF/, '') // BOM
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function pick(row: Record<string, any>, keys: string[]): string | null {
  const entries = Object.entries(row).map(([ek, ev]) => [ek.replace(/^\uFEFF/, ''), ev] as const);
  // Prefer exact normalized match, then boundary-safe contains match.
  for (const k of keys) {
    const exact = entries.find(([ek]) => normKey(ek) === k);
    if (exact && exact[1] !== undefined && exact[1] !== null && String(exact[1]).trim() !== '') return String(exact[1]).trim();
  }
  for (const k of keys) {
    const found = entries.find(([ek]) => {
      const n = normKey(ek);
      if (n === k) return false;
      // avoid false positives like "value date" matching amount key "value", or "transaction id" matching "transaction"
      if (k === 'value' && /\bdate\b|\bid\b|\bno\b|\bnumber\b|\btype\b/.test(n)) return false;
      if (k === 'amount' && /\bdate\b|\bid\b|\bno\b|\bnumber\b/.test(n)) return false;
      return n.includes(k);
    });
    if (found && found[1] !== undefined && found[1] !== null && String(found[1]).trim() !== '') return String(found[1]).trim();
  }
  return null;
}

function detectTypeFromText(text: string, fileName: string): DocumentType {
  const t = `${fileName}\n${text}`.toLowerCase();
  const name = fileName.toLowerCase();

  const ccSignals = [
    /credit card statement/, /card statement/, /card no\b/, /card number/, /credit limit/,
    /minimum due/, /minimum amount due/, /total dues/, /billing period/, /payment due date/, /reward points/,
  ];
  const bankSignals = [
    /bank statement/, /account statement/, /saving account/, /savings account/, /current account/,
    /ifsc/, /opening balance/, /closing balance/, /withdrawal/, /deposit/, /account no\b/, /account number/,
    /cheque/, /chq\/ref/, /txn date.*value date|value date.*txn date/,
  ];
  const paymentSignals = [
    /payment gateway/, /settlement/, /payout/, /razorpay/, /stripe/, /paypal/, /payment export/,
    /order[_ ]id/, /merchant_name/, /gateway/, /\brefund\b.*\bpayment\b/,
  ];

  let cc = 0, bank = 0, pay = 0;
  for (const re of ccSignals) if (re.test(t)) cc += 2;
  for (const re of bankSignals) if (re.test(t)) bank += 2;
  for (const re of paymentSignals) if (re.test(t)) pay += 2;
  if (/credit[_ -]?card/.test(name)) cc += 2;
  if (/bank/.test(name)) bank += 2;
  if (/payment|gateway|settlement/.test(name)) pay += 2;

  // strong structural cues
  if (/opening balance/.test(t) && /closing balance/.test(t)) bank += 3;
  if (/debit amount|credit amount|withdrawal amt|deposit amt/.test(t)) bank += 2;
  if (/minimum due|credit limit/.test(t)) cc += 3;

  // "credit card payment" narration inside a bank statement should not force CC type
  if (/credit card payment|cc payment|card bill/.test(t)) { bank += 1; /* neutral signal */ }

  const max = Math.max(cc, bank, pay);
  if (max === 0) return 'unknown';
  if (bank === max && bank >= cc) return 'bank_statement';
  if (cc === max) return 'credit_card_statement';
  if (pay === max) return 'payment_export';
  return 'unknown';
}

function detectAccountName(text: string): string | null {
  const m = text.match(/(?:account\s*(?:no|number|#)|a\/c\s*(?:no\.?)?|card\s*(?:no|number|ending))\s*[:\-]?\s*([xX*\d][xX*\d\s\-]{3,20}\d{2,4})/i);
  if (m) return m[1].replace(/\s+/g, ' ').trim();
  return null;
}

function isNoiseRow(row: Record<string, any>): boolean {
  const values = Object.values(row).map((v) => String(v ?? '').trim()).filter(Boolean);
  if (values.length === 0) return true;
  const joined = values.join(' ').toLowerCase();
  if (/^(opening balance|closing balance|total|sub total|subtotal|grand total|statement summary|payment due|minimum due|credit limit|available limit|billing period)/.test(joined)) return true;
  if (values.some((v) => /^(opening balance|closing balance|brought forward|carried forward|total|sub ?total|grand total)$/i.test(v))) return true;
  // header-like row repeated
  if (values.every((v) => /^(date|description|narration|debit|credit|amount|balance|reference|particulars)$/i.test(v))) return true;
  return false;
}

function rowToExtraction(row: Record<string, any>, rowIndex: number, sourceLabel: string): Omit<RawExtraction, 'document_id'> | null {
  if (isNoiseRow(row)) return null;
  const dateText = pick(row, DATE_KEYS);
  const desc = pick(row, DESC_KEYS) || pick(row, ['transaction', 'memo', 'note']);
  const ref = pick(row, REF_KEYS);

  // amount resolution: single amount column or debit/credit split
  const amtText = pick(row, AMOUNT_KEYS);
  const debitText = pick(row, DEBIT_KEYS);
  const creditText = pick(row, CREDIT_KEYS);
  const balText = pick(row, BAL_KEYS);

  let originalAmountText: string | null = amtText;
  let signedAmountHint: number | null = null;

  if (!amtText && (debitText || creditText)) {
    const dr = parseAmount(debitText).value;
    const cr = parseAmount(creditText).value;
    if (dr !== null && dr !== 0) {
      originalAmountText = /^-|\bdr\b/i.test(String(debitText)) ? debitText : `${debitText} DR`;
      signedAmountHint = -Math.abs(dr);
    }
    else if (cr !== null && cr !== 0) { originalAmountText = creditText; signedAmountHint = Math.abs(cr); }
    else { originalAmountText = debitText || creditText; }
  }

  // skip balance-only / empty rows
  if (!dateText && !desc && !originalAmountText) return null;
  if (!desc && !originalAmountText) return null;
  // skip rows that are just balance
  if (!desc && balText && originalAmountText) return null;

  const warnings: string[] = [];
  const parsedDate = parseDate(dateText);
  if (parsedDate.warning) warnings.push(parsedDate.warning);
  let parsedAmt = parseAmount(originalAmountText);
  if (signedAmountHint !== null && parsedAmt.value !== null) parsedAmt = { value: signedAmountHint };
  else if (signedAmountHint !== null) parsedAmt = { value: signedAmountHint };
  if (parsedAmt.warning) warnings.push(parsedAmt.warning);

  // detect "Dr/Cr" marker in type column
  const typeText = pick(row, ['type', 'dr cr', 'dr/cr', 'dr / cr', 'transaction type', 'debit/credit', 'debit credit']);
  if (typeText && parsedAmt.value !== null) {
    if (/\bdr\b|debit/i.test(typeText)) {
      parsedAmt = { value: -Math.abs(parsedAmt.value) };
      if (originalAmountText && !/^-|\bdr\b/i.test(originalAmountText)) {
        originalAmountText = `${originalAmountText} DR`;
      }
    }
    if (/\bcr\b|credit/i.test(typeText)) {
      parsedAmt = { value: Math.abs(parsedAmt.value) };
    }
  }

  const payload = { ...row };
  const contentKey = [dateText, desc, originalAmountText, ref, rowIndex].join('|');

  return {
    id: uid(),
    page_or_sheet: sourceLabel,
    row_index: rowIndex,
    raw_payload: payload,
    original_date_text: dateText,
    original_amount_text: originalAmountText,
    description: desc,
    reference_number: ref,
    parse_warnings: warnings,
    // @ts-ignore internal
    content_hash: sha256(contentKey),
    // @ts-ignore
    _parsedDate: parsedDate.iso,
    // @ts-ignore
    _parsedAmount: parsedAmt.value,
  } as any;
}

function normalizeHeaderRow(rows: any[][]): { header: string[]; dataStart: number } | null {
  // find the header row: the one containing a date-like and description/amount-like cell
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const cells = rows[i].map((c) => normKey(String(c ?? '')));
    const hasDate = cells.some((c) => DATE_KEYS.some((k) => c === k || c.includes(k)));
    const hasDesc = cells.some((c) => DESC_KEYS.some((k) => c === k || c.includes(k)));
    const hasAmt = cells.some((c) => [...AMOUNT_KEYS, ...DEBIT_KEYS, ...CREDIT_KEYS].some((k) => c === k || c.includes(k)));
    if (hasDate && (hasDesc || hasAmt)) {
      const header = rows[i].map((c, idx) => {
        const s = String(c ?? '').trim();
        return s || `col_${idx}`;
      });
      return { header, dataStart: i + 1 };
    }
  }
  return null;
}

function rowsFromMatrix(matrix: any[][], sourceLabel: string): Omit<RawExtraction, 'document_id'>[] {
  const hdr = normalizeHeaderRow(matrix);
  let objects: Record<string, any>[] = [];
  if (hdr) {
    for (let i = hdr.dataStart; i < matrix.length; i++) {
      const r = matrix[i];
      if (!r || r.every((c) => String(c ?? '').trim() === '')) continue;
      const obj: Record<string, any> = {};
      hdr.header.forEach((h, idx) => { obj[h] = r[idx] ?? ''; });
      objects.push(obj);
    }
  } else {
    // fallback: treat first non-empty row as header
    const first = matrix.findIndex((r) => r && r.some((c) => String(c ?? '').trim() !== ''));
    if (first === -1) return [];
    const header = matrix[first].map((c, idx) => String(c ?? '').trim() || `col_${idx}`);
    for (let i = first + 1; i < matrix.length; i++) {
      const r = matrix[i];
      if (!r || r.every((c) => String(c ?? '').trim() === '')) continue;
      const obj: Record<string, any> = {};
      header.forEach((h, idx) => { obj[h] = r[idx] ?? ''; });
      objects.push(obj);
    }
  }
  const out: Omit<RawExtraction, 'document_id'>[] = [];
  objects.forEach((obj, idx) => {
    const ex = rowToExtraction(obj, idx + 1, sourceLabel);
    if (ex) out.push(ex);
  });
  return out;
}

export async function parseCsvFile(filePath: string, originalName: string): Promise<ParseResult> {
  const buf = fs.readFileSync(filePath);
  const text = buf.toString('utf-8');
  // detect delimiter
  const firstLine = text.split(/\r?\n/).find((l) => l.trim().length > 0) || '';
  const delim = [',', ';', '\t', '|'].sort((a, b) => (firstLine.split(b).length - firstLine.split(a).length))[0] || ',';
  const matrix = parseCsv(text, { columns: false, skip_empty_lines: true, delimiter: delim, relax_column_count: true, trim: true }) as any[][];
  const detectedHeader = normalizeHeaderRow(matrix);
  if (detectedHeader) {
    const rows = rowsFromMatrix(matrix, 'csv');
    const detectedType = detectTypeFromText(text, originalName);
    return {
      rows,
      detectedType,
      parser: 'csv',
      accountName: detectAccountName(text),
      paymentMethod: detectedType === 'credit_card_statement' ? 'credit_card' : detectedType === 'bank_statement' ? 'bank_account' : 'payment_gateway',
      currency: detectCurrency(text),
      warnings: [],
    };
  }

  let records: any[] = [];
  let warnings: string[] = [];
  try {
    records = parseCsv(text, { columns: true, skip_empty_lines: true, delimiter: delim, relax_column_count: true, trim: true });
  } catch (e: any) {
    // fallback to matrix
    const matrix = parseCsv(text, { columns: false, skip_empty_lines: true, delimiter: delim, relax_column_count: true, trim: true });
    const rows = rowsFromMatrix(matrix as any[][], 'csv');
    return { rows, detectedType: detectTypeFromText(text, originalName), parser: 'csv-matrix', accountName: detectAccountName(text), paymentMethod: null, currency: detectCurrency(text), warnings: [`csv header parse fallback: ${e.message}`] };
  }

  // if columns look unusable (single column or numeric headers), try matrix
  const headers = records.length ? Object.keys(records[0]) : [];
  const usable = headers.some((h) => {
    const n = normKey(h);
    return [...DATE_KEYS, ...DESC_KEYS, ...AMOUNT_KEYS, ...DEBIT_KEYS, ...CREDIT_KEYS].some((k) => n.includes(k) || n === k);
  });
  if (!usable) {
    const rows = rowsFromMatrix(matrix, 'csv');
    return { rows, detectedType: detectTypeFromText(text, originalName), parser: 'csv-matrix', accountName: detectAccountName(text), paymentMethod: null, currency: detectCurrency(text), warnings: ['CSV headers not recognized; used matrix fallback'] };
  }

  const rows: Omit<RawExtraction, 'document_id'>[] = [];
  records.forEach((rec, idx) => {
    const ex = rowToExtraction(rec, idx + 1, 'csv');
    if (ex) rows.push(ex);
  });
  const detectedType = detectTypeFromText(text, originalName);
  return { rows, detectedType, parser: 'csv', accountName: detectAccountName(text), paymentMethod: detectedType === 'credit_card_statement' ? 'credit_card' : detectedType === 'bank_statement' ? 'bank_account' : 'payment_gateway', currency: detectCurrency(text), warnings };
}

export async function parseExcelFile(filePath: string, originalName: string): Promise<ParseResult> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(filePath);
  const allRows: Omit<RawExtraction, 'document_id'>[] = [];
  let allText = originalName;
  const warnings: string[] = [];
  wb.eachSheet((ws) => {
    const matrix: any[][] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const vals: any[] = [];
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        vals[colNumber - 1] = cell.value instanceof Object && (cell.value as any).result !== undefined ? (cell.value as any).result : (cell.value instanceof Object && (cell.value as any).text ? (cell.value as any).text : cell.value);
      });
      matrix.push(vals);
    });
    allText += ' ' + matrix.slice(0, 10).map((r) => r.join(' ')).join(' ');
    const rows = rowsFromMatrix(matrix, `sheet:${ws.name}`);
    // reindex to be globally unique within file but keep sheet ref
    rows.forEach((r, i) => { r.row_index = allRows.length + i + 1; });
    allRows.push(...rows);
  });
  if (allRows.length === 0) warnings.push('No transaction-like rows detected in Excel workbook');
  const detectedType = detectTypeFromText(allText, originalName);
  return { rows: allRows, detectedType, parser: 'excel', accountName: detectAccountName(allText), paymentMethod: detectedType === 'credit_card_statement' ? 'credit_card' : detectedType === 'bank_statement' ? 'bank_account' : null, currency: detectCurrency(allText), warnings };
}

type PdfTextItem = { str: string; x: number; y: number; width: number };

function groupPdfLines(items: PdfTextItem[]) {
  const lines: Array<{ y: number; items: PdfTextItem[] }> = [];
  for (const item of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
    let line = lines.find((candidate) => Math.abs(candidate.y - item.y) <= 1.5);
    if (!line) {
      line = { y: item.y, items: [] };
      lines.push(line);
    }
    line.items.push(item);
  }
  return lines.map((line) => line.items.sort((a, b) => a.x - b.x));
}

function parseBankTablePage(items: PdfTextItem[], sourceLabel: string, rowOffset: number) {
  const lines = groupPdfLines(items);
  const headerLine = lines.find((line) => {
    const text = line.map((item) => item.str).join(' ').toLowerCase();
    return /narration/.test(text) && /withdrawal/.test(text) && /deposit/.test(text) && /closing balance/.test(text);
  });
  if (!headerLine) return null;

  const headerX = (pattern: RegExp) => headerLine.find((item) => pattern.test(item.str.toLowerCase()))?.x;
  const narrationX = headerX(/narration/);
  const referenceX = headerX(/(?:chq|cheque).*ref/);
  const valueDateX = headerX(/value\s*dt/);
  const withdrawalX = headerX(/withdrawal/);
  const depositX = headerX(/deposit/);
  const balanceX = headerX(/closing\s*balance/);
  if ([narrationX, referenceX, valueDateX, withdrawalX, depositX, balanceX].some((x) => x === undefined)) return null;

  const datePattern = /^(\d{1,2}[\-/\.]\d{1,2}[\-/\.]\d{2,4}|\d{4}[\-/\.]\d{1,2}[\-/\.]\d{1,2}|\d{1,2}\s+[A-Za-z]{3}\s+\d{2,4})$/;
  const cellText = (line: PdfTextItem[], from: number, to: number) => line
    .filter((item) => item.x >= from && item.x < to)
    .map((item) => item.str.trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  const records: Record<string, string>[] = [];
  let previous: Record<string, string> | null = null;

  for (const line of lines) {
    const dateItem = line.find((item) => item.x < narrationX! && datePattern.test(item.str.trim()));
    if (dateItem) {
      const desc = cellText(line, narrationX!, referenceX!);
      const debit = cellText(line, withdrawalX!, depositX!);
      const credit = cellText(line, depositX!, balanceX!);
      const balance = line.filter((item) => item.x >= balanceX!).map((item) => item.str.trim()).filter(Boolean).join(' ');
      const ref = cellText(line, referenceX!, valueDateX!);
      if (!desc || (!debit && !credit)) {
        previous = null;
        continue;
      }
      previous = {
        Date: dateItem.str.trim(),
        Narration: desc,
        'Chq./Ref.No.': ref,
        'Withdrawal Amt.': debit,
        'Deposit Amt.': credit,
        'Closing Balance': balance,
      };
      records.push(previous);
      continue;
    }

    if (!previous) continue;
    const continuation = cellText(line, narrationX!, referenceX!);
    if (continuation && !/^(brought forward|carried forward)$/i.test(continuation)) {
      previous.Narration = `${previous.Narration} ${continuation}`.replace(/\s+/g, ' ').trim();
    }
  }

  const rows = records
    .map((record, index) => rowToExtraction(record, rowOffset + index + 1, sourceLabel))
    .filter((row): row is Omit<RawExtraction, 'document_id'> => Boolean(row));
  return { rows, text: lines.map((line) => line.map((item) => item.str).join(' ')).join('\n') };
}

export async function parsePdfFile(filePath: string, originalName: string): Promise<ParseResult> {
  // Preserve text-item coordinates so table columns remain distinguishable.
  const pdfParse = require('pdf-parse');
  const buf = fs.readFileSync(filePath);
  const pageMarker = '__SMARTSPEND_PDF_PAGE__';
  const data = await pdfParse(buf, {
    pagerender: async (page: any) => {
      const content = await page.getTextContent({ normalizeWhitespace: true, disableCombineTextItems: true });
      const items: PdfTextItem[] = content.items
        .filter((item: any) => typeof item.str === 'string' && item.str.trim())
        .map((item: any) => ({ str: item.str, x: item.transform[4], y: item.transform[5], width: item.width }));
      return `${pageMarker}${JSON.stringify(items)}`;
    },
  });
  const pages: PdfTextItem[][] = String(data.text || '').split(pageMarker).slice(1).map((page: string) => {
    try { return JSON.parse(page.trim()) as PdfTextItem[]; } catch { return []; }
  });
  let rowOffset = 0;
  const pageResults = pages.map((items, index) => {
    const parsed = parseBankTablePage(items, `pdf page ${index + 1}`, rowOffset);
    rowOffset += parsed?.rows.length || 0;
    return parsed;
  });
  const bankRows = pageResults.some(Boolean)
    ? pageResults.flatMap((page) => page?.rows || [])
    : [];
  const text = pageResults.map((page, index) => page?.text || groupPdfLines(pages[index]).map((line) => line.map((item) => item.str).join(' ')).join('\n')).join('\n');
  const warnings: string[] = [];
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const detectedType = detectTypeFromText(text, originalName);
  const accountName = detectAccountName(text);
  const currency = detectCurrency(text);

  // Heuristic line parser: look for lines starting with a date
  const dateRe = /^(\d{1,2}[\-\/.]\d{1,2}[\-\/.]\d{2,4}|\d{4}[\-\/.]\d{1,2}[\-\/.]\d{1,2}|\d{1,2}\s+[A-Za-z]{3}\s+\d{2,4})\s+(.*)$/;
  // amount at end: optional currency, number, optional CR/DR
  const amtEndRe = /(.+?)\s+(-?\(?[₹$€£]?\s*[\d,]+(?:\.\d{1,2})\)?)\s*(CR|DR|Cr|Dr)?\s*$/;

  const rows: Omit<RawExtraction, 'document_id'>[] = [...bankRows];
  let rowIndex = 0;
  for (let i = 0; rows.length === 0 && i < lines.length; i++) {
    const line = lines[i];
    if (isNoiseLine(line)) continue;
    const dm = line.match(dateRe);
    if (!dm) continue;
    const dateText = dm[1];
    let rest = dm[2].trim();
    // try to extract trailing balance and amount(s)
    // patterns: desc amount balance | desc debit credit balance | desc amount CR/DR
    const am = rest.match(amtEndRe);
    if (!am) {
      // maybe amount on next line
      continue;
    }
    let desc = am[1].trim();
    let amountText = am[2].trim();
    const marker = am[3];
    // if there are two amounts at end (amount + balance), detect: split desc tail
    const twoAmt = desc.match(/(.+?)\s+(-?\(?[₹$€£]?\s*[\d,]+(?:\.\d{1,2})\)?)\s*$/);
    // Heuristic: if desc still ends with a number, that was amount and captured was balance
    if (twoAmt && !/^[A-Za-z]/.test(amountText) === false) {
      // check: common pattern "desc debit credit balance" is hard; prefer keeping last as balance only when 3 numbers present
      // simpler: if twoAmt exists, treat twoAmt[2] as amount and amountText as balance
      const maybeAmt = twoAmt[2].trim();
      const maybeDesc = twoAmt[1].trim();
      // if original amountText looks like a balance (bigger context ambiguous), use maybeAmt as amount, amountText as balance (ignored)
      if (maybeDesc.length >= 3) {
        desc = maybeDesc;
        // keep amountText as balance? No - better: maybeAmt is the txn amount, amountText is balance
        // But we can't be sure. Use the one closer to desc as txn amount when 2 numbers.
        // Actually common: date desc amount balance
        // so maybeAmt = amount, amountText = balance
        // BUT also common: date desc withdrawal deposit balance
        // We'll use maybeAmt as amount and ignore amountText as balance.
        const parsedMaybe = parseAmount(maybeAmt).value;
        const parsedBal = parseAmount(amountText).value;
        if (parsedMaybe !== null) {
          // use maybeAmt as amount
          // amountText likely balance
          amountText = maybeAmt;
          // store balance hint in payload
        }
      }
    }

    // handle CR/DR marker
    let finalAmt = amountText;
    if (marker) finalAmt = amountText + ' ' + marker;

    rowIndex++;
    const parseWarns: string[] = [];
    const pd = parseDate(dateText);
    if (pd.warning) parseWarns.push(pd.warning);
    let pa = parseAmount(finalAmt);
    if (pa.warning) parseWarns.push(pa.warning);
    if (marker && pa.value !== null) {
      if (/dr/i.test(marker)) pa = { value: -Math.abs(pa.value) };
      if (/cr/i.test(marker)) pa = { value: Math.abs(pa.value) };
    }
    // for credit card statements, purchases are usually debits (positive spend shown) - keep sign as-is but mark
    const contentKey = [dateText, desc, finalAmt, rowIndex].join('|');
    rows.push({
      id: uid(),
      page_or_sheet: 'pdf',
      row_index: rowIndex,
      raw_payload: { line, date: dateText, description: desc, amount: finalAmt, marker: marker || null },
      original_date_text: dateText,
      original_amount_text: finalAmt,
      description: desc || '(no description)',
      reference_number: extractRef(desc),
      parse_warnings: parseWarns,
      // @ts-ignore
      content_hash: sha256(contentKey),
      // @ts-ignore
      _parsedDate: pd.iso,
      // @ts-ignore
      _parsedAmount: pa.value,
    } as any);
  }

  if (rows.length === 0) {
    warnings.push('PDF text extraction found no parseable transaction lines. The PDF may be scanned/image-based or use an unsupported layout. You can upload a CSV/XLSX export instead.');
  }

  return {
    rows,
    detectedType,
    parser: bankRows.length ? 'pdf-table' : 'pdf-heuristic',
    accountName,
    paymentMethod: detectedType === 'credit_card_statement' ? 'credit_card' : detectedType === 'bank_statement' ? 'bank_account' : null,
    currency,
    warnings,
  };
}

function isNoiseLine(line: string): boolean {
  const l = line.toLowerCase();
  if (l.length < 5) return true;
  if (/^(page \d|statement period|opening balance|closing balance|total|sub ?total|grand total|payment due|minimum amount due|credit limit|available credit|available limit|billing period|date\s+description|transaction date)/i.test(l)) return true;
  if (/^(account number|card number|name:|address:|branch|ifsc|email|phone|gstin)/i.test(l)) return true;
  return false;
}

function extractRef(desc: string): string | null {
  const m = desc.match(/\b(UPI|NEFT|IMPS|REF|UTR|TXN)[\/:\-\s]*([A-Za-z0-9\-]{6,})\b/i);
  return m ? `${m[1]}-${m[2]}`.slice(0, 60) : null;
}

export async function parseDocument(filePath: string, originalName: string): Promise<ParseResult> {
  const ext = path.extname(originalName).toLowerCase();
  if (ext === '.csv') return parseCsvFile(filePath, originalName);
  if (ext === '.xlsx' || ext === '.xls') return parseExcelFile(filePath, originalName);
  if (ext === '.pdf') return parsePdfFile(filePath, originalName);
  throw new Error(`Unsupported file type: ${ext}`);
}
