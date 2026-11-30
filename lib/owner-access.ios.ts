import { useAuth } from '@clerk/expo';
import { getAccountAccess, useGetAccountAccess } from '@workspace/api-client-react';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { freshOwnerGrant } from './duo/owner-freshness';

function connectivitySnapshot(): boolean | null {
  // No native reachability module is installed. Unknown must never become an owner grant.
  if (Platform.OS !== 'web' || typeof navigator === 'undefined') return null;
  return navigator.onLine;
}
function subscribeConnectivity(notify: () => void) {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return () => {};
  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);
  return () => {
    window.removeEventListener('online', notify);
    window.removeEventListener('offline', notify);
  };
}

export function useOwnerAccess(): boolean {
  const { isLoaded, isSignedIn, userId, sessionId, getToken } = useAuth();
  const connectivity = useSyncExternalStore(subscribeConnectivity, connectivitySnapshot, () => null);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => setForeground(state === 'active'));
    return () => listener.remove();
  }, []);
  const boundary = useMemo(() => Date.now(), [userId, sessionId, connectivity, foreground]);
  const query = useGetAccountAccess({
    query: {
      queryKey: ['account-owner-access', userId, sessionId],
      enabled: Boolean(isLoaded && isSignedIn && userId && sessionId && connectivity === true && foreground),
      queryFn: async ({ signal }) => {
        const token = await getToken();
        if (!token) throw new Error('Sign-in required to verify owner access.');
        return getAccountAccess({ signal, headers: { Authorization: `Bearer ${token}` } });
      },
      staleTime: 0,
      gcTime: 0,
      retry: false,
      refetchOnWindowFocus: 'always',
      refetchOnReconnect: 'always',
    },
  });
  return freshOwnerGrant({
    signedIn: Boolean(isLoaded && isSignedIn), userId, sessionId, connectivity, foreground,
    success: query.isSuccess, fetchStatus: query.fetchStatus, updatedAt: query.dataUpdatedAt,
    boundary, response: query.data,
  });
}
