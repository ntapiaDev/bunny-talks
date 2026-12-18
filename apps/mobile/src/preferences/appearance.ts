import { getDisplayPreferencesStorage } from './display-preferences';

export type AppearancePreference = 'system' | 'light' | 'dark';

export type AppearanceRead =
  { status: 'ready'; preference: AppearancePreference } | { status: 'unavailable' };

export function resolveAppearanceMode(
  appearance: AppearanceRead,
  system: 'light' | 'dark' | null | undefined,
): 'light' | 'dark' {
  if (appearance.status === 'ready' && appearance.preference !== 'system')
    return appearance.preference;
  return system ?? 'light';
}

const key = 'appearance';
type AppearanceSnapshot = Readonly<{
  reading: AppearanceRead;
  writeStatus: 'idle' | 'pending' | 'failed';
  writeFailure?: number;
}>;
let current: AppearanceSnapshot | undefined;
const listeners = new Set<() => void>();

function loadAppearance(): AppearanceRead {
  try {
    const stored = getDisplayPreferencesStorage().getItemSync(key);
    if (stored === 'light' || stored === 'dark' || stored === 'system') {
      return { status: 'ready', preference: stored };
    }
    if (stored !== null) console.warn('Invalid local appearance preference.');
    return { status: 'ready', preference: 'system' };
  } catch {
    return { status: 'unavailable' };
  }
}

export function getAppearanceSnapshot(): AppearanceSnapshot {
  return (current ??= { reading: loadAppearance(), writeStatus: 'idle' });
}

export function getAppearance(): AppearanceRead {
  return getAppearanceSnapshot().reading;
}

export function subscribeAppearance(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function publish(snapshot: AppearanceSnapshot) {
  current = snapshot;
  for (const listener of listeners) listener();
}

export function retryAppearance() {
  if (getAppearance().status === 'unavailable')
    publish({ reading: loadAppearance(), writeStatus: 'idle' });
}

export async function chooseAppearance(preference: AppearancePreference): Promise<void> {
  const previous = getAppearanceSnapshot();
  if (
    previous.reading.status !== 'ready' ||
    previous.reading.preference === preference ||
    previous.writeStatus === 'pending'
  )
    return;
  publish({ ...previous, writeStatus: 'pending' });
  try {
    await getDisplayPreferencesStorage().setItemAsync(key, preference);
  } catch {
    publish({ ...previous, writeStatus: 'failed', writeFailure: (previous.writeFailure ?? 0) + 1 });
    return;
  }
  publish({ reading: { status: 'ready', preference }, writeStatus: 'idle' });
}
