import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

export function useOnlineStatus() {
  const [navigatorOnline, setNavigatorOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [serverReachable, setServerReachable] = useState<boolean>(true);
  const [checking, setChecking] = useState<boolean>(false);

  const verifyConnectivity = useCallback(async (): Promise<boolean> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setNavigatorOnline(false);
      setServerReachable(false);
      return false;
    }
    setChecking(true);
    try {
      const { error } = await supabase.auth.getSession();
      if (error && error.message?.toLowerCase().includes('fetch')) {
        setServerReachable(false);
        return false;
      }
      setServerReachable(true);
      return true;
    } catch {
      setServerReachable(false);
      return false;
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    const handleOnline = () => {
      setNavigatorOnline(true);
      void verifyConnectivity();
    };
    const handleOffline = () => {
      setNavigatorOnline(false);
      setServerReachable(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const interval = window.setInterval(() => {
      if (navigator.onLine) {
        void verifyConnectivity();
      }
    }, 30000);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.clearInterval(interval);
    };
  }, [verifyConnectivity]);

  return {
    isOnline: navigatorOnline && serverReachable,
    navigatorOnline,
    serverReachable,
    checking,
    verifyConnectivity,
  };
}
