import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseDate } from '../src/index.ts'

const now = new Date('2026-12-29T10:00:00-03:00') // a Tuesday

const ok: [string, string][] = [
  ['amanhã às 15h', '2026-12-30T15:00'], ['amanha as 15h', '2026-12-30T15:00'], ['AMANHÃ ÀS 15H30', '2026-12-30T15:30'],
  ['quero marcar amanhã às 3 da tarde', '2026-12-30T15:00'], ['hoje às 8 da noite', '2026-12-29T20:00'],
  ['às 8', '2026-12-29T20:00'], ['hoje às 9 da manhã', '2026-12-29T09:00'], ['depois de amanhã às 10h', '2026-12-31T10:00'],
  ['quinta às dezenove e trinta', '2026-12-31T19:30'], ['próxima segunda às 9h', '2027-01-04T09:00'],
  ['terça que vem às 10h', '2027-01-05T10:00'], ['quarta da semana q vem as 9h', '2027-01-06T09:00'],
  ['semana que vem na quarta', '2027-01-06'], ['sexta dia 8 às 19h', '2027-01-08T19:00'], ['terça às 9h', '2027-01-05T09:00'],
  ['quinze pras três da tarde de amanhã', '2026-12-30T14:45'], ['amanhã ao meio-dia e meia', '2026-12-30T12:30'],
  ['hoje à meia-noite', '2026-12-30T00:00'], ['às 0h de sábado', '2027-01-02T00:00'],
  ['daqui a meia hora', '2026-12-29T10:30'], ['daqui a 1h30', '2026-12-29T11:30'], ['daqui a uma hora e meia', '2026-12-29T11:30'],
  ['em 20 minutos', '2026-12-29T10:20'], ['daqui a 15 dias às 10h', '2027-01-13T10:00'], ['há 3 dias', '2026-12-26'],
  ['faz uma semana', '2026-12-22'], ['daqui a um mês', '2027-01-29'], ['anteontem', '2026-12-27'], ['sexta passada', '2026-12-25'],
  ['5/1 às 18h', '2027-01-05T18:00'], ['05/01/2027 18:00', '2027-01-05T18:00'], ['2027-01-05', '2027-01-05'],
  ['dia vinte e um às 15h', '2027-01-21T15:00'], ['1º de maio', '2027-05-01'], ['dia 10 do mês que vem', '2027-01-10'],
  ['29/02', '2028-02-29'], ['mesa para 8 pessoas amanhã às 20h', '2026-12-30T20:00'], ['café da manhã amanhã às 8h', '2026-12-30T08:00'],
]
for (const [text, local] of ok) {
  test(`date: ${text}`, () => {
    const r = parseDate(text, { now })
    assert.equal(r.status, 'ok', JSON.stringify(r))
    if (r.status === 'ok') assert.equal(r.local, local)
  })
}

const ambiguous: [string, string, string[]][] = [
  ['amanhã às 8', 'am-or-pm', ['2026-12-30T08:00', '2026-12-30T20:00']],
  ['amanhã às 3h', 'am-or-pm', ['2026-12-30T03:00', '2026-12-30T15:00']],
  ['hoje às 9h', 'am-or-pm', ['2026-12-29T09:00', '2026-12-29T21:00']],
  ['sexta que vem 8 da noite', 'which-week', ['2027-01-01T20:00', '2027-01-08T20:00']],
  ['terça às 19h', 'which-week', ['2026-12-29T19:00', '2027-01-05T19:00']],
  ['amanhã à meia-noite', 'which-midnight', ['2026-12-30T00:00', '2026-12-31T00:00']],
  ['sábado, 15/01', 'weekday-mismatch', ['2027-01-15', '2027-01-02']],
  ['28/12', 'which-year', ['2027-12-28', '2026-12-28']],
  ['sexta ou sábado às 20h', 'several-dates', ['2027-01-01T20:00', '2027-01-02T20:00']],
  ['não posso amanhã, pode ser quinta?', 'several-dates', ['2026-12-30', '2026-12-31']],
  ['dias 13 e 14 de março', 'several-dates', ['2027-03-13', '2027-03-14']],
  ['7h, e saio 15h30', 'several-dates', ['2026-12-29T07:00', '2026-12-29T15:30']],
]
for (const [text, reason, locals] of ambiguous) {
  test(`ambiguous date: ${text}`, () => {
    const r = parseDate(text, { now })
    assert.equal(r.status, 'ambiguous', JSON.stringify(r))
    if (r.status === 'ambiguous') assert.deepEqual([r.reason, r.options.map((o) => o.local)], [reason, locals])
  })
}

