package vn.hnl.qltc.nativep0

import android.app.Activity
import android.app.Instrumentation
import android.content.Context
import android.content.pm.PackageManager
import android.os.Bundle
import org.json.JSONObject

/** Platform-only smoke runner for disposable emulators. No app/remote network is used. */
class P0Instrumentation : Instrumentation() {
    private var phase = ""

    override fun onCreate(arguments: Bundle?) {
        super.onCreate(arguments)
        phase = arguments?.getString("phase").orEmpty()
        start()
    }

    @Suppress("DEPRECATION")
    override fun onStart() {
        super.onStart()
        val report = Bundle()
        var result = Activity.RESULT_CANCELED
        try {
            val ctx = targetContext
            check(ctx.packageName == "vn.hnl.qltc.nativep0")
            val permissions = ctx.packageManager.getPackageInfo(ctx.packageName, PackageManager.GET_PERMISSIONS)
                .requestedPermissions.orEmpty()
            check("android.permission.INTERNET" !in permissions)
            val before = when (phase) {
                "initial" -> "12"
                "resume" -> "13.5"
                else -> error("Expected phase=initial or phase=resume")
            }
            ProjectDb(ctx).use { db ->
                val project = db.readProject()
                check(project.id == "p0-demo" && project.rooms.size == 2)
                val stage = project.rooms[0].items[0]
                check(stage.quantity == before)
                val totals = Domain.rollup(project.rooms)
                check(totals.unresolved == 1)
                check(totals.totals.any { it.main == "Trần chính" && it.unit == "m²" && it.quantity == if (phase == "initial") "20" else "21.5" })
                check(totals.totals.any { it.main == "Trần chính" && it.unit == "Bộ" && it.quantity == "3" })
                if (phase == "initial") db.saveStage(project.rooms[0].id, stage.copy(quantity = "13.5"))
                val utf8 = db.exportJson().toByteArray(Charsets.UTF_8)
                check(utf8.size > 100)
                ctx.openFileOutput("p0-smoke-export.json", Context.MODE_PRIVATE).use { it.write(utf8) }
                val json = ctx.openFileInput("p0-smoke-export.json").use { JSONObject(it.readBytes().toString(Charsets.UTF_8)) }
                check(json.getString("format") == "hnl-qltc-native-p0" && json.getInt("version") == 1)
                check(json.getJSONObject("project").getString("name") == "Công trình thử offline")
                val first = json.getJSONArray("rooms").getJSONObject(0).getJSONArray("items").getJSONObject(0)
                check(first.get("quantity") is String && first.getString("quantity") == "13.5")
                val missing = json.getJSONArray("rooms").getJSONObject(1).getJSONArray("items").getJSONObject(1)
                check(missing.get("unit") is String && missing.getString("unit") == "" && missing.getString("quantity") == "5")
            }
            report.putString("stream", "\nPASS native Android SQLite/UTF-8 JSON phase=$phase\n")
            result = Activity.RESULT_OK
        } catch (failure: Throwable) {
            report.putString("stream", "\nFAIL native Android P0: ${failure.stackTraceToString()}\n")
        }
        finish(result,report)
    }
}
