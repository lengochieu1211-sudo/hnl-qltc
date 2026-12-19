package vn.hnl.qltc.nativep0

import android.app.Activity
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.text.InputFilter
import android.text.InputType
import android.view.View
import android.view.WindowInsets
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Spinner
import android.widget.TextView
import android.widget.Toast

class MainActivity : Activity() {
    private var pilot: SyncPilotPanel? = null
    private lateinit var db: ProjectDb
    private lateinit var root: ScrollView
    private lateinit var body: LinearLayout
    private enum class Section(val label: String) {
        OVERVIEW("Tổng quan"), PROJECT("Công trình"), FLOOR("Mặt bằng"), QUANTITY("Khối lượng"),
        HIGHLIGHT("Highlight"), CREW("Quân số"), STOCK("Kho vật tư"), DEMAND("Nhu cầu vật tư"),
        DEFECT("Defect"), PHOTOS("Thư viện ảnh"), TRASH("Thùng rác"), REPORT("Báo cáo"),
        CHAT("Chat"), AI("HNL AI"), SETTINGS("Cài đặt"),
        ACCOUNTS("Quản lý tài khoản và phân quyền"), HELP("Hướng dẫn")
    }

    private var section = Section.QUANTITY
    private var selectedRoomId: String? = null
    private var transientStatus = ""
    private val foreground = Color.rgb(22, 37, 61)
    private val dim = Color.rgb(75, 95, 123)
    private val primary = Color.rgb(29, 68, 160)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        db = ProjectDb(this)
        @Suppress("DEPRECATION")
        val metadata = packageManager.getApplicationInfo(packageName, android.content.pm.PackageManager.GET_META_DATA).metaData
        if (packageName == "vn.hnl.qltc.nativep0.syncpilot" && metadata?.getBoolean("hnl.loopbackPilot") == true) {
            pilot = SyncPilotPanel(this)
        }
        selectedRoomId = savedInstanceState?.getString("room_id")
        section = Section.values().firstOrNull { it.name == savedInstanceState?.getString("section") }
            ?: Section.QUANTITY
        root = ScrollView(this).apply {
            isFillViewport = true
            setBackgroundColor(Color.rgb(243,246,251))
        }
        body = column(16)
        root.addView(body)
        if (Build.VERSION.SDK_INT >= 35) {
            root.setOnApplyWindowInsetsListener { view, insets ->
                val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
                insets
            }
        }
        setContentView(root)
        render()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString("room_id", selectedRoomId)
        outState.putString("section", section.name)
    }

    override fun onStart() { super.onStart(); pilot?.start() }
    override fun onStop() { pilot?.stop(); super.onStop() }

    override fun onDestroy() {
        pilot?.close()
        db.close()
        super.onDestroy()
    }

    private fun dp(value: Int) = (value * resources.displayMetrics.density + 0.5f).toInt()
    private fun column(inset: Int = 0) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(inset), dp(inset), dp(inset), dp(inset))
    }

    private fun round(fill: Int, stroke: Int? = null) = GradientDrawable().apply {
        setColor(fill)
        cornerRadius = dp(14).toFloat()
        if (stroke != null) setStroke(dp(1), stroke)
    }

    private fun text(value: String, size: Float = 15f, bold: Boolean = false, color: Int = foreground) = TextView(this).apply {
        this.text = value
        this.textSize = size
        setTextColor(color)
        if (bold) setTypeface(typeface, Typeface.BOLD)
        setPadding(0, dp(3), 0, dp(3))
    }

    private fun stack(parent: LinearLayout, view: View, top: Int = 0) {
        parent.addView(view, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
            topMargin = dp(top)
        })
    }

    private fun button(caption: String, action: () -> Unit) = Button(this).apply {
        text = caption
        isAllCaps = false
        setTextColor(primary)
        minHeight = dp(48)
        setOnClickListener { action() }
    }

    private fun card(parent: LinearLayout, top: Int = 12): LinearLayout = column(12).also {
        it.background = round(Color.WHITE, Color.rgb(216,225,238))
        stack(parent, it, top)
    }

    private fun navigate(next: Section) {
        if (section == next) return
        pilot?.exitTab()
        section = next
        render()
        root.scrollTo(0, 0)
    }

    private fun showNavigation() {
        val choices = column(12)
        val scroll = ScrollView(this).apply {
            clipToPadding = false
            isFocusable = true
            addView(choices)
        }
        val dialog = AlertDialog.Builder(this)
            .setTitle("Danh mục HNL QLTC")
            .setView(scroll)
            .setNegativeButton("Đóng", null)
            .create()
        for (option in Section.values()) {
            stack(choices, button(option.label) {
                dialog.dismiss()
                navigate(option)
            }.apply {
                gravity = android.view.Gravity.START or android.view.Gravity.CENTER_VERTICAL
                isSelected = option == section
                if (isSelected) {
                    background = round(Color.rgb(223, 234, 255))
                    if (Build.VERSION.SDK_INT >= 30) stateDescription = "Đang mở"
                }
                setPadding(dp(16), dp(8), dp(16), dp(8))
            }, 2)
        }
        dialog.show()
    }

    @Deprecated("Framework-only TEST navigation on API 23+.")
    override fun onBackPressed() {
        if (section != Section.QUANTITY) navigate(Section.QUANTITY)
        else super.onBackPressed()
    }

    private fun displayAmount(value: String) = value.replace('.', ',')

    private fun render(keepPosition: Boolean = false) {
        val oldY = root.scrollY
        body.removeAllViews()
        stack(body, text("HNL QLTC Native TEST", 23f, true, primary))
        stack(body, text("Ngoại tuyến · Dữ liệu mẫu · Chỉ lưu trên thiết bị", 13f, color = dim))
        stack(body, button("Mở danh mục") { showNavigation() }, 5)
        stack(body, text(section.label, 20f, true).apply {
            if (Build.VERSION.SDK_INT >= 28) isAccessibilityHeading = true
        }, 7)
        if (section != Section.QUANTITY) {
            val notice = card(body)
            stack(notice, text("Chưa có trên bản cài TEST", 17f, true))
            stack(notice, text("Mục này mới có trong danh mục. Bản TEST hiện chỉ sử dụng được Khối lượng.", 14f, color = dim), 5)
            stack(notice, button("Về Khối lượng") { navigate(Section.QUANTITY) }, 6)
            return
        }

        pilot?.let { stack(card(body), it.view()) }
        val project = db.readProject()
        val selected = project.rooms.firstOrNull { it.id == selectedRoomId } ?: project.rooms.first()
        selectedRoomId = selected.id
        stack(body, text(project.name, 16f, true), 3)
        if (transientStatus.isNotEmpty()) stack(body, text(transientStatus, 14f, true, Color.rgb(14,111,77)), 4)
        stack(body, button("Xuất JSON mẫu") { launchExport() }, 5)

        val summaryCard = card(body)
        stack(summaryCard, text("Tổng KL hạng mục con", 17f, true))
        val summary = Domain.rollup(project.rooms)
        for (group in summary.totals) {
            val section = text("${group.main} · ${group.child}: ${displayAmount(group.quantity)} ${group.unit}", size = 15f)
            stack(summaryCard, section, 4)
        }
        if (summary.unresolved > 0) stack(summaryCard,
            text("${summary.unresolved} dòng chưa cộng: chưa xác định ĐVT hoặc dữ liệu không thống nhất.", 14f, color = Color.rgb(132,76,10)), 5)

        stack(body, text("Căn / Phòng", 18f, true), 12)
        val nav = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        for (room in project.rooms) {
            val item = button(room.name) {
                selectedRoomId = room.id
                transientStatus = ""
                render(keepPosition = true)
            }
            item.isSelected = room.id == selected.id
            item.contentDescription = "Chọn phòng ${room.name}"
            nav.addView(item, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        }
        stack(body, nav)
        stack(body, text("Đang xem phòng ${selected.name}", 14f, bold = true, color = dim), 4)
        for (row in selected.items) {
            val panel = card(body, 8)
            stack(panel, text(row.main, 13f, color = dim))
            stack(panel, text(row.child, 17f, true))
            val unit = Domain.canonicalUnit(row.unit)
            stack(panel, text("${displayAmount(row.quantity)} ${unit ?: "· Chưa rõ ĐVT"}", 15f))
            val edit = button("Sửa hạng mục con") { showStageEditor(selected, row) }
            edit.contentDescription = "Sửa hạng mục con ${row.id}"
            stack(panel, edit)
        }
        stack(body, text("Bản TEST không đăng nhập, không đồng bộ và không kết nối máy chủ. Chỉ dùng dữ liệu mẫu.", 12f, color = dim), 14)
        if (keepPosition) root.post { root.scrollTo(0, oldY) }
    }

    private fun showStageEditor(room: RoomRow, stage: Stage) {
        val fields = column(18)
        val main = editor("Tên hạng mục chính", stage.main, 80)
        val child = editor("Tên hạng mục con", stage.child, 80)
        val amount = editor("Khối lượng", stage.quantity, 19).apply {
            inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL
        }
        stack(fields, text("Hạng mục chính", 14f))
        stack(fields, main)
        stack(fields, text("Hạng mục con", 14f), 6)
        stack(fields, child)
        stack(fields, text("Khối lượng", 14f), 6)
        stack(fields, amount)
        stack(fields, text("ĐVT (không tự quy đổi số lượng khi chọn ĐVT)", 14f), 6)
        val units = listOf("Chưa rõ ĐVT") + Domain.supportedUnits
        val unitPicker = Spinner(this).apply {
            contentDescription = "Đơn vị của hạng mục con"
            adapter = ArrayAdapter(this@MainActivity, android.R.layout.simple_spinner_dropdown_item, units)
            setSelection(units.indexOf(Domain.canonicalUnit(stage.unit)).coerceAtLeast(0))
        }
        stack(fields, unitPicker)
        val wrapper = ScrollView(this).apply { addView(fields) }
        val dialog = AlertDialog.Builder(this)
            .setTitle("Sửa hạng mục con · ${room.name}")
            .setView(wrapper)
            .setNegativeButton("Hủy", null)
            .setPositiveButton("Lưu trên thiết bị", null)
            .create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val parsed = Domain.canonicalQuantity(amount.text.toString())
                val mainLabel = Domain.label(main.text.toString())
                val childLabel = Domain.label(child.text.toString())
                if (mainLabel.isBlank()) { main.error = "Nhập tên hạng mục chính"; return@setOnClickListener }
                if (childLabel.isBlank()) { child.error = "Nhập tên hạng mục con"; return@setOnClickListener }
                if (parsed == null) { amount.error = "Nhập số không âm, tối đa 6 chữ số thập phân"; return@setOnClickListener }
                try {
                    db.saveStage(room.id, stage.copy(main = mainLabel, child = childLabel, quantity = parsed,
                        unit = Domain.canonicalUnit(unitPicker.selectedItem as String)))
                    transientStatus = "Đã lưu trên thiết bị."
                    dialog.dismiss()
                    render(keepPosition = true)
                } catch (_: Exception) {
                    Toast.makeText(this, "Không lưu được dữ liệu.", Toast.LENGTH_LONG).show()
                }
            }
        }
        dialog.show()
    }

    private fun editor(label: String, value: String, maxLength: Int) = EditText(this).apply {
        contentDescription = label
        hint = label
        setSingleLine(true)
        setText(value)
        filters = arrayOf(InputFilter.LengthFilter(maxLength))
    }

    @Suppress("DEPRECATION")
    private fun launchExport() {
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "application/json"
            putExtra(Intent.EXTRA_TITLE,"hnl-qltc-native-p0.json")
        }
        try { startActivityForResult(intent, EXPORT_FILE) }
        catch (_: ActivityNotFoundException) { Toast.makeText(this,"Thiết bị không có trình chọn tệp.",Toast.LENGTH_LONG).show() }
    }

    @Deprecated("Android Activity result callback is kept for the framework-only P0.")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode,resultCode,data)
        if (requestCode != EXPORT_FILE || resultCode != RESULT_OK) return
        val target = data?.data ?: return
        try {
            val payload = db.exportJson().toByteArray(Charsets.UTF_8)
            check(payload.isNotEmpty())
            val stream = checkNotNull(contentResolver.openOutputStream(target,"wt"))
            stream.use { out -> out.write(payload); out.flush() }
            transientStatus = "Đã xuất JSON mẫu."
            render(keepPosition = true)
        } catch (_: Exception) {
            Toast.makeText(this,"Không ghi được tệp JSON.",Toast.LENGTH_LONG).show()
        }
    }

    companion object { private const val EXPORT_FILE = 4208 }
}
