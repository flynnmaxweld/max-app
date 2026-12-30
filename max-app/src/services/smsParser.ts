import type { AutoCategoryRule } from '../types/domain';
import { todayPlainDate } from './dates';
import { parseAmountToMinor } from './money';

export const DEFAULT_AUTO_CATEGORY_RULES: AutoCategoryRule[] = [
  { id: 'rule-food-1', keyword: 'swiggy', category: 'Food' },
  { id: 'rule-food-2', keyword: 'zomato', category: 'Food' },
  { id: 'rule-food-3', keyword: 'starbucks', category: 'Food' },
  { id: 'rule-groc-1', keyword: 'blinkit', category: 'Groceries' },
  { id: 'rule-groc-2', keyword: 'zepto', category: 'Groceries' },
  { id: 'rule-groc-3', keyword: 'bigbasket', category: 'Groceries' },
  { id: 'rule-tr-1', keyword: 'uber', category: 'Transport' },
  { id: 'rule-tr-2', keyword: 'ola', category: 'Transport' },
  { id: 'rule-tr-3', keyword: 'rapido', category: 'Transport' },
  { id: 'rule-bill-1', keyword: 'airtel', category: 'Bills' },
  { id: 'rule-bill-2', keyword: 'jio', category: 'Bills' },
  { id: 'rule-bill-3', keyword: 'electricity', category: 'Bills' },
  { id: 'rule-shop-1', keyword: 'amazon', category: 'Shopping' },
  { id: 'rule-shop-2', keyword: 'flipkart', category: 'Shopping' },
  { id: 'rule-hlth-1', keyword: 'apollo', category: 'Health' },
  { id: 'rule-hlth-2', keyword: 'pharmeasy', category: 'Health' },
];

export interface ParsedBankAlert {
  txType: 'expense' | 'income';
  amountMinor: number;
  merchant: string;
  category: string;
  date: string;
  accountHint: string | null;
}

export function categorizeMerchant(text: string, rules: AutoCategoryRule[], txType: 'expense' | 'income'): string {
  if (txType === 'income') {
    const lower = text.toLowerCase();
    if (lower.includes('salary') || lower.includes('payroll')) return 'Salary';
    if (lower.includes('refund')) return 'Refund';
    return 'Income';
  }
  const lower = text.toLowerCase();
  for (const rule of rules) {
    if (rule.keyword && lower.includes(rule.keyword.toLowerCase())) {
      return rule.category;
    }
  }
  return 'Other';
}

export function parseBankAlertText(
  rawText: string,
  rules: AutoCategoryRule[]
): ParsedBankAlert | null {
  const text = rawText.trim();
  if (!text) return null;

  const lower = text.toLowerCase();
  const isIncome =
    /\b(credited|received|deposited|salary|refund)\b/i.test(lower) &&
    !/\b(debited|spent|paid|withdrawn|sent)\b/i.test(lower);
  const txType: 'expense' | 'income' = isIncome ? 'income' : 'expense';

  // Match INR / Rs / ₹ / USD / $ amounts
  const amountMatch = text.match(/(?:rs\.?|inr|₹|\$|usd|eur|€)\s*([\d,]+(?:\.\d{1,2})?)/i)
    ?? text.match(/([\d,]+(?:\.\d{1,2})?)\s*(?:rs\.?|inr|debited|credited)/i);

  if (!amountMatch?.[1]) return null;
  const amountMinor = parseAmountToMinor(amountMatch[1].replace(/,/g, ''));
  if (!amountMinor || amountMinor <= 0) return null;

  // Extract account hint like XX1234 or A/c 4321
  const acctMatch = text.match(/(?:a\/c|acct|account|card)\s*(?:no\.?)?\s*[x*]*(\d{3,4})/i);
  const accountHint = acctMatch ? `XX${acctMatch[1]}` : null;

  // Extract merchant after "at", "to", "via", "for"
  const merchantMatch = text.match(/\b(?:at|to|towards|info[:\s]+)\s+([A-Za-z0-9 &._-]{2,32})/i);
  const merchant = merchantMatch?.[1]?.trim().replace(/\s+(on|via|ref|upi).*$/i, '').trim() || 'Bank Alert';

  const category = categorizeMerchant(`${merchant} ${text}`, rules, txType);

  return {
    txType,
    amountMinor,
    merchant,
    category,
    date: todayPlainDate(),
    accountHint,
  };
}
