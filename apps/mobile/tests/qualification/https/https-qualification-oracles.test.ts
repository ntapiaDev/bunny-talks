import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import type { Phase } from '../../../qualification/https/ios-standard-https-lab-plan';
import {
  labPath,
  marker as laboratoryMarker,
  phases,
  session,
} from '../../../qualification/https/ios-standard-https-lab-plan';
import {
  passwordRangeInput,
  passwordRangeProbes,
} from '../../../qualification/https/password-range';
import { describeNativeResult } from '../../../qualification/https/standard-json-diagnostics';
import {
  androidPlan,
  idleMatrix,
  marker,
  plan,
  prefix as standardPrefix,
} from '../../../qualification/https/standard-json-scenarios';
import { verifyLaboratory } from '../../../qualification/https/verify-ios-standard-https-lab';
import type { Snapshot } from '../../../qualification/https/verify-standard-json';
import {
  verifyAndroidRetry,
  verifyStandardJson,
} from '../../../qualification/https/verify-standard-json';

it('matches the independent receiver prefixes for each synthetic iOS input', () => {
  for (const [name, prefix] of passwordRangeProbes) {
    const input = passwordRangeInput(name);
    expect(input).not.toContain('Bunny fixture');
    expect(createHash('sha1').update(input).digest('hex').slice(0, 5).toUpperCase()).toBe(prefix);
  }
});

it('requires the D5 outcome at idle expiry and all 21 cases for completion', () => {
  const snapshot: Parameters<typeof verifyAndroidRetry>[1] = {
    overflow: false,
    events: [],
    connections: [],
  };
  const app = [marker + 'READY standard-json-known-length-okhttp'];
  for (const [index, { id, condition, authenticated }] of idleMatrix.entries()) {
    const path = standardPrefix + '/idle/' + id;
    const start = 10_000 * (index + 1);
    const first = 3 * index + 1;
    const expired = condition === 'expired';
    const network = expired && !authenticated;
    const event = {
      httpVersion: '1.1',
      requestedCoding: 'identity',
      requestNoStore: true,
      cookie: false,
      responseCoding: 'absent',
      configuredFraming: 'length',
      headersSent: true,
      responseStarted: true,
      closed: true,
      finished: true,
      closedAfterMs: 1,
      authorization: false,
      authorizationMatchesFixture: false,
      contentTypeIsJson: true,
      postBodyMatchesFixture: false,
      startedAtMs: start,
      responseStartedAtMs: start,
      finishedAtMs: start + 1,
      destination: 'A',
      method: 'GET',
      connectionId: first,
      responseStatus: 200,
    };
    snapshot.connections.push({
      id: first,
      destination: 'A',
      receivedBytes: true,
      tls: 'TLSv1.3',
      ...(expired ? { idleTimeoutAtMs: start + 2000, closedAtMs: start + 2001 } : {}),
    });
    snapshot.events.push({
      ...event,
      path: path + '/post',
      method: 'POST',
      responseStatus: 201,
      requestComplete: true,
      postBodyMatchesFixture: true,
    });
    if (expired)
      snapshot.events.push({
        ...event,
        path: path + '/gate',
        destination: 'B',
        startedAtMs: start + 2400,
        finishedAtMs: start + 2410,
        connectionId: first + 1,
      });
    if (!network) {
      const newConnection = condition === 'fresh' || expired;
      if (newConnection)
        snapshot.connections.push({
          id: first + 2,
          destination: 'A',
          receivedBytes: true,
          tls: 'TLSv1.3',
        });
      snapshot.events.push({
        ...event,
        path: path + '/get',
        startedAtMs: start + 2450,
        connectionId: newConnection ? first + 2 : first,
        authorization: authenticated,
        authorizationMatchesFixture: authenticated,
      });
    }
    app.push(
      marker + 'START ' + id,
      marker +
        `PASS ${id} ${
          network
            ? 'network {"calls":[{},{},{"reservation":"accepted","native":"rejected","nativeKind":"network"}]}'
            : expired
              ? 'success {"calls":[{"nativeRetried":true}]}'
              : 'success'
        }`,
    );
  }
  app.push(marker + 'DONE');
  const verdict = (evidence = snapshot, log = app.join('\n')) => verifyAndroidRetry(log, evidence);
  const report = verdict();
  expect(report).toMatchObject({ verdict: 'NOT_RUN', appCompleted: false });
  expect(report.scenarios.map(({ verdict }) => verdict)).toEqual([
    ...Array(8).fill('PASS'),
    ...Array(13).fill('NOT_RUN'),
  ]);
  expect(report.scenarios.filter(({ id }) => id.includes('expired'))).toMatchObject([
    { evidence: 'idle-close-then-no-reception', receptions: 0 },
    { evidence: 'retry-new-connection', receptions: 1 },
  ]);

  const anonymousPath = standardPrefix + '/idle/idle-expired-anonymous';
  const unexpectedReception = structuredClone(snapshot);
  const anonymousGate = snapshot.events.find((event) => event.path === anonymousPath + '/gate')!;
  const bearerProbe = snapshot.events.find((event) =>
    event.path.endsWith('idle-expired-bearer/get'),
  )!;
  const connectionId = anonymousGate.connectionId! + 1;
  unexpectedReception.connections.push({
    id: connectionId,
    destination: 'A',
    receivedBytes: true,
    tls: 'TLSv1.3',
  });
  unexpectedReception.events.push({
    ...bearerProbe,
    path: anonymousPath + '/get',
    connectionId,
    startedAtMs: anonymousGate.finishedAtMs! + 1,
    authorization: false,
    authorizationMatchesFixture: false,
  });
  const unexpectedSuccess = app.map((line) =>
    line.startsWith(marker + 'PASS idle-expired-anonymous ')
      ? marker + 'PASS idle-expired-anonymous success'
      : line,
  );
  expect(verdict(unexpectedReception, unexpectedSuccess.join('\n')).scenarios[4]).toMatchObject({
    verdict: 'FAIL',
    evidence: 'unexpected-probe',
  });
  const missingClose = structuredClone(snapshot);
  for (const connection of missingClose.connections) delete connection.idleTimeoutAtMs;
  expect(verdict(missingClose).verdict).toBe('NOT_RUN');
  expect(verdict({ ...snapshot, events: [...snapshot.events, snapshot.events[0]!] }).verdict).toBe(
    'FAIL',
  );
});

