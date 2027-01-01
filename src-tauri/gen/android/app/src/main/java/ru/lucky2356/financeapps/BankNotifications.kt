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
  override fun onListenerConnected() {
    super.onListenerConnected()
    BankNotifications.connected = true
  }

  override fun onListenerDisconnected() {
    BankNotifications.connected = false
    super.onListenerDisconnected()
    if (BankNotifications.owner(this) != null) {
      runCatching { NotificationListenerService.requestRebind(ComponentName(this, BankListener::class.java)) }
    }
  }

  override fun onDestroy() {
    BankNotifications.connected = false
    super.onDestroy()
  }

  @Suppress("DEPRECATION")
  override fun onNotificationPosted(sbn: StatusBarNotification) {
    val context = applicationContext
    val owner = BankNotifications.owner(context) ?: return
    if (sbn.packageName == packageName) return
    val pkg = sbn.packageName
    val trusted = BankNotifications.trusted(context, owner, pkg)
    try {
      val n = sbn.notification ?: return
      val extras = n.extras ?: return
      val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
      val big = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString().orEmpty()
      val basic = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString().orEmpty()
      val lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)?.takeLast(20)?.map { it.toString() }.orEmpty()
      val messages = extras.getParcelableArray(Notification.EXTRA_MESSAGES)?.takeLast(20)?.mapNotNull {
        val message = it as? android.os.Bundle ?: return@mapNotNull null
        val body = message.getCharSequence("text")?.toString() ?: return@mapNotNull null
        body to message.getLong("time")
      }.orEmpty()
      val summary = n.flags and Notification.FLAG_GROUP_SUMMARY != 0
      val at = n.`when`.takeIf { it in 1L..sbn.postTime } ?: sbn.postTime
      val candidates = mutableListOf<Pair<String, Long>>()
      if (messages.isNotEmpty()) {
        candidates.addAll(messages.filter { BankFilter.accept(title, it.first) })
      } else if (lines.isNotEmpty()) {
        candidates.addAll(lines.filter { BankFilter.accept(title, it) }.map { it to at })
      }
      if (candidates.isEmpty()) {
        if (BankFilter.secret(big) || BankFilter.secret(basic)) return
        val body = listOf(big, basic).firstOrNull { it.isNotBlank() && BankFilter.accept(title, it) }
          ?: if (big.isBlank() && basic.isBlank() && BankFilter.accept(title, "")) "" else return
        candidates.add(body to at)
      }
      if (!trusted) {
        // Learn only package identifiers. Never queue text from an unselected source.
        BankNotifications.discover(context, owner, pkg)
        return
      }
      val nativeKey = java.util.UUID.nameUUIDFromBytes(sbn.key.toByteArray()).toString()
      val grouped = summary || lines.isNotEmpty() || messages.isNotEmpty()
      BankNotifications.worker.execute {
        try {
          val app = runCatching {
            val info = context.packageManager.getApplicationInfo(pkg, 0)
            context.packageManager.getApplicationLabel(info).toString().take(100)
          }.getOrDefault(pkg)
          // Android can repeat the entire summary. Use an occurrence index
          // within equal (text,time) pairs, not the changing list position.
          val seen = BankFilter.Occurrences()
          for ((body, time) in candidates) {
            val posted = time.takeIf { it in 1L..sbn.postTime } ?: at
            BankNotifications.store(context, owner, pkg, app, title, body,
              posted, seen.key(nativeKey, posted, body), grouped)
          }
        } catch (_: Exception) {
          BankNotifications.problem = true
        }
      }
    } catch (_: Exception) {
      BankNotifications.problem = true
    }
  }
}

object BankNotifications {
  val worker = java.util.concurrent.Executors.newSingleThreadExecutor()
  @Volatile var connected = false
  @Volatile var problem = false

  fun trusted(context: Context, owner: String, pkg: String): Boolean =
    BankFilter.trusted(context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      .getStringSet("allowed:$owner", emptySet()), pkg)

  fun candidates(context: Context): Set<String> {
    val current = owner(context) ?: return emptySet()
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val ordered = prefs.getString("recentSources:$current", null)
    return ordered?.split(',')?.filter { it.isNotBlank() }?.toSet()
      ?: prefs.getStringSet("sources:$current", emptySet()).orEmpty()
  }

