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