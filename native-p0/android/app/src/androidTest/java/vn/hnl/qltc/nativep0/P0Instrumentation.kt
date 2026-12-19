package vn.hnl.qltc.nativep0

import android.app.Activity
import android.app.Instrumentation
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.os.SystemClock
import android.view.accessibility.AccessibilityNodeInfo
import org.json.JSONObject

/** Platform-only smoke runner for disposable emulators. No app/remote network is used. */
class P0Instrumentation : Instrumentation() {
    private var phase = ""

    override fun onCreate(arguments: Bundle?) {
        super.onCreate(arguments)
        phase = arguments?.getString("phase").orEmpty()
        start()
    }

    private fun visibleNodes(root: AccessibilityNodeInfo?): Sequence<AccessibilityNodeInfo> = sequence {
        if (root == null) return@sequence
        if (root.isVisibleToUser) yield(root)
        for (i in 0 until root.childCount) yieldAll(visibleNodes(root.getChild(i)))
    }

    private fun visibleLabel(label: String) = visibleNodes(uiAutomation.rootInActiveWindow).firstOrNull {
        it.text?.toString() == label || it.contentDescription?.toString() == label
    }

    private fun nodeWithLabel(label: String, timeoutMillis: Long = 5_000): AccessibilityNodeInfo {
        val until = SystemClock.elapsedRealtime() + timeoutMillis
        do {
            visibleLabel(label)?.let { return it }
            SystemClock.sleep(60)
        } while (SystemClock.elapsedRealtime() < until)
        val visible = visibleNodes(uiAutomation.rootInActiveWindow).mapNotNull { it.text?.toString() }.toList()
        error("Visible Android UI label not found: $label. Current visible labels: $visible")
    }

    private fun scrollToMenuLabel(label: String) {
        repeat(16) {
            if (visibleLabel(label) != null) return
            val scroller = visibleNodes(uiAutomation.rootInActiveWindow).firstOrNull {
                it.actionList.any { action -> action.id == AccessibilityNodeInfo.ACTION_SCROLL_FORWARD }
            } ?: return@repeat
            scroller.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)
            SystemClock.sleep(200)
        }
    }

    private fun clickLabel(label: String) {
        var element: AccessibilityNodeInfo? = nodeWithLabel(label)
        while (element != null) {
            if (element.isClickable && element.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return
            element = element.parent
        }
        error("Android UI control did not respond: $label")
    }

    private fun verifyNativeNavigation(ctx: Context) {
        val activity = startActivitySync(Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        try {
            nodeWithLabel("Khối lượng")
            clickLabel("Mở danh mục")
            nodeWithLabel("Danh mục HNL QLTC")
            clickLabel("Tổng quan")
            nodeWithLabel("Chưa có trên bản cài TEST")
            clickLabel("Về Khối lượng")
            nodeWithLabel("Khối lượng")
            // A real control from the existing working Native screen, not a mock placeholder.
            nodeWithLabel("Xuất JSON mẫu")
            clickLabel("Mở danh mục")
            nodeWithLabel("Danh mục HNL QLTC")
            scrollToMenuLabel("Hướng dẫn")
            clickLabel("Hướng dẫn")
            nodeWithLabel("Hướng dẫn")
            nodeWithLabel("Chưa có trên bản cài TEST")
            clickLabel("Về Khối lượng")
            nodeWithLabel("Xuất JSON mẫu")
        } finally {
            runOnMainSync { activity.finish() }
            waitForIdleSync()
        }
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
            if (phase == "initial") verifyNativeNavigation(ctx)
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
            report.putString("stream", "\nPASS native Android SQLite/UTF-8 JSON phase=$phase\n" +
                if (phase == "initial") "PASS native Android shell opens, placeholder and working Khối lượng navigation\n" else "")
            result = Activity.RESULT_OK
        } catch (failure: Throwable) {
            report.putString("stream", "\nFAIL native Android P0: ${failure.stackTraceToString()}\n")
        }
        finish(result,report)
    }
}
