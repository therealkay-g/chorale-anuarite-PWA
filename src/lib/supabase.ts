import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl =
  import.meta.env.VITE_SUPABASE_URL ||
  import.meta.env.NEXT_PUBLIC_SUPABASE_URL ||
  '';

const supabasePublishableKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  '';

export const isSupabaseConfigured = Boolean(supabaseUrl && supabasePublishableKey);

export const supabase: SupabaseClient = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabasePublishableKey || 'placeholder-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  }
);

/**
 * Client éphémère sans persistance de session pour permettre à l'administrateur
 * connecté de créer un compte lecteur sans fermer sa propre session.
 */
export function createEphemeralSupabaseClient(): SupabaseClient {
  return createClient(
    supabaseUrl || 'https://placeholder.supabase.co',
    supabasePublishableKey || 'placeholder-key',
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    }
  );
}

export function formatSupabaseError(error: unknown): string {
  if (!error) return 'Erreur inconnue.';
  if (typeof error === 'string') return error;
  if (typeof error === 'object' && error !== null) {
    const errObj = error as { message?: string; code?: string; details?: string };
    if (errObj.code === 'PGRST205') {
      return 'Les tables Supabase de Chorale Anuarite ne sont pas encore créées dans la base de données.';
    }
    if (errObj.code === '42501') {
      return 'Action refusée par les politiques de sécurité (RLS) : droit administrateur requis.';
    }
    if (errObj.message?.includes('Failed to fetch') || errObj.message?.includes('NetworkError')) {
      return 'Connexion Internet indisponible. Impossible de contacter Supabase.';
    }
    if (errObj.message) return errObj.message;
  }
  return 'Une erreur est survenue lors de la communication avec Supabase.';
}
