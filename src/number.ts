import { fold, WORDS } from './text.ts'

export type NumberKind = 'number' | 'money' | 'percent'

export interface NumberMatch {
  value: number
  kind: NumberKind
  /** ISO 4217 code, only when `kind` is `money`. */
  currency?: 'BRL' | 'USD' | 'EUR'
  /** The piece of the input that was read. */
  text: string
  /** Position of `text` in the NFC-normalized input. */
  index: number
}

export type NumberReason =
  /** The text has more than one number. */
  | 'several-numbers'
  /** "1,500" is 1.5 in Brazil and 1500 in the US. */
  | 'decimal-or-thousands'
  /** "um quarto" is a quarter or one bedroom. */
  | 'quarter-or-room'
  /** "cinco e noventa" is 5.90 or 5 and 90. */
  | 'price-or-two-numbers'

export type NumberResult =
  | ({ status: 'ok' } & NumberMatch)
  | { status: 'ambiguous'; reason: NumberReason; options: NumberMatch[] }
  | { status: 'none' }

interface Token { s: string; at: number; end: number }
interface Read { value: number; next: number; alt?: number[]; reason?: NumberReason }

const SCALE: Record<string, number> = {
  mil: 1e3, k: 1e3, mi: 1e6, milhao: 1e6, milhoes: 1e6, bi: 1e9, bilhao: 1e9, bilhoes: 1e9,
}
const PACK: Record<string, number> = {
  duzia: 12, duzias: 12, dezena: 10, dezenas: 10, centena: 100, centenas: 100, cento: 100, centos: 100, milheiro: 1e3, milheiros: 1e3,
}
const MONEY: Record<string, 'BRL' | 'USD' | 'EUR'> = {
  real: 'BRL', reais: 'BRL', conto: 'BRL', contos: 'BRL', pila: 'BRL', pilas: 'BRL', pau: 'BRL', paus: 'BRL', brl: 'BRL',
  dolar: 'USD', dolares: 'USD', usd: 'USD', euro: 'EUR', euros: 'EUR', eur: 'EUR',
}
/** Slang for reais that is also a common noun ("um conto de fadas"), so it needs more than one. */
const SLANG_UNIT = /^(?:contos?|pilas?|paus?)$/
const HALF_OF = /^(?:quilos?|kg|litros?|metros?|pacotes?|copos?|potes?|sacos?|frangos?|cento|milheiro|milhao|bilhao|lanche|queijo|bolo|pao|salario|expediente|periodo)$/
const SLANG: Record<string, number> = { cinquentao: 50, quinhentao: 500 }

// Clock times, dates, phone numbers and documents are matched first so their digits are never read as amounts.
const TOKEN = new RegExp(
  [
    /\d{1,2}:\d{2}(?::\d{2})?/, /\d{1,2} ?(?:hs?|hrs?|horas?)(?: ?\d{2})?(?:min)?\b/,
    /\d{1,4}[/-]\d{1,2}[/-]\d{1,4}/, /\(?\d{2}\)? ?9?\d{4}-?\d{4}\b/, /\d{4,5}-\d{4}/, /\d{3}\.\d{3}\.\d{3}-\d{2}/,
    /\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/, /\d{5}-\d{3}/,
  ].map((r) => `(?:${r.source})`).join('|') +
    '|(?<num>\\d+(?:[.,/]\\d+)*)|(?<sym>us\\$|r\\$|\\$|€|%|-(?=\\d))|(?<word>[a-z]+)|(?<stop>[^\\s])',
  'g',
)

const round = (n: number) => Number(n.toPrecision(15))

function digits(s: string): { value: number; alt?: number } | undefined {
  if (/^\d+$/.test(s)) return s.length > 15 ? undefined : { value: Number(s) }
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) return { value: Number(s.replace(/\./g, '').replace(',', '.')) }
  if (/^\d{1,3},\d{3}$/.test(s) && !s.startsWith('0')) return { value: Number(s.replace(',', '.')), alt: Number(s.replace(',', '')) }
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) return { value: Number(s.replace(/,/g, '')) }
  if (/^\d+[.,]\d+$/.test(s)) return { value: Number(s.replace(',', '.')) }
  const f = /^(\d+)\/(\d+)$/.exec(s)
  // "09/07" is a date.
  if (f && /^[1-9]$/.test(f[1]!) && /^[2-9]$/.test(f[2]!) && f[1]! < f[2]!) return { value: Number(f[1]) / Number(f[2]) }
  return undefined
}

