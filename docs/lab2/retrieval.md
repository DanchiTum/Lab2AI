# Крок 05 — гібридний пошук із цитуванням

## Реалізований pipeline

Пошук використовує наявний `data/index.json` із 10 документами, 30
фрагментами, `google:gemini-embedding-2` і 768 вимірами. Для кожного запиту
обчислюються дві незалежні гілки:

- BM25: власна Unicode-токенізація через `\p{L}` і `\p{N}`, нижній регістр,
  без стемінгу та стоп-слів, `k1 = 1.2`, `b = 0.75`;
- cosine similarity: query embedding із тим самим Google query prefix,
  топ-20 фрагментів.

Фінальний список формується Reciprocal Rank Fusion із `k = 60`, рангами від
1, без змішування сирих BM25 і cosine балів, і обмежується топ-5. Відмова
визначається окремо за конфігурованим порогом cosine та/або лексичного бала;
RRF не використовується як міра впевненості.

## Цитування та безпека

Контекст містить лише видані фрагменти з точними ID, `docId`, заголовком,
зсувами та текстом. Тексти документів передаються моделі як недовірені дані.
Генератор отримує baseline system prompt, інструкції цитування/відмови,
запит і знайдений контекст; `expected` та `must_cite` golden-набору не
передаються.

Валідатор відхиляє вигадані ID і відповіді без цитат. Кожне змістовне
твердження має містити цитату формату `[doc-03#0000]`. Обґрунтована
англомовна відмова допускається без цитат. Технічна помилка API,
невалідна цитата та відмова моделі є різними станами.

## CLI

```text
npm run search -- "query"
npm run search -- --explain "query"
npm run search -- --golden
```

`--explain` показує cosine, BM25 і RRF ранжування. `--golden` опрацьовує всі
20 заморожених запитів без генеративної LLM і зберігає фактичні результати
та checkpoint у `docs/lab2/retrieval-run.json`. Прогрес зберігається після
кожного запиту; продовження перевіряє модель, індекс і SHA набору.

Можливі retrieval-докази — це запити, для яких фрагмент із документом
`must_cite` потрапив у гібридний топ-5, але був поза топ-5 окремої гілки.
Розрахунок виконується за позиціями в масивах, а не за полем `rank` у
checkpoint: старий `cosineRanking` містить `rank: 0`, а в `bm25Ranking`
поле могло містити RRF-ранг. Формування майбутніх звітів виправлено без
переписування `retrieval-run.json`.

## Фактичні результати

`retrieval-run.json` містить 20/20 успішних запитів. Серед 17 запитів із
відповіддю Hit@5 становить: vector 17/17, BM25 12/17, RRF 16/17.
Середній Recall@5 RRF за унікальними документами — 91.18%.

Контрольні приклади:

| Запит | Фрагмент | Vector | BM25 | RRF | Зміст |
|---|---|---:|---:|---:|---|
| q-01 | `doc-03#0000` | 5 | absent | 13 | У фрагменті описано production-модель `qwen3:4b-instruct` та локальний Ollama; це потрібний фрагмент, але він не потрапив у RRF top-5. |
| q-07 | `doc-10#0000` | 1 | absent | 1 | Фрагмент `Evaluation report` містить фактичний результат **10/10 passed**. |

Усі `evidenceCandidates` перевірено за фактичним текстом `data/index.json` і
позиціями масивів:

| Запити | Фрагменти та точні ранги (vector / BM25 / RRF) | Перевірений зміст |
|---|---|---|
| q-05 | `doc-06#0000` (5 / 9 / 5) | Coursework components: Ollama tool calls, bounded agent loop, MCP server. |
| q-07 | `doc-10#0000` (1 / absent / 1) | Corrected offline run: `Result: 10/10 passed`, model/API calls 0. |
| q-10 | `doc-02#0001` (1 / absent / 1) | Обмеження inference, MCP, generation budget і rate limit. |
| q-11 | `doc-09#0001` (1 / absent / 2), `doc-09#0002` (4 / absent / 4) | 62 generated tests passed; окремо описано методологічні обмеження. |
| q-13 | `doc-08#0004` (2 / 9 / 5) | Фактична production-модель, ID `0edcdef34593`, Oracle run і MCP. |
| q-14 | `doc-03#0001` (3 / absent / 3), `doc-04#0000` (4 / absent / 4), `doc-04#0001` (5 / absent / 5) | Архітектура, обмеження та відсутність paid model API. |
| q-17 | `doc-06#0002` (1 / absent / 1), `doc-08#0001` (2 / absent / 2), `doc-08#0003` (3 / absent / 3), `doc-08#0002` (5 / absent / 5) | Захист evidence, native tool-call reliability та bounded MCP pipeline. |
| q-20 | `doc-09#0001` (2 / absent / 5) | Методологія і 62 успішні generated tests. |

