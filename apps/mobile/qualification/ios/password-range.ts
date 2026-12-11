export const passwordRangeLimit = 128 * 1024;
export const passwordRangeInput = (name: string) => 'Bunny synthetic J2! ' + name;
export const passwordRangeProbes = [
  // Prefixes of the synthetic inputs used by the iOS qualification.
  ['exact', '017CE', 'ok'],
  ['oversize', '3E170', 'size'],
  ['exact-chunked', '4E2DB', 'ok'],
  ['oversize-length', '966E0', 'size'],
  ['oversize-streamed', '7DE65', 'size'],
  ['redirect', 'ADE48', 'redirect'],
  ['deadline', '645C9', 'timeout'],
  ['cancel', 'ED375', 'network'],
  ['cut-after-headers', '1DA24', 'failure'],
  ['cut-chunked', '7B271', 'failure'],
  ['warm', '2A34A', 'ok'],
  ['cut-reused', '9B878', 'failure'],
] as const;
