import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  CampaignParticipant,
  Chorister,
  Contribution,
} from '../types/database';
import {
  CHOIR_OFFICIAL_NAME,
  DEFAULT_LOGO_ASSET,
  PAYMENT_METHOD_LABELS,
  extractReceipt,
  formatCDF,
  formatDateFR,
  formatDateTimeFR,
  formatReceiptFC,
} from '../utils/formatters';

function sanitizePdfText(value: string): string {
  return value.replace(/[\u202f\u00a0\u2007\u2008\u2009]/g, ' ');
}

async function loadImageAsDataUrl(src: string): Promise<string | null> {
  try {
    const response = await fetch(src);
    if (!response.ok) return null;
    const blob = await response.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export interface ReceiptPdfInput {
  receiptNumber: string;
  operationReference: string;
  choristerName: string;
  categoryName: string;
  campaignName?: string | null;
  amountCdf: number;
  paidAt: string;
  paymentMethod: keyof typeof PAYMENT_METHOD_LABELS;
  transactionRef?: string | null;
  treasurerName: string;
  parishName?: string | null;
  customLogoUrl?: string | null;
  status?: 'validee' | 'annulee';
}

export async function generateContributionReceiptPDF(input: ReceiptPdfInput): Promise<{
  blob: Blob;
  filename: string;
}> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a5' });
  const pageWidth = doc.internal.pageSize.getWidth();

  // En-tête officiel Chorale Anuarite
  doc.setFillColor(30, 58, 138);
  doc.rect(0, 0, pageWidth, 38, 'F');

  const logoUrl = input.customLogoUrl || DEFAULT_LOGO_ASSET;
  const logoData = await loadImageAsDataUrl(logoUrl);
  if (logoData) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(10, 6, 24, 24, 3, 3, 'F');
    doc.addImage(logoData, 'JPEG', 11.5, 7.5, 21, 21);
  }

  const headerTextX = logoData ? 40 : 12;
  const headerMaxWidth = pageWidth - headerTextX - 8;

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('CHORALE ANUARITE', headerTextX, 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(
    sanitizePdfText(
      input.parishName
        ? input.parishName
        : 'Trésorerie Officielle · Franc Congolais (fc)'
    ),
    headerTextX,
    19,
    { maxWidth: headerMaxWidth }
  );
  doc.setFontSize(9);
  doc.text(sanitizePdfText(`Reçu officiel N° ${input.receiptNumber}`), headerTextX, 32);

  if (input.status === 'annulee') {
    doc.setTextColor(185, 28, 28);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('OPÉRATION ANNULÉE', pageWidth / 2, 43, { align: 'center' });
  }

  // Bloc montant
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(10, 48, pageWidth - 20, 24, 3, 3, 'FD');

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('MONTANT REÇU', 16, 56);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(sanitizePdfText(formatReceiptFC(input.amountCdf)), 16, 66);

  // Détails de la contribution
  const rows: Array<[string, string]> = [
    ['Choriste', sanitizePdfText(input.choristerName)],
    ['Catégorie de cotisation', sanitizePdfText(input.categoryName)],
    ['Campagne associée', sanitizePdfText(input.campaignName || 'Cotisation générale / hors campagne')],
    ['Date et heure', sanitizePdfText(formatDateTimeFR(input.paidAt))],
    ['Mode de paiement', sanitizePdfText(PAYMENT_METHOD_LABELS[input.paymentMethod])],
    ['Référence opération', sanitizePdfText(input.operationReference)],
    ['Référence transaction', sanitizePdfText(input.transactionRef || '—')],
    ['Enregistré par (Trésorier)', sanitizePdfText(input.treasurerName)],
  ];

  autoTable(doc, {
    startY: 78,
    margin: { left: 10, right: 10 },
    theme: 'grid',
    styles: {
      fontSize: 9.5,
      cellPadding: 3.2,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.25,
    },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 46, fillColor: [248, 250, 252] },
      1: { cellWidth: 'auto' },
    },
    body: rows,
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 150;
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Document officiel généré par ${CHOIR_OFFICIAL_NAME}. Merci pour votre engagement envers notre chorale.`,
    pageWidth / 2,
    Math.min(finalY + 14, 195),
    { align: 'center', maxWidth: pageWidth - 24 }
  );

  const blob = doc.output('blob');
  const filename = `Recu_${input.receiptNumber}_Chorale_Anuarite.pdf`;
  return { blob, filename };
}

export async function generateChoristerReportPDF(params: {
  chorister: Chorister;
  contributions: Contribution[];
  participations: CampaignParticipant[];
  filterSummary: string;
}): Promise<{ blob: Blob; filename: string }> {
  const { chorister, contributions, participations, filterSummary } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const fullName = `${chorister.nom} ${chorister.postnom} ${chorister.prenom}`;
  const validContribs = contributions.filter((c) => c.status === 'validee');
  const totalPaid = validContribs.reduce((acc, c) => acc + Number(c.amount_cdf), 0);

  doc.setFillColor(30, 58, 138);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('CHORALE ANUARITE — RELEVÉ INDIVIDUEL DES CONTRIBUTIONS', 14, 13);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`Édité le ${formatDateTimeFR(new Date().toISOString())} · Filtre : ${filterSummary}`, 14, 21);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(sanitizePdfText(`Choriste : ${fullName}`), 14, 38);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(
    sanitizePdfText(
      `WhatsApp : ${chorister.whatsapp_number}   |   Pupitre : ${chorister.pupitre || 'Non défini'}   |   Statut : ${chorister.status}`
    ),
    14,
    45
  );
  doc.setFont('helvetica', 'bold');
  doc.text(sanitizePdfText(`Total cumulé validé : ${formatCDF(totalPaid)}`), 14, 52);

  autoTable(doc, {
    startY: 58,
    head: [['Date', 'Reçu', 'Catégorie', 'Campagne', 'Mode', 'Statut', 'Montant (CDF)']],
    body: contributions.map((c) => [
      sanitizePdfText(formatDateFR(c.paid_at)),
      sanitizePdfText(extractReceipt(c.receipts)?.receipt_number || c.reference),
      sanitizePdfText(c.contribution_categories?.name || '—'),
      sanitizePdfText(c.campaigns?.name || 'Hors campagne'),
      sanitizePdfText(PAYMENT_METHOD_LABELS[c.payment_method]),
      c.status === 'validee' ? 'Validée' : 'Annulée',
      sanitizePdfText(formatCDF(c.amount_cdf)),
    ]),
    styles: { fontSize: 8.5 },
    headStyles: { fillColor: [30, 58, 138] },
  });

  const afterContribY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 110;

  if (participations.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('Situation par campagne (Montants attendus et soldes restants)', 14, afterContribY + 12);

    autoTable(doc, {
      startY: afterContribY + 16,
      head: [['Campagne', 'Attendu (CDF)', 'Payé (CDF)', 'Restant (CDF)']],
      body: participations.map((p) => {
        const remaining = Math.max(0, Number(p.expected_amount) - Number(p.paid_amount));
        return [
          sanitizePdfText(p.campaigns?.name || 'Campagne'),
          sanitizePdfText(formatCDF(p.expected_amount)),
          sanitizePdfText(formatCDF(p.paid_amount)),
          sanitizePdfText(formatCDF(remaining)),
        ];
      }),
      styles: { fontSize: 8.5 },
      headStyles: { fillColor: [51, 65, 85] },
    });
  }

  const blob = doc.output('blob');
  const safeName = fullName.replace(/\s+/g, '_');
  return { blob, filename: `Releve_${safeName}_Chorale_Anuarite.pdf` };
}

export async function generateGeneralReportPDF(params: {
  title: string;
  subtitle: string;
  columns: string[];
  rows: Array<Array<string>>;
  summaryLines?: Array<[string, string]>;
}): Promise<{ blob: Blob; filename: string }> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFillColor(30, 58, 138);
  doc.rect(0, 0, pageWidth, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(sanitizePdfText(`CHORALE ANUARITE — ${params.title.toUpperCase()}`), 14, 12);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(sanitizePdfText(`${params.subtitle} · Généré le ${formatDateTimeFR(new Date().toISOString())}`), 14, 20);

  let startY = 33;
  if (params.summaryLines && params.summaryLines.length > 0) {
    autoTable(doc, {
      startY,
      margin: { left: 14, right: 14 },
      theme: 'plain',
      styles: { fontSize: 9.5, cellPadding: 2 },
      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 65 } },
      body: params.summaryLines.map(([k, v]) => [sanitizePdfText(k), sanitizePdfText(v)]),
    });
    startY =
      ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 45) + 6;
  }

  autoTable(doc, {
    startY,
    margin: { left: 14, right: 14 },
    head: [params.columns.map(sanitizePdfText)],
    body: params.rows.map((r) => r.map(sanitizePdfText)),
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: [30, 58, 138] },
  });

  const blob = doc.output('blob');
  const slug = params.title.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  return { blob, filename: `Chorale_Anuarite_${slug}.pdf` };
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