it('preserves client failure stages and explains missing server proof without retaining values', () => {
  function run(call: Record<string, unknown>, snapshot: Parameters<typeof verifyStandardJson>[2]) {
    const log = [
      'READY standard-json-known-length-okhttp',
      'START standard-json',
      'FAIL standard-json ' + JSON.stringify({ failure: 'assertion', calls: [call] }),
    ]
      .map((line) => marker + line)
      .join('\n');
    return verifyStandardJson('android', log, snapshot).scenarios[0];
  }
  const empty = { events: [], connections: [], overflow: false };
  expect(
    run({ reservation: 'refused', native: 'not-called', adapter: 'network' }, empty),
  ).toMatchObject({
    observed: 'fail',
    verdict: 'NOT_RUN',
    reason: 'no-http-reception',
    client: { calls: [{ reservation: 'refused', native: 'not-called' }] },
    server: { fixtureConnectionsToDestination: 0, receptions: 0 },
  });
  const handshake = { ...empty, connections: [{ destination: 'A', receivedBytes: true }] };
  expect(
    run(
      {
        reservation: 'accepted',
        native: 'rejected',
        nativeKind: 'network',
        nativeReason: 'tls',
      },
      handshake,
    ),
  ).toMatchObject({
    verdict: 'NOT_RUN',
    reason: 'no-http-reception',
    client: { calls: [{ native: 'rejected', nativeKind: 'network', nativeReason: 'tls' }] },
    server: {
      fixtureConnectionsToDestination: 1,
      fixtureConnectionsWithBytes: 1,
      fixtureConnectionsWithTls: 0,
      receptions: 0,
    },
  });
  const event = {
    path: standardPrefix + '/coding-absent',
    destination: 'A',
    method: 'GET',
    connectionId: 1,
    requestedCoding: 'identity',
    responseCoding: 'absent',
    configuredFraming: 'length',
    requestNoStore: true,
    authorization: false,
    authorizationMatchesFixture: false,
    cookie: false,
    contentTypeIsJson: false,
    postBodyMatchesFixture: false,
    headersSent: true,
    responseStatus: 200,
    responseStarted: false,
    responseStartedAtMs: null,
    startedAtMs: 42,
    closed: true,
    closedAfterMs: 1,
    finished: true,
  };
  const call = {
    reservation: 'accepted',
    native: 'success',
    adapter: 'success',
    application: 'response',
    status: 200,
    bytes: 8,
    body: 'fixture-only',
    nativeReason: 'fixture-only',
  };
  const invalidResponse = run(call, { ...handshake, events: [event] });
  expect(invalidResponse).toMatchObject({
    observed: 'fail',
    verdict: 'FAIL',
    reason: 'unexpected-app-outcome',
    client: { calls: [{ native: 'success', application: 'response', status: 200, bytes: 8 }] },
    server: {
      receptions: 1,
      receptionConnections: 1,
      samples: [{ framing: 'length', responseCoding: 'absent', finished: true }],
    },
  });
  expect(JSON.stringify(invalidResponse)).not.toContain('fixture-only');
  for (const [evidence, reason] of [
    [{ headersSent: false }, 'headers-not-observed'],
    [{ configuredFraming: 'unobserved' }, 'unexpected-configured-framing'],
    [{ responseCoding: 'gzip' }, 'unexpected-response-coding'],
  ] as const) {
    expect(run(call, { ...handshake, events: [{ ...event, ...evidence }] })).toMatchObject({
      observed: 'fail',
      verdict: 'NOT_RUN',
      reason,
    });
  }
  expect(run(call, { ...handshake, events: [{ ...event, finished: false }] })).toMatchObject({
    observed: 'fail',
    verdict: 'NOT_RUN',
    reason: 'response-finish-unconfirmed',
    server: { receptions: 1, samples: [{ closed: true, finished: false }] },
  });
});

