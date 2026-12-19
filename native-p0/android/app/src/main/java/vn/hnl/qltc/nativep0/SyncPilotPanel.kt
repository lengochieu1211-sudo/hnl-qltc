package vn.hnl.qltc.nativep0

import android.app.Activity
import android.content.ContentValues
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.text.InputType
import android.widget.*
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.Proxy
import java.net.URL
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

/** Disposable loopback TEST only. Never reads or writes ProjectDb. */
internal class SyncPilotPanel(private val activity: Activity) {
    private val pilotQuantity = Regex("^(0|[1-9][0-9]{0,8})(\\.[0-9]{1,4})?$")
    private data class Snapshot(val quantity: String, val revision: Long)
    private data class Draft(val id: String, val quantity: String, val base: Long, val conflict: Boolean)
    private val db = object : SQLiteOpenHelper(activity, "hnl-loopback-pilot.db", null, 1) {
        override fun onCreate(db: SQLiteDatabase) {
            db.execSQL("CREATE TABLE state(id INTEGER PRIMARY KEY CHECK(id=1),qty TEXT NOT NULL,rev INTEGER NOT NULL)")
            db.execSQL("CREATE TABLE draft(id INTEGER PRIMARY KEY CHECK(id=1),op TEXT NOT NULL,qty TEXT NOT NULL,base INTEGER NOT NULL,conflict INTEGER NOT NULL)")
        }
        override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = error("Unsupported pilot DB migration")
    }
    private val worker = Executors.newSingleThreadScheduledExecutor()
    @Volatile private var foreground = false
    @Volatile private var opened = false
    private var polling: ScheduledFuture<*>? = null
    private var status: TextView? = null
    private var input: EditText? = null
    private var save: Button? = null
    private var keep: Button? = null
    private var discard: Button? = null