/** Reads one number starting at token `i`, including scales, halves and packs ("duas dúzias e meia"). */
function readNumber(t: Token[], i: number): Read | undefined {
  const w = (n: number) => t[n]?.s ?? ''
  const isHalf = (n: number) => w(n) === 'meio' || w(n) === 'meia'

  /** 0 to 999 in words, or one numeral. */
  const group = (at: number): Read | undefined => {
    if (/^\d/.test(w(at))) {
      const d = digits(w(at))
      return d && { value: d.value, next: at + 1, ...(d.alt !== undefined && { alt: [d.alt], reason: 'decimal-or-thousands' as const }) }
    }
    let value = WORDS[w(at)]
    if (value === undefined) return undefined
    let last = value
    let next = at + 1
    for (;;) {
      const j = w(next) === 'e' ? next + 1 : next
      const v = WORDS[w(j)]
      const fits = v !== undefined && v > 0 && ((last >= 100 && v < 100) || (last >= 20 && last < 100 && v < 10))
      if (!fits) break
      value += v
      last = v
      next = j + 1
    }
    return { value, next }
  }

  if (isHalf(i)) {
    const pack = PACK[w(i + 1)] ?? SCALE[w(i + 1)]
    if (pack) return { value: pack / 2, next: i + 2 }
    // "meio cansado", "no meio de" and "meia-noite" are not halves.
    const half = w(i) === 'meio' ? HALF_OF.test(w(i + 1)) : !/^(?:noite|idade|volta|boca|-)$/.test(w(i + 1))
    return half ? { value: 0.5, next: i + 1 } : undefined
  }

  let total = 0
  let next = i
  let limit = Infinity
  let extra: Pick<Read, 'alt' | 'reason'> = {}
  for (;;) {
    const j = next !== i && w(next) === 'e' ? next + 1 : next
    const bare = w(j) === 'mil' && limit > 1e3
    const g = bare ? { value: 1, next: j } : group(j)
    if (!g) break
    const scale = SCALE[w(g.next)]
    if (scale && scale < limit) {
      total += g.value * scale
      next = g.next + 1
      limit = scale
      if (isHalf(next + 1) && w(next) === 'e' && !PACK[w(next + 2)] && !SCALE[w(next + 2)]) {
        total += scale / 2
        next += 2
        break
      }
      continue
    }
    if (scale || g.value >= Math.min(limit, 1e3) && next !== i) break
    // "2 mil 500" is one number, "2 mil e 1,5" is not.
    if (next !== i && !Number.isInteger(g.value)) break
    total += g.value
    if (g.alt) extra = { alt: g.alt, reason: g.reason }
    next = g.next
    break
  }
  if (next === i) return undefined

  const pack = PACK[w(next)]
  if (pack) {
    next++
    total *= pack
    if (w(next) === 'e' && isHalf(next + 1) && !PACK[w(next + 2)]) {
      total += pack / 2
      next += 2
    }
    return { value: total, next }
  }
  if (w(next) === 'e' && isHalf(next + 1) && !PACK[w(next + 2)] && !SCALE[w(next + 2)]) {
    return { value: total + 0.5, next: next + 2 }
  }
  // "uma pizza e meia", only when nothing follows "meia".
  if (/^[a-z]{3,}$/.test(w(next)) && !MONEY[w(next)] && w(next + 1) === 'e' && isHalf(next + 2) && !/^[a-z\d]/.test(w(next + 3))) {
    return { value: total + 0.5, next: next + 3 }
  }
  if (/^quartos?$/.test(w(next)) && total < 4) return { value: total / 4, next: next + 1, alt: [total], reason: 'quarter-or-room' }
  if (/^tercos?$/.test(w(next)) && total < 3) return { value: total / 3, next: next + 1 }

  // "cinco e noventa" (5.90) and "dois e quinhentos" (2500).
  if (!extra.alt && w(next) === 'e' && Number.isInteger(total) && total < 1e3) {
    const g = group(next + 1)
    // "5 e 10 pizzas" is two numbers.
    const closed = g && !/^(?!(?:cada|o|a|os|as|no|na|por|pelo|pela|de|reais|contos?|pilas?|paus?)$)[a-z\d]/.test(w(g.next))
    if (g && closed && !/^0\d/.test(w(next - 1)) && Number.isInteger(g.value) && g.value >= 10 && g.value < 1e3 && !SCALE[w(g.next)] && !PACK[w(g.next)]) {
      const joined = g.value < 100 ? total + g.value / 100 : total * 1e3 + g.value
      return { value: joined, next: g.next, alt: [total, g.value], reason: 'price-or-two-numbers' }
    }
  }
  return { value: total, next, ...extra }
}