it('describes native envelopes without retaining response content or native error details', () => {
  const envelope = { ok: true, status: 200, contentType: 'application/json' };
  expect(describeNativeResult({ ...envelope, bytes: new Uint8Array(8) })).toEqual({
    native: 'success',
    status: 200,
    bytes: 8,
  });
  expect(describeNativeResult({ ...envelope, bytes: [] })).toEqual({
    native: 'invalid',
    status: 200,
    bytes: undefined,
  });
  expect(
    describeNativeResult({
      ok: false,
      kind: 'response',
      qualificationReason: 'body',
      qualificationBytes: 8,
      qualificationStatus: 200,
      detail: 'fixture-only',
    }),
  ).toEqual({
    native: 'rejected',
    nativeKind: 'response',
    nativeReason: 'body',
    nativeBytes: 8,
    status: 200,
  });
});

it('reports diagnostic evidence by TLS destination and preserves isolation checks after an official stop', () => {
  type Snapshot = Parameters<typeof verifyStandardJson>[2];
  const json: Snapshot['events'][number] = {
    path: standardPrefix + '/json',
    destination: 'B',
    method: 'GET',
    connectionId: 1,
    requestedCoding: 'identity',
    responseCoding: 'absent',
    configuredFraming: 'length',
    requestNoStore: true,
    authorization: false,
    authorizationMatchesFixture: false,
    cookie: false,
    contentTypeIsJson: false,
    postBodyMatchesFixture: false,
    headersSent: true,
    responseStatus: 200,
    responseStarted: false,
    responseStartedAtMs: null,
    startedAtMs: 5_000,
    closed: true,
    closedAfterMs: 1,
    finished: true,
  };
  const identity = {
    ...json,
    path: standardPrefix + '/identity',
    destination: 'A',
    connectionId: 4,
  };
  const snapshot: Snapshot = {
    overflow: false,
    events: [
      json,
      { ...identity, authorization: true, authorizationMatchesFixture: true },
      { ...identity, authorization: true, authorizationMatchesSecond: true },
      identity,
    ],
    connections: [
      { id: 1, destination: 'B', receivedBytes: true, tls: 'TLSv1.3' },
      { id: 2, destination: 'unknown', receivedBytes: true, tls: null },
      { id: 3, destination: 'wrong', receivedBytes: true, tls: null },
      { id: 4, destination: 'A', receivedBytes: true, tls: 'TLSv1.3' },
    ],
  };
  const log = [
    'READY standard-json-known-length-urlsession',
    ...plan.flatMap((id) => [
      `START ${id}`,
      `PASS ${id} ${id === 'tls-untrusted' || id === 'tls-wrong-name' ? 'network' : 'success'}`,
    ]),
    'DONE',
  ]
    .map((line) => marker + line)
    .join('\n');
  const report = verifyStandardJson('ios', log, snapshot);
  expect(report).toMatchObject({ verdict: 'NOT_RUN', appCompleted: true });
  const scenario = (id: string) => report.scenarios.find((result) => result.id === id);
  for (const [id, destination, receptions] of [
    ['tls-other-origin', 'B', 1],
    ['tls-untrusted', 'unknown', 0],
    ['tls-wrong-name', 'wrong', 0],
  ]) {
    expect(scenario(String(id))).toMatchObject({
      verdict: 'NOT_RUN',
      diagnostic: { verdict: 'PASS' },
      server: {
        destination,
        receptions,
        receptionConnections: receptions,
        fixtureConnectionsWithBytes: 1,
        fixtureConnectionsWithTls: receptions,
      },
    });
  }
  expect(scenario('identity-isolation')).toMatchObject({
    verdict: 'NOT_RUN',
    diagnostic: { verdict: 'PASS' },
    server: {
      receptions: 3,
      receptionConnections: 1,
      samples: Array.from({ length: 3 }, () => ({
        expectedBearer: true,
        cookiePresent: false,
        connectionIdentified: true,
      })),
    },
  });
  const unexpected = verifyStandardJson('ios', log, {
    ...snapshot,
    events: [...snapshot.events, { ...json, destination: 'unknown', connectionId: 2 }],
  });
  expect(unexpected.scenarios.find(({ id }) => id === 'tls-untrusted')).toMatchObject({
    verdict: 'NOT_RUN',
    diagnostic: { verdict: 'FAIL' },
    server: { destination: 'unknown', receptions: 1 },
  });
});

