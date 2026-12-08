import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="h-4 w-4" />
        <span>Installer sur Android</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Smartphone className="h-4 w-4 text-blue-900" />
        <span className="hidden sm:inline">Installer l&apos;app</span>
      </button>

      {showGuide &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            onClick={() => setShowGuide(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="font-display text-lg font-semibold text-slate-900">
                    Installer Chorale Anuarite
                  </h3>
                  <p className="mt-1 text-sm text-slate-600">
                    Accédez à l&apos;application en plein écran depuis votre téléphone.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
                  aria-label="Fermer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="mt-4 space-y-3 rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
                {isIOS ? (
                  <>
                    <p>1. Ouvrez cette page dans Safari.</p>
                    <p>2. Appuyez sur le bouton Partager en bas de l&apos;écran.</p>
                    <p>3. Sélectionnez « Sur l&apos;écran d&apos;accueil ».</p>
                  </>
                ) : (
                  <>
                    <p>1. Ouvrez l&apos;application directement dans Google Chrome sur Android (en dehors de l&apos;aperçu).</p>
                    <p>2. Appuyez sur le menu (trois points en haut à droite).</p>
                    <p>3. Choisissez « Installer l&apos;application » ou « Ajouter à l&apos;écran d&apos;accueil ».</p>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="mt-5 w-full min-h-[44px] rounded-xl bg-blue-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
              >
                Compris
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
