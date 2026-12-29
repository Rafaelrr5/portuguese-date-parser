import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findNumbers, parseNumber } from '../src/number.ts'

const ok: [string, number, string?][] = [
  ['mil e quinhentos reais', 1500, 'money'], ['dois mil trezentos e quarenta', 2340], ['1,5 mil', 1500],
  ['R$ 1.234,56', 1234.56, 'money'], ['1.500', 1500], ['um milhão e meio', 1.5e6], ['2 mi', 2e6], ['meia dúzia', 6],
  ['uma dúzia e meia', 18], ['dez conto', 10, 'money'], ['trezentos pila', 300, 'money'], ['2k', 2000],
  ['três e meio', 3.5], ['cento e vinte reais e cinquenta centavos', 120.5, 'money'], ['5 mil', 5000],
  ['quinhentão', 500, 'money'], ['dezesseis', 16], ['catorze', 14], ['duas dúzias de ovos', 24],
  ['um cento de salgados', 100], ['meio cento de coxinha', 50], ['duas centenas', 200], ['5 reais e 50', 5.5, 'money'],
  ['dois reais e meio', 2.5, 'money'], ['cinquenta centavos', 0.5, 'money'], ['um milhão de reais', 1e6, 'money'],
  ['dois milhões e trezentos mil', 2.3e6], ['2 mil e 500', 2500], ['10%', 10, 'percent'], ['dez por cento', 10, 'percent'],
  ['uma pizza e meia', 1.5], ['1,234.56', 1234.56], ['R$ -50', -50, 'money'], ['cento e vinte e três', 123],
  ['mil', 1000], ['1/2', 0.5], ['US$ 20', 20, 'money'], ['novecentos e noventa e nove mil novecentos e noventa e nove', 999999],
]
for (const [text, value, kind = 'number'] of ok) {
  test(`number: ${text}`, () => {
    const r = parseNumber(text)
    assert.equal(r.status, 'ok', JSON.stringify(r))
    if (r.status === 'ok') assert.deepEqual([r.value, r.kind], [value, kind])
  })
}

const ambiguous: [string, string, number[]][] = [
  ['1,500', 'decimal-or-thousands', [1.5, 1500]], ['um quarto', 'quarter-or-room', [0.25, 1]],
  ['cinco e noventa', 'price-or-two-numbers', [5.9, 5, 90]], ['vinte e cinco e cinquenta', 'price-or-two-numbers', [25.5, 25, 50]],
  ['dois e quinhentos', 'price-or-two-numbers', [2500, 2, 500]], ['2 pizzas e 3 cocas', 'several-numbers', [2, 3]],
]
for (const [text, reason, values] of ambiguous) {
  test(`ambiguous number: ${text}`, () => {
    const r = parseNumber(text)
    assert.equal(r.status, 'ambiguous', JSON.stringify(r))
    if (r.status === 'ambiguous') assert.deepEqual([r.reason, r.options.map((o) => o.value)], [reason, values])
  })
}

test('times, dates, phones and documents are not amounts', () => {
  for (const s of ['', 'oi, tudo bem?', 'às 15h', '10:30', '05/01/2027', '(32) 91234-5678', '123.456.789-09', '36036-000', '15 horas'])
    assert.deepEqual(parseNumber(s), { status: 'none' }, s)
})

test('findNumbers reads an order and keeps the source text', () => {
  const text = 'Me vê 2 pizzas e meia dúzia de pastel, até R$ 80'
  const found = findNumbers(text)
  assert.deepEqual(found.map((f) => [f.value, f.kind]), [[2, 'number'], [6, 'number'], [80, 'money']])
  for (const f of found) assert.equal(text.slice(f.index, f.index + f.text.length), f.text)
})
