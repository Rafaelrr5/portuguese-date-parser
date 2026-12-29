import { fold, WORDS } from './text.ts'

export type Precision = 'minute' | 'part-of-day' | 'day' | 'week' | 'month' | 'range'

export interface DateMatch {
  /** The exact instant, already converted from the time zone. Midnight when no time was given. */
  start: Date
  /** Exclusive end. Always there except for a single time ("amanhã às 15h"). */
  end?: Date
  /** Wall-clock time in the time zone: "2027-01-05T18:00", or "2027-01-05" when no time was given. */
  local: string
  precision: Precision
}

export type DateReason =
  /** "às 8": morning or evening. */
  | 'am-or-pm'
  /** "sexta que vem" said on a Tuesday: this week or next. Also "sexta" said on a Friday. */
  | 'which-week'
  /** "14/09" said on 19/09: five days ago or next year. */
  | 'which-year'
  /** "amanhã à meia-noite": the night before or the night after. */
  | 'which-midnight'
  /** "sexta, 15/01" when 15/01 is not a Friday. */
  | 'weekday-mismatch'
  /** "sexta ou sábado", "15h ou 16h". */
  | 'several-dates'

export type DateResult =
  | ({ status: 'ok'; text: string } & DateMatch)
  | { status: 'ambiguous'; reason: DateReason; options: DateMatch[]; text: string }
  | { status: 'none' }

export interface DateOptions {
  /** Reference instant. Default: the current time. */
  now?: Date
  /** IANA time zone of the person writing. Default: America/Sao_Paulo. */
  timeZone?: string
}

const MIN = 60_000
const DAY = 86_400_000

// Wall-clock times are kept as UTC milliseconds, so day arithmetic never crosses a DST change by accident.
const day = (wall: number) => Math.floor(wall / DAY) * DAY
const ymd = (y: number, m: number, d: number) => Date.UTC(y, m, d)
const parts = (wall: number) => {
  const d = new Date(wall)
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), dow: d.getUTCDay() }
}
const addMonths = (wall: number, n: number) => {
  const { y, m, d } = parts(wall)
  const last = parts(ymd(y, m + n + 1, 0)).d
  return ymd(y, m + n, Math.min(d, last)) + (wall - day(wall))
}

function zone(timeZone: string) {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  })
  const toWall = (instant: number) => {
    const p = Object.fromEntries(format.formatToParts(instant).map((x) => [x.type, Number(x.value)]))
    return Date.UTC(p['year']!, p['month']! - 1, p['day']!, p['hour']!, p['minute']!, p['second']!)
  }
  const toInstant = (wall: number) => {
    const guess = wall - (toWall(wall) - wall)
    return new Date(wall - (toWall(guess) - guess))
  }
  return { toWall, toInstant }
}

const WEEKDAYS = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado']
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const MONTH = '(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\\b'
const monthOf = (s: string) => MONTHS.indexOf(s.slice(0, 3))

const SMALL = '(?:vinte|trinta|quarenta|cinquenta)(?: e (?:uma|um|dois|duas|tres|quatro|cinco|seis|sete|oito|nove))?|dez(?:esseis|essete|oito|enove)?|onze|doze|treze|quatorze|catorze|quinze|zero|uma|um|dois|duas|tres|quatro|cinco|seis|sete|oito|nove'
const HOUR = '(\\d{1,2}|vinte(?: e (?:uma|duas|tres))?|dez(?:esseis|essete|oito|enove)?|onze|doze|treze|quatorze|catorze|quinze|zero|uma|duas|tres|quatro|cinco|seis|sete|oito|nove)'
const MINUTE = `(meia|\\d{1,2}|${SMALL})`
const COUNT = `(\\d{1,4}|${SMALL})`
const num = (s: string) => (/^\d/.test(s) ? Number(s) : s.split(' e ').reduce((sum, w) => sum + (WORDS[w] ?? NaN), 0))
const minuteOf = (s: string | undefined) => (s === undefined ? 0 : s === 'meia' ? 30 : num(s))

