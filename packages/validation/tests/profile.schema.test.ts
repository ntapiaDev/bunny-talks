import { expect, it } from 'vitest';
import {
  createProfileSchema,
  isReservedProfileHandle,
  profileHandleCheckSchema,
  readProfileSchema,
} from '../src/schemas/profile.schema.js';

it('shares the canonical handle and keeps reservation distinct from syntax', () => {
  for (const handle of ['ab', '@zoe', 'Zoë', 'a--b', '-abc', 'a'.repeat(25)])
    expect(profileHandleCheckSchema.safeParse({ handle }).success).toBe(false);
  expect(profileHandleCheckSchema.parse({ handle: 'zoe-42' })).toEqual({ handle: 'zoe-42' });
  expect(isReservedProfileHandle('support')).toBe(true);
  expect(isReservedProfileHandle('zoe-42')).toBe(false);
});

it('normalizes manual city text and preserves optional fields and verified absence', () => {
  const valid = { nickname: '河北', handle: 'bunny-24', visibility: 'private' };
  expect(createProfileSchema.parse({ ...valid, city: '  Que\u0301bec  ' })).toEqual({
    ...valid,
    city: 'Québec',
  });
  expect(createProfileSchema.safeParse({ ...valid, city: '𐐀'.repeat(80) }).success).toBe(true);
  expect(createProfileSchema.safeParse({ ...valid, city: '𐐀'.repeat(81) }).success).toBe(false);
  expect(createProfileSchema.safeParse({ ...valid, country: 'ZZ' }).success).toBe(false);
  expect(createProfileSchema.safeParse({ ...valid, city: 'A\nB' }).success).toBe(false);
  expect(readProfileSchema.parse({ profile: null })).toEqual({ profile: null });
  expect(readProfileSchema.safeParse({}).success).toBe(false);
});