  @Synchronized
  fun discover(context: Context, owner: String, pkg: String) {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    if (prefs.getString(OWNER, null) != owner) return
    val known = candidates(context)
    // Bound discovery without freezing the first forty packages forever.
    // Trusted packages live in allowed, independently of this rolling list.
    if (known.lastOrNull() != pkg) {
      val next = known.filterNot { it == pkg }.takeLast(39) + pkg
      prefs.edit().remove("sources:$owner").putString("recentSources:$owner", next.joinToString(",")).apply()
    }
  }

  fun full(context: Context): Boolean {
    val current = owner(context) ?: return false
    return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("full:$current", false)
  }
  private const val PREFS = "financeapps.bank"
  private const val KEY = "items"
  private const val LIMIT = 250
  private const val KEEP = 14L * 86400000L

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
  fun store(context: Context, owner: String, pkg: String, app: String, title: String, text: String, at: Long, nativeKey: String, grouped: Boolean) {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    if (prefs.getString(OWNER, null) != owner || !trusted(context, owner, pkg)) return
    val cutoff = System.currentTimeMillis() - KEEP
    if (at < cutoff) return
    val list = JSONArray(read(prefs))
    var count = 0
    // Одно и то же уведомление Android присылает повторно при обновлении — с тем
    // же временем. Две одинаковые покупки подряд («Кофе 250 ₽» дважды) — разное
    // время, и вторая не теряется.
    for (index in list.length() - 1 downTo 0) {
      val item = list.optJSONObject(index) ?: continue
      if (item.optLong("at") < cutoff) {
        list.remove(index)
        continue
      }
      if (item.optString("owner") != owner) continue
      if (item.optString("nativeKey") == nativeKey && item.optLong("at") == at) {
        if (item.optString("title") == title && item.optString("text") == text) return
        if (!grouped) {
          list.remove(index)
          continue
        }
      }
      count++
    }
    if (count >= LIMIT) {
      prefs.edit().putBoolean("full:$owner", true).apply()
      return
    }
    val item = JSONObject()
      .put("owner", owner)
      .put("receipt", java.util.UUID.randomUUID().toString())
      .put("package", pkg)
      .put("app", app)
      .put("nativeKey", nativeKey)
      .put("grouped", grouped)
      .put("title", title.take(300))
      .put("text", text.take(1000))
      .put("at", at)
    list.put(item)
    write(prefs, list.toString())
  }

  /** Read without consuming. The caller acknowledges only after durable storage. */
  @Synchronized
  fun sync(context: Context, owner: String, enabled: Boolean, clear: Boolean, sources: String): String {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val next = if (enabled) owner else null
    val allowed = sources.split(',').filter { it.isNotBlank() }.toSet()
    val changedSources = enabled && prefs.getStringSet("allowed:$owner", emptySet()) != allowed
    if (clear || changedSources || prefs.getString(OWNER, null) != next) {
      val edit = prefs.edit().putString(OWNER, next)
      if (clear) edit.remove("allowed:$owner").remove("sources:$owner").remove("recentSources:$owner").remove("full:$owner")
      else if (changedSources) edit.putStringSet("allowed:$owner", allowed)
      if (!edit.commit()) throw java.io.IOException("Bank settings write failed")
    }
    if (!prefs.contains(KEY) && !prefs.contains(SEALED)) return "[]"
    val items = JSONArray(read(prefs))
    problem = false
    val retained = JSONArray()
    val batch = JSONArray()
    var changed = false
    for (index in 0 until items.length()) {
      val item = items.optJSONObject(index) ?: continue
      // Recheck the older inbox too. Unscoped legacy items belong only to the initial profile.
      if (!BankFilter.accept(item.optString("title"), item.optString("text")) ||
          item.optLong("at") < System.currentTimeMillis() - KEEP ||
          (clear && item.optString("owner") == owner)) {
        changed = true
        continue
      }
      if (enabled && item.optString("owner") == owner && item.optString("package") in allowed) {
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
