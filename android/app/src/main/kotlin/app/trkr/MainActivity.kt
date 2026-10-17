package app.trkr

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.health.connect.client.PermissionController
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import java.io.File

class MainActivity : ComponentActivity() {
    private lateinit var webView: WebView
    private lateinit var root: FrameLayout
    private val baseUri: Uri by lazy { Uri.parse(BuildConfig.BASE_URL) }

    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var cameraUri: Uri? = null
    private var pendingAudio: PermissionRequest? = null

    private val fileLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val cb = fileCallback ?: return@registerForActivityResult
            fileCallback = null
            val uris = ArrayList<Uri>()
            val data = result.data
            if (result.resultCode == RESULT_OK) {
                val clip = data?.clipData
                if (clip != null) {
                    for (i in 0 until clip.itemCount) uris.add(clip.getItemAt(i).uri)
                } else if (data?.data != null) {
                    uris.add(data.data!!)
                } else {
                    // Camera result: the photo was written to our own file.
                    val cam = cameraUri
                    val file = cam?.let { File(cacheDir, "captures/" + it.lastPathSegment) }
                    if (cam != null && file != null && file.length() > 0) uris.add(cam)
                }
            }
            cb.onReceiveValue(uris.toTypedArray())
            cameraUri = null
        }

    private val audioLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            val req = pendingAudio ?: return@registerForActivityResult
            pendingAudio = null
            if (granted) req.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) else req.deny()
        }

    // Activity detection onboarding, one step at a time: physical activity, location, all the time.
    private val activityLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) continueActivityFlow() else {
                refreshDetection()
                Toast.makeText(this, "Physical activity is needed to notice walks and rides.", Toast.LENGTH_LONG).show()
            }
        }

    private val locationLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
            refreshDetection()
            if (Detection.hasLocationPermission(this)) continueActivityFlow()
        }

    private val backgroundLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { refreshDetection() }

    // Notification permission as one step of the detection flow (continues with location afterwards).
    private var notifAskedThisFlow = false
    private val notifFlowLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { continueActivityFlow() }

    // Notification permission on its own (the Settings toggle).
    private val notifLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (!granted) openNotificationSettings()
        }

    private var pendingGeo: Pair<String, GeolocationPermissions.Callback>? = null

    private val geoLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
            val p = pendingGeo ?: return@registerForActivityResult
            pendingGeo = null
            p.second.invoke(p.first, Detection.hasLocationPermission(this), false)
            refreshDetection()
        }

    private val healthLauncher =
        registerForActivityResult(PermissionController.createRequestPermissionResultContract()) { granted ->
            lifecycleScope.launch {
                Hc.refreshGranted(applicationContext)
                val store = Store(applicationContext)
                if (store.token != null && granted.any { it in Hc.READ_PERMISSIONS }) Sync.syncNow(applicationContext)
            }
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)

        root = FrameLayout(this).apply { setBackgroundColor(getColor(R.color.canvas)) }
        webView = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            setBackgroundColor(getColor(R.color.canvas))
        }
        root.addView(webView)
        setContentView(root)

        // Android WebView reports 0 for env(safe-area-inset-*), so pad by the system bars here.
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            v.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime.bottom))
            WindowInsetsCompat.CONSUMED
        }
        // The web app's own theme setting wins over the system one once it has told us (setTheme).
        applyTheme(
            when (getSharedPreferences("trkr_settings", MODE_PRIVATE).getString("themeMode", null)) {
                "dark" -> true
                "light" -> false
                else -> (resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK) ==
                    android.content.res.Configuration.UI_MODE_NIGHT_YES
            },
        )

        setupWebView()
        webView.addJavascriptInterface(TrkrBridge(this, webView), "TrkrAndroid")

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })

        if (savedInstanceState != null) webView.restoreState(savedInstanceState)
        val openUrl = openUrlFrom(intent)
        if (openUrl != null) webView.loadUrl(openUrl) else if (webView.url == null) webView.loadUrl(BuildConfig.BASE_URL)

        Notifier.ensureChannels(this)
        if (Store(this).token != null) {
            // Keep periodic sync alive across app updates, then pick up remote settings and updates.
            Sync.schedulePeriodic(this)
            val app = applicationContext
            Hc.scope.launch {
                try {
                    AppSettings.refresh(app)
                    ReminderScheduler.refresh(app)
                    Updater.cleanupIfCurrent(app)
                    Updater.autoUpdate(app, throttled = true)
                } catch (_: Exception) {
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        openUrlFrom(intent)?.let { webView.loadUrl(it) }
    }

    /** Notification actions pass a path on the trkr origin. Anything else is ignored. */
    private fun openUrlFrom(intent: Intent?): String? {
        val path = intent?.getStringExtra(Notifier.EXTRA_OPEN_PATH) ?: return null
        if (!path.startsWith("/") || path.startsWith("//")) return null
        intent.removeExtra(Notifier.EXTRA_OPEN_PATH)
        // Alternative to compose=1 for later: the widget can ask the web app to start voice capture.
        val voice = intent.getBooleanExtra(Notifier.EXTRA_VOICE, false)
        intent.removeExtra(Notifier.EXTRA_VOICE)
        val url = BuildConfig.BASE_URL + path
        return if (voice && !path.contains("voice=1")) url + (if (path.contains('?')) "&" else "?") + "voice=1" else url
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView() {
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            cacheMode = WebSettings.LOAD_DEFAULT
            allowFileAccess = false
            allowContentAccess = false
            setSupportZoom(false)
            userAgentString = "$userAgentString TrkrAndroid/${BuildConfig.VERSION_NAME}"
        }
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(webView, false)
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val uri = request.url
                if ((uri.scheme == "https" || uri.scheme == "http") && uri.host == baseUri.host) return false
                if (uri.scheme == "about" || uri.scheme == "data") return false
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, uri))
                } catch (_: ActivityNotFoundException) {
                    Toast.makeText(this@MainActivity, "No app can open this link.", Toast.LENGTH_SHORT).show()
                }
                return true
            }

            override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                CookieManager.getInstance().flush()
            }

            override fun onPageFinished(view: WebView, url: String) {
                CookieManager.getInstance().flush()
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (!request.isForMainFrame) return
                view.loadDataWithBaseURL(null, offlinePage(), "text/html", "utf-8", null)
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            // The Settings page reads the current location to set Home and Office.
            override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
                runOnUiThread {
                    val host = Uri.parse(origin).host
                    if (host != baseUri.host) {
                        callback.invoke(origin, false, false)
                        return@runOnUiThread
                    }
                    if (Detection.hasLocationPermission(this@MainActivity)) {
                        callback.invoke(origin, true, false)
                    } else {
                        pendingGeo?.let { it.second.invoke(it.first, false, false) }
                        pendingGeo = origin to callback
                        geoLauncher.launch(
                            arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION),
                        )
                    }
                }
            }

            override fun onGeolocationPermissionsHidePrompt() {
                pendingGeo?.let { it.second.invoke(it.first, false, false) }
                pendingGeo = null
            }

            override fun onShowFileChooser(
                view: WebView,
                callback: ValueCallback<Array<Uri>>,
                params: FileChooserParams,
            ): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                return launchChooser(params)
            }

            override fun onPermissionRequest(request: PermissionRequest) {
                runOnUiThread {
                    val fromTrkr = request.origin.host == baseUri.host
                    val wantsAudio = PermissionRequest.RESOURCE_AUDIO_CAPTURE in request.resources
                    if (!fromTrkr || !wantsAudio) {
                        request.deny()
                        return@runOnUiThread
                    }
                    if (ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.RECORD_AUDIO) ==
                        PackageManager.PERMISSION_GRANTED
                    ) {
                        request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                    } else {
                        pendingAudio?.deny()
                        pendingAudio = request
                        audioLauncher.launch(Manifest.permission.RECORD_AUDIO)
                    }
                }
            }
        }
    }

    private fun offlinePage(): String {
        val dark = (resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK) ==
            android.content.res.Configuration.UI_MODE_NIGHT_YES
        val bg = if (dark) "#151411" else "#F0EEE9"
        val fg = if (dark) "#F0EEE9" else "#141310"
        return """
            <html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
            <body style="margin:0;padding:32px;background:$bg;color:$fg;font-family:sans-serif">
            <h2>Can't reach trkr</h2>
            <p>Check your connection, then try again.</p>
            <p><a style="color:$fg;font-weight:bold" href="${BuildConfig.BASE_URL}">Try again</a></p>
            </body></html>
        """.trimIndent()
    }

    private fun launchChooser(params: WebChromeClient.FileChooserParams): Boolean {
        val accept = params.acceptTypes.filter { it.isNotBlank() }
        val imagesOnly = accept.isNotEmpty() && accept.all { it.startsWith("image/") }
        val allowsImages = accept.isEmpty() || accept.any { it.startsWith("image/") || it == "*/*" }

        val pick = Intent(Intent.ACTION_GET_CONTENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = if (imagesOnly) "image/*" else "*/*"
            if (accept.isNotEmpty() && !imagesOnly) putExtra(Intent.EXTRA_MIME_TYPES, accept.toTypedArray())
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE)
        }

        val extras = ArrayList<Intent>()
        if (allowsImages) {
            try {
                val dir = File(cacheDir, "captures").apply { mkdirs() }
                val file = File.createTempFile("photo_", ".jpg", dir)
                val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", file)
                cameraUri = uri
                extras.add(
                    Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE).apply {
                        putExtra(android.provider.MediaStore.EXTRA_OUTPUT, uri)
                        clipData = android.content.ClipData.newRawUri("", uri)
                        addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    },
                )
            } catch (_: Exception) {
                cameraUri = null
            }
        }

        val chooser = Intent(Intent.ACTION_CHOOSER).apply {
            putExtra(Intent.EXTRA_INTENT, pick)
            putExtra(Intent.EXTRA_TITLE, "Choose a photo")
            if (extras.isNotEmpty()) putExtra(Intent.EXTRA_INITIAL_INTENTS, extras.toTypedArray())
        }
        return try {
            fileLauncher.launch(chooser)
            true
        } catch (_: Exception) {
            fileCallback?.onReceiveValue(null)
            fileCallback = null
            false
        }
    }

    /**
     * Bridge entry (main thread): colours the system bars to match the web theme. The app draws edge to
     * edge, so the bars show the root background; the window colours and icon contrast follow it.
     */
    @Suppress("DEPRECATION")
    fun applyTheme(dark: Boolean) {
        val bg = Color.parseColor(if (dark) "#151411" else "#F0EEE9")
        root.setBackgroundColor(bg)
        webView.setBackgroundColor(bg)
        window.statusBarColor = bg
        window.navigationBarColor = bg
        WindowCompat.getInsetsController(window, root).apply {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
    }

    /** Remembers the web theme so the next start paints the right colours before the page loads. */
    fun setThemeMode(mode: String) {
        getSharedPreferences("trkr_settings", MODE_PRIVATE).edit().putString("themeMode", mode).apply()
        applyTheme(mode == "dark")
    }

    // Called from the bridge on the main thread.
    fun requestHealthPermissions() {
        if (!Hc.available(this)) {
            Toast.makeText(this, "Health Connect is not available on this phone.", Toast.LENGTH_LONG).show()
            return
        }
        healthLauncher.launch(Hc.ALL_PERMISSIONS)
    }

    /** Registers transitions in the background when the permission is there. */
    private fun refreshDetection() {
        if (Detection.hasActivityPermission(this)) Hc.scope.launch { Detection.register(applicationContext) }
    }

    /** Bridge entry: walks Physical activity, then Location, then "Allow all the time". */
    fun startActivityPermissionFlow() {
        notifAskedThisFlow = false
        continueActivityFlow()
    }

    /** Bridge entry for the notifications toggle. */
    fun requestNotifications() {
        if (Notifier.canNotify(this)) {
            Toast.makeText(this, "Notifications are on.", Toast.LENGTH_SHORT).show()
            return
        }
        val canAsk = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !Notifier.hasPermission(this)
        if (canAsk && (!Notifier.askedPermission(this) || shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))) {
            Notifier.setAskedPermission(this)
            notifLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            openNotificationSettings()
        }
    }

    private fun openNotificationSettings() {
        try {
            startActivity(Notifier.notificationSettingsIntent(this))
        } catch (_: Exception) {
            openAppSettings()
        }
    }

    /** "Install unknown apps" for trkr, needed once before it can update itself. */
    fun openInstallPermission() {
        try {
            startActivity(Notifier.installPermissionIntent(this))
            Toast.makeText(this, "Allow trkr to install updates, then tap Update again.", Toast.LENGTH_LONG).show()
        } catch (_: Exception) {
            openAppSettings()
        }
    }

    private fun continueActivityFlow() {
        if (!Detection.hasActivityPermission(this)) {
            activityLauncher.launch(Manifest.permission.ACTIVITY_RECOGNITION)
            return
        }
        refreshDetection()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !notifAskedThisFlow && !Notifier.hasPermission(this)) {
            notifAskedThisFlow = true
            Notifier.setAskedPermission(this)
            notifFlowLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            return
        }
        if (!Detection.hasLocationPermission(this)) {
            locationLauncher.launch(
                arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION),
            )
            return
        }
        if (!Detection.hasBackgroundLocation(this)) {
            AlertDialog.Builder(this)
                .setTitle("Location all the time")
                .setMessage(
                    "To notice walks and rides while trkr is closed, Android needs location set to " +
                        "\"Allow all the time\". On the next screen, open Location and choose that option.",
                )
                .setPositiveButton("Continue") { _, _ -> requestBackgroundLocation() }
                .setNegativeButton("Not now", null)
                .show()
            return
        }
        Toast.makeText(this, "Activity detection is on.", Toast.LENGTH_SHORT).show()
    }

    private fun requestBackgroundLocation() {
        val movement = MovementStore(this)
        // Android 11+ sends the user to the app's location settings; after the first ask go there directly.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && movement.backgroundAsked) {
            openAppSettings()
            return
        }
        movement.backgroundAsked = true
        backgroundLauncher.launch(Manifest.permission.ACCESS_BACKGROUND_LOCATION)
    }

    private fun openAppSettings() {
        try {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
        } catch (_: Exception) {
            Toast.makeText(this, "Open Settings, Apps, trkr, Permissions, Location.", Toast.LENGTH_LONG).show()
        }
    }

    /** Battery optimisation exemption: ColorOS and OxygenOS stop background work without it. */
    @SuppressLint("BatteryLife")
    fun openBatterySettings() {
        val pm = getSystemService(POWER_SERVICE) as PowerManager
        if (pm.isIgnoringBatteryOptimizations(packageName)) {
            Toast.makeText(this, "Battery is already unrestricted for trkr.", Toast.LENGTH_SHORT).show()
            openAppSettings()
            return
        }
        try {
            startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName")))
        } catch (_: Exception) {
            openAppSettings()
        }
    }

    fun refreshGrantedAsync() {
        Hc.scope.launch { Hc.refreshGranted(applicationContext) }
    }

    override fun onStart() {
        super.onStart()
        AppState.foreground = true
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        refreshGrantedAsync()
        refreshDetection()
    }

    override fun onPause() {
        CookieManager.getInstance().flush()
        webView.onPause()
        super.onPause()
    }

    override fun onStop() {
        AppState.foreground = false
        CookieManager.getInstance().flush()
        super.onStop()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onDestroy() {
        root.removeView(webView)
        webView.destroy()
        super.onDestroy()
    }
}
