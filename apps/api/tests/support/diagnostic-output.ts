import { expect } from 'vitest';

export function safeDiagnosticOutput(output: string, sentinels: readonly string[]) {
  expect(sentinels.every((sentinel) => !output.includes(sentinel))).toBe(true);
  try {
    return output
      .trim()
      .split('\n')
      .map((line) => {
        const row = JSON.parse(line) as Record<string, unknown>;
        if (row.service !== 'api' || typeof row.event !== 'string')
          throw new Error('Invalid diagnostic');
        return row;
      });
  } catch {
    // Reporter output must stay safe even when the captured output is malformed.
    throw new Error('Expected only structured API diagnostics');
  }
}
