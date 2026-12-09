export const passwordRangeLimit = 128 * 1024;
export const passwordRangeProbes = [
  // Prefixes of the synthetic inputs used by the iOS qualification.
  ['exact', 'B74FB', 'ok'],
  ['oversize', '86F2E', 'size'],
  ['redirect', 'E514D', 'redirect'],
  ['deadline', '642C5', 'timeout'],
  ['cancel', '2155F', 'network'],
  ['cut-after-headers', '991D2', 'failure'],
  ['warm', 'A6E28', 'ok'],
  ['cut-reused', 'DAA12', 'failure'],
] as const;
