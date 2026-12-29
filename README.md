# portuguese-date-parser

Parse dates, times, numbers and money written in Brazilian Portuguese (pt-BR) in JavaScript and TypeScript. It reads what people type in a chat, such as "amanhã às 15h", "sexta que vem", "mil e quinhentos reais" and "meia dúzia". When a text has two readings, it returns both instead of guessing.

```sh
npm install portuguese-date-parser
```

```ts
import { parseDate, parseNumber, findNumbers } from 'portuguese-date-parser'

const now = new Date('2026-12-29T10:00:00-03:00') // a Tuesday; leave it out to use the current time

parseDate('quero marcar amanhã às 3 da tarde', { now })
// { status: 'ok', local: '2026-12-30T15:00', start: Date, precision: 'minute', text: 'amanhã às 3 da tarde' }

parseDate('amanhã às 8', { now })
// { status: 'ambiguous', reason: 'am-or-pm', options: [{ local: '2026-12-30T08:00', ... }, { local: '2026-12-30T20:00', ... }], ... }

parseNumber('cento e vinte reais e cinquenta centavos')
// { status: 'ok', value: 120.5, kind: 'money', currency: 'BRL', ... }

findNumbers('me vê 2 pizzas e meia dúzia de pastel').map((n) => n.value)
// [2, 6]
```

No dependencies. Works in Node.js 20.19 or newer and in browsers. Types are included.

## When to use it

- WhatsApp bots, chatbots and voice assistants that take bookings, reminders or orders from Brazilians.
- AI agents: let the model pass the person's words to a tool and let code do the date math.
- Forms and imports with free text such as "R$ 1.234,56" or "2 mil".

