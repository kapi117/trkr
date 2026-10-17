package app.trkr

import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

class TokenRejectedException : IOException("Token rejected (401)")

class ServerException(val code: Int, message: String) : IOException(message)

/** POSTs batches to the trkr ingest endpoint described in docs/ANDROID.md. */
class Uploader(private val token: String, private val deviceId: String) {
    var recordsSent = 0
        private set
    var deletedSent = 0
        private set

    fun send(records: List<JSONObject>, daily: List<JSONObject>, deleted: List<JSONObject>) {
        val body = JSONObject()
            .put("deviceId", deviceId)
            .put("appVersion", BuildConfig.VERSION_NAME)
            .put("records", JSONArray(records))
            .put("daily", JSONArray(daily))
            .put("deleted", JSONArray(deleted))
            .toString()

        val conn = (URL(BuildConfig.BASE_URL + "/api/ingest/health-connect").openConnection() as HttpURLConnection)
        try {
            conn.requestMethod = "POST"
            conn.connectTimeout = 20_000
            conn.readTimeout = 60_000
            conn.doOutput = true
            conn.setRequestProperty("Authorization", "Bearer $token")
            conn.setRequestProperty("Content-Type", "application/json")
            conn.setRequestProperty("Accept", "application/json")
            conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            val code = conn.responseCode
            if (code == 401) throw TokenRejectedException()
            if (code !in 200..299) {
                val msg = (conn.errorStream ?: conn.inputStream)?.bufferedReader()?.use { it.readText() }.orEmpty()
                throw ServerException(code, "Server answered $code ${msg.take(160)}".trim())
            }
            conn.inputStream.close()
            recordsSent += records.size
            deletedSent += deleted.size
        } finally {
            conn.disconnect()
        }
    }
}

/** Collects records and deletions and flushes them in batches of at most [LIMIT] items. */
class Sink(private val uploader: Uploader) {
    private val records = ArrayList<JSONObject>()
    private val deleted = ArrayList<JSONObject>()

    fun add(record: JSONObject) {
        records.add(record)
        if (records.size >= LIMIT) flush()
    }

    fun delete(type: String, id: String) {
        deleted.add(JSONObject().put("type", type).put("id", id))
        if (deleted.size >= LIMIT) flush()
    }

    fun flush() {
        if (records.isEmpty() && deleted.isEmpty()) return
        uploader.send(records.toList(), emptyList(), deleted.toList())
        records.clear()
        deleted.clear()
    }

    /** Daily aggregates go last, in batches too. */
    fun sendDaily(daily: List<JSONObject>) {
        flush()
        daily.chunked(LIMIT).forEach { uploader.send(emptyList(), it, emptyList()) }
    }

    companion object {
        const val LIMIT = 300
    }
}
