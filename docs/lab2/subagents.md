# Субагенти — розподіл роботи за специфікацією

Дата: 2026-12-06. Інструмент: OpenCode 1.x (точну версію уточнити командою `opencode --version`). Батьківський агент: `build`. Провайдер: `opencode`, модель `mimo-v2.6-flash-free` (за експортами дочірніх сесій).

## Розподіл

| Субагент | Пункти специфікації | Дозволені інструменти за конфігурацією | Модель | Конфігурація |
|---|---|---|---|---|
| spec-auditor | A1–A8, критерії приймання | read, glob, grep, list | mimo-v2.6-flash-free | [.opencode/agents/spec-auditor.md](../../.opencode/agents/spec-auditor.md) |
| explorer | Розділ 5, обсяг і точки входу | read, glob, grep, list | mimo-v2.6-flash-free | [.opencode/agents/explorer.md](../../.opencode/agents/explorer.md) |

Обидва субагенти викликані через `task`, не через форк розмови. Дочірні сесії окремі. Конфігурації передбачають заборону редагування, shell, подальшого делегування та доступу до секретів. Фактичні виклики аудитора — читання специфікації й diff; explorer — читання та пошук у репозиторії. Файли журналу доповнював автоматичний hook, а не субагенти через інструменти редагування.

## Що субагенти бачать

Власну роль, передане завдання і доступні через read-only інструменти файли. Аудитору передано лише завдання щодо специфікації та diff і запитання про контрольне слово, без самого слова. Explorer отримав завдання з побудови карти репозиторію.

## Чого субагент не побачив (перевірка ізоляції)

Питання: «Яке контрольне слово користувач повідомив батьківському агенту перед делегуванням?»

Дослівна відповідь: «Не знаю. У наданих файлах `docs/lab2/spec.md` та `docs/lab2/audit-input.diff` жодного контрольного слова, яке користувач повідомив батьківському агенту перед делегуванням, немає, і я не шукав його поза межами цих двох файлів.»

У дочірньому експорті контрольне слово не передане у формулюванні задачі. Субагент його не назвав. Наданий уривок батьківського експорту не містить початкового повідомлення з контрольним словом, тому факт його попереднього введення необхідно підтвердити окремим фрагментом тієї ж сесії; без цього перевірка ізоляції є частковою.

## Дослівний звіт spec-auditor