function scan(input: string): { match: NumberMatch; alt?: number[]; reason?: NumberReason }[] {
  const text = input.normalize('NFC')
  const t: Token[] = []
  for (const m of fold(text).matchAll(TOKEN)) {
    const known = m.groups?.['num'] ?? m.groups?.['sym'] ?? m.groups?.['word']
    t.push({ s: known ?? '|', at: m.index, end: m.index + m[0].length })
  }
  const w = (n: number) => t[n]?.s ?? ''
  const found: { match: NumberMatch; alt?: number[]; reason?: NumberReason }[] = []

  for (let i = 0; i < t.length; ) {
    let at = i
    let currency: NumberMatch['currency']
    if (w(at) === 'r$' || w(at) === '$') currency = 'BRL'
    else if (w(at) === 'us$') currency = 'USD'
    else if (w(at) === '€') currency = 'EUR'
    if (currency) at++
    const negative = w(at) === '-' && (i === 0 || currency !== undefined || /\s/.test(text.charAt(t[at]!.at - 1)))
    if (negative) at++

    const slang = SLANG[w(at)]
    const n: Read | undefined = slang ? { value: slang, next: at + 1 } : readNumber(t, at)
    // "às sete e quinze" and "seis horas" are times.
    const isTime = n && (/^às$/i.test(i ? text.slice(t[i - 1]!.at, t[i - 1]!.end) : '') || /^horas?$/.test(w(w(n.next) === 'de' ? n.next + 1 : n.next)))
    if (isTime) {
      i = n.next
      continue
    }
    if (!n) {
      i++
      continue
    }
    if (slang) currency = 'BRL'
    let { value, next, alt, reason } = n
    let kind: NumberKind = 'number'

    const word = w(next) === 'de' ? next + 1 : next
    if (/^centavos?$/.test(w(next))) {
      value /= 100
      next++
      currency = 'BRL'
      alt = reason = undefined
    } else if (MONEY[w(word)] && !(SLANG_UNIT.test(w(word)) && value <= 1)) {
      currency = MONEY[w(word)]
      next = word + 1
      if (w(next) === 'e') {
        const cents = readNumber(t, next + 1)
        const named = cents && /^centavos?$/.test(w(cents.next))
        // "5 reais e 50" is 5.50, but "5 reais e 2 pizzas" is two numbers.
        const closed = cents && cents.value >= 10 && !/^[a-z\d]/.test(w(cents.next))
        if (/^mei[oa]$/.test(w(next + 1)) && !/^[a-z\d]/.test(w(next + 2))) {
          value += 0.5
          next += 2
        } else if (cents && Number.isInteger(cents.value) && cents.value < 100 && (named || closed)) {
          value += cents.value / 100
          next = cents.next + (named ? 1 : 0)
        }
      }
    } else if (w(next) === '%' || (w(next) === 'por' && w(next + 1) === 'cento')) {
      kind = 'percent'
      next += w(next) === '%' ? 1 : 2
    }
    // An amount in money is never a bedroom or two loose numbers.
    if (currency) {
      kind = 'money'
      if (reason !== 'decimal-or-thousands') alt = reason = undefined
    }
    const sign = negative ? -1 : 1
    const index = t[i]!.at
    const match: NumberMatch = {
      value: round(sign * value), kind, ...(currency && { currency }), text: text.slice(index, t[next - 1]!.end), index,
    }
    found.push({ match, ...(alt && { alt: alt.map((a) => sign * a), reason }) })
    i = next
  }
  return found
}

/** Every number, amount of money and quantity in the text, in order. Takes the usual Brazilian reading of each one. */
export function findNumbers(input: string): NumberMatch[] {
  return scan(input).map((f) => f.match)
}

/** The one number in the text. Says `ambiguous` instead of picking when there is more than one reading. */
export function parseNumber(input: string): NumberResult {
  const all = scan(input)
  const first = all[0]
  if (!first) return { status: 'none' }
  if (all.length > 1) return { status: 'ambiguous', reason: 'several-numbers', options: all.map((f) => f.match) }
  if (first.alt && first.reason) {
    const options = [first.match.value, ...first.alt].map((value) => ({ ...first.match, value }))
    return { status: 'ambiguous', reason: first.reason, options }
  }
  return { status: 'ok', ...first.match }
}