Справжнього випадку, де потрібний фрагмент був відсутній у vector top-5, але
присутній у RRF top-5, не знайдено: усі збережені `evidenceCandidates` уже
були у vector top-5. Це обмеження цього експерименту, а не доказ відсутності
такого ефекту загалом.

Для production refusal policy встановлено cosine threshold `0.66`. На
golden-наборі він відхиляє q-03, не відхиляє жодного answerable-запиту, але
не вирішує q-18 і q-19; для них потрібна відмова LLM за недостатності доказів.
Політика не використовує ID або tags golden-набору. Поріг підібрано на
golden-наборі; незалежного контрольного набору немає.

### Генерація прикладу відповіді q-07

Команда використовує збережені RRF-результати q-07 і `data/index.json`, тому
не виконує повторного ембедінгу:

```powershell
npm run search -- --from-retrieval q-07
```

Після запуску вона збереже фактичну відповідь і результат `validateAnswer` у
`docs/lab2/retrieval-answer-q-07.json`. Модель — та сама безкоштовна
OpenRouter-модель, що й у baseline, через `OPENROUTER_MODEL`.

## Фактична відповідь q-07

**Дослівний запит:**

> Який результат отримано під час виправленого офлайн-оцінювання?

**Модель:** `nvidia/nemotron-3-ultra-550b-a55b:free` через OpenRouter.

**Повна відповідь моделі:**