    fun view() = LinearLayout(activity).apply {
        orientation = LinearLayout.VERTICAL
        addView(TextView(activity).apply { text = "Đồng bộ mẫu · P1 TEST"; textSize = 17f })
        addView(TextView(activity).apply { text = "Chỉ dữ liệu mẫu qua ADB. Không kết nối hệ thống thật."; textSize = 13f })
        addView(Button(activity).apply {
            text = if (opened) "Đóng đồng bộ mẫu" else "Mở đồng bộ mẫu"
            isAllCaps = false
            setOnClickListener {
                opened = !opened
                text = if (opened) "Đóng đồng bộ mẫu" else "Mở đồng bộ mẫu"
                if (opened) schedule() else pause()
                submit { publish(if (opened) "Đang kiểm tra cầu nối TEST…" else "Đã dừng đồng bộ mẫu") }
            }
        })
        status = TextView(activity).also { addView(it) }
        val editor = EditText(activity).apply {
            hint = "Khối lượng mẫu (m²)"
            contentDescription = "Khối lượng đồng bộ mẫu"
            inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL
            setSingleLine(true)
        }
        input = editor
        addView(editor)
        save = action("Lưu bản nháp mẫu") {
            val qty = Domain.canonicalQuantity(editor.text.toString())?.takeIf(pilotQuantity::matches)
            if (qty == null) editor.error = "Nhập số không âm, tối đa 9 chữ số và 4 số lẻ"
            else submit {
                val confirmed = state()
                if (confirmed != null && draft() == null) insert(qty, confirmed.revision)
                publish("Đã lưu nháp trên thiết bị")
                tick()
            }
        }
        keep = action("Gửi lại nháp theo bản máy chủ") { resolve(true) }
        discard = action("Bỏ nháp và dùng bản máy chủ") { resolve(false) }
        show(null, null, "Đang đọc dữ liệu mẫu…")
        submit { publish("Dữ liệu đã lưu trên thiết bị") }
    }
    private fun LinearLayout.action(label: String, fn: () -> Unit) = Button(activity).apply {
        text = label; isAllCaps = false; isEnabled = false; setOnClickListener { fn() }; addView(this)
    }
    fun start() { foreground = true; schedule() }
    private fun schedule() {
        if (!foreground || !opened || polling != null) return
        polling = worker.scheduleWithFixedDelay({ guarded { tick() } }, 0, 3, TimeUnit.SECONDS)
    }
    private fun pause() { polling?.cancel(false); polling = null }
    fun exitTab() { opened = false; pause() }
    fun stop() { foreground = false; pause() }
    fun close() {
        stop()
        worker.execute { db.close() }
        worker.shutdown()
    }
    private fun submit(block: () -> Unit) { if (!worker.isShutdown) worker.execute { guarded(block) } }
    private fun guarded(block: () -> Unit) {
        try { block() } catch (_: Exception) { try { publish("Không kết nối được cầu nối TEST; bản nháp đã lưu không bị xóa.") } catch (_: Exception) {} }
    }
    private fun values(vararg pairs: Pair<String, Any>) = ContentValues().apply {
        for ((k, v) in pairs) when (v) { is String -> put(k, v); is Long -> put(k, v); is Int -> put(k,v); else -> error("Unexpected value") }
    }
    private fun state() = db.readableDatabase.rawQuery("SELECT qty,rev FROM state WHERE id=1", null).use {
        if (it.moveToFirst()) Snapshot(it.getString(0), it.getLong(1)) else null
    }
    private fun draft() = db.readableDatabase.rawQuery("SELECT op,qty,base,conflict FROM draft WHERE id=1", null).use {
        if (it.moveToFirst()) Draft(it.getString(0), it.getString(1), it.getLong(2), it.getInt(3) != 0) else null
    }
    private fun insert(qty: String, revision: Long) {
        db.writableDatabase.insertOrThrow("draft", null, values("id" to 1,"op" to UUID.randomUUID().toString(),"qty" to qty,"base" to revision,"conflict" to 0))
    }
    private fun server(snapshot: Snapshot) {
        if (snapshot.revision >= (state()?.revision ?: 0L)) db.writableDatabase.replaceOrThrow("state", null,
            values("id" to 1,"qty" to snapshot.quantity,"rev" to snapshot.revision))
    }
    private fun transaction(block: () -> Unit) {
        val data = db.writableDatabase
        data.beginTransaction()
        try { block(); data.setTransactionSuccessful() } finally { data.endTransaction() }
    }
    private fun resolve(keepLocal: Boolean) {
        android.app.AlertDialog.Builder(activity).setMessage(if (keepLocal)
            "Gửi lại bản nháp theo phiên bản máy chủ đang thấy?" else "Bỏ bản nháp mẫu trên thiết bị?")
            .setNegativeButton("Hủy", null).setPositiveButton("Xác nhận") { _, _ -> submit {
                val old = draft()
                val confirmed = state()
                if (old?.conflict == true && confirmed != null) transaction {
                    db.writableDatabase.delete("draft","id=1",null)
                    if (keepLocal) insert(old.quantity,confirmed.revision)
                }
                tick()
            } }.show()
    }
    private fun request(d: Draft?): Pair<Int, JSONObject?> {
        val connection = URL("http://127.0.0.1:4818/v1/quantity").openConnection(Proxy.NO_PROXY) as HttpURLConnection
        try {
            connection.instanceFollowRedirects = false
            connection.setRequestProperty("X-HNL-Pilot-Client", "android")
            connection.setRequestProperty("Connection", "close")
            connection.connectTimeout = 1200
            connection.readTimeout = 1600
            if (d != null) {
                connection.requestMethod = "POST"
                connection.doOutput = true
                connection.setRequestProperty("Content-Type","application/json")
                val bytes = JSONObject().put("opId", d.id).put("baseRevision",d.base).put("quantity",d.quantity).toString().toByteArray(Charsets.UTF_8)
                connection.setFixedLengthStreamingMode(bytes.size)
                connection.outputStream.use { it.write(bytes) }
            }
            val code = connection.responseCode
            if (code != 200 && code != 409) return code to null
            val body = (if (code == 200) connection.inputStream else connection.errorStream).use { it.readNBytesCompat() }
            return code to JSONObject(body)
        } finally { connection.disconnect() }
    }
    private fun java.io.InputStream.readNBytesCompat(): String {
        val result = java.io.ByteArrayOutputStream()
        val buf = ByteArray(1024)
        while (true) {
            val count = read(buf)
            if (count < 0) break
            check(result.size() + count <= 4096)
            result.write(buf,0,count)
        }
        return result.toString("UTF-8")
    }
    private fun snapshot(obj: JSONObject): Snapshot {
        val qty=obj.get("quantity") as String
        val revision=obj.getLong("revision")
        check(pilotQuantity.matches(qty) && Domain.canonicalQuantity(qty)==qty && obj.getString("unit")=="m²" && revision>0)
        return Snapshot(qty,revision)
    }
    private fun tick() {
        if (!opened || !foreground) return
        val pending = draft()
        val going = pending?.takeUnless { it.conflict }
        if (!opened || !foreground) return
        val (code, body) = request(going)
        if (code == 403) { publish("Không có quyền TEST; bản nháp được giữ."); return }
        if (body == null) { publish("Cầu nối TEST trả lỗi HTTP $code; bản nháp được giữ."); return }
        if (going == null) {
            if (code != 200) { publish("Phản hồi TEST không hợp lệ."); return }
            server(snapshot(body))
        } else {
            val confirmed = snapshot(body.getJSONObject("snapshot"))
            val outcome = body.getString("outcome")
            if (code == 200 && outcome in listOf("applied","duplicate") && confirmed.revision == going.base + 1 && confirmed.quantity == going.quantity) transaction {
                server(confirmed)
                db.writableDatabase.delete("draft","op=?",arrayOf(going.id))
            } else if (code == 409 && outcome == "conflict" && confirmed.revision > going.base) transaction {
                server(confirmed)
                db.writableDatabase.update("draft",values("conflict" to 1),"op=?",arrayOf(going.id))
            } else { publish("Không xác minh được phản hồi TEST; bản nháp được giữ."); return }
        }
        publish("Đã kết nối cầu nối TEST")
    }
    private fun publish(message: String) {
        val confirmed = state()
        val pending = draft()
        activity.runOnUiThread { if (!activity.isDestroyed) show(confirmed,pending,message) }
    }
    private fun show(confirmed: Snapshot?, pending: Draft?, message: String) {
        status?.text = buildString {
            append(message)
            confirmed?.let { append("\nMáy chủ: ${it.quantity} m² (phiên bản ${it.revision})") }
            pending?.let { append("\nNháp: ${it.quantity} m² · ${if(it.conflict) "Có xung đột" else "Chờ đồng bộ"}") }
        }
        save?.isEnabled = confirmed != null && pending == null
        input?.isEnabled = confirmed != null && pending == null
        for (button in listOf(keep,discard)) {
            button?.visibility = if (pending?.conflict == true) android.view.View.VISIBLE else android.view.View.GONE
            button?.isEnabled = pending?.conflict == true
        }
    }
}
