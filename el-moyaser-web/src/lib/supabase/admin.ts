import 'server-only';
import { createClient } from '@supabase/supabase-js';

/**
 * Service-role client. Server only (never imported by client code). Used for creating staff
 * accounts; every route that uses it first checks the caller's role with the user client.
 */
export function supabaseAdmin() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error('SUPABASE_SERVICE_ROLE_KEY is not set');
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
}
