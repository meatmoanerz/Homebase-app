/**
 * Invoice period (YYYY-MM) for a purchase. On or after the break day it goes to
 * next month's invoice, before it to this month's.
 */
export function getInvoicePeriod(expenseDate: string, invoiceBreakDate: number): string {
  const date = new Date(expenseDate)
  const day = date.getDate()
  const month = date.getMonth()
  const year = date.getFullYear()

  if (day >= invoiceBreakDate) {
    const nextMonth = month + 1
    if (nextMonth > 11) return `${year + 1}-01`
    return `${year}-${String(nextMonth + 1).padStart(2, '0')}`
  }

  return `${year}-${String(month + 1).padStart(2, '0')}`
}
