package ru.lucky2356.financeapps

// Напоминания на телефоне — даже когда приложение закрыто.
//
// Расписание собирает страница (lib/reminders/plan.ts) и отдаёт сюда целиком
// командой notify_schedule. Здесь его запоминают (SharedPreferences — чтобы
// пережить перезагрузку телефона) и ставят будильники AlarmManager. Будильник
// будит ReminderReceiver, тот показывает уведомление; нажатие открывает
// приложение ссылкой — ту же дорогу проходят ярлыки на значке.
//
// Будильники неточные (setAndAllowWhileIdle): напоминанию «запишите траты»
// не нужна секунда в секунду, а точные будильники Android 12+ разрешает
// только с отдельным разрешением, которое пришлось бы выпрашивать.

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import org.json.JSONArray
import org.json.JSONObject

object Reminders {
  private const val PREFS = "financeapps.reminders"
  // Details are available only in the unlocked process. Persist neutral alarms only.
  private var details: JSONArray? = null
  private const val ITEMS = "items"
  private const val CHANNEL = "reminders"
  const val ACTION = "ru.lucky2356.financeapps.REMINDER"

  /** Заменить всё расписание новым. `json` — массив {id, at, title, body, link}. */
  @Synchronized
  fun schedule(context: Context, json: String) {
    val items = JSONArray(json)
    cancelAll(context, false)
    details = items
    val neutral = JSONArray(json)
    for (index in 0 until neutral.length()) {
      neutral.getJSONObject(index).put("title", context.getString(R.string.app_name))
        .put("body", context.getString(R.string.reminder_neutral))
        .put("link", "financeapps://open?path=/")
    }
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      .edit().putString(ITEMS, neutral.toString()).apply()
    arm(context, items)
  }

  /** Keep planned times when the vault locks, but discard all private text. */
  @Synchronized
  fun redact(context: Context) {
    details = null
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val items = JSONArray(prefs.getString(ITEMS, "[]"))
    val title = context.getString(R.string.app_name)
    val body = context.getString(R.string.reminder_neutral)
    for (index in 0 until items.length()) {
      items.getJSONObject(index).put("title", title).put("body", body).put("link", "financeapps://open?path=/")
    }
    prefs.edit().putString(ITEMS, items.toString()).apply()
    clearPosted(context, keepNeutral = true)
  }

  private fun clearPosted(context: Context, keepNeutral: Boolean = false) {
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= 26) {
      manager.activeNotifications.filter {
        it.notification.channelId == CHANNEL &&
          (!keepNeutral || !it.notification.extras.getBoolean("financeapps.neutral", false))
      }.forEach { manager.cancel(it.id) }
    }
  }

  @Synchronized
  fun cancelAll(context: Context, removePosted: Boolean = true) {
    details = null
    if (removePosted) clearPosted(context)
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val previous = JSONArray(prefs.getString(ITEMS, "[]"))
    val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    for (index in 0 until previous.length()) {
      val item = previous.getJSONObject(index)
      alarms.cancel(pending(context, item))
    }
    prefs.edit().remove(ITEMS).apply()
  }

  /** После перезагрузки будильники пропадают — ставим запомненные заново. */
  @Synchronized
  fun rearm(context: Context) {
    // The WebView is not running after restart or package replacement.
    // Rebuild pending intents without leaving old detailed content available.
    redact(context)
    SpendWidget.store(context, "••••", "")
    val stored = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(ITEMS, "[]")
    arm(context, JSONArray(stored))
  }

  private fun arm(context: Context, items: JSONArray) {
    val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val now = System.currentTimeMillis()
    for (index in 0 until items.length()) {
      val item = items.getJSONObject(index)
      val at = item.optLong("at")
      if (at <= now) continue
      alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending(context, item))
    }
  }

  private fun pending(context: Context, item: JSONObject): PendingIntent {
    val intent = Intent(context, ReminderReceiver::class.java)
      .setAction(ACTION)
      .putExtra("id", item.optInt("id"))
      .putExtra("at", item.optLong("at"))
    return PendingIntent.getBroadcast(
      context,
      item.optInt("id"),
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  // A queued broadcast can arrive after a lock or profile change. Never
  // trust text from the Intent, including old alarms from previous versions.
  @Synchronized
  fun deliver(context: Context, id: Int, at: Long) {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val items = details ?: JSONArray(prefs.getString(ITEMS, "[]"))
    for (index in 0 until items.length()) {
      val item = items.getJSONObject(index)
      if (item.optInt("id") != id) continue
      val scheduled = item.optLong("at")
      if (at == -1L) {
        // A pre-2.19.16 alarm may already be in the delivery queue during
        // upgrade. Only display a generic notice for an existing due entry.
        if (scheduled <= 0L || scheduled > System.currentTimeMillis()) continue
        show(context, id, context.getString(R.string.app_name),
          context.getString(R.string.reminder_neutral), "financeapps://open?path=/")
        return
      }
      if (scheduled != at) continue
      show(context, id, item.optString("title"), item.optString("body"), item.optString("link"))
      return
    }
  }

  private fun show(context: Context, id: Int, title: String, body: String, link: String) {
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL, context.getString(R.string.reminder_channel), NotificationManager.IMPORTANCE_DEFAULT)
      )
    }
    val open = Intent(context, MainActivity::class.java)
      .setAction(Intent.ACTION_VIEW)
      .setData(Uri.parse(link))
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    val tap = PendingIntent.getActivity(
      context,
      id,
      open,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
    val notification = NotificationCompat.Builder(context, CHANNEL)
      .setSmallIcon(R.drawable.ic_stat_reminder)
      .setVisibility(NotificationCompat.VISIBILITY_SECRET)
      .setContentTitle(title)
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setContentIntent(tap)
      .setAutoCancel(true)
      .build()
    notification.extras.putBoolean("financeapps.neutral",
      title == context.getString(R.string.app_name) && body == context.getString(R.string.reminder_neutral))
    // Уведомления запрещены — молча: разрешение спрашивает страница.
    if (NotificationManagerCompat.from(context).areNotificationsEnabled()) {
      manager.notify(id, notification)
    }
  }
}

class ReminderReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      Reminders.ACTION -> Reminders.deliver(
        context,
        intent.getIntExtra("id", 0),
        intent.getLongExtra("at", -1L)
      )
      Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> Reminders.rearm(context)
    }
  }
}