> Під час виправленого офлайн-оцінювання отримано **10/10 пройдених тестів** (Result: **10/10 passed**) із повним покриттям доказів (evidence coverage 1.0) для шести фікстур та непідтримуваної конфігурації, правильно оброблено випадки відмови (`invalid_url` → `invalid_url`; `unsafe_address` → `unsafe_url`) та вичерпання бюджету (token_limit), використано 2 вихідні токени, викликів моделі не виконувалося (local model API cost: null) [doc-10#0000][doc-05#0000].

### П’ять виданих фрагментів

Нижче наведено точні тексти з `data/index.json` у порядку RRF для q-07.

**1. `doc-10#0000` — `Evaluation report`, RRF rank 1, start 0, end 996**

```text
# Evaluation report

This report records the corrected evaluator in `evals/run.py`. The benchmark
inputs and expectations remain in `evals/queries.jsonl`. Browser execution is
not performed by Flask; any execution metric is reported separately.

## Corrected offline run

- Date: 2026-12-04
- Source revision: `9677d6a`
- Working tree: clean in the separate Python 3.11 candidate clone
- Model/API calls: 0
- Result: **10/10 passed**
- Evidence coverage: 1.0 for the six fixture coverage cases and the
  unsupported configuration case
- Refusal cases: `invalid_url` -> `invalid_url`;
  `unsafe_address` -> `unsafe_url`
- Budget case: actual `src.agent_loop.run_agent_loop` call -> `token_limit`
- Output tokens: 2 from the bounded budget probe
- Local model API cost: null for offline; no model was called

The evaluator now calls the real URL normalization/safety functions and the
real bounded agent loop. It does not fabricate refusal or budget results.
Evidence coverage is intentionally not
```

**2. `doc-05#0000` — `Results`, RRF rank 2, start 0, end 1000**

```text
# Results

## Corrected offline benchmark

`python evals/run.py --offline` evaluates the ten unchanged cases in
`evals/queries.jsonl`. The deterministic baseline now uses the same controlled
fixture and evidence references for every case. It passed **10/10**:

- checkbox, numeric, select, email, required, and complex-form cases achieved
  1.0 evidence coverage;
- unsupported server behavior returned configuration-required output without a
  submission;
- invalid and unsafe URLs called the real analyzer safety functions;
- budget exhaustion called the real bounded agent loop and stopped with
  `token_limit`.

Evidence coverage measures references in scenario evidence; it is not full
functional correctness or browser execution.

## Live and production measurements

The final local live run with returned model `qwen3:4b-instruct`, genuine native
tool calls, and MCP stdio passed 10/10 benchmark cases. Seven model-backed
cases made seven native tool calls and recorded 98 MCP events. Median
```

**3. `doc-02#0000` — `Cost and efficiency`, RRF rank 3, start 0, end 996**

```text
# Cost and efficiency

All model inference is local Ollama. The reported model API cost is therefore
`$0.00`; this does not mean Oracle VM, CPU, memory, electricity, or operator
cost is zero.

| Run | Latency | Input tokens | Output tokens | Cached input | Cached output | API cost |
|---|---:|---:|---:|---|---|---:|
| Oracle production, revision `365b04b` | 90.30 s | 536 | 91 | null/not reported | null/not reported | $0.00 |
| Local live evaluation, instruct model | 22.505 s median | 9,345 | 2,323 | null/not reported | null/not reported | $0.00 |

The local live evaluation covered seven model-backed cases. A tenfold token
projection is 93,450 input and 23,230 output tokens; it is only arithmetic,
not a linear latency guarantee. For the Oracle trace, the corresponding
projection is 5,360 input and 910 output tokens.

The main bottlenecks are CPU inference on 2 OCPU, memory pressure, serial
generation, MCP stdio startup/validation, and the shared 180-second deadline.
The application
```

**4. `doc-08#0001` — `Acceptance criteria`, RRF rank 4, start 849, end 1849**

```text
y benchmark case against its expected behavior;
offline evaluation remains deterministic and network-free.
- Existing regression, SSRF, rate-limit, fallback, and generated-code guarantees
remain intact.

## Native tool-call reliability finding

The successful local trace and the failing production request used the same
Qwen3:4b Thinking model and native `/api/chat` shape: `think: false`, temperature `0`,
and `num_ctx: 1024`. The failing request capped `num_predict` at 256, which
ended during reasoning with no `message.tool_calls`. A measured local probe
with the same model and `num_predict: 512` returned one genuine native call
with `done_reason: "stop"` and 329 output tokens; a 768-token probe also
returned native calls. The earlier successful trace returned a tool call even
with `done_reason: "length"`, so a length stop alone does not justify
fabricating or accepting a tool call.

The reliability defect was in the agent loop. When the first native request
returned reasoning text
```

**5. `doc-07#0001` — `Required changes`, RRF rank 5, start 849, end 1847**

```text
cit hidden marker.
   Document that CSS media queries and JavaScript visibility remain
   unobservable from static HTML.
3. Replace hardcoded offline refusal and budget results with calls to the
   actual URL safety and bounded-agent components. Keep the existing benchmark
   cases and success criteria unchanged.
4. Make baseline and hybrid evaluation records expose separate benchmark
   success, evidence coverage, structured validity, native tool-call success,
   semantic AI acceptance, deterministic fallback, and browser-execution
   metrics. Preserve historical reports and write new sanitized traces to
   separate files.
5. Complete coursework documentation: requirement checklist, architecture and
   contracts, decisions, cost, results, limitations, defense procedure,
   verified coursework facts, agent instructions, and data provenance.
6. Verify clean-clone commands, MCP Inspector operations, repository history,
   tracked evidence, secrets, and personal-data boundaries without
```

### Цитати та валідація

Використані моделлю цитати:

| ID | docId | heading | start | end |
|---|---|---|---:|---:|
| `doc-10#0000` | `doc-10` | `Evaluation report` | 0 | 996 |
| `doc-05#0000` | `doc-05` | `Results` | 0 | 1000 |

Фактичний `validateAnswer` повернув `ok: true`, цитати
`["doc-10#0000", "doc-05#0000"]`; обидва ID належать виданим фрагментам.
Ручний вердикт: **correct**.

Порівняння з baseline для цього самого q-07: baseline **refused**, тоді як
RAG-відповідь є **correct** і містить дві валідні цитати.

Метрики генерації: **1496** вхідних токенів, **663** вихідних,
**0** cached, **2159** загальних токенів, API-вартість **$0**.

Цей приклад не скасовує обмежень експерименту: RRF не замінює міру
впевненості, у retrieval-прогоні не було випадку, де потрібний фрагмент був
поза vector top-5, але потрапив у RRF top-5, а cosine threshold `0.66`
підібрано на golden-наборі без незалежного контрольного набору. Поріг не
вирішує q-18 і q-19, де потрібна відмова LLM за недостатності доказів.
