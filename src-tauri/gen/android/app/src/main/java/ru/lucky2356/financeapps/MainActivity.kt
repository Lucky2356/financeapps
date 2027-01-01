package ru.lucky2356.financeapps

import android.os.Bundle
import android.os.Build
import android.content.pm.PackageManager
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  private val lanPermission = "android.permission.ACCESS_LOCAL_NETWORK"
  private val waiting = mutableListOf<(Boolean) -> Unit>()
  private val requestLan = registerForActivityResult(ActivityResultContracts.RequestPermission()) { allowed ->
    finishLanRequest(allowed)
  }

  private fun finishLanRequest(allowed: Boolean) {
    val callbacks = waiting.toList()
    waiting.clear()
    callbacks.forEach { it(allowed) }
  }

  fun allowLocalNetwork(done: (Boolean) -> Unit) {
    if (Build.VERSION.SDK_INT < 37 || checkSelfPermission(lanPermission) == PackageManager.PERMISSION_GRANTED) {
      done(true)
      return
    }
    if (isFinishing || isDestroyed) {
      done(false)
      return
    }
    waiting.add(done)
    if (waiting.size == 1) {
      runCatching { requestLan.launch(lanPermission) }.onFailure { finishLanRequest(false) }
    }
  }

  private val notificationWaiters = mutableListOf<(Boolean) -> Unit>()
  private var notificationsAsked = false
  private val notificationRequest = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
    finishNotifications(it)
  }

  private fun finishNotifications(granted: Boolean) {
    val callbacks = notificationWaiters.toList()
    notificationWaiters.clear()
    callbacks.forEach { it(granted) }
  }

  fun allowNotifications(done: (Boolean) -> Unit) {
    if (isFinishing || isDestroyed) return done(false)
    if (Build.VERSION.SDK_INT < 33 || checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) ==
      PackageManager.PERMISSION_GRANTED) return done(true)
    if (notificationsAsked && notificationWaiters.isEmpty()) return done(false)
    notificationWaiters.add(done)
    if (notificationWaiters.size == 1) {
      notificationsAsked = true
      runCatching { notificationRequest.launch(android.Manifest.permission.POST_NOTIFICATIONS) }
        .onFailure { finishNotifications(false) }
    }
  }

  override fun onDestroy() {
    finishNotifications(false)
    finishLanRequest(false)
    super.onDestroy()
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    if (getSharedPreferences("screenPrivacy", android.content.Context.MODE_PRIVATE).getBoolean("enabled", false))
      window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)
    super.onCreate(savedInstanceState)
    runCatching { BankNotifications.migrate(this) }
  }
}
