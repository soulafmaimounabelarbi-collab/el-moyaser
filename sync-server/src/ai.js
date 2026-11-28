'use strict';
// =============================================================================
// Optional: read a supplier invoice photo with Claude (vision + structured output).
// The API key stays on the VPS; phones send the photo to /v1/ai/invoice.
// Nothing is saved here: the phone shows the lines for review before saving.
// Same prompt and schema as the El Moyaser web app.
// =============================================================================

const Anthropic = require('@anthropic-ai/sdk').default;
const { betaZodOutputFormat } = require('@anthropic-ai/sdk/helpers/beta/zod');
const { z } = require('zod/v4');

const InvoiceSchema = z.object({
  supplier_name: z.string().nullable(),
  invoice_number: z.string().nullable(),
  invoice_date: z.string().nullable(),
  currency: z.string().nullable(),
  lines: z.array(z.object({
    name: z.string(),
    barcode: z.string().nullable(),
    quantity: z.number(),
    unit_price: z.number()
  })),
  total: z.number().nullable()
});

const MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_BYTES = 10 * 1024 * 1024;

const PROMPT = `This is a photo of a supplier invoice for a phone / electronics shop in Algeria.
Extract every product line: the product name exactly as written (keep Arabic or French text as is),
its barcode if printed, the quantity, and the unit price before tax in the invoice currency.
If a line shows only a line total, divide it by the quantity. Skip transport, stamp duty and tax lines.
Use null for anything that is not on the invoice.`;

let client = null;
function getClient() {
  if (!client) client = new Anthropic(); // reads ANTHROPIC_API_KEY
  return client;
}

function isConfigured() {
  return !!process.env.ANTHROPIC_API_KEY;
}

/**
 * @returns {Promise<{status:number, body:object}>}
 */
async function readInvoice({ imageBase64, mediaType }) {
  if (!isConfigured()) return { status: 503, body: { error: 'ai_not_configured', message: 'AI invoice reading is not set up on this server' } };
  if (!MEDIA_TYPES.includes(mediaType)) return { status: 415, body: { error: 'bad_type', message: 'Send a PNG, JPEG or WebP photo' } };
  const bytes = Buffer.byteLength(String(imageBase64 || ''), 'base64');
  if (!bytes) return { status: 400, body: { error: 'bad_request', message: 'No photo received' } };
  if (bytes > MAX_BYTES) return { status: 413, body: { error: 'file_too_large', message: 'The photo is larger than 10 MB' } };

  try {
    const response = await getClient().beta.messages.parse({
      model: process.env.AI_VISION_MODEL || 'claude-opus-5-5',
      max_tokens: 16000,
      // A declined request is re-run server-side on Anthropic's recommended fallback model
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mediaType, data: imageBase64 } },
          { type: 'text', text: PROMPT }
        ]
      }],
      output_config: { format: betaZodOutputFormat(InvoiceSchema) }
    });
    if (response.stop_reason === 'refusal' || !response.parsed_output) {
      return { status: 422, body: { error: 'scan_failed', message: 'The invoice could not be read; type the lines by hand' } };
    }
    const out = response.parsed_output;
    return {
      status: 200,
      body: {
        supplier_name: out.supplier_name,
        invoice_number: out.invoice_number,
        invoice_date: out.invoice_date,
        currency: out.currency,
        total: out.total,
        lines: out.lines
          .filter((l) => l.name.trim() && l.quantity > 0)
          .map((l) => ({
            name: l.name.trim(),
            barcode: (l.barcode && l.barcode.trim()) || null,
            quantity: Math.round(l.quantity),
            unit_price: Math.max(0, Math.round(l.unit_price * 100) / 100)
          }))
      }
    };
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return { status: 429, body: { error: 'rate_limited', message: 'Too many requests; try again in a minute' } };
    if (e instanceof Anthropic.APIError) return { status: 502, body: { error: 'scan_failed', message: e.message } };
    throw e;
  }
}

module.exports = { readInvoice, isConfigured };
