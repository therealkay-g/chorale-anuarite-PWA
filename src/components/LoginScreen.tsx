import React, { useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  Lock,
  UserPlus,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { CHOIR_OFFICIAL_NAME, CHOIR_PARISH_MENTION, DEFAULT_LOGO_ASSET } from '../utils/formatters';
import { PWAInstallButton } from './PWAInstallButton';

interface LoginScreenProps {
  isOnline: boolean;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ isOnline }) => {
  const {
    signIn,
    signUp,
    resendConfirmationEmail,
    authError,
    emailNotConfirmed,
    schemaMissing,
    session,
    signOut,
    refreshProfile,
  } = useAuth();
  const [mode, setMode] = useState<'login' | 'signup'>('login');

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [signupSuccessMsg, setSignupSuccessMsg] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const handleResendConfirmation = async () => {
    setResending(true);
    setLocalError(null);
    const res = await resendConfirmationEmail(email);
    setResending(false);
    if (res.ok) {
      setSignupSuccessMsg(
        `Un nouvel e-mail de confirmation vient d’être envoyé à ${email.trim().toLowerCase()}.`
      );
    } else if (res.error) {
      setLocalError(res.error);
    }
  };

  const handleModeSwitch = (nextMode: 'login' | 'signup') => {
    setMode(nextMode);
    setLocalError(null);
    setSignupSuccessMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) return;
    setLocalError(null);
    setSignupSuccessMsg(null);

    if (mode === 'login') {
      setSubmitting(true);
      await signIn(email, password);
      setSubmitting(false);
      return;
    }

    if (password !== confirmPassword) {
      setLocalError('Les deux mots de passe ne correspondent pas.');
      return;
    }

    setSubmitting(true);
    const res = await signUp(email, password, fullName);
    setSubmitting(false);

    if (res.ok && res.needsEmailConfirmation) {
      setSignupSuccessMsg(
        'Compte créé avec succès. Vérifiez votre boîte e-mail pour confirmer votre adresse, puis connectez-vous.'
      );
      setPassword('');
      setConfirmPassword('');
      setMode('login');
    }
  };

  const handleCopySql = async () => {
    try {
      const res = await fetch('/schema_complet_chorale_anuarite.sql');
      const sqlText = await res.text();
      await navigator.clipboard.writeText(sqlText);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 3000);
    } catch {
      setCopiedSql(false);
    }
  };

  const displayedError = localError || authError;

  return (
    <div className="min-h-screen bg-slate-50 lg:grid lg:grid-cols-12">
      {/* Panneau gauche éditorial sur Desktop */}
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-blue-950 via-blue-900 to-slate-950 lg:col-span-6 lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-sky-400/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-24 h-96 w-96 rounded-full bg-blue-400/10 blur-3xl" />

        <div className="relative z-10 p-10">
          <div className="inline-flex items-center gap-3 rounded-2xl bg-white/95 px-4 py-2.5 shadow-sm">
            <img
              src={DEFAULT_LOGO_ASSET}
              alt="Logo Chorale Anuarite"
              referrerPolicy="no-referrer"
              className="h-9 w-9 rounded-lg object-cover"
            />
            <span className="font-display text-lg font-bold tracking-tight text-slate-900">
              {CHOIR_OFFICIAL_NAME}
            </span>
          </div>
        </div>

        <div className="relative z-10 flex flex-col items-start px-10">
          <div className="overflow-hidden rounded-3xl border-4 border-white/20 bg-white/10 p-1.5 shadow-2xl">
            <img
              src="/pwa-512x512.png"
              alt="Chorale Anuarite"
              referrerPolicy="no-referrer"
              className="h-44 w-44 rounded-2xl object-cover"
            />
          </div>
        </div>

        <div className="relative z-10 max-w-xl p-10 text-white">
          <p className="font-display text-xl font-bold leading-snug text-white">
            Diocèse de Kindu
          </p>
          <p className="mt-1.5 text-sm font-medium text-sky-200">
            Paroisse Saint-Esprit Cathédrale · B.P 18
          </p>
          <p className="mt-1 text-sm font-semibold uppercase tracking-wider text-amber-300">
            Chorale Bienheureuse Anuarite
          </p>
        </div>
      </div>

      {/* Panneau de connexion / création de compte */}
      <div className="flex min-h-screen flex-col justify-between p-6 sm:p-10 lg:col-span-6 lg:px-16">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 lg:hidden">
            <img
              src={DEFAULT_LOGO_ASSET}
              alt="Logo Chorale Anuarite"
              referrerPolicy="no-referrer"
              className="h-11 w-11 rounded-xl border border-slate-200 bg-white object-cover shadow-sm"
            />
            <span className="font-display text-lg font-bold text-slate-900">
              {CHOIR_OFFICIAL_NAME}
            </span>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <PWAInstallButton />
          </div>
        </div>

        <div className="mx-auto my-auto w-full max-w-md py-8">
          <div className="mb-5 flex flex-col items-center lg:hidden">
            <img
              src="/pwa-512x512.png"
              alt="Chorale Anuarite"
              referrerPolicy="no-referrer"
              className="h-24 w-24 rounded-2xl border-2 border-blue-900/15 object-cover shadow-md"
            />
            <p className="mt-3 text-center text-xs font-semibold leading-relaxed text-blue-950">
              {CHOIR_PARISH_MENTION}
            </p>
          </div>

          <div className="mb-6 text-center lg:text-left">
            <h2 className="font-display text-2xl font-bold text-slate-900 sm:text-3xl">
              {mode === 'login' ? 'Connexion' : 'Créer un compte'}
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              {mode === 'login'
                ? `Accédez à l’espace de gestion de la ${CHOIR_OFFICIAL_NAME}.`
                : `Créez votre compte utilisateur pour la ${CHOIR_OFFICIAL_NAME}.`}
            </p>
          </div>

          {/* Sélecteur Connexion / Créer un compte */}
          <div className="mb-6 grid grid-cols-2 gap-1 rounded-xl bg-slate-200/70 p-1">
            <button
              type="button"
              onClick={() => handleModeSwitch('login')}
              className={`min-h-[40px] rounded-lg text-xs font-semibold transition ${
                mode === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Se connecter
            </button>
            <button
              type="button"
              onClick={() => handleModeSwitch('signup')}
              className={`min-h-[40px] rounded-lg text-xs font-semibold transition ${
                mode === 'signup' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Créer un compte
            </button>
          </div>

          {!isOnline && (
            <div className="mb-6 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-900">
              <WifiOff className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
              <div className="text-sm">
                <p className="font-semibold">Connexion Internet requise</p>
                <p className="mt-0.5 text-xs text-amber-800">
                  L&apos;application fonctionne exclusivement en ligne. Rétablissez votre connexion pour continuer.
                </p>
              </div>
            </div>
          )}

          {schemaMissing && (
            <div className="mb-6 rounded-2xl border border-blue-200 bg-blue-50/70 p-4 text-slate-800">
              <div className="flex items-start gap-3">
                <Database className="mt-0.5 h-5 w-5 shrink-0 text-blue-900" />
                <div className="flex-1 text-sm">
                  <p className="font-semibold text-blue-950">Base de données Supabase à initialiser</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-700">
                    Exécutez le fichier SQL dans le SQL Editor de votre tableau de bord Supabase pour créer les tables avant de créer le premier compte.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopySql()}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
                    >
                      {copiedSql ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedSql ? 'Script SQL copié' : 'Copier le script SQL'}</span>
                    </button>
                    <a
                      href="/schema_complet_chorale_anuarite.sql"
                      download="schema_complet_chorale_anuarite.sql"
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Télécharger .sql</span>
                    </a>
                  </div>
                </div>
              </div>
            </div>
          )}

          {signupSuccessMsg && (
            <div className="mb-6 flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
              <p className="text-xs leading-relaxed font-medium">{signupSuccessMsg}</p>
            </div>
          )}

          {displayedError && !schemaMissing && (
            <div className="mb-6 flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-red-900">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
              <div className="flex-1 text-sm">
                <p className="font-medium">{displayedError}</p>
                {emailNotConfirmed && mode === 'login' && email.trim() && (
                  <div className="mt-3">
                    <button
                      type="button"
                      onClick={() => void handleResendConfirmation()}
                      disabled={resending || !isOnline}
                      className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-60"
                    >
                      {resending ? 'Envoi en cours...' : 'Renvoyer l’e-mail de confirmation'}
                    </button>
                  </div>
                )}
                {session && (
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() => void refreshProfile()}
                      className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800"
                    >
                      Réessayer
                    </button>
                    <button
                      type="button"
                      onClick={() => void signOut()}
                      className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-50"
                    >
                      Se déconnecter
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {mode === 'signup' && (
              <div>
                <label htmlFor="signup-fullname" className="block text-sm font-semibold text-slate-800">
                  Nom complet
                </label>
                <input
                  id="signup-fullname"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Ex : Jean-Paul Kabongo"
                  className="mt-1.5 min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-900/15"
                />
              </div>
            )}

            <div>
              <label htmlFor="login-email" className="block text-sm font-semibold text-slate-800">
                Adresse e-mail
              </label>
              <input
                id="login-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nom@chorale-anuarite.org"
                className="mt-1.5 min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-900/15"
              />
            </div>

            <div>
              <label htmlFor="login-password" className="block text-sm font-semibold text-slate-800">
                Mot de passe
              </label>
              <div className="relative mt-1.5">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={mode === 'signup' ? 8 : undefined}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 pr-12 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-900/15"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-1.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                  aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {mode === 'signup' && (
              <div>
                <label htmlFor="signup-confirm-password" className="block text-sm font-semibold text-slate-800">
                  Confirmer le mot de passe
                </label>
                <input
                  id="signup-confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="mt-1.5 min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-900/15"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || !isOnline}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-blue-900 px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {mode === 'login' ? <Lock className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
              <span>
                {submitting
                  ? 'Traitement en cours...'
                  : mode === 'login'
                    ? 'Se connecter'
                    : 'Créer le compte'}
              </span>
            </button>
          </form>
        </div>

        <footer className="text-center text-xs text-slate-400 lg:text-left">
          © {new Date().getFullYear()} {CHOIR_OFFICIAL_NAME} — Gestion financière officielle (CDF)
        </footer>
      </div>
    </div>
  );
};
