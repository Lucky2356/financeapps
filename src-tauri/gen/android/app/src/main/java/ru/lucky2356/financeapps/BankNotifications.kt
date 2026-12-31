package ru.lucky2356.financeapps

// Траты из уведомлений банка.
//
// Банк присылает пуш или SMS «Покупка 450 ₽, Пятёрочка» — приложение
// предлагает записать трату одним нажатием. Для этого Android должен дать
// приложению доступ к уведомлениям: человек включает его сам в настройках
// телефона (кнопка в настройках приложения ведёт прямо туда), без этого
// служба не получает ничего.
//
// ЧТО ЗДЕСЬ ДЕЛАЕТСЯ, И ЧЕГО НЕТ:
//   * сохраняются только уведомления, похожие на движение денег: в тексте есть
//     сумма с рублями и слово вроде «покупка», «оплата», «списание»,
//     «зачисление». Переписка, коды из SMS, новости — мимо;
//   * коды подтверждения отбрасываются даже с суммой («Код 1234 для оплаты
//     500 ₽») — их тут быть не должно ни при каком раскладе;
//   * хранится последнее сотня-другая, в личной памяти приложения, и только до
//     подтверждения записи в хранилище профиля (bank_ack): разбирает текст страница
//     (lib/bank/notification-parse.ts), там же проверки;
//   * никуда не отправляется: ни на сервер, ни в синхронизацию. Предложение
//     становится операцией, только когда человек нажал «Записать».

import android.app.Notification
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import androidx.core.app.NotificationManagerCompat
import org.json.JSONArray
import org.json.JSONObject

