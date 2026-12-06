import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EVAL_OUTPUT_PATH, saveDiagnosticRun } from '../scripts/eval-run';

describe('eval diagnostic checkpoint isolation', () => {
  it('rejects the primary checkpoint and writes diagnostics separately', async () => {
    const primaryBefore = await readFile(EVAL_OUTPUT_PATH, 'utf8');
    const temporaryDirectory = await mkdtemp(join(tmpdir(), 'lab2-eval-diagnostic-'));
    const diagnosticPath = join(temporaryDirectory, 'diagnostic.json');

    await expect(
      saveDiagnosticRun(EVAL_OUTPUT_PATH, { queryId: 'q-02' }),
    ).rejects.toThrow('must not target the primary eval checkpoint');

    await saveDiagnosticRun(diagnosticPath, { queryId: 'q-02', status: 'saved' });
    await expect(readFile(diagnosticPath, 'utf8')).resolves.toContain('"queryId": "q-02"');
    await expect(readFile(EVAL_OUTPUT_PATH, 'utf8')).resolves.toBe(primaryBefore);

    await rm(temporaryDirectory, { recursive: true, force: true });
  });
});
