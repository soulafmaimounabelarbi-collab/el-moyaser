// Replaces the desktop smsService (Phone Link / Android gateway / Twilio) on the phone:
// the phone itself sends the SMS (see services/messaging.js).
import { sendSms } from '../services/messaging';

export async function send({ phone, message }) {
  const result = await sendSms(phone, message);
  return { success: result !== 'cancelled', provider: 'phone', result };
}

export async function testConnection() {
  return { success: true, message: 'SMS are sent by this phone' };
}

export default { send, testConnection };
