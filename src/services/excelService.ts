import ExcelJS from 'exceljs';
import { downloadBlob } from './pdfService';

export async function exportGeneralReportExcel(params: {
  sheetName: string;
  filename: string;
  columns: string[];
  rows: Array<Array<string | number>>;
  summaryRows?: Array<[string, string | number]>;
}): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Chorale Anuarite';
  wb.created = new Date();

  const ws = wb.addWorksheet(params.sheetName.slice(0, 31));

  const titleRow = ws.addRow(['CHORALE ANUARITE — RAPPORT FINANCIER OFFICIEL (CDF)']);
  titleRow.font = { bold: true, size: 13, color: { argb: 'FF1E3A8A' } };
  ws.addRow([`Date d'édition : ${new Date().toLocaleString('fr-FR')}`]);
  ws.addRow([]);

  if (params.summaryRows && params.summaryRows.length > 0) {
    for (const [k, v] of params.summaryRows) {
      const r = ws.addRow([k, v]);
      r.getCell(1).font = { bold: true };
    }
    ws.addRow([]);
  }

  const headerRow = ws.addRow(params.columns);
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1E3A8A' },
    };
  });

  for (const row of params.rows) {
    ws.addRow(row);
  }

  ws.columns.forEach((col) => {
    col.width = 24;
  });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const outName = params.filename.endsWith('.xlsx') ? params.filename : `${params.filename}.xlsx`;
  downloadBlob(blob, outName);
}
