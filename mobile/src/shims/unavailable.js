// Desktop-only libraries (OCR, WhatsApp Web session, Twilio...). The phone uses its own
// equivalents (AI invoice reading through the server, WhatsApp app, native SMS).
const fail = () => { throw new Error('This feature uses the phone version (not available here)'); };
module.exports = new Proxy(fail, { get: () => fail, apply: fail });