it('retains later scenario diagnostics after an application failure', () => {
  const log = [
    'READY standard-json-known-length-okhttp',
    'START standard-json',
    'FAIL standard-json ' + JSON.stringify({ failure: 'assertion', calls: [] }),
    'START gzip',
    'PASS gzip response ' +
      JSON.stringify({
        calls: [{ reservation: 'accepted', native: 'rejected', nativeKind: 'response' }],
      }),
  ]
    .map((line) => marker + line)
    .join('\n');
  const report = verifyStandardJson('android', log, {
    events: [],
    connections: [],
    overflow: false,
  });
  expect(report.scenarios[0]).toMatchObject({ observed: 'fail', verdict: 'NOT_RUN' });
  expect(report.scenarios[1]).toMatchObject({
    observed: 'response',
    verdict: 'NOT_RUN',
    diagnostic: { verdict: 'NOT_RUN', reason: 'no-http-reception' },
    client: { calls: [{ reservation: 'accepted', native: 'rejected', nativeKind: 'response' }] },
  });
});

it('requires overlapping responses, prompt cancellation and no third emission', () => {
  type Snapshot = Parameters<typeof verifyStandardJson>[2];
  const first: Snapshot['events'][number] = {
    path: standardPrefix + '/slow/concurrency-one',
    destination: 'A',
    method: 'GET',
    connectionId: 1,
    requestedCoding: 'identity',
    responseCoding: 'absent',
    configuredFraming: 'length',
    requestNoStore: true,
    authorization: false,
    authorizationMatchesFixture: false,
    cookie: false,
    contentTypeIsJson: false,
    postBodyMatchesFixture: false,
    headersSent: true,
    responseStatus: 200,
    responseStarted: true,
    responseStartedAtMs: 5_001,
    startedAtMs: 5_000,
    closed: true,
    closedAfterMs: 1_025,
    finished: false,
  };
  const neighbour = {
    ...first,
    path: standardPrefix + '/slow/neighbour',
    connectionId: 2,
    startedAtMs: 5_520,
    responseStartedAtMs: 5_521,
    finished: true,
    finishedAtMs: 7_320,
    closedAfterMs: 1_801,
  };
  const connections = [
    { id: 1, acceptedAtMs: 4_780, tlsEstablishedAtMs: 4_980 },
    { id: 2, acceptedAtMs: 5_005, tlsEstablishedAtMs: 5_518 },
  ].map((row) => ({ ...row, destination: 'A', receivedBytes: true, tls: 'TLSv1.3' }));
  function assess(events: Snapshot['events'], requested = 1_000, rejected = 1_030) {
    const evidence = JSON.stringify({
      cancellationRequestedAfterStartMs: requested,
      calls: [
        {
          reservation: 'accepted',
          native: 'rejected',
          nativeKind: 'network',
          application: 'cancelled',
          nativeSettledAfterStartMs: rejected,
        },
        {
          reservation: 'accepted',
          native: 'success',
          adapter: 'success',
          status: 200,
          bytes: 59,
          nativeSettledAfterStartMs: 2_360,
        },
        { reservation: 'refused', native: 'not-called' },
      ],
    });
    const previousScenarios = androidPlan.slice(0, androidPlan.indexOf('cancel-neighbour'));
    const log = [
      'READY standard-json-known-length-okhttp',
      ...previousScenarios.flatMap((id) => [`START ${id}`, `PASS ${id} success`]),
      'START cancel-neighbour',
      `PASS cancel-neighbour success ${evidence}`,
    ]
      .map((line) => marker + line)
      .join('\n');
    return verifyStandardJson('android', log, {
      events,
      connections,
      overflow: false,
    }).scenarios.find(({ id }) => id === 'cancel-neighbour');
  }

  expect(assess([first, neighbour])).toMatchObject({
    diagnostic: { verdict: 'PASS' },
    client: { cancellationToNativeResultMs: 30 },
    server: {
      neighbourOverlapped: true,
      samples: [
        { closedAfterMs: 1_025 },
        { tlsAfterTcpMs: 513, httpAfterTlsMs: 2, finishedAfterReceiptMs: 1_800 },
      ],
    },
  });
  const invalidCases = [
    ['neighbour starts after closure', [first, { ...neighbour, responseStartedAtMs: 6_026 }]],
    ['neighbour starts at closure', [first, { ...neighbour, responseStartedAtMs: 6_025 }]],
    ['neighbour finishes before closure', [first, { ...neighbour, finishedAtMs: 6_024 }]],
    ['no closure', [{ ...first, closed: false, closedAfterMs: null }, neighbour]],
    ['late closure', [{ ...first, closedAfterMs: 1_701 }, neighbour]],
    ['premature closure', [{ ...first, closedAfterMs: 199 }, neighbour]],
    ['first body finishes naturally', [{ ...first, finished: true }, neighbour]],
    ['first body never begins', [{ ...first, responseStarted: false }, neighbour]],
    [
      'third emission',
      [first, neighbour, { ...first, path: standardPrefix + '/third-reservation' }],
    ],
  ] as const;
  for (const [label, events] of invalidCases) {
    expect(assess([...events]), label).toMatchObject({ diagnostic: { verdict: 'FAIL' } });
  }
  expect(assess([first, neighbour], 450, 490)).toMatchObject({ diagnostic: { verdict: 'FAIL' } });
  expect(assess([first, neighbour], 1_000, 999)).toMatchObject({ diagnostic: { verdict: 'FAIL' } });
  expect(assess([first, neighbour], 1_000, 1_701)).toMatchObject({
    diagnostic: { verdict: 'FAIL' },
  });
});
const epoch = 1_800_000_000_000;
const log = (phase: Phase, extra: string[] = []) =>
  [
    'READY standard-json-known-length-' + phase,
    ...phases[phase].flatMap((id) => ['START ' + id, ...extra, 'PASS ' + id + ' success']),
    'DONE',
  ]
    .map((line) => laboratoryMarker + line)
    .join('\n');

