package app.trkr

import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/** Shared OkHttp client and request helpers for the 0.3.0 endpoints (updates, settings, undo). */
object Http {
    val client: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(20, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS)
            .writeTimeout(60, TimeUnit.SECONDS)
            .build()
    }

    /** A request to `BASE_URL + path` with the Bearer token. */
    fun request(path: String, token: String): Request.Builder =
        Request.Builder().url(BuildConfig.BASE_URL + path).header("Authorization", "Bearer $token")

    /** Accepts both `{...}` and `{ data: {...} }` envelopes: returns the object that holds [key]. */
    fun unwrap(o: JSONObject, key: String): JSONObject =
        if (o.has(key)) o else o.optJSONObject("data")?.takeIf { it.has(key) } ?: o
}
