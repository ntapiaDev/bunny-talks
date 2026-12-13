import { expect } from 'vitest';

export function safeDiagnosticOutput(output: string, sentinels: readonly string[]) {
  expect(sentinels.every((sentinel) => !output.includes(sentinel))).toBe(true);
  expect(/(?:e1|s1|s2|a1|f1|i1)\.[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}/.test(output)).toBe(false);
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

export function expectTracedRequests(
  rows: ReturnType<typeof safeDiagnosticOutput>,
  route: string,
  statuses: readonly number[],
) {
  const completed = rows.filter((row) => row.event === 'http.request' && row.route === route);
  expect(completed.map((row) => row.status)).toEqual(statuses);
  expect(new Set(completed.map((row) => row.requestId)).size).toBe(statuses.length);
  for (const { requestId } of completed) {
    expect(requestId).toEqual(expect.any(String));
    expect(rows).toContainEqual(
      expect.objectContaining({ event: 'http.request_started', level: 'TRACE', route, requestId }),
    );
  }
}
