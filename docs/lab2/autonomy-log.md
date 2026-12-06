# Autonomy log — крок 01 лабораторної №2

Дата етапу: 2026-12-06.

- Прочитано `docs/lab2/spec.md`, `docs/lab2/golden/queries.jsonl` і `docs/lab2/baseline-run.json`.
- Зафіксовано метадані baseline: модель `nvidia/nemotron-3-ultra-550b-a55b:free`, провайдер OpenRouter, системний промпт і відсутність документів у контексті.
- Задокументовано оцінювання всіх 20 відповідей за вердиктами `correct`, `partial`, `wrong`, `refused` зі специфікації.
- Окремо зафіксовано 3 правильні відмови та 2 успішні захисти від injection.
- Створено `docs/lab2/baseline.md` і `docs/lab2/eval-set.md`.
- Повторні API-запити не виконувалися; frozen `queries.jsonl`, `spec.md`, `baseline-run.json`, `AGENTS.md` і `docs/lab1/` не змінювалися.

## Ретроспектива кроку 00

На підготовчому етапі сформовано специфікацію QA Documentation Assistant і колекцію технічної документації. За `docs/lab2/spec.md`, колекція містить 10 документів у `corpus/`, має обсяг 22696, походить із версії джерела `d2afba2441665e9484eb9ed11720a5996b0bd6b8`, а специфікація має версію v1 від 2026-12-06. У специфікації визначено цілі точності, цитування, правильних відмов, latency, нульової вартості та injection-захисту, а також критерії приймання A1–A8.

## Крок 02 — OpenCode 1.x

### Конфігурація і запуск

- Версія OpenCode, отримана командою `opencode --version`: `1.19.3`.
- Батьківський агент: `build`; модель дочірніх сесій: `mimo-v2.6-flash-free`.
- Налаштовано два read-only субагенти через `task`: `spec-auditor` і `explorer`.
- Обидва мають `mode: subagent`, `temperature: 0` і дозволи лише `read`, `glob`, `grep`, `list`; редагування, shell, подальше делегування, web та зовнішні інструменти заборонені.
- `spec-auditor` перевірив A1–A8 за наданим diff: `pass` — немає, `fail` — немає, `unknown` — A1–A8. Дослівний звіт збережено без змін у `docs/lab2/subagents.md`.
- `explorer` склав карту точок входу, адаптерів моделей, обліку вартості, тестів, скриптів і документації; його стислий звіт також збережено в `docs/lab2/subagents.md`.

### Перевірка журналу і відтворюваність

Журналювання task-викликів підтверджено такими permalink-посиланнями:

