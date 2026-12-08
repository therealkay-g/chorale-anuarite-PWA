import { formatDateTimeFR, formatReceiptFC } from '../utils/formatters';
import { downloadBlob } from './pdfService';

export interface WhatsAppReceiptPayload {
  choristerName: string;
  whatsappNumber: string;
  amountCdf: number;
  reasonLabel: string;
  paidAt: string;
  receiptNumber: string;
  pdfBlob: Blob;
  pdfFilename: string;
}

export function buildWhatsAppConfirmationMessage(payload: {
  choristerName: string;
  amountCdf: number;
  reasonLabel: string;
  paidAt: string;
  receiptNumber: string;
}): string {
  return [
    `Bonjour ${payload.choristerName},`,
    '',
    'Nous confirmons la réception de votre contribution.',
    '',
    `Montant : ${formatReceiptFC(payload.amountCdf)}`,
    `Motif : ${payload.reasonLabel}`,
    `Date : ${formatDateTimeFR(payload.paidAt)}`,
    `Référence : ${payload.receiptNumber}`,
    '',
    'Votre reçu officiel est joint à ce message.',
    '',
    'Merci pour votre contribution et votre engagement envers notre chorale.',
    '',
    'CHORALE ANUARITE',
  ].join('\n');
}

export interface WhatsAppShareResult {
  mode: 'native_file_share' | 'whatsapp_url_with_download';
  message: string;
  whatsappUrl: string;
}

/**
 * Prépare le partage WhatsApp avec message prérempli et reçu PDF.
 * Aucune API automatique d'envoi n'est utilisée : le trésorier vérifie le destinataire
 * et appuie lui-même sur Envoyer dans WhatsApp.
 */
export async function launchManualWhatsAppShare(
  payload: WhatsAppReceiptPayload
): Promise<WhatsAppShareResult> {
  const text = buildWhatsAppConfirmationMessage(payload);
  const digits = payload.whatsappNumber.replace(/[^0-9]/g, '');
  const whatsappUrl = `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;

  // Copie silencieuse du message dans le presse-papier au cas où une application ne lirait pas le champ text lors d'un partage de fichier
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
    }
  } catch {
    // Non bloquant
  }

  const pdfFile = new File([payload.pdfBlob], payload.pdfFilename, {
    type: 'application/pdf',
  });

  const nav = navigator as Navigator & {
    canShare?: (data: ShareData) => boolean;
  };

  if (typeof nav.share === 'function' && typeof nav.canShare === 'function') {
    try {
      if (nav.canShare({ files: [pdfFile] })) {
        await nav.share({
          title: `Reçu ${payload.receiptNumber} — Chorale Anuarite`,
          text,
          files: [pdfFile],
        });
        return { mode: 'native_file_share', message: text, whatsappUrl };
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return { mode: 'native_file_share', message: text, whatsappUrl };
      }
      // Autre erreur (ex: NotAllowedError dans un iframe ou navigateur desktop) -> fallback fiable ci-dessous
    }
  }

  // Fallback fiable : téléchargement du PDF réel + lien WhatsApp prérempli (wa.me)
  downloadBlob(payload.pdfBlob, payload.pdfFilename);
  return { mode: 'whatsapp_url_with_download', message: text, whatsappUrl };
}