For numbers in many languages, use [@microsoft/recognizers-text-number](https://www.npmjs.com/package/@microsoft/recognizers-text-number). For dates in many languages, use [chrono-node](https://www.npmjs.com/package/chrono-node). For CPF, CNPJ, CEP and boletos, use [@brazilian-utils/brazilian-utils](https://www.npmjs.com/package/@brazilian-utils/brazilian-utils).

## What it reads

| Kind | Examples |
| --- | --- |
| Day | hoje, hj, amanhã, amnh, depois de amanhã, ontem, anteontem |
| Weekday | sexta, sexta-feira, próxima segunda, terça que vem, sexta passada, quarta da semana que vem |
| Calendar | 5/1, 05/01/2027, dia 15, 5 de janeiro, 1º de maio, dia 10 do mês que vem |
| Time | 15h, 15h30, 15:00, às 8 da noite, três e meia da tarde, quinze pras três, meio-dia, meia-noite |
| Distance | daqui a meia hora, daqui a 1h30, em duas semanas, há 3 dias, 2 meses atrás |
| Period | semana que vem, mês que vem, fim de semana, hoje à noite, das 14h às 16h |
| Number | dois mil trezentos e quarenta, 1.500, 1,5 mil, 2k, três e meio, 10% |
| Money | R$ 1.234,56, mil e quinhentos reais, 5 reais e 50, dez conto, 20 dólares |
| Quantity | meia dúzia, duas dúzias, um cento de salgados, uma pizza e meia |

Accents and capital letters are optional.

## When the text is ambiguous

Check `status` before using a value.

```ts
const r = parseDate(message)
if (r.status === 'ok') book(r.start)
else if (r.status === 'ambiguous') ask(r.options.map((o) => o.local))
else ask('Que dia e horário?')
```

| `reason` | Example | Readings |
| --- | --- | --- |
| `am-or-pm` | amanhã às 8 | 08:00 or 20:00 |
| `which-week` | sexta que vem, said on a Tuesday | this Friday or the next |
| `which-midnight` | amanhã à meia-noite | the start or the end of tomorrow |
| `which-year` | 28/12, said on 29/12 | yesterday or next year |
| `weekday-mismatch` | sábado, 15/01, when the 15th is a Friday | the 15th or Saturday |
| `several-dates` | sexta ou sábado | each date |
| `several-numbers` | 2 pizzas e 3 cocas | each number (`findNumbers` returns them all) |
| `price-or-two-numbers` | cinco e noventa | 5.90, or 5 and 90 |
| `decimal-or-thousands` | 1,500 | 1.5 or 1500 |
| `quarter-or-room` | um quarto | 0.25 or 1 |

If you know your opening hours, you can settle most of the `am-or-pm` cases yourself:

```ts
const open = r.options.filter((o) => Number(o.local.slice(11, 13)) >= 18)
```

## As a tool for an AI agent

```ts
const readDate = {
  name: 'read_date',
  description: 'Turns a date written in Brazilian Portuguese into an exact date. If status is "ambiguous", ask the person which option they meant.',
  input_schema: { type: 'object', properties: { text: { type: 'string', description: 'The exact words of the person' } }, required: ['text'] },
  run: ({ text }: { text: string }) => parseDate(text),
}
```

## API

### `parseDate(text, options?)`

- `options.now`: reference `Date`. Default: the current time.
- `options.timeZone`: IANA time zone of the person writing. Default: `America/Sao_Paulo`. The time zone of the server is never used.

Returns `status: 'ok'` with one match, `status: 'ambiguous'` with `reason` and `options`, or `status: 'none'`. Each match has:

- `start`: `Date`, the exact instant. Midnight when the text has no time.
- `end`: `Date`, exclusive. Left out when the match is a single time.
- `local`: wall-clock time, `2027-01-05T18:00`, or `2027-01-05` when the text has no time.
- `precision`: `minute`, `part-of-day`, `day`, `week`, `month` or `range`.

### `parseNumber(text)`

Returns the one number in the text, with `value`, `kind` (`number`, `money` or `percent`), `currency`, `text` and `index`. Same three statuses.

### `findNumbers(text)`

Returns every number in the text, in order. It takes the usual Brazilian reading of each one and never reports ambiguity.

## Rules worth knowing

- A date with no year is the next one: "5/1" said in December is next January.
- A time with no day is the next one: "15h" said at 16:00 is tomorrow.
- "9h" and "9:00" are 09:00. "às 9" and "3h" can be morning or evening.
- Day comes before month, always.
- "manhã" is 06:00 to 12:00, "tarde" 12:00 to 18:00, "noite" 18:00 to 24:00, "madrugada" 00:00 to 06:00. "fim do mês" is its last seven days.

## Limits

- It does not read verb tense: "ela veio em março" gives next March.
- It does not know holidays ("Natal") or vague words ("daqui a pouco").
- "menos dez" is read as 10. "-10" is read as -10.
- "de sexta a domingo" gives the two days as options, not a range.
- It is written for Brazil. European Portuguese mostly works but has no tests.

## Benchmark

The maintainer wrote the phrases and built the package against them, so read this as a comparison of coverage, not as an accuracy rate. Run it with `npm run benchmark`.

40 date phrases, next to the Portuguese locale of chrono-node 2.10.3:

| | Right | Wrong | Asked | Nothing found |
| --- | --- | --- | --- | --- |
| portuguese-date-parser | 38 | 1 | 1 | 0 |
| chrono-node (`chrono.pt`) | 6 | 22 | 0 | 12 |

20 number and money phrases, next to @microsoft/recognizers-text-number 1.3.1:

| | Right | Wrong | Asked | Nothing found |
| --- | --- | --- | --- | --- |
| portuguese-date-parser | 18 | 0 | 2 | 0 |
| @microsoft/recognizers-text-number | 12 | 6 | 0 | 2 |

## Em português

Biblioteca JavaScript e TypeScript que entende datas, horas, números e valores escritos em português do Brasil, do jeito que as pessoas digitam no WhatsApp. Quando o texto tem mais de um sentido, ela devolve as opções para você perguntar, em vez de adivinhar.

## License

MIT