const periods: [string, string, string, string][] = [
  ['semana que vem', 'week', '2027-01-04T03:00:00.000Z', '2027-01-11T03:00:00.000Z'],
  ['mês que vem', 'month', '2027-01-01T03:00:00.000Z', '2027-02-01T03:00:00.000Z'],
  ['fim de semana', 'range', '2027-01-02T03:00:00.000Z', '2027-01-04T03:00:00.000Z'],
  ['hoje à noite', 'part-of-day', '2026-12-29T21:00:00.000Z', '2026-12-30T03:00:00.000Z'],
  ['a noite passada', 'part-of-day', '2026-12-28T21:00:00.000Z', '2026-12-29T03:00:00.000Z'],
  ['amanhã das 2 às 4 da tarde', 'range', '2026-12-30T17:00:00.000Z', '2026-12-30T19:00:00.000Z'],
  ['amanhã', 'day', '2026-12-30T03:00:00.000Z', '2026-12-31T03:00:00.000Z'],
]
for (const [text, precision, start, end] of periods) {
  test(`period: ${text}`, () => {
    const r = parseDate(text, { now })
    assert.equal(r.status, 'ok', JSON.stringify(r))
    if (r.status === 'ok') assert.deepEqual([r.precision, r.start.toISOString(), r.end?.toISOString()], [precision, start, end])
  })
}

test('ordinary words are not dates', () => {
  for (const s of [
    '', 'boa noite', 'boa tarde, tudo bem?', 'quero a segunda via do boleto', 'as 3 pizzas', 'me vê duas dúzias', 'curso de 40 horas',
    'demora 2 horas', 'atendimento 24h', '99:99', '31/02', '32/01', 'R$ 5/12', 'nota 9/10', '(32) 91234-5678', 'CEP 36036-000',
    'hoje em dia', 'eu dirigi a noite toda', 'um mar de gente', 'fica a 2 km', 'até uma do Pedro',
  ]) assert.deepEqual(parseDate(s, { now }), { status: 'none' }, s)
})

test('the time zone of the person decides, not the one of the server', () => {
  const late = new Date('2026-12-30T01:30:00Z') // still the 29th, 22:30, in São Paulo
  const at = (timeZone?: string) => {
    const r = parseDate('amanhã às 15h', { now: late, ...(timeZone && { timeZone }) })
    return r.status === 'ok' && r.start.toISOString()
  }
  assert.equal(at(), '2026-12-30T18:00:00.000Z')
  assert.equal(at('America/Manaus'), '2026-12-30T19:00:00.000Z')
  assert.equal(at('Europe/Lisbon'), '2026-12-31T15:00:00.000Z')
})

test('daylight saving time changes between now and the date', () => {
  const r = parseDate('daqui a 3 dias às 10h', { now: new Date('2027-03-26T12:00:00Z'), timeZone: 'Europe/Lisbon' })
  assert.equal(r.status === 'ok' && r.start.toISOString(), '2027-03-29T09:00:00.000Z')
})

test('long repeated input stays fast', () => {
  const start = performance.now()
  for (const s of ['as ', 'vinte e ', 'daqui a ', 'dia 5 e ', '1.', 'amanhã ']) parseDate(s.repeat(3000), { now })
  assert.ok(performance.now() - start < 2000)
})
