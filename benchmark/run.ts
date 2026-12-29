// Reads dates.json with this package and chrono-node, and numbers.json with this package and Microsoft Recognizers.
import { readFileSync } from 'node:fs'
import recognizers from '@microsoft/recognizers-text-number'
import * as chrono from 'chrono-node'
import { parseDate, parseNumber } from '../src/index.ts'

process.env.TZ = 'America/Sao_Paulo'
const now = new Date('2026-12-29T10:00:00-03:00')
const cases: [string, string][] = JSON.parse(readFileSync(new URL('dates.json', import.meta.url), 'utf8'))
// Phrases with a second fair reading.
const also: Record<string, string> = {
  'semana que vem': '2027-01-04', 'mês que vem': '2027-01-01', 'semana passada': '2026-12-21',
  'sexta que vem às 14h': '2027-01-08 14:00', 'hoje à meia-noite e meia': '2026-12-29 00:30',
}
const local = (d: Date) => new Date(+d - 3 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ')
const score = { ours: { right: 0, wrong: 0, asked: 0, nothing: 0 }, chrono: { right: 0, wrong: 0, asked: 0, nothing: 0 } }

for (const [text, expected] of cases) {
  const right = (d: Date) => [expected, also[text]].some((e) => e && local(d).startsWith(e))
  const ours = parseDate(text, { now })
  if (ours.status === 'none') score.ours.nothing++
  else if (ours.status === 'ambiguous') score.ours.asked++
  else score.ours[right(ours.start) ? 'right' : 'wrong']++
  const theirs = chrono.pt.parseDate(text, now, { forwardDate: true })
  if (!theirs) score.chrono.nothing++
  else score.chrono[right(theirs) ? 'right' : 'wrong']++
}
console.table(score)

const amounts: [string, number][] = JSON.parse(readFileSync(new URL('numbers.json', import.meta.url), 'utf8'))
const numbers = { ours: { right: 0, wrong: 0, asked: 0, nothing: 0 }, microsoft: { right: 0, wrong: 0, asked: 0, nothing: 0 } }
for (const [text, expected] of amounts) {
  const ours = parseNumber(text)
  if (ours.status === 'none') numbers.ours.nothing++
  else if (ours.status === 'ambiguous') numbers.ours.asked++
  else numbers.ours[ours.value === expected ? 'right' : 'wrong']++
  const theirs = recognizers.recognizeNumber(text, 'pt-br').map((r) => Number(String(r.resolution?.['value']).replace(',', '.')))
  if (!theirs.length) numbers.microsoft.nothing++
  else numbers.microsoft[theirs.length === 1 && theirs[0] === expected ? 'right' : 'wrong']++
}
console.table(numbers)
