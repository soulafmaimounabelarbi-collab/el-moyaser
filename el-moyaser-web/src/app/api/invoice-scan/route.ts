import { NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod/v4';
import { requireMember } from '@/lib/server-auth';

export const runtime = 'nodejs';
export const maxDuration = 120;

// What the model must return; nothing is saved until the user reviews and confirms the lines.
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

const MAX_BYTES = 10 * 1024 * 1024;
const TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

const PROMPT = `This is a photo of a supplier invoice for a phone / electronics shop in Algeria.
Extract every product line: the product name exactly as written (keep Arabic or French text as is),
its barcode if printed, the quantity, and the unit price before tax in the invoice currency.
If a line shows only a line total, divide it by the quantity. Skip transport, stamp duty and tax lines.
Use null for anything that is not on the invoice.`;

export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
  const auth = await requireMember(form.get('shop_id'), ['inventory', 'suppliers']);
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: 'ai_not_configured' }, { status: 503 });
  const file = form.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: 'file_too_large' }, { status: 413 });
  const mediaType = TYPES.find((t) => t === file.type);
  if (!mediaType) return NextResponse.json({ error: 'invalid_request' }, { status: 415 });

  const bytes = Buffer.from(await file.arrayBuffer());
  const shopId = String(form.get('shop_id'));

  // Keep the photo with the shop's records (private bucket, RLS by shop folder)
  const ext = mediaType.split('/')[1];
  const path = `${shopId}/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${ext}`;
  await auth.supabase.storage.from('invoices').upload(path, bytes, { contentType: mediaType });

  const client = new Anthropic();
  try {
    const response = await client.beta.messages.parse({
      model: process.env.AI_VISION_MODEL || 'claude-opus-5-5',
      max_tokens: 16000,
      // A declined request is re-run server-side on Anthropic's recommended fallback model
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mediaType, data: bytes.toString('base64') } },
          { type: 'text', text: PROMPT }
        ]
      }],
      output_config: { format: betaZodOutputFormat(InvoiceSchema) }
    });
    if (response.stop_reason === 'refusal' || !response.parsed_output) {
      return NextResponse.json({ error: 'scan_failed', photo: path }, { status: 422 });
    }
    const out = response.parsed_output;
    return NextResponse.json({
      photo: path,
      supplier_name: out.supplier_name,
      invoice_number: out.invoice_number,
      invoice_date: out.invoice_date,
      total: out.total,
      lines: out.lines
        .filter((l) => l.name.trim() && l.quantity > 0)
        .map((l) => ({ name: l.name.trim(), barcode: l.barcode?.trim() || null, quantity: Math.round(l.quantity), unit_price: Math.max(0, Math.round(l.unit_price * 100) / 100) }))
    });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
    if (e instanceof Anthropic.APIError) return NextResponse.json({ error: 'scan_failed', detail: e.message }, { status: 502 });
    throw e;
  }
}
