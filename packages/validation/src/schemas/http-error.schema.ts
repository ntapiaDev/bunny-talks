import { z } from 'zod';
import type { HttpErrorCode, HttpErrorResponse } from '@bunny-talks/contracts';
import { isHttpErrorCode } from '@bunny-talks/contracts';

export const httpErrorResponseSchema = z.strictObject({
  error: z.strictObject({ code: z.custom<HttpErrorCode>(isHttpErrorCode) }),
}) satisfies z.ZodType<HttpErrorResponse>;
