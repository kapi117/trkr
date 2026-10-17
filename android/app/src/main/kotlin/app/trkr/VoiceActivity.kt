package app.trkr

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.speech.RecognizerIntent
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts

/**
 * Translucent, UI-less entry for the widget mic. Starts the system speech dialog and hands the
 * recognised text to [Assistant]. Not connected: opens Settings. No speech recogniser: opens the chat.
 */
class VoiceActivity : ComponentActivity() {
    private val speech = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val text = if (result.resultCode == RESULT_OK) {
            result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()?.trim()
        } else {
            null
        }
        if (!text.isNullOrEmpty()) Assistant.send(applicationContext, text)
        finish()
    }

    private val notifPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        startSpeech()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // After a rotation or process restart the speech result is delivered to the callback above.
        if (savedInstanceState != null) return

        if (Store(this).token == null) {
            openApp(Notifier.settingsIntent(this))
            return
        }
        Notifier.ensureChannels(this)
        // The reply arrives as a notification, so ask for the permission once up front.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !Notifier.hasPermission(this) && !Notifier.askedPermission(this)) {
            Notifier.setAskedPermission(this)
            notifPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            startSpeech()
        }
    }

    private fun startSpeech() {
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-GB")
            .putExtra(RecognizerIntent.EXTRA_PROMPT, getString(R.string.voice_prompt))
            .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
        try {
            speech.launch(intent)
        } catch (_: ActivityNotFoundException) {
            openApp(Notifier.composeIntent(this))
        } catch (_: SecurityException) {
            openApp(Notifier.composeIntent(this))
        }
    }

    private fun openApp(intent: Intent) {
        startActivity(intent)
        finish()
    }
}
