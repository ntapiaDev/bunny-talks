/** The first slot is the generic API response, absent for domain-specific statuses. */
export const httpErrorCodes = {
  400: ['BAD_REQUEST', 'INVALID_VERIFICATION'],
  401: ['UNAUTHORIZED'],
  403: ['FORBIDDEN'],
  404: ['NOT_FOUND'],
  405: ['METHOD_NOT_ALLOWED'],
  409: ['CONFLICT', 'PROFILE_HANDLE_UNAVAILABLE'],
  412: [undefined, 'TERMS_VERSION_OUTDATED'],
  413: ['PAYLOAD_TOO_LARGE'],
  415: ['UNSUPPORTED_MEDIA_TYPE'],
  422: [undefined, 'PASSWORD_REJECTED'],
  429: ['TOO_MANY_REQUESTS'],
  500: ['INTERNAL_ERROR'],
  503: ['SERVICE_UNAVAILABLE', 'DELIVERY_UNAVAILABLE', 'OUTCOME_UNKNOWN'],
} as const;

export type HttpErrorStatus = keyof typeof httpErrorCodes;
export type HttpErrorCode = Exclude<(typeof httpErrorCodes)[HttpErrorStatus][number], undefined>;
export type HttpErrorResponse = { readonly error: { readonly code: HttpErrorCode } };

const statuses = new Map<HttpErrorCode, HttpErrorStatus>();
for (const status of Object.keys(httpErrorCodes).map(Number) as HttpErrorStatus[]) {
  for (const code of httpErrorCodes[status]) if (code !== undefined) statuses.set(code, status);
}

export function isHttpErrorCode(code: unknown): code is HttpErrorCode {
  return typeof code === 'string' && statuses.has(code as HttpErrorCode);
}

export function httpErrorStatus(code: HttpErrorCode): HttpErrorStatus {
  return statuses.get(code)!;
}
