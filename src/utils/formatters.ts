import type {
  CampaignStatus,
  ChoristerStatus,
  ContributionNature,
  OtherReceiptKind,
  PaymentMethod,
  Receipt,
} from '../types/database';

export function extractReceipt(receipts: Receipt | Receipt[] | null | undefined): Receipt | null {
  if (!receipts) return null;
  if (Array.isArray(receipts)) return receipts[0] ?? null;
  return receipts;
}

export const CHOIR_OFFICIAL_NAME = 'Chorale Anuarite';
export const CHOIR_PARISH_MENTION =
  'Diocèse de Kindu · Paroisse Saint-Esprit Cathédrale · B.P 18 · Chorale Bienheureuse Anuarite';
export const CHOIR_CURRENCY = 'CDF';
export const DEFAULT_LOGO_ASSET = '/assets/aistudio/t_l_chargement_48a00199.jpg';
export const DEFAULT_BANNER_ASSET = '/src/assets/images/chorale_anuarite_banner_1796721138650.jpg';

export function resolveParishMention(parishName: string | null | undefined): string {
  const trimmed = parishName?.trim();
  if (!trimmed || trimmed === 'Paroisse' || trimmed === 'Paroisse / Diocèse') {
    return CHOIR_PARISH_MENTION;
  }
  return trimmed;
}

export function formatCDF(value: number | string | null | undefined): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return '0 CDF';
  const formatted = new Intl.NumberFormat('fr-CD', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })
    .format(num)
    .replace(/[\u202f\u00a0]/g, ' ');
  return `${formatted} CDF`;
}

export function formatReceiptFC(value: number | string | null | undefined): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return '0 fc';
  const formatted =
    Math.abs(num) < 10000
      ? new Intl.NumberFormat('fr-FR', {
          useGrouping: false,
          minimumFractionDigits: 0,
          maximumFractionDigits: 2,
        }).format(num)
      : new Intl.NumberFormat('fr-FR', {
          useGrouping: true,
          minimumFractionDigits: 0,
          maximumFractionDigits: 2,
        })
          .format(num)
          .replace(/[\u202f\u00a0]/g, ' ');
  return `${formatted} fc`;
}

export function formatDateFR(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
    .format(date)
    .replace(/[\u202f\u00a0]/g, ' ');
}

export function formatDateTimeFR(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
    .format(date)
    .replace(/[\u202f\u00a0]/g, ' ');
}

export function toLocalDateTimeInputValue(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function toLocalDateInputValue(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Normalise un numéro WhatsApp au format international E.164 (+243... pour la RDC).
 * Retourne null si le format est invalide.
 */
export function normalizeWhatsAppNumber(raw: string): string | null {
  const cleaned = raw.replace(/[\s\-().]/g, '').trim();
  if (!cleaned) return null;

  let candidate = cleaned;
  if (candidate.startsWith('00')) {
    candidate = `+${candidate.slice(2)}`;
  } else if (/^0[89][0-9]{8}$/.test(candidate)) {
    // Format local RDC courant (ex: 0812345678 / 0991234567 -> +243...)
    candidate = `+243${candidate.slice(1)}`;
  } else if (/^243[0-9]{9}$/.test(candidate)) {
    candidate = `+${candidate}`;
  }

  if (!/^\+[1-9][0-9]{7,14}$/.test(candidate)) {
    return null;
  }
  return candidate;
}

export function generateIdempotencyKey(prefix = 'op'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  especes: 'Espèces',
  mobile_money: 'Mobile Money',
  virement_bancaire: 'Virement bancaire',
  autre: 'Autre',
};

export const CHORISTER_STATUS_LABELS: Record<ChoristerStatus, string> = {
  actif: 'Actif',
  inactif: 'Inactif',
  ancien: 'Ancien',
};

export const CONTRIBUTION_NATURE_LABELS: Record<ContributionNature, string> = {
  mensuelle: 'Cotisation mensuelle',
  deces: 'Cotisation décès',
  mariage: 'Cotisation mariage',
  anniversaire: 'Cotisation anniversaire',
  concert: 'Cotisation concert',
  deplacement: 'Cotisation déplacement',
  evenementielle: 'Cotisation événementielle',
  autre: 'Autre catégorie',
};

export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = {
  preparation: 'En préparation',
  active: 'Active',
  terminee: 'Terminée',
  archivee: 'Archivée',
};

export const OTHER_RECEIPT_KIND_LABELS: Record<OtherReceiptKind, string> = {
  don: 'Don',
  offrande: 'Offrande',
  concert: 'Recette de concert',
  exceptionnelle: 'Recette exceptionnelle',
};

export const MONTH_NAMES_FR = [
  'Janvier',
  'Février',
  'Mars',
  'Avril',
  'Mai',
  'Juin',
  'Juillet',
  'Août',
  'Septembre',
  'Octobre',
  'Novembre',
  'Décembre',
];