it('requires a closed ClientHello with the approved name and no HTTP for a TLS refusal', () => {
  const snapshot: Snapshot = { overflow: false, events: [], connections: [] };
  expect(verifyLaboratory('wrong-name', log('wrong-name'), snapshot).verdict).toBe('NOT_RUN');
  snapshot.connections.push({
    id: 1,
    destination: 'A',
    receivedBytes: true,
    fixtureName: true,
    closedAtMs: epoch,
    tls: null,
  });
  expect(verifyLaboratory('wrong-name', log('wrong-name'), snapshot).verdict).toBe('PASS');
  expect(verifyLaboratory('refusals', log('refusals'), snapshot).verdict).toBe('FAIL');
  snapshot.connections[0]!.tls = 'TLSv1.3';
  expect(verifyLaboratory('wrong-name', log('wrong-name'), snapshot).verdict).toBe('FAIL');
  snapshot.connections = [];
  expect(verifyLaboratory('refusals', log('refusals'), snapshot).verdict).toBe('PASS');
});

it('requires a distinct resumed reception closed after cancellation and detects mutation replay', () => {
  const get = {
    path: session,
    destination: 'A',
    method: 'GET',
    connectionId: 1,
    requestedCoding: 'identity',
    responseCoding: 'absent',
    configuredFraming: 'length',
    requestNoStore: true,
    authorization: true,
    authorizationMatchesFixture: true,
    cookie: false,
    contentTypeIsJson: false,
    postBodyMatchesFixture: false,
    requestComplete: true,
    processed: true,
    fixtureCut: true,
    fixtureCutAtMs: epoch + 100,
    iosPrimaryTarget: true,
    headersSent: false,
    responseStarted: false,
    responseStartedAtMs: null,
    startedAtMs: epoch,
    closed: true,
    closedAfterMs: 100,
    finished: false,
  };
  const retry = {
    ...get,
    connectionId: 2,
    startedAtMs: epoch + 200,
    headersSent: true,
    responseStarted: true,
    responseStartedAtMs: epoch + 300,
    closedAfterMs: 800,
    fixtureCut: false,
  };
  const post = {
    ...get,
    path: labPath('lost-post'),
    method: 'POST',
    contentTypeIsJson: true,
    postBodyMatchesFixture: true,
    authorization: false,
    authorizationMatchesFixture: false,
  };
  const deletion = { ...get, method: 'DELETE' };
  const snapshot: Snapshot = {
    overflow: false,
    events: [get, retry, post, deletion],
    connections: [1, 2].map((id) => ({
      id,
      destination: 'A',
      receivedBytes: true,
      tls: 'TLSv1.3',
    })),
  };
  const completed = log('loss').replace(
    laboratoryMarker + 'PASS cancel-retried-get',
    laboratoryMarker +
      'STOP ' +
      (epoch + 900) +
      '\n' +
      laboratoryMarker +
      'PASS cancel-retried-get',
  );
  expect(verifyLaboratory('loss', completed, snapshot).verdict).toBe('PASS');
  snapshot.events = [get, post, deletion];
  expect(verifyLaboratory('loss', completed, snapshot).verdict).toBe('NOT_RUN');
  snapshot.events = [get, retry, post, post, deletion];
  expect(verifyLaboratory('loss', completed, snapshot).verdict).toBe('FAIL');
  snapshot.events = [get, { ...retry, closedAfterMs: 200 }, post, deletion];
  expect(verifyLaboratory('loss', completed, snapshot).verdict).toBe('FAIL');
});
