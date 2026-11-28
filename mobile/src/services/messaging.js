// =============================================================================
// Customer messages: repair notices, receipts and debt reminders are written in
// the CUSTOMER's preferred language (customers.message_language, else the shop
// default), using the desktop's own templates (backend/i18n/customerMessages.js).
// The interface language is never involved.
//
// WhatsApp: opens a pre-filled chat (wa.me) or shares a PDF to WhatsApp.
// SMS:      Android  -> sent directly through the phone's SIM when enabled in
//                       Settings (needs the SEND_SMS permission), otherwise the
//                       Messages app opens pre-filled
//           iOS      -> the Messages compose sheet opens; the user taps Send
//                       (iOS never allows an app to send SMS silently)
// =============================================================================
import { Linking, Platform, PermissionsAndroid } from 'react-native';
import * as SMS from 'expo-sms';
import * as Sharing from 'expo-sharing';
import { settingsMap } from './api';

const CM = require('../../../shop-manager/backend/i18n/customerMessages');

let DirectSms = null;
try {
  // Local Expo module (modules/direct-sms), Android only
  DirectSms = require('expo-modules-core').requireOptionalNativeModule('DirectSms');
} catch (_) { DirectSms = null; }

/** Same rule as the desktop's whatsappService.normalizePhoneNumber (Algeria, 213) */
export function normalizePhone(phone) {
  if (!phone) return '';
  let clean = String(phone).replace(/[^\d+]/g, '').trim();
  if (clean.startsWith('+')) clean = clean.substring(1);
  if (clean.startsWith('00')) clean = clean.substring(2);
  if (clean.startsWith('213') && clean.length === 12) return clean;
  if (clean.startsWith('0') && clean.length === 10) return `213${clean.substring(1)}`;
  if (clean.length === 9 && ['5', '6', '7'].includes(clean[0])) return `213${clean}`;
  if (clean.startsWith('0')) return `213${clean.substring(1)}`;
  return clean;
}

/** Customer's message language: their own choice, else Settings > default message language */
export function customerLanguage(customer, settings = settingsMap()) {
  return CM.normalizeLanguage(customer && customer.message_language)
    || CM.normalizeLanguage(settings.default_message_language) || 'ar';
}

export function repairMessage(repair, event, customer) {
  const settings = settingsMap();
  const lang = CM.normalizeLanguage(repair.message_language) || customerLanguage(customer || { message_language: repair.customer_message_language }, settings);
  return { lang, text: CM.renderRepairMessage({ event, lang, repair, settings }) };
}

export function saleReceiptMessage(sale, customer) {
  const settings = settingsMap();
  const lang = customerLanguage(customer, settings);
  const items = (sale.items || []).map((i) => ({ name: i.product_name || i.name_ar, quantity: i.quantity, unit_price: i.unit_price }));
  return { lang, text: CM.renderSaleReceipt({ lang, sale, items, settings }) };
}

export function debtReminderMessage(customer, remaining) {
  const settings = settingsMap();
  const lang = customerLanguage(customer, settings);
  return {
    lang,
    text: CM.render('debt_reminder', lang, {
      name: customer.full_name || CM.text('word_dear_customer', lang),
      remaining: CM.formatMoney(remaining, lang, settings.currency_symbol),
      shop: settings.shop_name || CM.text('word_shop', lang)
    })
  };
}

export async function openWhatsApp(phone, text) {
  const number = normalizePhone(phone);
  if (!number) throw new Error('رقم الهاتف مطلوب');
  const url = `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
  await Linking.openURL(url);
}

/** Share a file (PDF invoice/ticket) — the user picks WhatsApp or another app */
export async function shareFile(uri, mimeType = 'application/pdf', title) {
  if (!(await Sharing.isAvailableAsync())) throw new Error('المشاركة غير متاحة على هذا الجهاز');
  await Sharing.shareAsync(uri, { mimeType, UTI: mimeType === 'application/pdf' ? 'com.adobe.pdf' : undefined, dialogTitle: title });
}

export function directSmsAvailable() {
  return Platform.OS === 'android' && !!DirectSms;
}

/**
 * @returns {'sent' | 'opened' | 'cancelled'}
 */
export async function sendSms(phone, text) {
  if (!phone) throw new Error('رقم الهاتف مطلوب');
  const settings = settingsMap();
  if (Platform.OS === 'android' && DirectSms && settings.sms_direct_android === '1') {
    const granted = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.SEND_SMS);
    if (granted === PermissionsAndroid.RESULTS.GRANTED) {
      await DirectSms.send(String(phone).replace(/[^\d+]/g, ''), text);
      return 'sent';
    }
  }
  if (!(await SMS.isAvailableAsync())) throw new Error('الرسائل القصيرة غير متاحة على هذا الجهاز');
  const { result } = await SMS.sendSMSAsync([String(phone)], text);
  return result === 'cancelled' ? 'cancelled' : (result === 'sent' ? 'sent' : 'opened');
}

export { CM };
