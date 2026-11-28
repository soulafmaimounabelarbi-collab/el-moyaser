'use client';
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseBrowser } from '@/lib/supabase/client';
import { canSee } from '@/lib/pages';

export interface Shop { id: string; slug: string; name: string }
export interface Member {
  shop_id: string; user_id: string; username: string; full_name: string;
  role: 'manager' | 'cashier' | 'technician'; pages: string[] | null; is_active: boolean;
  language: string; theme: string; last_login: string | null; created_at: string;
}
export interface Settings {
  shop_id: string; shop_name: string; shop_address: string; shop_phone: string; shop_email: string;
  shop_tax_number: string; logo_path: string | null; currency_symbol: string; tax_rate: number;
  paper_size: '80mm' | '58mm' | 'A5' | 'A4'; receipt_footer: string; low_stock_threshold: number;
  expiring_days_threshold: number; default_message_language: 'ar' | 'fr' | 'en';
  repair_default_payment_terms: string; whatsapp_country_code: string; sms_enabled: boolean;
  zakat_nisab_gold: number; gold_price_per_gram: number;
}

interface ShopCtx {
  shop: Shop;
  member: Member;
  settings: Settings;
  memberships: { slug: string; name: string }[];
  db: SupabaseClient;
  can: (page: string) => boolean;
  /** Calls a business function with the current shop id as first argument */
  rpc: <T = unknown>(fn: string, args?: Record<string, unknown>) => Promise<T>;
  reloadSettings: () => Promise<void>;
  logoUrl: string | null;
}

const Ctx = createContext<ShopCtx | null>(null);

export function ShopProvider({ shop, member, settings: initial, memberships, children }: {
  shop: Shop; member: Member; settings: Settings; memberships: { slug: string; name: string }[]; children: React.ReactNode;
}) {
  const db = useMemo(() => supabaseBrowser(), []);
  const [settings, setSettings] = useState(initial);

  const rpc = useCallback(async <T,>(fn: string, args: Record<string, unknown> = {}) => {
    const { data, error } = await db.rpc(fn, { p_shop: shop.id, ...args });
    if (error) throw error;
    return data as T;
  }, [db, shop.id]);

  const reloadSettings = useCallback(async () => {
    const { data } = await db.from('shop_settings').select('*').eq('shop_id', shop.id).single();
    if (data) setSettings(data as Settings);
  }, [db, shop.id]);

  const logoUrl = settings.logo_path
    ? db.storage.from('logos').getPublicUrl(settings.logo_path).data.publicUrl
    : null;

  const value = useMemo<ShopCtx>(() => ({
    shop, member, settings, memberships, db, rpc, reloadSettings, logoUrl,
    can: (page) => canSee(member.role, member.pages, page)
  }), [shop, member, settings, memberships, db, rpc, reloadSettings, logoUrl]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useShop() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useShop outside ShopProvider');
  return c;
}
