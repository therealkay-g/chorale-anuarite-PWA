import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { formatSupabaseError, isSupabaseConfigured, supabase } from '../lib/supabase';
import type { Profile } from '../types/database';

interface SignUpResult {
  ok: boolean;
  error?: string;
  needsEmailConfirmation?: boolean;
}

interface AuthContextValue {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  schemaMissing: boolean;
  authError: string | null;
  emailNotConfirmed: boolean;
  isAdmin: boolean;
  isReadOnly: boolean;
  signIn: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  signUp: (email: string, password: string, fullName: string) => Promise<SignUpResult>;
  resendConfirmationEmail: (email: string) => Promise<{ ok: boolean; error?: string }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [schemaMissing, setSchemaMissing] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [emailNotConfirmed, setEmailNotConfirmed] = useState<boolean>(false);

  const loadProfileForSession = useCallback(async (currentSession: Session | null) => {
    if (!currentSession) {
      setProfile(null);
      setAuthError(null);
      const { error: probeError } = await supabase
        .from('profiles')
        .select('id', { head: true, count: 'exact' })
        .limit(1);
      if (probeError && probeError.code === 'PGRST205') {
        setSchemaMissing(true);
      } else {
        setSchemaMissing(false);
      }
      setLoading(false);
      return;
    }

    setLoading(true);
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', currentSession.user.id)
      .maybeSingle();

    if (error) {
      if (error.code === 'PGRST205') {
        setSchemaMissing(true);
        setAuthError('Le schéma PostgreSQL de Chorale Anuarite doit d’abord être déployé dans Supabase.');
      } else {
        setAuthError(formatSupabaseError(error));
      }
      setProfile(null);
      setLoading(false);
      return;
    }

    setSchemaMissing(false);
    if (!data) {
      setAuthError(
        'Votre compte est authentifié, mais aucun profil actif n’y est associé.'
      );
      setProfile(null);
      setLoading(false);
      return;
    }

    if (!data.is_active) {
      setAuthError('Ce compte utilisateur a été désactivé.');
      await supabase.auth.signOut();
      setProfile(null);
      setLoading(false);
      return;
    }

    setAuthError(null);
    setProfile(data as Profile);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setAuthError('Configuration Supabase manquante (.env).');
      setLoading(false);
      return;
    }

    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      void loadProfileForSession(data.session);
    });

    const { data: authSub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      void loadProfileForSession(nextSession);
    });

    return () => {
      mounted = false;
      authSub.subscription.unsubscribe();
    };
  }, [loadProfileForSession]);

  const signIn = useCallback(async (email: string, password: string) => {
    setAuthError(null);
    setEmailNotConfirmed(false);
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    if (error) {
      if (error.message?.toLowerCase().includes('email not confirmed')) {
        const msg =
          'Adresse e-mail non confirmée. Cliquez sur le lien reçu par e-mail (vérifiez aussi les spams), ou confirmez l’utilisateur / désactivez « Confirm email » dans Supabase.';
        setEmailNotConfirmed(true);
        setAuthError(msg);
        return { ok: false, error: msg };
      }
      const msg =
        error.message === 'Invalid login credentials'
          ? 'Adresse e-mail ou mot de passe incorrect.'
          : formatSupabaseError(error);
      setAuthError(msg);
      return { ok: false, error: msg };
    }
    return { ok: true };
  }, []);

  const resendConfirmationEmail = useCallback(async (email: string) => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      return { ok: false, error: 'Saisissez votre adresse e-mail d’abord.' };
    }
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: cleanEmail,
    });
    if (error) {
      return { ok: false, error: formatSupabaseError(error) };
    }
    return { ok: true };
  }, []);

  const signUp = useCallback(async (email: string, password: string, fullName: string): Promise<SignUpResult> => {
    setAuthError(null);
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = fullName.trim();

    if (cleanName.length < 2) {
      const msg = 'Veuillez saisir un nom complet valide (au moins 2 caractères).';
      setAuthError(msg);
      return { ok: false, error: msg };
    }
    if (password.length < 8) {
      const msg = 'Le mot de passe doit contenir au moins 8 caractères.';
      setAuthError(msg);
      return { ok: false, error: msg };
    }

    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        data: {
          full_name: cleanName,
        },
      },
    });

    if (error) {
      const rawMsg = error.message || '';
      const msg = rawMsg.includes('Limite maximale')
        ? 'Impossible de créer ce compte pour le moment. Exécutez la mise à jour SQL multi-utilisateur dans Supabase.'
        : rawMsg.includes('Database error saving new user')
          ? 'Impossible de créer ce compte : exécutez le script SQL de mise à jour dans Supabase pour activer le mode multi-utilisateur.'
          : formatSupabaseError(error);
      setAuthError(msg);
      return { ok: false, error: msg };
    }

    if (!data.session) {
      return { ok: true, needsEmailConfirmation: true };
    }

    return { ok: true, needsEmailConfirmation: false };
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setProfile(null);
    setSession(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    await loadProfileForSession(session);
  }, [loadProfileForSession, session]);

  return (
    <AuthContext.Provider
      value={{
        session,
        profile,
        loading,
        schemaMissing,
        authError,
        emailNotConfirmed,
        isAdmin: profile?.role === 'admin_tresorier',
        isReadOnly: profile?.role === 'lecteur',
        signIn,
        signUp,
        resendConfirmationEmail,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth doit être utilisé à l’intérieur de AuthProvider.');
  }
  return ctx;
}
