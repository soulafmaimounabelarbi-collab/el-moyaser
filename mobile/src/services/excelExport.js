// Excel export (reports) with SheetJS, shared via the share sheet.
import * as XLSX from 'xlsx';
import { writeBase64 } from './files';
import { shareFile } from './messaging';

export async function exportSheets(fileName, sheets) {
  const wb = XLSX.utils.book_new();
  for (const { name, rows } of sheets) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.length ? rows : [{}]), String(name).slice(0, 31));
  }
  const b64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
  const uri = writeBase64(fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`, b64);
  await shareFile(uri, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', fileName);
  return uri;
}
