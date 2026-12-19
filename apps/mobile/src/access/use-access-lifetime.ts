import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  authentication,
  isAuthenticationForeground,
  observeFocusedAccess,
} from '../auth/product-authentication';

export function useAccessLifetime({
  reuseActive = false,
  onEnd,
}: {
  reuseActive?: boolean;
  onEnd?: (reason: 'suspend' | 'blur') => void;
} = {}) {
  const scope = useRef<AbortController | undefined>(undefined);
  const [signal, setSignal] = useState<AbortSignal>();
  const start = useCallback(() => {
    scope.current?.abort();
    scope.current = new AbortController();
    setSignal(scope.current.signal);
  }, []);

  useFocusEffect(
    useCallback(() => {
      start();
      const stop = authentication.observeSession(isAuthenticationForeground, { reuseActive });
      const unbind = observeFocusedAccess(() => {
        start();
        onEnd?.('suspend');
      });
      return () => {
        scope.current?.abort();
        scope.current = undefined;
        unbind();
        stop();
        onEnd?.('blur');
      };
    }, [onEnd, reuseActive, start]),
  );

  return {
    signal,
    currentSignal: () => scope.current?.signal,
    renew() {
      if (scope.current) start();
    },
  };
}