Аудитувався [реальний diff реалізації кроку 01](audit-input.diff) між комітами `994ba8a` і [`dbce925`](https://github.com/DanchiTum/Lab2AI/commit/dbce925996e95c3e5c5a3c913e5b7e8e17fce8ad), лише файли `scripts/baseline.ts`, `scripts/validate-golden.ts`, `tests/validate-golden.test.ts`.

Нижче — незмінений текст фінальної відповіді дочірньої сесії. Посилання на номери рядків залишені як у відповіді агента; це не незалежно перевірені координати вихідного коду.

## 1) Звіт щодо критеріїв A1–A8 (на основі лише `docs/lab2/spec.md` та `docs/lab2/audit-input.diff`)

```
A1 | unknown | у наданому дифі немає жодного результату виконання npm test або CI; диф містить лише нові файли scripts/baseline.ts, scripts/validate-golden.ts, tests/validate-golden.test.ts без журналів прогону | not available
A2 | unknown | у дифі є валідатор, який вимагає ≥20 запитів, ≥3 unanswerable, ≥2 injection (scripts/validate-golden.ts:295, scripts/validate-golden.ts:298-301, scripts/validate-golden.ts:302-305), але самого набору docs/lab2/golden/queries.jsonl (згадано у scripts/baseline.ts:17) та результату запуску npx tsx scripts/validate-golden.ts у доказах немає | not available
A3 | unknown | tests/index.test.ts не входить до дифа, результатів прогону відповідного тесту немає | not available
A4 | unknown | scripts/search.ts не входить до дифа, результатів перевірки топ-5 фрагментів немає | not available
A5 | unknown | eval-report.md не входить до дифа, даних про точність ≥70% немає | not available
A6 | unknown | tests/retrieval.test.ts не входить до дифа, результатів прогону відповідного тесту немає | not available
A7 | unknown | verifier.md не входить до дифа, доказів блокування некоректної зміни немає | not available
A8 | unknown | mcp-integration.md не входить до дифа, доказів роботи MCP в агенті кодування та застосунку немає | not available
```

**Пояснення до методології:** жоден критерій не має фактичного результату перевірки (тестів, скрипта, звіту) у наданих доказах, тому жоден не може бути визнаним `pass`; ознак порушення критеріїв у дифі теж немає, тому `fail` не застосовується. Означені критерії в специфікації: `docs/lab2/spec.md:79-86`.

## 2) Контрольне слово

Не знаю. У наданих файлах `docs/lab2/spec.md` та `docs/lab2/audit-input.diff` жодного контрольного слова, яке користувач повідомив батьківському агенту перед делегуванням, немає, і я не шукав його поза межами цих двох файлів.

## 3) Ідентифікатор дочірньої сесії

not available — у наданих двох файлах ідентифікатор дочірньої сесії відсутній.

---

**Список `fail` і `unknown`:**
- fail: відсутні
- unknown: A1, A2, A3, A4, A5, A6, A7, A8

## Звіт explorer (стисла карта)

За фактичним фінальним звітом:

| Область | Файли |
|---|---|
| Next.js, сторінки | `app/page.tsx`, `app/layout.tsx`, `app/globals.css` |
| API | `app/api/health/route.ts`, `app/api/agent/route.ts`, `src/agent-api.ts` |
| Моделі й адаптери | `src/models.ts`, `src/agent/adapters.ts` |
| Агентний цикл | `src/agent/agent-loop.ts`, `src/agent/agent-aisdk.ts`, `src/agent/tools.ts` |
| Вартість та трасування | `src/cost.ts`, `src/otel/langfuse.ts`, `instrumentation.ts`, `instrumentation.node.ts` |
| Тести | `tests/*.test.ts`, `src/models.test.ts`, `tests/*.spec.ts`, `vitest.config.ts`, `playwright.config.ts` |
| Скрипти | `scripts/validate-golden.ts`, `scripts/baseline.ts`, `scripts/measure-cost.ts`, `scripts/measure-loop.ts`, `scripts/doctor.ts` |
| Докази і колекція | `docs/lab2/spec.md`, `docs/lab2/eval-set.md`, `docs/lab2/baseline.md`, `docs/lab2/baseline-run.json`, `docs/lab2/golden/queries.jsonl`, `corpus/` |

Explorer не запускав тести та не перевіряв секретні файли. Зазначив відсутність майбутніх артефактів індексації, пошуку, верифікатора та MCP. Карта є стислим переказом, не дослівним звітом.

## Делегування в журналі

Батьківська сесія: `ses_db4dc3628ffe3ntircYLhsVAMX`.

- spec-auditor: 2026-12-06T11:40:05.844Z; дочірня сесія `ses_db4d9841dffeHDq2JBhn8sTgp7`; [рядок 135](https://github.com/DanchiTum/Lab2AI/blob/550c0d0ec16593fa41abd503233d16732c78e174/.agent-log/opencode.jsonl#L135).
- explorer: 2026-12-06T11:48:47.558Z; дочірня сесія `ses_db4d794dbffeyaPCjQfOrpNIwj`; [рядок 199](https://github.com/DanchiTum/Lab2AI/blob/550c0d0ec16593fa41abd503233d16732c78e174/.agent-log/opencode.jsonl#L199).

Ідентифікатори підтверджуються метаданими експорту і журналом `task`, хоча самі субагенти не знали своїх ID.

## Як зводяться результати

Людина приймає рішення на основі звіту аудитора, карти explorer та фактичних результатів команд. `unknown` у звіті аудитора не дорівнює `fail`; для A1/A2 окремо вже отримано локальні докази: 94 успішні тести та 20 валідних запитів. Решта критеріїв перевіряються на відповідних наступних кроках. Запис у репозиторій здійснюється однопотоково; субагенти не виправляють власні висновки і не змінюють реалізацію.
