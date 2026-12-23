import Papa from 'papaparse'

/**
 * Decodes a CSV file buffer using the correct character encoding.
 *
 * Swedish bank exports vary:
 *   - SEB: UTF-8 with BOM
 *   - Amex: UTF-8
 *   - Swedbank: Windows-1252 (Latin-1) — this is what breaks å/ä/ö
 *
 * Strategy: try UTF-8 strictly. If it produces replacement characters (U+FFFD)
 * or fails, fall back to Windows-1252.
 */
export function decodeCsvBuffer(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)

  // Check for UTF-8 BOM (EF BB BF) → definitely UTF-8
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes)
  }

  // Try strict UTF-8 — throws on invalid sequences
  try {
    const strict = new TextDecoder('utf-8', { fatal: true })
    return strict.decode(bytes)
  } catch {
    // Invalid UTF-8 → assume Windows-1252 (covers Swedbank)
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

/**
 * Each bank exports transactions in a slightly different CSV format.
 * These parsers normalize them into a common shape so the import flow
 * can apply category mappings and write to expenses.
 */

/** 'Kreditkort' = any other card, the same value the Apple Pay link uses (OTHER_CARD_BANK). */
export type FileBank = 'SEB' | 'Swedbank' | 'Amex' | 'Norwegian' | 'Kreditkort'

export interface NormalizedTransaction {
  date: string // YYYY-MM-DD
  description: string
  amount: number // positive for expenses, negative for refunds/income
  bank: FileBank
  /** Card member first name (Amex only) — used to show who made the purchase */
  cardholder?: string | null
  /** Original raw row for debugging / preserving notes */
  rawRow?: Record<string, string>
}

export interface BankParseResult {
  transactions: NormalizedTransaction[]
  errors: string[]
  detectedBank: FileBank | 'Unknown'
}

// ----- Date helpers -----

function parseSwedishDate(s: string): string | null {
  // "2026-05-22" or "2026/05/22"
  const trimmed = s.trim().replace(/\//g, '-')
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed
  // "22/05/2026" (DD/MM/YYYY) — Swedish-style
  const m = trimmed.match(/^(\d{2})-(\d{2})-(\d{4})$/)
  if (m) return `${m[3]}-${m[2]}-${m[1]}`
  return null
}

function parseUSDate(s: string): string | null {
  // MM/DD/YYYY (Amex)
  const m = s.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (!m) return null
  const mm = m[1].padStart(2, '0')
  const dd = m[2].padStart(2, '0')
  return `${m[3]}-${mm}-${dd}`
}

// ----- Amount helpers -----

/**
 * Parses an amount from either Swedish or English number format.
 *
 *   Swedish:  "1 350,00"  "1350,00"  "26,62"   (comma = decimal, space = thousands)
 *   English:  "1,350.00"  "1350.00"  "26.62"   (period = decimal, comma = thousands)
 *
 * Strategy: strip spaces and currency text, then decide which of comma/period
 * is the decimal separator by looking at which one appears LAST.
 */
function parseSwedishAmount(s: string): number | null {
  if (!s) return null
  let cleaned = s.toString().trim().replace(/\s/g, '').replace(/kr/gi, '').replace(/[$€£]/g, '')
  if (!cleaned) return null

  const lastComma = cleaned.lastIndexOf(',')
  const lastDot = cleaned.lastIndexOf('.')

  if (lastComma > -1 && lastDot > -1) {
    // Both present — the last one is the decimal separator
    if (lastComma > lastDot) {
      // Swedish: "1.350,00" → remove dots (thousands), comma → decimal
      cleaned = cleaned.replace(/\./g, '').replace(',', '.')
    } else {
      // English: "1,350.00" → remove commas (thousands)
      cleaned = cleaned.replace(/,/g, '')
    }
  } else if (lastComma > -1) {
    // Only comma — treat as decimal (Swedish "1350,00")
    // unless it looks like a thousands group (e.g. "1,350" with exactly 3 digits after)
    const after = cleaned.length - lastComma - 1
    if (after === 3 && !cleaned.slice(0, lastComma).includes(',')) {
      // Ambiguous "1,350" — treat comma as thousands → 1350
      cleaned = cleaned.replace(',', '')
    } else {
      cleaned = cleaned.replace(',', '.')
    }
  }
  // Only dot, or no separator → already valid

  const n = parseFloat(cleaned)
  return isNaN(n) ? null : n
}

// ----- SEB -----

/**
 * SEB CSV format:
 *   - UTF-8 with BOM
 *   - Semicolon-separated
 *   - Headers: "Bokföringsdatum";"Valutadatum";"Verifikationsnummer";"Text";"Belopp";"Saldo"
 *   - Amount: negative for expenses, positive for incoming
 */
function parseSEB(csvText: string): BankParseResult {
  const transactions: NormalizedTransaction[] = []
  const errors: string[] = []

  // Strip BOM if present
  const cleaned = csvText.replace(/^\uFEFF/, '')

  const result = Papa.parse<Record<string, string>>(cleaned, {
    header: true,
    delimiter: ';',
    skipEmptyLines: true,
  })

  for (const row of result.data) {
    const date = parseSwedishDate(row['Bokföringsdatum'] || row['Bokforingsdatum'] || '')
    const description = (row['Text'] || '').trim()
    const rawAmount = parseSwedishAmount(row['Belopp'] || '')

    if (!date || !description || rawAmount === null) continue

    // Skip Swish to Amanda per project rules
    if (description.includes('46705204919')) continue

    // SEB shows expenses as negative — flip to positive for our model
    transactions.push({
      date,
      description,
      amount: -rawAmount,
      bank: 'SEB',
      rawRow: row,
    })
  }

  if (result.errors.length > 0) {
    errors.push(...result.errors.slice(0, 3).map(e => `Rad ${e.row}: ${e.message}`))
  }

  return { transactions, errors, detectedBank: 'SEB' }
}

// ----- Swedbank -----

/**
 * Swedbank CSV format:
 *   - Windows-1252 encoded (we assume already decoded as UTF-8 in browser)
 *   - Comma-separated
 *   - Row 1 is metadata, skip
 *   - Headers row 2: "Radnummer","Clearingnummer","Kontonummer","Produkt",
 *                    "Valuta","Bokföringsdag","Transaktionsdag","Valutadag",
 *                    "Referens","Beskrivning","Belopp","Bokfört saldo"
 */
function parseSwedbank(csvText: string): BankParseResult {
  const transactions: NormalizedTransaction[] = []
  const errors: string[] = []

  // Try to skip metadata row by looking for the actual header line
  const lines = csvText.split(/\r?\n/)
  let headerIdx = lines.findIndex(l => l.includes('Bokföringsdag') || l.includes('Beskrivning'))
  if (headerIdx === -1) headerIdx = 1 // fallback

  const body = lines.slice(headerIdx).join('\n')

  const result = Papa.parse<Record<string, string>>(body, {
    header: true,
    delimiter: ',',
    skipEmptyLines: true,
  })

  for (const row of result.data) {
    const date = parseSwedishDate(
      row['Bokföringsdag'] || row['Transaktionsdag'] || row['Bokforingsdag'] || ''
    )
    const description = (row['Beskrivning'] || row['Referens'] || '').trim()
    const rawAmount = parseSwedishAmount(row['Belopp'] || '')

    if (!date || !description || rawAmount === null) continue
    if (description.includes('46705204919')) continue

    transactions.push({
      date,
      description,
      amount: -rawAmount,
      bank: 'Swedbank',
      rawRow: row,
    })
  }

  if (result.errors.length > 0) {
    errors.push(...result.errors.slice(0, 3).map(e => `Rad ${e.row}: ${e.message}`))
  }

  return { transactions, errors, detectedBank: 'Swedbank' }
}

// ----- Amex -----

/**
 * Amex CSV format (Swedish export is a hybrid):
 *   - UTF-8
 *   - Comma-separated, amounts quoted with comma decimals: "1350,00"
 *   - MM/DD/YYYY dates (American), even in Swedish exports
 *   - Headers vary by locale:
 *       EN: Date, Description, Card Member, Account #, Amount
 *       SV: Datum, Beskrivning, Kortmedlem, Konto #, Belopp
 *   - Amount sign varies between Amex export variants. We detect the charge
 *     sign from the file and normalize expenses to positive values.
 */
function parseAmex(csvText: string): BankParseResult {
  const transactions: NormalizedTransaction[] = []
  const errors: string[] = []

  const result = Papa.parse<Record<string, string>>(csvText, {
    header: true,
    delimiter: ',',
    skipEmptyLines: true,
  })

  // Resolve column names across EN/SV variants
  const headers = result.meta.fields || []
  const find = (...candidates: string[]) =>
    headers.find((h) => candidates.some((c) => h.trim().toLowerCase() === c.toLowerCase()))

  const dateKey = find('Datum', 'Date')
  const descKey = find('Beskrivning', 'Description')
  const amountKey = find('Belopp', 'Amount')
  const cardholderKey = find('Kortmedlem', 'Card Member')

  if (!dateKey || !descKey || !amountKey) {
    errors.push(
      `Kunde inte hitta kolumnerna. Hittade: ${headers.join(', ')}. ` +
      `Förväntar Datum/Date, Beskrivning/Description, Belopp/Amount.`
    )
    return { transactions, errors, detectedBank: 'Amex' }
  }

  // Extract first name from a "Card Member" value like "TIM ANDERSSON" -> "Tim"
  const firstName = (full: string): string | null => {
    const token = full.trim().split(/\s+/)[0]
    if (!token) return null
    return token.charAt(0).toUpperCase() + token.slice(1).toLowerCase()
  }

  const parsedRows: Array<{
    date: string
    description: string
    rawAmount: number
    cardholder: string | null
    row: Record<string, string>
  }> = []

  for (const row of result.data) {
    const date = parseUSDate(row[dateKey] || '')
    // Collapse multiple spaces in Amex descriptions ("EASYPARK     STOCKHOLM")
    const description = (row[descKey] || '').replace(/\s{2,}/g, ' ').trim()
    const rawAmount = parseSwedishAmount(row[amountKey] || '')

    if (!date || !description || rawAmount === null || !Number.isFinite(rawAmount)
      || !Number.isFinite(Date.parse(date))
      || new Date(date).toISOString().slice(0, 10) !== date) {
      errors.push('Amex-exporten innehåller en ogiltig transaktionsrad.')
      continue
    }

    parsedRows.push({
      date,
      description,
      cardholder: cardholderKey ? firstName(row[cardholderKey] || '') : null,
      rawAmount,
      row,
    })
  }

  // Most rows in a card export are purchases. Exclude obvious credits/payments
  // when detecting whether this particular export uses + or - for charges.
  const paymentPattern = /^(betalning mottagen|inbetalning mottagen|payment received|payment thank you|payment - thank you|tack för din betalning)\b/i
  const creditPattern = /(refund|återbetalning|credit|kredit)/i
  const credits = parsedRows.filter((row) => (creditPattern.test(row.description) || paymentPattern.test(row.description)) && row.rawAmount !== 0)
  const creditSigns = new Set(credits.map((row) => Math.sign(row.rawAmount)))
  if (creditSigns.size > 1) {
    errors.push('Amex-exporten har motstridiga tecken för krediteringar. Kontrollera filen.')
    return { transactions: [], errors, detectedBank: 'Amex' }
  }
  const likelyCharges = parsedRows.filter((row) => !creditPattern.test(row.description) && !paymentPattern.test(row.description))
  const signSample = likelyCharges
  const negativeCharges = signSample.filter((row) => row.rawAmount < 0).length
  if (creditSigns.size === 0 && negativeCharges > 0) {
    errors.push('Kan inte säkert skilja köp från returer i Amex-exporten. Teckenkonventionen behöver verifieras.')
    return { transactions: [], errors, detectedBank: 'Amex' }
  }
  const chargeMultiplier = creditSigns.size === 1 ? -[...creditSigns][0] : 1

  for (const row of parsedRows) {
    if (paymentPattern.test(row.description) || row.rawAmount === 0) continue
    transactions.push({
      date: row.date,
      description: row.description,
      amount: row.rawAmount * chargeMultiplier,
      bank: 'Amex',
      cardholder: row.cardholder,
      rawRow: row.row,
    })
  }

  if (result.errors.length > 0) {
    errors.push(...result.errors.slice(0, 3).map(e => `Rad ${e.row}: ${e.message}`))
  }

  return { transactions, errors, detectedBank: 'Amex' }
}

// ----- Auto-detection -----

export function detectBank(csvText: string): 'SEB' | 'Swedbank' | 'Amex' | 'Unknown' {
  const first200 = csvText.slice(0, 1000).toLowerCase()

  // Amex: has Kortmedlem/Card Member or Konto # column, or MM/DD/YYYY dates
  if (first200.includes('kortmedlem') || first200.includes('card member') || first200.includes('konto #')) return 'Amex'

  if (first200.includes('bokföringsdatum') && first200.includes(';')) return 'SEB'
  if (first200.includes('bokföringsdag') || first200.includes('clearingnummer')) return 'Swedbank'
  if (first200.includes('card member') || /^\s*"?date"?,/i.test(csvText)) return 'Amex'

  // Amex Swedish header pattern
  if (/^datum,beskrivning/i.test(csvText.trim())) return 'Amex'

  // Heuristic: semicolon-delimited Swedish format → SEB
  if (csvText.includes(';') && /\d{4}-\d{2}-\d{2}/.test(csvText)) return 'SEB'

  return 'Unknown'
}

export function parseBankCsv(
  csvText: string,
  bank: 'SEB' | 'Swedbank' | 'Amex' | 'Kreditkort' | 'auto'
): BankParseResult {
  const actualBank = bank === 'auto' ? detectBank(csvText) : bank

  switch (actualBank) {
    case 'SEB':
      return parseSEB(csvText)
    case 'Swedbank':
      return parseSwedbank(csvText)
    case 'Amex':
      return parseAmex(csvText)
    case 'Kreditkort':
      return parseCardRows(csvToRows(csvText))
    default:
      return {
        transactions: [],
        errors: ['Kände inte igen filen. Är det ett kreditkort, välj Annat kort. Annars väljer du bank.'],
        detectedBank: 'Unknown',
      }
  }
}

// ----- Bank Norwegian (Excel .xlsx) -----
//
// Kolumner: TransactionDate, Text, Type, Currency Amount, Currency Rate,
// Currency, Amount, Merchant Area, Merchant Category, BookDate, ValueDate
//
// * Köp/uttag har NEGATIVT belopp → vänds till positivt (utgift).
// * Type "Betalning" (Inbetalning) = betalningen av fakturan → exkluderas.
// * Övriga positiva belopp (krediteringar/returer) → negativt belopp (retur).
// * Datum = BookDate: det är bokföringsdatumet som avgör vilken faktura köpet
//   hamnar på (samma problem som Amex auktoriserings- vs bokföringsdatum).

/** .xlsx är en zip-fil — börjar med "PK\x03\x04". */
export function isXlsxBuffer(buffer: ArrayBuffer): boolean {
  const b = new Uint8Array(buffer.slice(0, 4))
  return b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04
}

function cellToIsoDate(value: unknown): string | null {
  if (value instanceof Date && !isNaN(value.getTime())) {
    // Excel-datum läses som UTC-midnatt
    return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, '0')}-${String(value.getUTCDate()).padStart(2, '0')}`
  }
  if (typeof value === 'string') return parseSwedishDate(value)
  return null
}

function cellToNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') return parseSwedishAmount(value)
  return null
}

export function parseNorwegianRows(rows: unknown[][]): BankParseResult {
  const transactions: NormalizedTransaction[] = []
  const errors: string[] = []

  const headerIndex = rows.findIndex(r => r.some(c => typeof c === 'string' && c.trim().toLowerCase() === 'transactiondate'))
  if (headerIndex === -1) {
    return { transactions, errors: ['Hittade inte kolumnen TransactionDate — är det en Norwegian-export?'], detectedBank: 'Unknown' }
  }
  const header = rows[headerIndex].map(c => (typeof c === 'string' ? c.trim().toLowerCase() : ''))
  const col = (name: string) => header.indexOf(name)
  const iTx = col('transactiondate')
  const iBook = col('bookdate')
  const iText = col('text')
  const iType = col('type')
  const iAmount = col('amount')

  if (iText === -1 || iAmount === -1) {
    return { transactions, errors: ['Norwegian-filen saknar kolumnerna Text eller Amount'], detectedBank: 'Norwegian' }
  }

  rows.slice(headerIndex + 1).forEach((row, idx) => {
    const type = iType >= 0 && typeof row[iType] === 'string' ? (row[iType] as string).trim() : ''
    const text = typeof row[iText] === 'string' ? (row[iText] as string).trim() : String(row[iText] ?? '').trim()
    if (!text && row.every(c => c === null || c === '')) return

    // Betalningen av fakturan är ingen utgift
    if (type.toLowerCase() === 'betalning' || /^inbetalning/i.test(text)) return

    const date = cellToIsoDate(iBook >= 0 ? row[iBook] : null) ?? cellToIsoDate(iTx >= 0 ? row[iTx] : null)
    const raw = cellToNumber(row[iAmount])
    if (!date || raw === null || raw === 0) {
      errors.push(`Rad ${headerIndex + idx + 2}: kunde inte läsa datum/belopp`)
      return
    }

    transactions.push({
      date,
      description: text.replace(/\s+/g, ' '),
      amount: Math.round(-raw * 100) / 100,
      bank: 'Norwegian',
    })
  })

  return { transactions, errors, detectedBank: 'Norwegian' }
}

// ----- Other cards (ICA, SAS Mastercard, ...) -----
//
// No fixed format: the columns are found by their names, so that any card that
// can export its transactions works. The sign of a purchase differs between
// banks and is read from the file itself.

const CARD_COLUMNS = {
  booked: ['bokfört', 'bokförd', 'bokföringsdatum', 'bokföringsdag', 'bokfört datum', 'bookdate', 'booking date', 'posting date'],
  date: ['datum', 'köpdatum', 'inköpsdatum', 'transaktionsdatum', 'transaktionsdag', 'transactiondate', 'transaction date', 'date'],
  text: ['specifikation', 'beskrivning', 'text', 'köpställe', 'inköpsställe', 'försäljningsställe', 'handlare', 'butik', 'transaktion',
    'transaktionstext', 'mottagare', 'referens', 'description', 'merchant', 'details'],
  amount: ['belopp', 'belopp sek', 'belopp i sek', 'belopp kr', 'summa', 'amount', 'amount sek', 'billing amount'],
  balance: ['saldo', 'bokfört saldo', 'balance'],
}

const CARD_PAYMENT = /^(inbetalning|betalning|betalt|autogiro|bg[- ]inbetalning|payment|tack för)/i

function headerName(cell: unknown): string {
  return typeof cell === 'string' ? cell.toLowerCase().replace(/[().:"]/g, ' ').replace(/\s+/g, ' ').trim() : ''
}

export function csvToRows(csvText: string): string[][] {
  const result = Papa.parse<string[]>(csvText.replace(/^\uFEFF/, ''), {
    delimitersToGuess: [';', ',', '\t', '|'],
    skipEmptyLines: true,
  })
  return result.data
}

function cardCellToDate(value: unknown): string | null {
  const iso = cellToIsoDate(value)
  if (iso) return iso
  if (typeof value !== 'string') return null
  const text = value.trim()
  const compact = text.match(/^(\d{4})(\d{2})(\d{2})$/)
  if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`
  // "3.12.2026" and "3/12/2026"; a time after the date is ignored
  const dmy = text.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})\b/)
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`
  const withTime = text.match(/^(\d{4}-\d{2}-\d{2})[ T]/)
  return withTime ? withTime[1] : null
}

/** Reads a card statement from a bank without a parser of its own. */
export function parseCardRows(rows: unknown[][]): BankParseResult {
  const fail = (error: string): BankParseResult => ({ transactions: [], errors: [error], detectedBank: 'Kreditkort' })

  const headerIndex = rows.findIndex((row) => {
    const names = row.map(headerName)
    return [CARD_COLUMNS.amount, CARD_COLUMNS.text].every((list) => names.some((n) => list.includes(n)))
      && names.some((n) => CARD_COLUMNS.date.includes(n) || CARD_COLUMNS.booked.includes(n))
  })
  if (headerIndex === -1) {
    return fail('Hittade inga kolumner för datum, text och belopp. Välj filen med transaktioner, inte fakturan som PDF.')
  }

  const names = rows[headerIndex].map(headerName)
  // The list order is the priority, so "specifikation" wins over "text"
  const col = (list: string[]) => list.map((name) => names.indexOf(name)).find((i) => i >= 0) ?? -1
  const iBooked = col(CARD_COLUMNS.booked)
  const iDate = col(CARD_COLUMNS.date)
  const iText = col(CARD_COLUMNS.text)
  const iAmount = col(CARD_COLUMNS.amount)
  const hasBalance = col(CARD_COLUMNS.balance) >= 0

  const errors: string[] = []
  const parsed: { date: string; text: string; raw: number; isPayment: boolean }[] = []
  rows.slice(headerIndex + 1).forEach((row, i) => {
    // The booking day decides the invoice, as for Norwegian
    const date = (iBooked >= 0 ? cardCellToDate(row[iBooked]) : null) ?? (iDate >= 0 ? cardCellToDate(row[iDate]) : null)
    if (!date) return // Totals, card number headings and blank rows
    const text = String(row[iText] ?? '').replace(/\s+/g, ' ').trim()
    const raw = cellToNumber(row[iAmount])
    if (!text || raw === null) {
      errors.push(`Rad ${headerIndex + i + 2}: kunde inte läsa text eller belopp`)
      return
    }
    if (raw !== 0) parsed.push({ date, text, raw, isPayment: CARD_PAYMENT.test(text) })
  })

  const others = parsed.filter((p) => !p.isPayment)
  const negative = others.filter((p) => p.raw < 0).length
  const positive = others.length - negative
  const paymentSigns = new Set(parsed.filter((p) => p.isPayment).map((p) => Math.sign(p.raw)))

  let purchaseSign: number
  if (hasBalance) purchaseSign = -1
  else if (paymentSigns.size === 1) purchaseSign = -[...paymentSigns][0]
  else if (Math.min(negative, positive) <= others.length * 0.3) purchaseSign = negative > positive ? -1 : 1
  else return fail('Kan inte säkert skilja köp från returer i filen, eftersom den har lika många plus som minus.')

  const transactions: NormalizedTransaction[] = parsed
    // Paying the invoice is not a purchase; a shop called "Betalning ..." is kept
    .filter((p) => !(p.isPayment && Math.sign(p.raw) !== purchaseSign))
    .map((p) => ({
      date: p.date,
      description: p.text,
      amount: Math.round(p.raw * purchaseSign * 100) / 100,
      bank: 'Kreditkort',
    }))

  return { transactions, errors, detectedBank: 'Kreditkort' }
}

/** Läser en .xlsx-export: Norwegian känns igen, andra kort väljs av användaren. */
export async function parseBankXlsx(buffer: ArrayBuffer, card: 'auto' | 'Kreditkort' = 'auto'): Promise<BankParseResult> {
  const { readSheet } = await import('read-excel-file/universal')
  const rows = (await readSheet(buffer)) as unknown[][]
  if (card === 'Kreditkort') return parseCardRows(rows)
  const norwegian = parseNorwegianRows(rows)
  if (norwegian.detectedBank !== 'Unknown') return norwegian
  return { ...norwegian, errors: ['Kände inte igen filen. Är det ett kreditkort, välj Annat kort och ladda upp den igen.'] }
}
