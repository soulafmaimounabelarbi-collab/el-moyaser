'use client';
import * as XLSX from 'xlsx';

/** Download rows as an .xlsx file (header row from the first object's keys or the given labels). */
export function downloadXlsx(fileName: string, sheets: { name: string; rows: Record<string, unknown>[] }[], rtl = false) {
  const wb = XLSX.utils.book_new();
  if (rtl) wb.Workbook = { Views: [{ RTL: true }] };
  for (const s of sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(s.rows), s.name.slice(0, 31));
  XLSX.writeFile(wb, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
}
