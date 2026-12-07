import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';

const dir = path.join(__dirname, '..', 'sample-data');
fs.mkdirSync(dir, { recursive: true });

function writeCsv(name: string, rows: string[][]) {
  const csv = rows.map(r => r.map(v => /[",\n]/.test(v) ? `"${v.replace(/"/g,'""')}"` : v).join(',')).join('\n');
  fs.writeFileSync(path.join(dir, name), csv, 'utf-8');
  console.log('wrote', name);
}

async function main() {
  // 1) HDFC bank statement (CSV format for easy parsing; represents bank statement)
  writeCsv('hdfc_bank_statement.csv', [
    ['Date','Narration','Value Date','Debit Amount','Credit Amount','Chq/Ref Number','Closing Balance'],
    ['01/03/2026','OPENING BALANCE','01/03/2026','','','', '50000.00'],
    ['02/03/2026','UPI-SWIGGY-ORDER 12345@upi','02/03/2026','450.00','','UPI-1001','49550.00'],
    ['03/03/2026','SALARY CREDIT ACME CORP','03/03/2026','','85000.00','NEFT-9001','134550.00'],
    ['05/03/2026','UPI-UBER TRIP 8899@upi','05/03/2026','320.00','','UPI-1002','134230.00'],
    ['07/03/2026','AMAZON PAY INDIA PURCHASE','07/03/2026','2499.00','','UPI-1003','131731.00'],
    ['08/03/2026','NETFLIX SUBSCRIPTION AUTOPAY','08/03/2026','649.00','','UPI-1004','131082.00'],
    ['10/03/2026','INDIAN OIL PETROL PUMP','10/03/2026','2100.00','','POS-2001','128982.00'],
    ['12/03/2026','HDFC CREDIT CARD PAYMENT AUTOPAY','12/03/2026','25000.00','','CCPAY-3001','103982.00'],
    ['15/03/2026','ATM WDL HDFC ATM','15/03/2026','5000.00','','ATM-4001','98982.00'],
    ['18/03/2026','IMPS TRANSFER TO SELF SAVINGS','18/03/2026','10000.00','','IMPS-5001','88982.00'],
    ['20/03/2026','ELECTRICITY BILL BESCOM','20/03/2026','1850.00','','UPI-1005','87132.00'],
    ['22/03/2026','APOLLO PHARMACY PURCHASE','22/03/2026','760.00','','UPI-1006','86372.00'],
    ['25/03/2026','INTEREST CREDIT','25/03/2026','','120.50','INT-7001','86492.50'],
    ['28/03/2026','RENT PAYMENT NOBROKER','28/03/2026','18000.00','','NEFT-9002','68492.50'],
    ['30/03/2026','CLOSING BALANCE','30/03/2026','','','', '68492.50'],
  ]);

  // 2) ICICI bank statement as Excel (different column names)
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Transactions');
  ws.addRows([
    ['Account Statement - ICICI Bank'],
    ['Account No: XXXX4321'],
    [],
    ['Txn Date','Transaction Remarks','Withdrawal Amt (INR)','Deposit Amt (INR)','Balance (INR)','Reference #'],
    ['2026-03-01','Salary Credit ACME CORP','',85000,90000,'ICICI-REF-001'],
    ['2026-03-04','SWIGGY ORDER BANGALORE',380,'',89620,'ICICI-REF-002'],
    ['2026-03-06','UPI-UBER TRIP',320,'',89300,'ICICI-REF-003'], // duplicate of HDFC uber (same day/amount/merchant) to test cross-doc detection? different amount
    ['2026-03-09','AMAZON MARKETPLACE PURCHASE',1599,'',87701,'ICICI-REF-004'],
    ['2026-03-12','CC PAYMENT HDFC CARD',25000,'',62701,'ICICI-REF-CCPAY'], // CC bill payment also visible here (duplicate-ish scenario across banks)
    ['2026-03-14','REFUND AMAZON MARKETPLACE','',1599,64300,'ICICI-REF-005'],
    ['2026-03-18','IMPS TRANSFER FROM SELF','',10000,74300,'IMPS-5001'], // matches HDFC IMPS out
    ['2026-03-21','BOOKMYSHOW MOVIE TICKETS',750,'',73550,'ICICI-REF-006'],
    ['2026-03-26','AIRTEL BROADBAND BILL',999,'',72551,'ICICI-REF-007'],
    ['2026-03-29','GST SERVICE CHARGE',59,'',72492,'ICICI-REF-008'],
  ]);
  await wb.xlsx.writeFile(path.join(dir, 'icici_bank_statement.xlsx'));
  console.log('wrote icici_bank_statement.xlsx');

  // 3) SBI credit card statement (CSV representing PDF-extracted structure)
  writeCsv('sbi_credit_card_statement.csv', [
    ['Transaction Date','Details','Amount (INR)','Type'],
    ['02/03/2026','SWIGGY ORDER 12345','450.00','DR'],
    ['05/03/2026','UBER TRIP 8899','320.00','DR'],
    ['07/03/2026','AMAZON PAY INDIA PURCHASE','2499.00','DR'],
    ['08/03/2026','NETFLIX SUBSCRIPTION','649.00','DR'],
    ['10/03/2026','INDIAN OIL PETROL PUMP','2100.00','DR'],
    ['11/03/2026','MYNTRA FASHION PURCHASE','3499.00','DR'],
    ['13/03/2026','AMAZON REFUND','1599.00','CR'],
    ['16/03/2026','PVR CINEMAS TICKETS','800.00','DR'],
    ['19/03/2026','SWIGGY INSTAMART','620.00','DR'],
    ['24/03/2026','LATE FEE','100.00','DR'],
    ['28/03/2026','PAYMENT RECEIVED THANK YOU','25000.00','CR'],
  ]);

  // 4) Axis bank statement (different date/amount conventions)
  writeCsv('axis_bank_statement.csv', [
    ['Tran Date','Particulars','Debit','Credit','Balance'],
    ['01-03-2026','Opening Balance','','','12000.00'],
    ['03-03-2026','UPI/ZOMATO/food order','560.00','','11440.00'],
    ['06-03-2026','NEFT SALARY BONUS','','15000.00','26440.00'],
    ['12-03-2026','HDFC CREDIT CARD PAYMENT','25000.00','','1440.00'], // same CC bill payment amount/date as other bank
    ['17-03-2026','IRCTC TICKET BOOKING','2140.00','','-700.00'],
    ['20-03-2026','UPI/AMAZON/REFUND','','500.00','-200.00'],
    ['27-03-2026','CASH WITHDRAWAL ATM','2000.00','','-2200.00'],
  ]);

  // 5) Generic payment gateway export
  writeCsv('payment_gateway_export.csv', [
    ['created_at','order_id','merchant_name','amount','currency','status','type','reference'],
    ['2026-03-02 10:15:00','ORD-1001','Swiggy','450.00','INR','SUCCESS','payment','GW-1001'],
    ['2026-03-11 18:30:00','ORD-1002','Myntra','3499.00','INR','SUCCESS','payment','GW-1002'],
    ['2026-03-13 09:00:00','ORD-1002','Myntra','1599.00','INR','SUCCESS','refund','GW-1003'],
    ['2026-03-19 13:45:00','ORD-1003','Swiggy Instamart','620.00','INR','SUCCESS','payment','GW-1004'],
    ['2026-03-22 20:10:00','ORD-1004','Netflix','649.00','INR','SUCCESS','payment','GW-1005'],
  ]);

  // 6) A duplicate-upload copy (same as hdfc) to demonstrate idempotency
  fs.copyFileSync(path.join(dir, 'hdfc_bank_statement.csv'), path.join(dir, 'hdfc_bank_statement_duplicate_copy.csv'));
  console.log('wrote hdfc_bank_statement_duplicate_copy.csv');

  console.log('\nSample data generated in', dir);
  console.log('Includes: cross-doc CC bill payment (25,000) vs card purchases, duplicate rows across sources, refund, internal transfer (IMPS self 10,000), repeated upload copy, mixed formats/date styles.');
}

main().catch(e => { console.error(e); process.exit(1); });
