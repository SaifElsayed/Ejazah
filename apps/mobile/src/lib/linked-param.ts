// 002:T266 (PR #185 r1 M3, M9): a tab's page stays mounted, so what a link names in its address
// (`?track=`, `?tab=`) is read each time one arrives, not on the first draw alone. The value is taken off
// the address once handed over: the same link followed again, after the person changed it by hand, is
// news again.
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';

/** Hands `onArrive`, which keeps its identity, each value a link brings in `name` to this page. */
export function useLinkedParam(name: string, onArrive: (value: string) => void): void {
  const value = useLocalSearchParams<Record<string, string>>()[name];
  useFocusEffect(
    useCallback(() => {
      if (typeof value !== 'string') return;
      onArrive(value);
      router.setParams({ [name]: undefined });
    }, [name, value, onArrive]),
  );
}
