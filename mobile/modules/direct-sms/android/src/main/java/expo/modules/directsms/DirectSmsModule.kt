package expo.modules.directsms

import android.os.Build
import android.telephony.SmsManager
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Sends an SMS through the phone's own SIM. The JS side asks for SEND_SMS first.
class DirectSmsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("DirectSms")

    AsyncFunction("send") { phone: String, message: String ->
      val context = appContext.reactContext ?: throw CodedException("NO_CONTEXT", "No Android context", null)
      val sms: SmsManager = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        context.getSystemService(SmsManager::class.java)
      } else {
        @Suppress("DEPRECATION")
        SmsManager.getDefault()
      }
      val parts = sms.divideMessage(message)
      if (parts.size > 1) sms.sendMultipartTextMessage(phone, null, parts, null, null)
      else sms.sendTextMessage(phone, null, message, null, null)
      true
    }
  }
}
