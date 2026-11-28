// Optional: read a supplier invoice photo with AI. The photo goes to your sync server
// (POST /v1/ai/invoice), which holds the API key; nothing is saved until the user
// reviews the lines and confirms.
import { getSyncClient } from './sync';

export async function readInvoicePhoto({ base64, mimeType = 'image/jpeg' }) {
  const client = getSyncClient();
  if (!client.isPaired()) throw new Error('قراءة الفواتير بالذكاء الاصطناعي تحتاج ربط الهاتف بالمحل والإنترنت');
  return client.request('POST', '/v1/ai/invoice', { image_base64: base64, media_type: mimeType });
}
