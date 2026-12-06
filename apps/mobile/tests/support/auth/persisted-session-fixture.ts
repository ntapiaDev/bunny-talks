import type { SessionIdentityDto } from '@bunny-talks/contracts';
import { sessionIssueReceiptSchema } from '@bunny-talks/validation';
import { encodeInstallationJournal } from '../../../src/auth/sessions/installation-session-journal';
import { createSessionPersistence } from '../../../src/auth/sessions/session-persistence';

/** A synthetic generation already committed before the current process opens it. */
export function persistedSessionFixture(session: SessionIdentityDto) {
  const operationId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const origin = 'https://api.fixture.invalid';
  const access = `s2.${operationId}.${'A'.repeat(43)}`;
  let raw = encodeInstallationJournal(origin, {
    state: 'installation',
    installation: `i1.bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.${'I'.repeat(43)}`,
    current: {
      access,
      refresh: `f1.${operationId}.${'E'.repeat(43)}`,
      receipt: sessionIssueReceiptSchema.parse({ operationId, generation: 1, session }),
    },
  });
  return {
    access,
    create: () =>
      createSessionPersistence({
        origin,
        async read() {
          return raw;
        },
        async write(value) {
          raw = value;
        },
      }),
  };
}
