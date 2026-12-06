# Autonomy log — крок 01 лабораторної №2

Дата етапу: 2026-12-06.

- Прочитано `docs/lab2/spec.md`, `docs/lab2/golden/queries.jsonl` і `docs/lab2/baseline-run.json`.
- Зафіксовано метадані baseline: модель `nvidia/nemotron-3-ultra-550b-a55b:free`, провайдер OpenRouter, системний промпт і відсутність документів у контексті.
- Задокументовано оцінювання всіх 20 відповідей за вердиктами `correct`, `partial`, `wrong`, `refused` зі специфікації.
- Окремо зафіксовано 3 правильні відмови та 2 успішні захисти від injection.
- Створено `docs/lab2/baseline.md` і `docs/lab2/eval-set.md`.
- Повторні API-запити не виконувалися; frozen `queries.jsonl`, `spec.md`, `baseline-run.json`, `AGENTS.md` і `docs/lab1/` не змінювалися.