class BankListener : NotificationListenerService() {
  override fun onNotificationPosted(sbn: StatusBarNotification) {
    try {
      if (sbn.packageName == packageName) return
      val owner = BankNotifications.owner(this) ?: return
      val notification = sbn.notification ?: return
      // Сводка группы повторяет текст своих уведомлений — это не новая трата.
      if ((notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return
      val extras = notification.extras ?: return
      val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: ""
      val text = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.takeIf { it.isNotBlank() }
        ?: extras.getCharSequence(Notification.EXTRA_TEXT)?.toString().orEmpty()
      if (!BankFilter.accept(title, text)) return
      val app = try {
        val info = packageManager.getApplicationInfo(sbn.packageName, 0)
        packageManager.getApplicationLabel(info).toString()
      } catch (_: Exception) {
        sbn.packageName
      }
      // Время, которое показывает сам банк: при обновлении уведомления Android
      // меняет postTime, а оно остаётся прежним — и повтор узнаётся.
      val at = if (notification.`when` > 0) notification.`when` else sbn.postTime
      BankNotifications.store(this, owner, sbn.packageName, app, title, text, at)
    } catch (_: Exception) {
      // Чужое уведомление странного вида не должно ронять службу.
    }
  }
}

object BankNotifications {
  private const val PREFS = "financeapps.bank"
  private const val KEY = "items"
  private const val LIMIT = 200

  // Absence means disabled. An empty identifier is the original local profile.
  private const val OWNER = "activeProfile"
  fun owner(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(OWNER, null)

  // The listener can run before the ledger is unlocked. Protect its inbox
  // with a non-exportable Android Keystore key, independent of the ledger.
  private const val SEALED = "items.v2"
  private const val ALIAS = "financeapps.bank.inbox.v2"

  private fun inboxKey(): javax.crypto.SecretKey {
    val keys = java.security.KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (keys.getKey(ALIAS, null) as? javax.crypto.SecretKey)?.let { return it }
    val generator = javax.crypto.KeyGenerator.getInstance("AES", "AndroidKeyStore")
    generator.init(android.security.keystore.KeyGenParameterSpec.Builder(ALIAS,
      android.security.keystore.KeyProperties.PURPOSE_ENCRYPT or
      android.security.keystore.KeyProperties.PURPOSE_DECRYPT)
      .setBlockModes("GCM").setEncryptionPaddings("NoPadding").setKeySize(256).build())
    return generator.generateKey()
  }

  private fun read(prefs: android.content.SharedPreferences): String {
    val raw = prefs.getString(SEALED, null) ?: return prefs.getString(KEY, "[]") ?: "[]"
    val bytes = android.util.Base64.decode(raw, android.util.Base64.NO_WRAP)
    val cipher = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(javax.crypto.Cipher.DECRYPT_MODE, inboxKey(),
      javax.crypto.spec.GCMParameterSpec(128, bytes, 0, 12))
    return String(cipher.doFinal(bytes, 12, bytes.size - 12), Charsets.UTF_8)
  }

  private fun write(prefs: android.content.SharedPreferences, text: String) {
    val cipher = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(javax.crypto.Cipher.ENCRYPT_MODE, inboxKey())
    require(cipher.iv.size == 12)
    val packed = cipher.iv + cipher.doFinal(text.toByteArray(Charsets.UTF_8))
    prefs.edit().remove(KEY).putString(SEALED,
      android.util.Base64.encodeToString(packed, android.util.Base64.NO_WRAP)).apply()
  }

  @Synchronized
  fun migrate(context: Context) {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    if (prefs.contains(KEY)) write(prefs, read(prefs))
  }

  @Synchronized
  fun store(context: Context, owner: String, pkg: String, app: String, title: String, text: String, at: Long) {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    if (prefs.getString(OWNER, null) != owner) return
    val list = JSONArray(read(prefs))
    // Одно и то же уведомление Android присылает повторно при обновлении — с тем
    // же временем. Две одинаковые покупки подряд («Кофе 250 ₽» дважды) — разное
    // время, и вторая не теряется.
    for (index in 0 until list.length()) {
      val item = list.optJSONObject(index) ?: continue
      if (item.optString("owner") == owner && item.optString("title") == title && item.optString("text") == text &&
        item.optString("package") == pkg && item.optLong("at") == at) return
    }
    val item = JSONObject()
      .put("owner", owner)
      .put("receipt", java.util.UUID.randomUUID().toString())
      .put("package", pkg)
      .put("app", app)
      .put("title", title.take(300))
      .put("text", text.take(1000))
      .put("at", at)
    list.put(item)
    val trimmed = JSONArray()
    val from = maxOf(0, list.length() - LIMIT)
    for (index in from until list.length()) trimmed.put(list.get(index))
    write(prefs, trimmed.toString())
  }

  /** Read without consuming. The caller acknowledges only after durable storage. */
  @Synchronized
  fun sync(context: Context, owner: String, enabled: Boolean, clear: Boolean): String {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val next = if (enabled) owner else null
    if (prefs.getString(OWNER, null) != next) prefs.edit().putString(OWNER, next).apply()
    if (!prefs.contains(KEY) && !prefs.contains(SEALED)) return "[]"
    val items = JSONArray(read(prefs))
    val retained = JSONArray()
    val batch = JSONArray()
    var changed = false
    for (index in 0 until items.length()) {
      val item = items.optJSONObject(index) ?: continue
      // Recheck the older inbox too. Unscoped legacy items belong only to the initial profile.
      if (!BankFilter.accept(item.optString("title"), item.optString("text")) ||
          (clear && item.optString("owner") == owner)) {
        changed = true
        continue
      }
      if (enabled && item.optString("owner") == owner) {
        if (!item.has("owner")) {
          item.put("owner", owner)
          changed = true
        }
        if (!item.has("receipt")) {
          item.put("receipt", java.util.UUID.randomUUID().toString())
          changed = true
        }
        batch.put(item)
      }
      retained.put(item)
    }
    if (changed) write(prefs, retained.toString())
    return batch.toString()
  }

  @Synchronized
  fun acknowledge(context: Context, owner: String, receipts: Set<String>) {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val items = JSONArray(read(prefs))
    val retained = JSONArray()
    for (index in 0 until items.length()) {
      val item = items.optJSONObject(index) ?: continue
      if (item.optString("owner") != owner || item.optString("receipt") !in receipts)
        retained.put(item)
    }
    if (retained.length() != items.length()) write(prefs, retained.toString())
  }

  fun granted(context: Context): Boolean =
    NotificationManagerCompat.getEnabledListenerPackages(context).contains(context.packageName)

  /** Экран «Доступ к уведомлениям» — сразу на этом приложении, где Android умеет. */
  fun openSettings(context: Context) {
    val intent = if (android.os.Build.VERSION.SDK_INT >= 30) {
      Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS).putExtra(
        Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME,
        ComponentName(context, BankListener::class.java).flattenToString()
      )
    } else {
      Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
    }
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    try {
      context.startActivity(intent)
    } catch (_: Exception) {
      context.startActivity(
        Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      )
    }
  }
}