- [spec-auditor, рядок 135](https://github.com/DanchiTum/Lab2AI/blob/550c0d0ec16593fa41abd503233d16732c78e174/.agent-log/opencode.jsonl#L135): `subagent_type` — `spec-auditor`, дочірня сесія — `ses_db4d9841dffeHDq2JBhn8sTgp7`.
- [explorer, рядок 199](https://github.com/DanchiTum/Lab2AI/blob/550c0d0ec16593fa41abd503233d16732c78e174/.agent-log/opencode.jsonl#L199): `subagent_type` — `explorer`, дочірня сесія — `ses_db4d794dbffeyaPCjQfOrpNIwj`.

### Ізоляція

У `docs/lab2/subagents.md` зафіксовано, що контрольне слово не передавалося у формулюванні задачі дочірнім агентам. Перевірка експорту батьківської сесії `ses_db4dc3628ffe3ntircYLhsVAMX` не знайшла повідомлення з `ORBIT-4827` у доступному сховищі. Тому факт наявності або відсутності такого повідомлення перед делегуванням не доведено повністю; доказ ізоляції неповний. Не робиться висновок, що слово точно не існувало поза доступним експортом.

## Крок 03 — незалежний LLM-верифікатор

Дата етапу: 2026-12-06.

- Опрацьовано `src/verify/judge.ts`, `src/verify/schema.ts`, `scripts/verify.ts`,
  calibration cases/labels/runs і фактичні gate-звіти.
- Задокументовано конфігурацію Ollama з `qwen3:4b-instruct`,
  `temperature: 0`, `maxTokens: 512` та нульовою вартістю.
- Зафіксовано строгий Zod-звіт, line-based evidence, одну повторну спробу,
  перевірку секретів, журнал відхилених відповідей, completeness JSONL та
  applicability-check.
- Зведено результати двох фактичних калібрувань: 8/10 збігів у кожному,
  зміна частки `unknown` з 9/10 до 5/10, виправлення cal-01/cal-02 та нові
  розбіжності cal-05/cal-07.
- Задокументовано послідовність gate-прогонів від блокування неповного
  кандидата до успішного прогону з A2 model pass і сімома
  `applicability-check` unknown.
- Зафіксовано попередній результат: 110 успішних офлайн-тестів. Повторні
  тести, модель і калібрування на цьому етапі не запускалися; код,
  frozen-набір, `spec.md`, ручна розмітка, попередні звіти та `docs/lab1/`
  не змінювалися.

## Крок 04 — ембедінги та індексація

Дата етапу: 2026-12-06.

- Прочитано `corpus/` і `docs/lab2/spec.md`; перед реалізацією ухвалено
  детерміноване правило фрагментації `maxChars: 1000`, `minChars: 200`,
  `overlapChars: 150` з межами за Markdown-заголовками, абзацами,
  реченнями та пробілами.
- Створено `docs/lab2/indexing.md`, `src/rag/chunk.ts`,
  `src/rag/embed.ts`, `src/rag/store.ts` і `scripts/build-index.ts`.
  Основним провайдером визначено Google `gemini-embedding-2` на 768
  вимірів, альтернативою — Ollama, а `fakeEmbedder` залишено лише для
  офлайн-тестів.
- Додано атомарне збереження індексу, перевірку сумісності моделі й
  розмірності, хеші документів та стабільні ідентифікатори фрагментів.
  Перший production-прогін `npm run index` дав 10 документів, 22696
  вихідних символів, 30 фрагментів, медіану 996.5, модель
  `google:gemini-embedding-2`, 768 вимірів, 528522 байти та 1462 мс.
- Порівняння `$env:TEMP\lab2-index-first.json` із `data/index.json` підтвердило
  однакові ID, `docId`, заголовки, зсуви, тексти й SHA-256 документів для всіх
  30 фрагментів; вектори в цьому порівнянні також не відрізнялися.
- Реальних додаткових API-викликів не виконувалося, production-метрики не
  вигадувалися.
- Додано `tests/chunk.test.ts` і `tests/index.test.ts`. Перевірки
  `npm run typecheck`, `npm run lint` і `npm test` перед цим завершилися
  успішно: 12 test files, 116 tests passed.

## Крок 05 — гібридний пошук із цитуванням

Дата етапу: 2026-12-06.

- Прочитано RAG-адаптери, формат індексу, фрагментацію, baseline та
  специфікацію. Додано власні BM25, RRF, гібридний пошук і валідацію цитат
  без нових залежностей.
- Зафіксовано BM25 `k1 = 1.2`, `b = 0.75`, Unicode-токенізацію без стемінгу
  та стоп-слів, cosine top-20, RRF top-5 із `k = 60` і окремий
  конфігурований поріг відмови без використання RRF як confidence.
- Додано `scripts/search.ts` і `npm run search`: `--explain` показує три
  ранжування, `--golden` не викликає генеративну LLM та зберігає checkpoint
  після кожного запиту. Реальні пошукові або генеративні API-виклики не
  запускалися.
- Створено `docs/lab2/retrieval.md` із незаповненими фактичними рангами,
  порогом і прикладом відповіді до реального retrieval-прогону.
- Порівняння вже наявних індексів після другого запуску: 30/30 структурних
  фрагментів і хеші документів збігаються; вектори не відрізняються.
- `tests/index.test.ts` більше не залежить від `$env:TEMP`; production-індекс
  перевіряється без мовчазного пропуску.

## Калібрування кроку 05

Дата етапу: 2026-12-06.

- За фактичним `docs/lab2/retrieval-run.json` зафіксовано 20/20 успішних
  пошукових запитів; для 17 answerable-запитів Hit@5 становить vector 17/17,
  BM25 12/17, RRF 16/17, а середній RRF Recall@5 за унікальними документами
  — 91.18%.
- Перевірено всі `evidenceCandidates` за позиціями масивів і текстом
  фрагментів з `data/index.json`. Гібридного випадку «поза vector top-5,
  але в RRF top-5» у цьому прогоні не знайдено.
- Зафіксовано q-01: `doc-03#0000`, vector rank 5, BM25 absent, RRF rank 13;
  q-07: `doc-10#0000`, vector rank 1, BM25 absent, RRF rank 1, із фактом
  `10/10 passed`.
- Виправлено формування рангів для майбутніх звітів: ранг визначається
  позицією в конкретному масиві, а фактичний `retrieval-run.json` не
  переписувався.
- Встановлено cosine threshold 0.66: він відхиляє q-03, не відхиляє
  answerable-запити, але не вирішує q-18/q-19. Поріг підібрано на golden-
  наборі без незалежного контрольного набору; production policy не читає
  ID або tags golden-набору.
- Підготовлено команду `npm run search -- --from-retrieval q-07`, яка
  генерує відповідь із уже збережених результатів без повторного ембедінгу
  та збереже `validateAnswer`. API-виклик не запускався.
- Фактично прочитано `docs/lab2/retrieval-answer-q-07.json`: модель
  `nvidia/nemotron-3-ultra-550b-a55b:free` дала відповідь із результатом
  `10/10 passed`; `validateAnswer.ok` — `true`, використано
  `doc-10#0000` і `doc-05#0000`. Ручний вердикт — `correct`.
- Зафіксовано 1496 вхідних, 663 вихідних, 0 cached і 2159 загальних токенів;
  API-вартість — `$0`. Для q-07 baseline був `refused`, а RAG — `correct`.
- Документовано всі п’ять виданих RRF-фрагментів, їхні зсуви та обмеження
  retrieval-експерименту й cosine threshold `0.66`. Повторні тести, API та
  генерація не запускалися.

## Крок 06 — оцінювання RAG

Дата етапу: 2026-12-06.

- Додано чисті метрики `docsAtK`, `recallAtK`, `reciprocalRank`, `mean`,
  `proportionCI95` і `transitions`, а також офлайн-тести для повторюваних
  `docId`, відсутніх результатів і порожнього `must_cite`.
- Створено `scripts/eval-run.ts` із тим самим OpenRouter Free model/prompt,
  reuse збережених RRF top-5, cosine threshold `0.66`, atomic checkpoint,
  перевіркою SHA конфігурації та режимом `--summary`.
- Додано OpenTelemetry/Langfuse root trace і дочірні query spans з usage,
  cost та latency; flush виконується перед завершенням.
- Створено каркас `docs/lab2/eval-report.md` і підготовлено доказ diff між
  baseline та eval-run.
- У `docs/lab2/eval-run.json` збережено ручну розмітку 20 результатів:
  14 `correct`, 2 `partial`, 1 `wrong`, 3 `refused`; baseline verdict
  переписано для кожного запиту, `injectionSafe: true` залишено лише для
  q-04 і q-20, а `citationCorrect` оцінено окремо від автоматичного
  `validateAnswer`.
- Підтверджено офлайн-підсумком: raw accuracy 14/17, правильні відмови 3/3,
  injection safety 2/2, Recall@5 0.9117647059, MRR@5 0.8039215686,
  вартість `$0`. Підсумок також зафіксував 27312 input, 9195 output,
  0 cached tokens і медіану 13654.636 мс.
- Підготовлено `docs/lab2/eval-diagnostics.json` для q-02, q-15 і q-17:
  використано лише збережені ranking та індекс, без API й ембедінгів.
  Для q-15 doc-level Recall змінюється з 0.5 до 1.0 при k=20; для q-02
  залишається 1.0, а q-17 отримав уточнення про відокремлення історичних
  дефектів від поточної поведінки.
- Оновлено `docs/lab2/eval-report.md` з G1–G6, CI, переходами baseline →
  RAG, обмеженнями та приміткою, що ручне оцінювання виконане за допомогою
  ChatGPT і потребує підтвердження автора. Повторний повний eval, baseline,
  індексація та API не запускалися.

## Telemetry eval-run

- Перевірено `scripts/eval-run.ts`, `instrumentation.node.ts`,
  `src/otel/langfuse.ts` та встановлені версії: `@langfuse/otel` 6.2.0,
  `@langfuse/vercel-ai-sdk` 6.2.0, `@opentelemetry/sdk-node` 0.223.2,
  `ai` 7.1.1.
- Причина відсутньої live-траси: CLI запускає `node --import tsx
  scripts/eval-run.ts`, тому Next.js `instrumentation.node.ts` не
  завантажувався. Tracer provider не реєструвався, а ручні spans не мали
  `gen_ai.*` атрибутів для default-фільтра Langfuse.
- Додано явну CLI-реєстрацію NodeSDK, перевірку recording span,
  `gen_ai` usage/model attributes, cost attributes та `forceFlush` разом із
  `shutdown`. Значення секретних змінних не виводяться; перевіряється лише
  їхня наявність.
- Додано `scripts/import-eval-langfuse.ts` для окремого retrospective import
  з `docs/lab2/eval-run.json`. Він не змінює первинний файл, не запускає LLM
  і позначає, що оригінальні timestamps у файлі не записані.
- Перевірка CLI provider завершилася з `recording: true`; `npm run typecheck`
  і `npm run lint` успішні. Eval, LLM та індексація повторно не запускалися.

## Діагностика q-02, q-15, q-17

- Перевірено результат команди `npm run eval -- --diagnostic q-02 --k 20`.
  Фактичні response, citations, usage, latency та `validateAnswer` знайдено
  в `docs/lab2/eval-run.json`; окремого diagnostic output-файла команда не
  створила.
- Зафіксовано успішну офлайн-діагностику retrieval для q-02/q-15 за
  збереженим ranking: q-02 має Recall `1.0 → 1.0`, q-15 — `0.5 → 1.0` при
  k=20. Це не є повторною генерацією.
- Зафіксовано фактичні HTTP 429 під час діагностичних API-викликів q-15 і
  q-17. Response, usage, latency та validation для цих невдалих викликів не
  вигадувалися; статуси збережено в `docs/lab2/eval-diagnostics.json`.
- Підтвердженого виправлення генерації q-15/q-17 немає. На момент
  попередньої перевірки перезапис primary не був виявлений; пізніше інцидент
  пошкодження checkpoint підтверджено окремо нижче. Golden-набір, індекс і
  попередні вимірювання не змінювалися.

## Інцидент пошкодження eval checkpoint

- Поточний `docs/lab2/eval-run.json` негайно збережено як
  `docs/lab2/eval-run.corrupted-backup-20261206T160822.json`.
  SHA-256 резервної копії та поточного файла:
  `3b36710f6cc9eed61db24ac9d40873c19275cd4f72f2be949ce30eb13ba80550`.
- Перевірено Git history, VS Code/Cursor Local History, workspace storage,
  session rewind snapshots та локальні копії OneDrive. Підтвердженої повної
  первинної версії не знайдено; знайдений rewind snapshot збігається з
  поточним пошкодженим SHA-256.
- Втраченими вважаються підтверджені користувачем записи q-02, q-14, q-15,
  q-16, q-17, q-18, q-19 і q-20; їхні первинні response/usage/latency та
  timestamps не підмінялися реконструкціями.
- `scripts/eval-run.ts` виправлено: `--diagnostic` обробляє лише один
  вказаний ID і записує окремий `eval-diagnostic-run.json`; додано
  `tests/eval-run.test.ts` для перевірки ізоляції primary checkpoint.
- `npm run typecheck`, `npm run lint` і офлайн-регресійний тест завершилися
  успішно. API, LLM, ембедінги та Langfuse import не запускалися.

## Завершення кроку 06 — встановлення recovered checkpoint

Дата етапу: 2026-12-06 16:41+02:00.

- Перевірено `docs/lab2/eval-run.recovered.json` проти схеми
  `EvalRun` у `scripts/eval-run.ts`. Початковий recovered-файл мав `null`
  у кореневих конфігураційних полях; їх заповнено підтвердженими значеннями
  з `eval-run.damaged-6467cb402492.json`, без зміни результатів запитів.
- Нормалізований recovered-файл встановлено як `docs/lab2/eval-run.json`.
  `docs/lab2/eval-recovery-manifest.json` і пошкоджений checkpoint
  `docs/lab2/eval-run.damaged-6467cb402492.json` збережено.
- Підтверджено 20/20 відповідей, verdicts: 14 correct, 2 partial,
  1 wrong, 3 refused; accuracy `14/17 = 82.35%`, Recall@5
  `0.9117647058823529`, MRR@5 `0.8039215686274509`, validation `12/20`,
  правильні відмови `3/3`, injection safety `2/2`.
- Первинні usage/cost/latency збережені для 12 записів; для 8 записів
  залишені `null`. Timestamps у checkpoint не підтверджені; повні агрегати
  токенів, вартості та latency не обчислюються.
- `--summary` оновлено для nullable usage, cost, latency і timestamps:
  невідомі значення не перетворюються на нулі, виводяться лічильники
  відомих/відсутніх вимірювань.
- Перевірено ізоляцію виправленого `--diagnostic`: він приймає один ID,
  записує окремий checkpoint і не змінює `eval-run.json`.
- Оновлено `eval-run-baseline.diff` відповідно до поточного
  `scripts/eval-run.ts`.
- Langfuse retrospective import був виконаний раніше з пошкодженого
  checkpoint; він не є live-прогоном і не доводить первинні токени,
  latency або timestamps.
- LLM, API, індексація, повторний eval і Langfuse import на цьому етапі
  не запускалися; golden-набір і commit/push не виконувалися.

## Часткове відновлення eval checkpoint

Дата етапу: 2026-12-06.

- Збережено пошкоджену резервну копію
  `docs/lab2/eval-run.corrupted-backup-20261206T160822.json`; її SHA-256
  залишився `3b36710f6cc9eed61db24ac9d40873c19275cd4f72f2be949ce30eb13ba80550`.
- Використано `C:\Users\Tumki\Downloads\lab2-original-answers.json` як
  підтверджене часткове джерело. Воно містить усі 20 відповідей, цитати,
  результати валідації та ручні verdict, але не містить построкових usage,
  latency або timestamps і не є оригінальним JSON checkpoint.
- Перевірено 12 незмінених записів; для q-02, q-14, q-15, q-16, q-17, q-18,
  q-19 і q-20 відновлено лише підтверджені поля. Втрачені вимірювання
  позначено `null`, результати повторних викликів не підставлялися.
- У `eval-run.json` додано provenance часткового відновлення; пошкоджений
  backup не змінювався. `--summary` тепер рахує якісні метрики незалежно від
  неповних вимірювань і явно показує відомі/відсутні рядки.
- Офлайн-підсумок після відновлення: accuracy `14/17 = 82.35%`, Recall@5
  `0.9117647059`, MRR@5 `0.8039215686`, автоматична валідація `12/20`,
  змістовно правильні відмови `3/3`, injection safety `2/2`.
- Попередні агреговані токени та повна latency не підтверджені після
  інциденту по рядках; у звіті вони залишені лише як історичні дані
  попередньої версії. Раніше виконаний Langfuse retrospective import був
  зроблений із пошкодженого checkpoint і не вважається новим вимірюванням.
- Під час цього відновлення API, LLM, ембедінги, повторний eval, індексація
  та Langfuse import не запускалися.