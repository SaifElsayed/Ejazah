// 006:T064 (SRS DEC-147; FR-805; ADR 0031 D3): the Google Play country, and nothing else of Play
// Billing: nothing is sold, and no purchase is read. One ask connects, reads the billing
// configuration and disconnects. Its answer tells apart:
//   country      the country Play answered;
//   no_play      Google Play is not on the phone;
//   unavailable  Google Play is there and refuses (signed out, too old): asking again at once is no use;
//   failed       a passing failure (the network, the service, a lost connection, no answer in time).
// lib/play-country.ts asks again after `failed`. The country is in the answer alone, never in a log or
// an error.
package com.ijazah.playcountry

import android.content.Context
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper
import com.android.billingclient.api.BillingClient
import com.android.billingclient.api.BillingClient.BillingResponseCode
import com.android.billingclient.api.BillingClientStateListener
import com.android.billingclient.api.BillingResult
import com.android.billingclient.api.GetBillingConfigParams
import com.android.billingclient.api.PendingPurchasesParams
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.atomic.AtomicBoolean

class PlayCountryModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PlayCountry")

    AsyncFunction("ask") { promise: Promise ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      if (hasGooglePlay(context)) Ask(context, promise).start()
      else promise.resolve(mapOf("status" to NO_PLAY))
    }
  }

  private fun hasGooglePlay(context: Context): Boolean =
    try {
      context.packageManager.getApplicationInfo(GOOGLE_PLAY, 0).enabled
    } catch (e: PackageManager.NameNotFoundException) {
      false
    }

  /** One ask: answered once, by the first of Play's answer, its refusal, its loss or the limit. */
  private class Ask(context: Context, private val promise: Promise) {
    private val answered = AtomicBoolean(false)
    private val main = Handler(Looper.getMainLooper())
    private val expire = Runnable { settle(mapOf("status" to FAILED)) }
    // The builder takes no client without both, though nothing is bought here.
    private val client = BillingClient.newBuilder(context)
      .setListener { _, _ -> }
      .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
      .build()

    fun start() {
      main.postDelayed(expire, LIMIT_MS)
      try {
        client.startConnection(
          object : BillingClientStateListener {
            override fun onBillingSetupFinished(result: BillingResult) {
              if (result.responseCode == BillingResponseCode.OK) read()
              else settle(refusal(result))
            }

            override fun onBillingServiceDisconnected() = settle(mapOf("status" to FAILED))
          },
        )
      } catch (e: RuntimeException) {
        settle(mapOf("status" to FAILED))
      }
    }

    private fun read() {
      client.getBillingConfigAsync(GetBillingConfigParams.newBuilder().build()) { result, config ->
        val country = config?.countryCode
        if (result.responseCode == BillingResponseCode.OK && country != null) {
          settle(mapOf("status" to COUNTRY, "country" to country))
        } else {
          settle(refusal(result))
        }
      }
    }

    private fun refusal(result: BillingResult): Map<String, Any?> =
      mapOf(
        "status" to when (result.responseCode) {
          BillingResponseCode.NETWORK_ERROR,
          BillingResponseCode.SERVICE_UNAVAILABLE,
          BillingResponseCode.SERVICE_DISCONNECTED,
          BillingResponseCode.ERROR -> FAILED
          else -> UNAVAILABLE
        },
      )

    private fun settle(answer: Map<String, Any?>) {
      if (!answered.compareAndSet(false, true)) return
      main.removeCallbacks(expire)
      client.endConnection()
      promise.resolve(answer)
    }
  }

  private companion object {
    const val GOOGLE_PLAY = "com.android.vending"
    const val LIMIT_MS = 5_000L
    const val COUNTRY = "country"
    const val NO_PLAY = "no_play"
    const val UNAVAILABLE = "unavailable"
    const val FAILED = "failed"
  }
}
