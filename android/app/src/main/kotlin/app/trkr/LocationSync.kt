package app.trkr

import android.content.Context
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException

/** Uploads the location queue to POST /api/ingest/locations (docs/ANDROID.md, "Location history"). */
object LocationSync {
    private const val BATCH = 2000
    private const val MAX_BATCHES_PER_RUN = 10

    /**
     * Sends queued points oldest first in batches of up to 2000 and removes each batch only after an
     * HTTP 2xx. With the remote setting off (or no token) the queue is cleared instead. Throws
     * [TokenRejectedException] on 401 and [IOException] on network or 5xx errors; a 4xx other than
     * 408 or 429 leaves the points queued and stops this run (the 20,000 cap bounds the queue).
     */
    fun flush(ctx: Context) {
        val app = ctx.applicationContext
        val store = Store(app)
        val token = store.token
        if (token == null || !AppSettings.current(app).locationHistory) {
            if (LocationQueue.count(app) > 0) LocationQueue.clear(app)
            return
        }
        repeat(MAX_BATCHES_PER_RUN) {
            val batch = LocationQueue.peek(app, BATCH)
            if (batch.isEmpty()) return
            val code = post(token, store.deviceId, batch.map { it.second })
            if (code == 401) throw TokenRejectedException()
            if (code in 200..299) {
                LocationQueue.remove(app, batch.map { it.first })
                LocationQueue.markUploaded(app)
            } else if (code in 400..499 && code != 408 && code != 429) {
                return
            } else {
                throw ServerException(code, "Locations upload answered $code")
            }
            if (batch.size < BATCH) return
        }
    }

    /** Returns the HTTP status. */
    private fun post(token: String, deviceId: String, points: List<JSONObject>): Int {
        val body = JSONObject().put("deviceId", deviceId).put("points", JSONArray(points)).toString()
        val req = Http.request("/api/ingest/locations", token)
            .post(body.toRequestBody("application/json".toMediaType()))
            .build()
        Http.client.newCall(req).execute().use { return it.code }
    }
}
