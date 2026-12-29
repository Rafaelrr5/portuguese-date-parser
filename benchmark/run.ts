// Reads the 40 phrases in dates.json with this package and with chrono-node's Portuguese locale.
import { readFileSync } from 'node:fs'
import * as chrono from 'chrono-node'
import { parseDate } from '../src/index.ts'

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
