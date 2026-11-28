const { shell } = require('electron');
const { getDb } = require('../../database/db');

// Port used by most Android SMS gateway apps (e.g. "SMS Gateway for Android") for their local server
const DEFAULT_GATEWAY_PORT = 8080;

// "192.168.1.4" → "http://192.168.1.4:8080". Without a port, fetch would go to port 80 where no gateway listens.
function normalizeGatewayUrl(raw) {
  let url = String(raw || '').trim();
  if (!url) return '';
  if (!/^https?:\/\//i.test(url)) url = 'http://' + url;
  url = url.replace(/\/+$/, '');
  const hasPort = /^https?:\/\/[^/]+:\d+/i.test(url);
  if (!hasPort) {
    url = url.replace(/^(https?:\/\/[^/]+)/i, `$1:${DEFAULT_GATEWAY_PORT}`);
  }
  return url;
}

// "user:password" → Basic auth (SMS Gateway for Android local server); anything else → Bearer token
function gatewayAuthHeaders(key) {
  const k = String(key || '').trim();
  if (!k) return {};
  if (k.includes(':')) {
    return { Authorization: 'Basic ' + Buffer.from(k, 'utf8').toString('base64') };
  }
  return { Authorization: `Bearer ${k}`, 'x-api-key': k };
}

// Turns Node's generic "fetch failed" into an explanation of what actually went wrong
function describeNetError(err, url) {
  const code = err?.cause?.code || err?.code || '';
  switch (code) {
    case 'ECONNREFUSED':
      return `الهاتف موجود على الشبكة لكن لا يوجد تطبيق يستمع على ${url}. شغّل الخادم المحلي (Local Server) في تطبيق البوابة وتأكد من رقم المنفذ (Port) المعروض فيه.`;
    case 'EHOSTUNREACH':
    case 'ENETUNREACH':
      return `تعذر الوصول إلى الهاتف ${url}. تأكد أن الهاتف والكمبيوتر على نفس شبكة الواي فاي وأن عنوان IP صحيح.`;
    case 'ETIMEDOUT':
    case 'UND_ERR_CONNECT_TIMEOUT':
      return `انتهت مهلة الاتصال بـ ${url}. تأكد من عنوان IP، وأن جدار الحماية أو "عزل العملاء" في الراوتر لا يمنع الاتصال.`;
    case 'ENOTFOUND':
      return `العنوان ${url} غير صالح. اكتب عنوان IP كما يظهر في تطبيق البوابة، مثال: http://192.168.1.50:8080`;
    default:
      return `تعذر الوصول للهاتف (${url}): ${err?.cause?.message || err?.message || 'خطأ غير معروف'}`;
  }
}

/**
 * SMS Service — خدمة إرسال الرسائل القصيرة
 * تدعم الطرق المجانية بالكامل:
 * 1. phone_link: تطبيق "ربط الهاتف" (Microsoft Phone Link) المدمج في ويندوز (مجاني 100%)
 * 2. android_gateway: تحويل أي هاتف أندرويد إلى بوابة إرسال محلية عبر شبكة الواي فاي (مجاني 100%)
 * 3. twilio: بوابة Twilio السحابية (مدفوعة)
 * 4. mock: وضع تجريبي للمعاينة
 */
class SmsService {
  /**
   * إرسال رسالة SMS
   * @param {Object} options
   * @param {string} options.phone رقم الهاتف
   * @param {string} options.message نص الرسالة
   * @param {string} [options.provider] مزود الخدمة (اختياري، يقرأ من الإعدادات افتراضياً)
   */
  async send({ phone, message, provider: explicitProvider }) {
    if (!phone) throw new Error('رقم الهاتف مطلوب');
    if (!message) throw new Error('نص الرسالة مطلوب');

    const db = getDb();
    
    // جلب الإعدادات المحفوظة
    const providerRow   = db.prepare("SELECT value FROM settings WHERE key = 'sms_provider'").get();
    const androidUrlRow = db.prepare("SELECT value FROM settings WHERE key = 'sms_android_url'").get();
    const androidKeyRow = db.prepare("SELECT value FROM settings WHERE key = 'sms_android_key'").get();
    const apiKeyRow     = db.prepare("SELECT value FROM settings WHERE key = 'sms_api_key'").get();
    const authTokenRow  = db.prepare("SELECT value FROM settings WHERE key = 'sms_auth_token'").get();
    const senderIdRow   = db.prepare("SELECT value FROM settings WHERE key = 'sms_sender_id'").get();

    const provider   = explicitProvider || providerRow?.value || 'phone_link';
    const androidUrl = androidUrlRow?.value?.trim() || '';
    const androidKey = androidKeyRow?.value?.trim() || '';
    const apiKey     = apiKeyRow?.value?.trim() || '';
    const authToken  = authTokenRow?.value?.trim() || '';
    const senderId   = senderIdRow?.value?.trim() || '';

    // تنظيف رقم الهاتف
    let cleanPhone = phone.trim().replace(/[^\d+]/g, '');
    if (cleanPhone.startsWith('00')) {
      cleanPhone = '+' + cleanPhone.substring(2);
    }

    // ─────────────────────────────────────────────────────────────
    // الطريقة 1: تطبيق ربط الهاتف في ويندوز (Windows Phone Link) - مجاني 100%
    // ─────────────────────────────────────────────────────────────
    if (provider === 'phone_link') {
      try {
        const smsUri = `sms:${cleanPhone}?body=${encodeURIComponent(message)}`;
        await shell.openExternal(smsUri);
        return {
          success: true,
          provider: 'phone_link',
          message: 'تم فتح تطبيق الرسائل في ويندوز (Phone Link) بنجاح للإرسال المجاني عبر هاتفك',
          phone: cleanPhone,
          text: message
        };
      } catch (err) {
        console.error('Failed to open sms: protocol:', err);
        throw new Error('تعذر فتح تطبيق الرسائل في ويندوز: ' + err.message);
      }
    }

    // ─────────────────────────────────────────────────────────────
    // الطريقة 2: بوابة هاتف أندرويد عبر الواي فاي (Android Local Gateway) - مجاني وآلي
    // ─────────────────────────────────────────────────────────────
    if (provider === 'android_gateway') {
      if (!androidUrl) {
        throw new Error('يرجى إدخال عنوان IP أو رابط بوابة أندرويد في الإعدادات (مثال: http://192.168.1.50:8080)');
      }

      const baseUrl = normalizeGatewayUrl(androidUrl);

      // هيكل البيانات الشامل ليتوافق مع جميع تطبيقات Android SMS Gateway المختلفة
      const payload = {
        to: cleanPhone,
        phone: cleanPhone,
        phoneNumber: cleanPhone,
        phoneNumbers: [cleanPhone], // SMS Gateway for Android (POST /message)
        number: cleanPhone,
        message: message,
        text: message,
        body: message
      };

      const headers = {
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/plain, */*',
        ...gatewayAuthHeaders(androidKey)
      };

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 9000);

      try {
        let response = null;
        let lastErr = null;

        // محاولة 1: إذا كان الرابط يحتوي مساراً محدداً أو محاولة إرسال POST مباشر
        const hasPath = /^https?:\/\/[^/]+\/.+/i.test(baseUrl);
        const endpoints = hasPath
          ? [baseUrl]
          : [`${baseUrl}/message`, `${baseUrl}/send`, `${baseUrl}/sms`, `${baseUrl}/send-sms`, baseUrl];

        for (const ep of endpoints) {
          try {
            response = await fetch(ep, {
              method: 'POST',
              headers,
              body: JSON.stringify(payload),
              signal: controller.signal
            });
            if (response.ok) break;
            // Wrong credentials: no point trying other paths
            if (response.status === 401 || response.status === 403) {
              throw new Error('رفض الهاتف بيانات الدخول (401). اكتب اسم المستخدم وكلمة المرور الظاهرين في التطبيق بالشكل user:password');
            }
          } catch (e) {
            if (e.message && e.message.includes('401')) throw e;
            lastErr = e;
            if (e.name === 'AbortError') break;
            // Nothing is listening at all: other paths on the same host will fail the same way
            if (e?.cause?.code) break;
          }
        }

        // محاولة 2: محاولة GET fallback إذا لم تنجح الـ POST (بعض التطبيقات البسيطة تدعم GET)
        if (!response && lastErr && lastErr.name !== 'AbortError') {
          throw new Error(describeNetError(lastErr, baseUrl));
        }

        if (!response || !response.ok) {
          if (controller.signal.aborted) {
            throw new Error('انتهت مهلة الاتصال بهاتف أندرويد (تأكد أن الهاتف والكمبيوتر متصلان بنفس شبكة الواي فاي)');
          }
          try {
            const getUrl = `${baseUrl}/send?phone=${encodeURIComponent(cleanPhone)}&message=${encodeURIComponent(message)}`;
            response = await fetch(getUrl, { method: 'GET', headers: gatewayAuthHeaders(androidKey), signal: controller.signal });
          } catch (getErr) {
            // تجاهل واستخدم الخطأ السابق
          }
        }

        if (response && (response.ok || response.status === 200 || response.status === 201 || response.status === 202)) {
          return {
            success: true,
            provider: 'android_gateway',
            message: 'تم إرسال رسالة SMS للزبون بنجاح ومجاناً عبر هاتف أندرويد',
            phone: cleanPhone,
            text: message
          };
        }

        if (response) {
          const respBody = await response.text().catch(() => '');
          throw new Error(`استجاب هاتف أندرويد برمز (${response.status}): ${respBody || response.statusText}`);
        }

        throw lastErr || new Error('تعذر الوصول إلى عنوان بوابة أندرويد على الشبكة المحلية');
      } catch (netErr) {
        if (netErr.name === 'AbortError') {
          throw new Error('انتهت مهلة الاتصال بهاتف أندرويد (تأكد من تشغيل تطبيق البوابة وأن الهاتف والكمبيوتر على نفس الواي فاي)');
        }
        const msg = netErr?.cause?.code ? describeNetError(netErr, baseUrl) : (netErr.message || 'تأكد من اتصال الهاتف بالشبكة وتشغيل التطبيق');
        throw new Error('فشل الإرسال عبر أندرويد: ' + msg);
      } finally {
        clearTimeout(timeoutId);
      }
    }

    // ─────────────────────────────────────────────────────────────
    // الطريقة 3: بوابة Twilio (خدمة مدفوعة)
    // ─────────────────────────────────────────────────────────────
    if (provider === 'twilio') {
      if (!apiKey || !authToken || !senderId) {
        throw new Error('بيانات Twilio غير مكتملة. يرجى ملء Account SID و Auth Token و Sender ID في الإعدادات');
      }
      try {
        const twilio = require('twilio');
        const client = twilio(apiKey, authToken);
        const res = await client.messages.create({
          body: message,
          from: senderId,
          to: cleanPhone
        });
        return {
          success: true,
          provider: 'twilio',
          message: 'تم الإرسال بنجاح عبر خدمة Twilio (معرف: ' + res.sid + ')',
          phone: cleanPhone,
          text: message
        };
      } catch (twErr) {
        throw new Error('خطأ خدمة Twilio: ' + twErr.message);
      }
    }

    // ─────────────────────────────────────────────────────────────
    // الطريقة 4: وضع تجريبي محلي (بدون إرسال)
    // ─────────────────────────────────────────────────────────────
    console.log(`[SMS Mock] To: ${cleanPhone} | Message: ${message}`);
    return {
      success: true,
      provider: 'mock',
      message: 'وضع تجريبي: تم حفظ وتسجيل نص الرسالة بنجاح بدون إرسال فعلي',
      phone: cleanPhone,
      text: message
    };
  }

  /**
   * فحص الاتصال بالبوابة المختارة للتأكد من جاهزيتها
   */
  async testConnection({ provider, androidUrl, androidKey, apiKey, authToken, senderId } = {}) {
    const db = getDb();
    const effectiveProvider = provider || db.prepare("SELECT value FROM settings WHERE key = 'sms_provider'").get()?.value || 'phone_link';

    if (effectiveProvider === 'phone_link') {
      return {
        success: true,
        provider: 'phone_link',
        message: 'طريقة تطبيق "ربط الهاتف" في ويندوز جاهزة للعمل مباشرة وبشكل مجاني 100%!'
      };
    }

    if (effectiveProvider === 'android_gateway') {
      const targetUrl = androidUrl || db.prepare("SELECT value FROM settings WHERE key = 'sms_android_url'").get()?.value || '';
      if (!targetUrl.trim()) {
        throw new Error('يرجى إدخال عنوان IP أو رابط البوابة أولاً (مثال: http://192.168.1.50:8080)');
      }

      const checkUrl = normalizeGatewayUrl(targetUrl);
      const key = androidKey !== undefined
        ? androidKey
        : (db.prepare("SELECT value FROM settings WHERE key = 'sms_android_key'").get()?.value || '');

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);

      try {
        const res = await fetch(checkUrl, {
          method: 'GET',
          headers: gatewayAuthHeaders(key),
          signal: controller.signal
        });
        clearTimeout(timeoutId);
        const portNote = checkUrl !== String(targetUrl).trim().replace(/\/+$/, '')
          ? ` — العنوان المستخدم: ${checkUrl}`
          : '';
        if (res.status === 401 || res.status === 403) {
          return {
            success: true,
            provider: 'android_gateway',
            message: `تم الوصول إلى الهاتف${portNote}، لكنه يطلب تسجيل الدخول. اكتب في خانة الرمز: اسم_المستخدم:كلمة_المرور كما تظهر في التطبيق.`
          };
        }
        return {
          success: true,
          provider: 'android_gateway',
          message: `تم الاتصال بهاتف أندرويد بنجاح! البوابة نشطة ومستجيبة (${res.status})${portNote}`
        };
      } catch (err) {
        clearTimeout(timeoutId);
        if (err.name === 'AbortError') {
          throw new Error(`انتهت مهلة فحص الاتصال بـ ${checkUrl} (5 ثوانٍ). تأكد أن الهاتف والكمبيوتر متصلان بنفس شبكة الواي فاي.`);
        }
        throw new Error(describeNetError(err, checkUrl));
      }
    }

    if (effectiveProvider === 'twilio') {
      const sid = apiKey || db.prepare("SELECT value FROM settings WHERE key = 'sms_api_key'").get()?.value || '';
      const token = authToken || db.prepare("SELECT value FROM settings WHERE key = 'sms_auth_token'").get()?.value || '';
      if (!sid || !token) throw new Error('يرجى ملء بيانات Twilio (Account SID و Auth Token) أولاً');

      try {
        const twilio = require('twilio');
        const client = twilio(sid, token);
        await client.api.accounts(sid).fetch();
        return {
          success: true,
          provider: 'twilio',
          message: 'تم التحقق من حساب Twilio بنجاح، بيانات الاعتماد صحيحة.'
        };
      } catch (err) {
        throw new Error('فشل التحقق من Twilio: ' + err.message);
      }
    }

    return {
      success: true,
      provider: 'mock',
      message: 'الوضع التجريبي جاهز (محاكاة بدون إرسال فعلي).'
    };
  }
}

module.exports = new SmsService();
