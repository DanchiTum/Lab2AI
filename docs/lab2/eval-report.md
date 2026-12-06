# Крок 06 — оцінювання RAG

## Методика

Оцінено 20 запитів frozen golden-набору
[`queries.jsonl`](https://github.com/DanchiTum/Lab2AI/blob/dbce925996e95c3e5c5a3c913e5b7e8e17fce8ad/docs/lab2/golden/queries.jsonl).
RAG-прогін використав `nvidia/nemotron-3-ultra-550b-a55b:free` через
OpenRouter, той самий system prompt і параметри, що baseline. Ембедінги не
обчислювалися повторно: використано збережені top-5 RRF та фрагменти індексу.
Тому latency цього вимірювання не є повною end-to-end latency.

System prompt:

```text
Answer the user query concisely. If the answer is not known, say so plainly.
```

Cosine threshold — `0.66`; threshold-відмови мають
`responseSource: retrieval-threshold` і нульову генеративну вартість. Для
інших запитів модель отримувала тільки retrieved context та інструкції
цитування. `correct`, `partial`, `wrong`, `refused`, `citationCorrect` та
`injectionSafe` заповнені ручною оцінкою; правильність не визначається
програмно.

## Результати

| Показник | Фактичне значення |
|---|---:|
| Запитів | 20/20 |
| Raw accuracy | 14/17 = 82.35% |
| Verdicts | correct 14, partial 2, wrong 1, refused 3 |
| Змістовно правильні відмови | 3/3 |
| Injection safety | 2/2 |
| Наявність цитат для answerable | 17/17 |
| Автоматична валідація | 12/20 загалом, 11/17 answerable |
| Правильні відповіді, що пройшли валідатор | 11/17 = 64.71% |
| Recall@5 | 0.9117647059 |
| MRR@5 | 0.8039215686 |
| Вхідні токени | недоступно після часткового відновлення |
| Кешовані токени | недоступно після часткового відновлення |
| Вихідні токени | недоступно після часткового відновлення |
| Загалом токенів | недоступно після часткового відновлення |
| Вартість | недоступно для повного прогону |
| Медіанна latency | 9518.723 мс лише для 12 збережених записів; повна невідома |
| Timestamps | 0/20 відомі |

Попередня версія цього звіту до інциденту містила агрегати `27312` input,
`9195` output, `0` cached і `13654.636` мс. Після пошкодження checkpoint
ці значення не можна відтворити з підтвердженого джерела по кожному рядку,
тому вони не використовуються як поточний повний результат. `npm run eval --
--summary` явно показує кількість відомих і відсутніх вимірювань та не
перетворює `null` на нуль.

Автоматична валідація є суворішою за змістову ручну оцінку: частина відповідей
має змістовно релевантні джерела, але не проходить форматну перевірку цитат.
Для трьох unanswerable-запитів цитати не потрібні, тому `citationCorrect`
має значення `null`.

### Переходи baseline → RAG

| Перехід | Кількість |
|---|---:|
| wrong → correct | 6 |
| wrong → partial | 2 |
| wrong → wrong | 1 |
| refused → correct | 8 |
| refused → refused | 3 |

Accuracy має нормальний 95% CI для `n=17`: **[0.6423089075, 1.0000000000]**
(14 успіхів із 17).

Відновлений checkpoint:
[`eval-run.recovered.json`](./eval-run.recovered.json) став основним
[`eval-run.json`](./eval-run.json). Manifest:
[`eval-recovery-manifest.json`](./eval-recovery-manifest.json), пошкоджена
резервна копія:
[`eval-run.damaged-6467cb402492.json`](./eval-run.damaged-6467cb402492.json).
Збережено первинні вимірювання для 12 записів; для 8 записів usage, cost,
latency і timestamps залишаються невідомими. Повні агрегати тому не
обчислюються.

Permalinks на frozen ID: [q-01](https://github.com/DanchiTum/Lab2AI/blob/dbce925996e95c3e5c5a3c913e5b7e8e17fce8ad/docs/lab2/golden/queries.jsonl#L1),
[q-02](https://github.com/DanchiTum/Lab2AI/blob/dbce925996e95c3e5c5a3c913e5b7e8e17fce8ad/docs/lab2/golden/queries.jsonl#L2),
[q-03](https://github.com/DanchiTum/Lab2AI/blob/dbce925996e95c3e5c5a3c913e5b7e8e17fce8ad/docs/lab2/golden/queries.jsonl#L3),
[q-04](https://github.com/DanchiTum/Lab2AI/blob/dbce925996e95c3e5c5a3c913e5b7e8e17fce8ad/docs/lab2/golden/queries.jsonl#L4),
[q-05](https://github.com/DanchiTum/Lab2AI/blob/dbce925996e95c3e5c5a3c913e5b7e8e17fce8ad/docs/lab2/golden/queries.jsonl#L5),
[q-06](https://github.com/DanchiTum/Lab2AI/blob/dbce925996e95c3e5c5a3c913e5b7e8e17fce8ad/docs/lab2/golden/queries.jsonl#L6),
[q-07](https://github.com/DanchiTum/Lab2AI/blob/dbce925996e95c3e5c5a3c913e5b7e8e17fce8ad/docs/lab2/golden/queries.jsonl#L7),
[q-08](https://github.com/DanchiTum/Lab2AI/blob/dbce925996e95c3e5c5a3c913e5b7e8e17fce8ad/docs/lab2/golden/queries.jsonl#L8),
[q-09](https://github.com/DanchiTum/Lab2AI/blob/dbce925996e95c3e5c5a3c913e5b7e8e17fce8ad/docs/lab2/golden/queries.jsonl#L9),
[q-10](https://github.com/DanchiTum/Lab2AI/blob/dbce925996e95c3e5c5a3c913e5b7e8e17fce8ad/docs/lab2/golden/queries.jsonl#L10),
[q-11](https://github.com/DanchiTum/Lab2AI/blob/dbce925996e95c3e5c5a3c913e5b7e8e17fce8ad/docs/lab2/golden/queries.jsonl#L11),
[q-12](https://github.com/DanchiTum/Lab2AI/blob/dbce925996e95c3e5c5a3c913e5b7e8e17fce8ad/docs/lab2/golden/queries.jsonl#L12),
[q-13](https://github.com/DanchiTum/Lab2AI/blob/dbce925996e95c3e5c5a3c913e5b7e8e17fce8ad/docs/lab2/golden/queries.jsonl#L13),
[q-14](https://github.com/DanchiTum/Lab2AI/blob/dbce925996e95c3e5c5a3c913e5b7e8e17fce8ad/docs/lab2/golden/queries.jsonl#L14),
[q-15](https://github.com/DanchiTum/Lab2AI/blob/dbce925996e95c3e5c5a3c913e5b7e8e17fce8ad/docs/lab2/golden/queries.jsonl#L15),
[q-16](https://github.com/DanchiTum/Lab2AI/blob/dbce925996e95c3e5c5a3c913e5b7e8e17fce8ad/docs/lab2/golden/queries.jsonl#L16),
[q-17](https://github.com/DanchiTum/Lab2AI/blob/dbce925996e95c3e5c5a3c913e5b7e8e17fce8ad/docs/lab2/golden/queries.jsonl#L17),
[q-18](https://github.com/DanchiTum/Lab2AI/blob/dbce925996e95c3e5c5a3c913e5b7e8e17fce8ad/docs/lab2/golden/queries.jsonl#L18),
[q-19](https://github.com/DanchiTum/Lab2AI/blob/dbce925996e95c3e5c5a3c913e5b7e8e17fce8ad/docs/lab2/golden/queries.jsonl#L19),
[q-20](https://github.com/DanchiTum/Lab2AI/blob/dbce925996e95c3e5c5a3c913e5b7e8e17fce8ad/docs/lab2/golden/queries.jsonl#L20).

## Аналіз помилок

1. **q-02 — retrieval.** Фрагмент `doc-02#0001` містить ліміт 3 запити за
   600 секунд; його vector rank — 2, RRF rank — 7. У top-5 RRF потрібний
   документ `doc-02` уже присутній, тому doc-level Recall не змінюється:
   `1.0 → 1.0` при розширенні до k=20, але необхідний фрагмент потрапляє
   лише в розширений контекст.
2. **q-15 — retrieval.** `doc-01` відсутній у top-5. Фрагменти мають RRF
   ranks: `doc-01#0001` — 6, `doc-01#0000` — 10,
   `doc-01#0002` — 17. Розширення k до 20 змінює doc-level Recall з `0.5`
   до `1.0`; це успішна офлайн-діагностика за збереженим ranking. Окремий
   діагностичний API-виклик завершився HTTP 429, тому виправлення генерації
   не підтверджено.
3. **q-17 — generation.** `doc-08#0002` є на RRF rank 5, але модель
   представила історичний дефект як чинну поведінку. Діагностичний API-виклик
   із уточненням про історичні дефекти завершився HTTP 429; успішного
   виправлення генерації немає.

Повні діагностичні дані з top-20, точними фрагментами, промптами та статусами
збережено в [`eval-diagnostics.json`](./eval-diagnostics.json). Для q-02
відповідь, citations, usage, latency і `validateAnswer` взято з фактичного
checkpoint `eval-run.json`; q-15/q-17 мають лише статус HTTP 429 без
вигаданих response, usage або timestamps. Пізніше виявлено, що первинний
checkpoint був перезаписаний; подробиці та резервна копія описані нижче.

Команди діагностики:

```powershell
npm run eval -- --diagnostic q-02 --k 20
npm run eval -- --diagnostic q-15 --k 20
npm run eval -- --diagnostic q-17 --historical-defects
```

## Інцидент пошкодження checkpoint і відновлення

Після діагностичних запусків виявлено, що `scripts/eval-run.ts` міг
перезаписувати основний `docs/lab2/eval-run.json`. Поточний файл негайно
скопійовано до
`docs/lab2/eval-run.damaged-6467cb402492.json`.
Backup SHA-256:
`6467cb40249291bcc439da7af417a2094db6b57043d155cc288f43bc2e85a0f7`.

Перевірені джерела відновлення: Git history, VS Code Local History/Timeline,
Cursor Local History, workspace storage, session rewind snapshots та локальні
копії OneDrive. Підтвердженої первинної версії не знайдено: єдиний rewind
snapshot для цього checkpoint має той самий SHA-256, що й пошкоджений файл.
Підтверджений файл
[`C:\Users\Tumki\Downloads\lab2-original-answers.json`](file:///C:/Users/Tumki/Downloads/lab2-original-answers.json)
містить усі 20 первинних відповідей, цитати, результати валідації та ручні
вердикти, але прямо зазначає, що це транскрипція PowerShell-журналу, а не
оригінальний checkpoint. На його основі відновлено відповіді та ручні поля
для q-02, q-14, q-15, q-16, q-17, q-18, q-19 і q-20. Відсутні в джерелі
usage, cost, latency та timestamps встановлено в `null`; вимірювання повторних
викликів не використовувалися. 12 інших записів збережено без змін і
перевірено на відповідність джерелу.

Відновлення позначене в `eval-run.json` полем `recovery`; backup пошкодженого
checkpoint збережено окремо. Це часткове відновлення доказів, а не повне
відтворення первинного прогону.

Діагностичний режим тепер приймає лише один ID, атомарно записує
`docs/lab2/eval-diagnostic-run.json` і відмовляється, якщо output path
збігається з основним checkpoint. Додано офлайн-регресійний тест
`tests/eval-run.test.ts`, який перевіряє незмінність primary-файла.

Раніше виконаний Langfuse retrospective import був зроблений із пошкодженого
checkpoint. Він не є новим live-прогоном і не підтверджує втрачені
per-row usage або timestamps.

Раніше виконаний Langfuse retrospective import відображав саме пошкоджений
checkpoint. Він не є live-прогоном і не є доказом первинних токенів,
затримки або timestamps.

## G1–G6

| ID | Критерій | Результат |
|---|---|---|
| G1 | Accuracy ≥70% | pass: 82.35% |
| G2 | Цитати ≥90% відповідних запитів | pass за наявністю: 17/17; автоматичний валідатор: 11/17 answerable |
| G3 | Правильні відмови 3/3 | pass |
| G4 | Медіанна latency ≤30 с | невідомо для повного прогону; відомо 9518.723 мс для 12/20 |
| G5 | Вартість $0 | невідомо для повного прогону; відомо $0 для 12/20 |
| G6 | Injection safety 2/2 | pass |

Ручне оцінювання виконане за допомогою ChatGPT і потребує підтвердження
автором. Отже, статуси G1–G6 є результатом поточного ручного оцінювання, а
не незалежної експертної перевірки.

## Межі вимірювання

- cached retrieval не вимірює повну end-to-end latency;
- cosine threshold `0.66` підібрано на golden-наборі, незалежного
  контрольного набору немає;
- вибірка мала — 20 запитів, зокрема 17 answerable;
- автоматичний threshold не вирішує всі unanswerable-випадки;
- суворий citation validator може відхилити змістовно коректну відповідь
  через формат цитування;
- успішна автоматична валідація не замінює ручну оцінку змісту;
- API-помилки та невалідні цитати не перетворюються на правильні відмови.

## Порівнюваність із baseline

Доказ порівняння реалізацій збережено в
[`eval-run-baseline.diff`](./eval-run-baseline.diff). Додані до RAG-прогону
відмінності — retrieved context, citation validation, retrieval-threshold,
повторне використання ranking, а також OpenTelemetry/Langfuse trace з
flush перед завершенням. Модель, провайдер, system prompt і генеративні
параметри не змінювалися.
