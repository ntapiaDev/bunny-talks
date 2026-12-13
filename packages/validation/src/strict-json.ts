import { visit } from 'jsonc-parser';

/** Call on a bounded body, before parsing can discard duplicate object members. */
export function requireUniqueJsonKeys(json: string): void {
  const objects: (Set<string> | null)[] = [];
  const invalid = () => {
    throw new SyntaxError('Invalid JSON body');
  };
  function enter(object: Set<string> | null) {
    if (objects.length >= 32) invalid();
    objects.push(object);
  }
  visit(
    json,
    {
      onObjectBegin: () => enter(new Set()),
      onArrayBegin: () => enter(null),
      onObjectEnd: () => {
        objects.pop();
      },
      onArrayEnd: () => {
        objects.pop();
      },
      onObjectProperty(name) {
        const members = objects.at(-1);
        if (!members || members.has(name)) return invalid();
        members.add(name);
      },
      onError: invalid,
    },
    { disallowComments: true, allowTrailingComma: false, allowEmptyContent: false },
  );
}