interface Day { wall: number; end?: number; precision: Precision }
interface Found<T> { options: T[]; reason?: DateReason; at: number; end: number }
interface Time { min: number; midnight?: boolean; fixed?: boolean }
type Part = 'manha' | 'tarde' | 'noite' | 'madrugada'
const PART: Record<Part, [number, number]> = { madrugada: [0, 6], manha: [6, 12], tarde: [12, 18], noite: [18, 24] }

/** Reads a date and time in Brazilian Portuguese. Says `ambiguous` instead of picking when there is more than one reading. */
export function parseDate(input: string, options: DateOptions = {}): DateResult {
  const { toWall, toInstant } = zone(options.timeZone ?? 'America/Sao_Paulo')
  const now = toWall((options.now ?? new Date()).getTime())
  const today = day(now)
  const t = parts(today)
  const monday = today - ((t.dow + 6) % 7) * DAY
  const original = input.normalize('NFC')
  // "café da manhã" is breakfast and "hoje em dia" is nowadays.
  const folded = fold(original).replace(/\bcafes? da manha\b|\bhoje em dia\b/g, (m) => '\u0001'.repeat(m.length))
  let text = folded

  /** Runs a pattern over the text and blanks what it used, so a later, looser pattern cannot read it again. */
  const take = <T>(source: string, read: (m: RegExpExecArray) => Omit<Found<T>, 'at' | 'end'> | undefined): Found<T>[] => {
    const found: Found<T>[] = []
    // Every source is a constant in this file; the text is only ever matched, never compiled.
    const re = new RegExp(source, 'g') // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const r = read(m)
      if (!r) continue
      found.push({ ...r, at: m.index, end: m.index + m[0].length })
      text = text.slice(0, m.index) + '\u0001'.repeat(m[0].length) + text.slice(m.index + m[0].length)
    }
    return found
  }
  const one = (wall: number, precision: Precision = 'day', end = wall + DAY) => ({ options: [{ wall, end, precision }] })

  // 1. Distances from now: "daqui a meia hora", "há 3 dias", "2 semanas atrás".
  const distance = (sign: number, count: string, unit: string, half: string | undefined, minutes?: string) => {
    const n = (/^mei[oa]$/.test(count) ? 0.5 : num(count)) + (half ? 0.5 : 0)
    if (/^(?:h|min)/.test(unit)) {
      const ms = (unit.startsWith('h') ? n * 60 + minuteOf(minutes) : n) * MIN
      return one(Math.floor((now + sign * ms) / MIN) * MIN, 'minute')
    }
    if (unit.startsWith('mes') && n === 0.5) return one(today + sign * 15 * DAY)
    if (!Number.isInteger(n)) return undefined
    if (/^[ma]/.test(unit)) return one(addMonths(today, sign * n * (unit.startsWith('a') ? 12 : 1)))
    return one(today + sign * n * (unit.startsWith('s') ? 7 : 1) * DAY)
  }
  const SPAN = `(mei[oa]|${COUNT.slice(1, -1)}) ?(horas?|hrs?|hs?|minutos?|min|dias?|semanas?|mes(?:es)?|anos?)(?![a-z])(?: e (meia)\\b| ?(?:e )?(\\d{2})(?: ?min(?:utos?)?)?\\b)?`
  const days: Found<Day>[] = [
    ...take<Day>(`\\b(?:daqui(?: a)?|dentro de|em) ${SPAN}`, (m) => distance(1, m[1]!, m[2]!, m[3], m[4])),
    ...take<Day>(`\\b${SPAN} atras\\b`, (m) => distance(-1, m[1]!, m[2]!, m[3], m[4])),
    ...take<Day>(`\\b(?:ha|faz) ${SPAN}(?: atras)?`, (m) => distance(-1, m[1]!, m[2]!, m[3], m[4])),
  ]

  // 2. Dates with a number.
  /** The next time this day of the month exists. */
  const nextDay = (d: number, valid: (y: number, m: number) => boolean) => {
    for (let i = 0; i < 12 * 9; i++) {
      const w = ymd(t.y, t.m + i, d)
      const p = parts(w)
      if (p.d === d && w >= today && valid(p.y, p.m)) return one(w)
    }
    return undefined
  }
  const calendar = (d: number, m: number, year?: string) => {
    if (m < 0 || m > 11 || d < 1 || d > 31) return undefined
    if (!year) {
      const next = nextDay(d, (_, month) => month === m)
      const last = ymd(t.y - (m > t.m ? 1 : 0), m, d)
      // "14/09" said on 19/09 may be five days ago.
      return next && last < today && today - last <= 60 * DAY && parts(last).d === d
        ? { options: [...next.options, ...one(last).options], reason: 'which-year' as const }
        : next
    }
    const y = Number(year) + (year.length === 2 ? 2000 : 0)
    return parts(ymd(y, m, d)).d === d ? one(ymd(y, m, d)) : undefined
  }
  const DOM = `(\\d{1,2}|primeiro|${SMALL})(?:o|º)?`
  const DIGIT = '(\\d{1,2}|primeiro)(?:o|º)?'
  const dom = (s: string) => (s === 'primeiro' ? 1 : num(s))
  days.push(
    ...take<Day>('(?<![\\d/-])(\\d{4})-(\\d{2})-(\\d{2})(?!\\d)', (m) => calendar(Number(m[3]), Number(m[2]) - 1, m[1])),
    ...take<Day>('(?<![\\d/-])(\\d{1,2})[/-](\\d{1,2})[/-](\\d{4}|\\d{2})(?![\\d/-])', (m) => calendar(Number(m[1]), Number(m[2]) - 1, m[3])),
    ...take<Day>('(?<![\\d/]|r\\$ ?|nota )(\\d{1,2})/(\\d{1,2})(?![\\d/])(?! ?(?:kg|quilo|litro|de |pizza|xicara|copo))', (m) => calendar(Number(m[1]), Number(m[2]) - 1)),
    // "dias 13 e 14 de março", "dia 5 ou 6"
    ...take<Day>(`\\bdias? ${DIGIT} (?:e|ou|a|ao) (?:dia )?${DIGIT}\\b(?! (?!de |do |as |a |pra |ou )[a-z])(?: (?:de )?${MONTH}(?: (?:de )?(\\d{4}))?)?`, (m) => {
      const both = [m[1]!, m[2]!].flatMap((d) => (m[3] ? calendar(dom(d), monthOf(m[3]), m[4]) : nextDay(dom(d), () => true))?.options ?? [])
      return both.length === 2 ? { options: both, reason: 'several-dates' } : undefined
    }),
    ...[`${DIGIT} (?:de |do )?`, `${DOM} de `].flatMap((d) =>
      take<Day>(`\\b(?:dia )?${d}${MONTH}(?:,? (?:de |do ano )?(\\d{4}|\\d{2}(?= ?(?:$|[,.!?]))))?`, (m) => calendar(dom(m[1]!), monthOf(m[2]!), m[3])),
    ),
    ...take<Day>(`\\bdia ${DOM} d(?:o|esse|este) (?:mes (?:que|q) vem|proximo mes|mes)\\b`, (m) => {
      const w = ymd(t.y, t.m + (/vem|proximo/.test(m[0]) ? 1 : 0), dom(m[1]!))
      return parts(w).d === dom(m[1]!) ? one(w) : undefined
    }),
    ...take<Day>(`\\bdia ${DOM}(?![\\d/])`, (m) => nextDay(dom(m[1]!), () => true)),
    ...take<Day>('\\b(?:n?o )?ultimo dia do (mes (?:que|q) vem|proximo mes|mes)\\b', (m) => one(ymd(t.y, t.m + (m[1] === 'mes' ? 1 : 2), 0))),
  )
  const numbered = days.length

  // 3. Weekdays. "segunda via" and "quarta pizza" are ordinals, so a bare name is dropped before those nouns.
  const NAMES = '(domingo|segunda|terca|quarta|quinta|sexta|sabado|(?:seg|qua|qui|sex|sab|dom)\\b\\.?)'
  const ORDINAL = '(?! (?:via|opcao|vez|parte|pessoa|chance|fase|etapa|unidade|parcela|feira livre|pizza|dose|tentativa|rodada|fila|mao|linha|serie|temporada|pagina|aula|edicao|vaga|maior|melhor|coisa|semana|guerra)\\b)'
  const WEEKDAY = `\\b${NAMES}(?:[ -]feira)?s?\\b`
  const dowOf = (s: string) => WEEKDAYS.findIndex((w) => w.startsWith(s.slice(0, 3)))
  const NEXT = '(?:que|q) vem|proxim[ao]|seguinte'
  const weekday = (name: string, when: string | undefined, after: boolean) => {
    const d = dowOf(name)
    const ahead = (d - t.dow + 7) % 7
    if (/passad|ultim/.test(when ?? '')) return one(today - (7 - ahead) * DAY)
    if (after) return one(monday + (7 + ((d + 6) % 7)) * DAY)
    const next = today + ahead * DAY
    const both = [next, next + 7 * DAY].map((wall) => ({ wall, end: wall + DAY, precision: 'day' as const }))
    if (when) {
      if (ahead === 0) return one(next + 7 * DAY)
      // Said this week about a day still to come this week: people mean either one.
      return next < monday + 7 * DAY ? { options: both, reason: 'which-week' as const } : one(next)
    }
    return ahead === 0 ? { options: both, reason: 'which-week' as const } : one(next)
  }
  days.push(
    ...take<Day>(`${WEEKDAY} (?:d[ae] )?(?:semana (?:que|q) vem|proxima semana|outra semana)\\b`, (m) => weekday(m[1]!, undefined, true)),
    ...take<Day>(`${WEEKDAY} d(?:essa|esta) semana\\b`, (m) => one(monday + ((dowOf(m[1]!) + 6) % 7) * DAY)),
    ...take<Day>(`\\b(proxim[ao]|ultim[ao]) ${WEEKDAY}`, (m) => weekday(m[2]!, m[1], false)),
    ...take<Day>(`${WEEKDAY}(?: (${NEXT}|passad[ao]))?${ORDINAL}(?=$|[^a-z])`, (m) => weekday(m[1]!, m[2], false)),
  )

  // 4. Named days and longer periods.
  const weekend = (k: number) => ({ wall: monday + (5 + 7 * k) * DAY, end: monday + 7 * (k + 1) * DAY, precision: 'range' as const })
  const month = (k: number) => one(ymd(t.y, t.m + k, 1), 'month', ymd(t.y, t.m + k + 1, 1))
  days.push(
    ...take<Day>('\\bdepois de amanha\\b', () => one(today + 2 * DAY)),
    ...take<Day>('\\b(?:anteontem|antes de ontem)\\b', () => one(today - 2 * DAY)),
    ...take<Day>('\\b(?:amanha|amnha|amnh)\\b', () => one(today + DAY)),
    ...take<Day>('\\b(?:hoje|hj)\\b', () => one(today)),
    ...take<Day>('\\bontem\\b|\\bnoite passada\\b', () => one(today - DAY)),
    ...take<Day>('\\b(?:proximo )?(?:(?:fim|final) de semana|fds)(?: (?:que|q) vem)?\\b', (m) =>
      /proximo|vem/.test(m[0]) && t.dow !== 0 && t.dow !== 6
        ? { options: [weekend(0), weekend(1)], reason: 'which-week' }
        : { options: [weekend(/proximo|vem/.test(m[0]) ? 1 : 0)] }),
    ...take<Day>('\\b(?:semana (?:que|q) vem|proxima semana)\\b', () => one(monday + 7 * DAY, 'week', monday + 14 * DAY)),
    ...take<Day>('\\bn?(?:ess|est)a semana\\b', () => one(monday, 'week', monday + 7 * DAY)),
    ...take<Day>('\\bsemana passada\\b', () => one(monday - 7 * DAY, 'week', monday)),
    ...take<Day>('\\b(?:n?o )?(?:fim|final) do (mes (?:que|q) vem|proximo mes|mes)\\b', (m) => {
      const end = ymd(t.y, t.m + (m[1] === 'mes' ? 1 : 2), 1)
      return one(end - 7 * DAY, 'range', end)
    }),
    ...take<Day>('\\b(?:mes (?:que|q) vem|proximo mes)\\b', () => month(1)),
    ...take<Day>('\\bmes passado\\b', () => month(-1)),
    ...take<Day>(`\\bem ${MONTH}(?: (?:de )?(\\d{4}))?`, (m) => {
      const target = monthOf(m[1]!)
      return month(m[2] ? (Number(m[2]) - t.y) * 12 + target - t.m : (target - t.m + 12) % 12)
    }),
  )

  // 5. Times. A part of the day right after the hour decides morning or evening.
  const OF_DAY = '(?: ?,? ?(?:da|de|a|na) (manha|tarde|noite|madrugada)\\b)?'
  const parts24 = take<Part>(
    `\\b(?:de|da|a|na|pela|dess[ae]|dest[ae]|ess[ae]|est[ae]) (manha|tarde|noite|madrugada)\\b(?=(?:,| a| as| la| umas| pelas)* ?${HOUR}\\b)`,
    (m) => ({ options: [m[1] as Part] }),
  )
  const clock = (h: number, min: number, part: string | undefined, literal: boolean): Omit<Found<Time>, 'at' | 'end'> | undefined => {
    if (!(h <= 24 && min <= 59) || (h === 24 && min)) return undefined
    const p = part ?? parts24[0]?.options[0]
    const at = (hour: number): Time => ({ min: hour * 60 + min })
    if (h === 24) return { options: [{ min: 0, midnight: true }] }
    if (h === 0 || h > 12) return { options: [{ ...at(h), fixed: true }] }
    if (p === 'noite' && h === 12) return { options: [{ min, midnight: true }] }
    if (p === 'noite' && h < 5) return { options: [{ ...at(h), fixed: true }] }
    if (p) return { options: [{ ...at((p === 'tarde' || p === 'noite') && h < 12 ? h + 12 : p === 'madrugada' && h === 12 ? 0 : h), fixed: true }] }
    if (h === 12) return { options: [at(12)] }
    // "9h" and "9:00" are written on the 24-hour clock. "3h" and a plain "às 8" may be either.
    return literal && h >= 7 ? { options: [at(h)] } : { options: [at(h), at(h + 12)], reason: 'am-or-pm' }
  }
  const NOON = '(meio[ -]?dia|meia[ -]?noite)'
  const noon = (s: string, delta: number): Omit<Found<Time>, 'at' | 'end'> =>
    s.startsWith('meio') ? { options: [{ min: 720 + delta }] } : { options: [{ min: delta, midnight: true }] }
  const AT = '(?:(?:de|entre|ate|a partir)? ?\\b(?:as|a|das|pelas|la pelas|la pras|por volta das|umas|pras|ate)) '
  // After a bare hour ("às 8") only words that cannot be the thing being counted ("as 8 pizzas").
  const CLOSED = '(?= ?(?:$|[^a-z0-9 :/%]|(?:d[aeo](?= ?\\u0001)|em ponto|hoje|amanha|hj|ou|e|no|na|pra|para|pro|pode|por|com|mais|se|que|ta|tem|a|as|ate|la|ai)\\b))'
  const times: Found<Time>[] = [
    ...take<Time>(`(?<!\\b(?:para|pra|somos|mesa|em) )\\b${MINUTE} (?:minutos )?(?:pras|pra as?|para as?|pro|para o) (?:${NOON}|${HOUR}\\b${OF_DAY})(?! pessoas)`, (m) => {
      const back = minuteOf(m[1])
      if (!(back > 0 && back < 60)) return undefined
      if (m[2]) return noon(m[2], -back)
      const r = clock(num(m[3]!), 0, m[4], false)
      return r && { ...r, options: r.options.map((o) => ({ ...o, min: o.min - back })) }
    }),
    ...take<Time>(`(?:\\b(?:ao|a|as) )?\\b${NOON}\\b(?: e ${MINUTE}\\b)?`, (m) => noon(m[1]!, minuteOf(m[2]))),
    ...take<Time>(`(?:${AT})?(?<![\\d:/.,])(\\d{1,2})(?:(?:h|:)(\\d{2})(?: ?min)?|h(?: e ${MINUTE}| ?(meia))?|hrs?|hs)(?![\\d:a-z])${OF_DAY}`, (m) =>
      // "atendimento 24h" is not a time.
      m[1] === '24' && /^\d/.test(m[0]) && !days.length ? undefined : clock(Number(m[1]), minuteOf(m[2] ?? m[3] ?? m[4]), m[5], true)),
    ...take<Time>(`(${AT})?(?<!\\b(?:por|durante|de|em|cada) )\\b${HOUR} (?:horas?|hrs?|hs?)\\b(?: e ${MINUTE}\\b)?${OF_DAY}`, (m) =>
      // "2 horas" with no "às" and no day is a duration.
      m[1] || m[4] || days.length ? clock(num(m[2]!), minuteOf(m[3]), m[4], true) : undefined),
    ...take<Time>(`(?:${AT})?\\b${HOUR}(?: e ${MINUTE})? (?:da|de) (manha|tarde|noite|madrugada)\\b`, (m) =>
      clock(num(m[1]!), minuteOf(m[2]), m[3], false)),
    ...take<Time>(`${AT}${HOUR}(?: e ${MINUTE})?\\b${CLOSED}`, (m) =>
      // "a 2" without the accent is a distance or a price more often than a time.
      /^a (?!uma)/.test(m[0]) && !/^à/i.test(original.slice(m.index)) ? undefined : clock(num(m[1]!), minuteOf(m[2]), undefined, false)),
  ].sort((a, b) => a.at - b.at)
  parts24.push(
    ...[...folded.matchAll(/\bnoite passada\b/g)].map((m) => ({ options: ['noite' as const], at: m.index, end: m.index + m[0].length })),
    ...take<Part>('\\b(?:de|a|da|na|pela|dess[ae]|dest[ae]|ess[ae]|est[ae]) (manha|tarde|noite|madrugada)\\b', (m) => ({ options: [m[1] as Part] })),
  )

  // Alone, "a noite" and "da noite" are nouns. "à noite", "de noite" and "esta noite" are times.
  if (!days.length && !times.length && /^(?:a|da) /i.test(original.slice(parts24[0]?.at))) return { status: 'none' }
  if (!days.length && !times.length && !parts24.length) return { status: 'none' }

  // 6. Put day and time together.
  const used = [...days, ...times, ...parts24]
  const from = Math.min(...used.map((f) => f.at))
  const source = original.slice(from, Math.max(...used.map((f) => f.end))).trim()
  let reason: DateReason | undefined

  let dayOptions: Day[]
  const week = days.find((f) => f.options[0]!.precision === 'week')
  if (week && days.length === 2) {
    // "semana que vem na quarta"
    const other = days.find((f) => f !== week)!
    const inWeek = week.options[0]!.wall + ((parts(other.options[0]!.wall).dow + 6) % 7) * DAY
    if (new RegExp(`^${WEEKDAY}`).test(folded.slice(other.at))) {
      days.splice(0, 2, { ...week, options: [{ wall: inWeek, end: inWeek + DAY, precision: 'day' }], reason: undefined })
    }
  }
  const named = days.slice(numbered)
  const dated = days.slice(0, numbered)
  const fromWeekday = named.length === 1 && dated.length === 1 && new RegExp(`^${WEEKDAY}`).test(folded.slice(named[0]!.at))
  if (fromWeekday && dated[0]!.options[0]!.precision === 'day') {
    const exact = dated[0]!.options[0]!
    const same = named[0]!.options.some((o) => parts(o.wall).dow === parts(exact.wall).dow)
    dayOptions = same ? [exact] : [exact, named[0]!.options[0]!]
    if (!same) reason = 'weekday-mismatch'
  } else {
    dayOptions = [...days].sort((a, b) => a.at - b.at).flatMap((f) => f.options)
    dayOptions = dayOptions.filter((o, i) => dayOptions.findIndex((x) => x.wall === o.wall && x.precision === o.precision) === i)
    if (dayOptions.length > 1) reason = days.length > 1 ? 'several-dates' : days[0]!.reason
  }

  const between = times.length === 2 ? folded.slice(times[0]!.end, times[1]!.at + 4) : ''
  const isRange = times.length === 2 && /^\s*(?:as?|ate|e|-)\b/.test(between) && /\b(?:das|de|entre|a partir das)\b/.test(folded.slice(Math.max(0, times[0]!.at - 8), times[0]!.at + 6))
  let starts = isRange ? times[0]!.options : times.flatMap((x) => x.options)
  // "das 2 às 4 da tarde": the end settles the start.
  if (isRange && starts.length > 1 && times[1]!.options.length === 1) {
    const end = times[1]!.options[0]!.min || 1440
    const closest = starts.filter((s) => s.min < end).at(-1)
    if (closest) starts = [closest]
  }
  const implicit = !days.length
  if (implicit) dayOptions = [{ wall: today, end: today + DAY, precision: 'day' }]

  const matches: { wall: number; end?: number; precision: Precision }[] = []
  for (const d of dayOptions) {
    // A time cannot narrow down "semana que vem", and "daqui a 2 horas" already is a time.
    if (d.precision !== 'day') {
      matches.push(d.precision === 'minute' ? { wall: d.wall, precision: 'minute' } : d)
      continue
    }
    if (!starts.length) {
      const part = parts24[0]?.options[0]
      if (!part) matches.push(d)
      else {
        const [a, b] = PART[part]
        const shift = implicit && d.wall + b * 60 * MIN <= now ? DAY : 0
        matches.push({ wall: d.wall + shift + a * 60 * MIN, end: d.wall + shift + b * 60 * MIN, precision: 'part-of-day' })
      }
      continue
    }
    let walls = starts.flatMap((s) => {
      const w = d.wall + s.min * MIN
      if (!s.midnight) return [w]
      return d.wall === today ? [w + DAY] : [w, w + DAY]
    })
    if (starts.some((s) => s.midnight) && walls.length > 1) reason ??= times.length > 1 ? 'several-dates' : 'which-midnight'
    if (d.wall === today) {
      const late = walls.filter((w) => w > now)
      // Several times in one message are all kept: "7h, e saio 15h30".
      if (times.length > 1 && !isRange) walls = [...walls]
      else if (late.length) walls = late
      else if (implicit) walls = walls.map((w) => w + DAY)
      // "terça às 9h" said on a Tuesday after nine is next Tuesday.
      else if (days.length === 1 && days[0]!.reason === 'which-week') continue
      // "hoje às 9h" said after nine: a late record of the morning, or nine in the evening.
      else if (walls.length === 1 && !starts[0]!.fixed && walls[0]! - today < DAY / 2 && walls[0]! + DAY / 2 > now) {
        walls = [walls[0]!, walls[0]! + DAY / 2]
        reason ??= 'am-or-pm'
      }
    }
    for (const w of walls) {
      if (!isRange) {
        matches.push({ wall: w, precision: 'minute' })
        continue
      }
      const ends = times[1]!.options.map((o) => day(w) + o.min * MIN + (o.midnight ? DAY : 0)).filter((e) => e > w)
      matches.push({ wall: w, end: Math.min(...ends, w + DAY), precision: 'range' })
    }
  }
  if (matches.length > 1) reason ??= times.length > 1 && !isRange ? 'several-dates' : (times.find((x) => x.reason)?.reason ?? 'which-week')

  const match = (m: { wall: number; end?: number; precision: Precision }): DateMatch => ({
    start: toInstant(m.wall),
    ...(m.end !== undefined && m.precision !== 'minute' && { end: toInstant(m.end) }),
    local: new Date(m.wall).toISOString().slice(0, m.wall % DAY || ['minute', 'part-of-day'].includes(m.precision) || starts.length && m.precision === 'range' ? 16 : 10),
    precision: m.precision,
  })
  const [first, ...rest] = matches
  if (!first) return { status: 'none' }
  if (!rest.length) return { status: 'ok', text: source, ...match(first) }
  return { status: 'ambiguous', reason: reason ?? 'several-dates', options: matches.map(match), text: source }
}
