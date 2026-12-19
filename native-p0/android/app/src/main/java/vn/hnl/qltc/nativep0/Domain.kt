package vn.hnl.qltc.nativep0

import java.math.BigDecimal
import java.text.Normalizer
import java.util.Locale

data class Stage(val id: String, val main: String, val child: String, val quantity: String, val unit: String?)
data class RoomRow(val id: String, val name: String, val items: List<Stage>)
data class Project(val id: String, val name: String, val rooms: List<RoomRow>)
data class QuantityTotal(val main: String, val child: String, val quantity: String, val unit: String)
data class Rollup(val totals: List<QuantityTotal>, val unresolved: Int)

object Domain {
    private val vi = Locale.forLanguageTag("vi-VN")
    private val decimal = Regex("^[0-9]{1,12}(?:[.,][0-9]{1,6})?$")
    private val spacing = Regex("\\s+")
    val supportedUnits = listOf("m²", "m", "md", "m³", "Bộ", "Cái", "Tấm", "Thanh", "Hộp", "Bao", "kg")

    fun label(raw: String): String = Normalizer.normalize(raw, Normalizer.Form.NFC).trim().replace(spacing, " ")
    private fun key(raw: String): String = label(raw).lowercase(vi)

    fun canonicalQuantity(raw: String): String? {
        val clean = raw.trim()
        if (!decimal.matches(clean)) return null
        return clean.replace(',', '.').toBigDecimalOrNull()?.stripTrailingZeros()?.toPlainString()
    }

    /** P0 accepts only explicit known unit spellings. No guessing or conversion. */
    fun canonicalUnit(raw: String?): String? = when (key(raw.orEmpty())) {
        "m2", "m²", "m^2" -> "m²"
        "m3", "m³", "m^3" -> "m³"
        "m" -> "m"
        "md" -> "md"
        "bộ" -> "Bộ"
        "cái" -> "Cái"
        "tấm" -> "Tấm"
        "thanh" -> "Thanh"
        "hộp" -> "Hộp"
        "bao" -> "Bao"
        "kg" -> "kg"
        else -> null
    }

    fun rollup(rooms: List<RoomRow>): Rollup {
        data class Group(val main: String, val child: String, val unit: String, var value: BigDecimal)
        val groups = linkedMapOf<Triple<String, String, String>, Group>()
        var unresolved = 0
        for (room in rooms.distinctBy { it.id }) {
            for ((_, duplicates) in room.items.groupBy { it.id }) {
                val variants = duplicates.map { stage ->
                    listOf(key(stage.main), key(stage.child), canonicalQuantity(stage.quantity), canonicalUnit(stage.unit))
                }.toSet()
                val stage = duplicates.first()
                val amount = canonicalQuantity(stage.quantity)
                val unit = canonicalUnit(stage.unit)
                if (stage.id.isBlank() || variants.size != 1 || amount == null || unit == null || stage.main.isBlank() || stage.child.isBlank()) {
                    unresolved++
                    continue
                }
                val groupKey = Triple(key(stage.main), key(stage.child), unit)
                val group = groups.getOrPut(groupKey) { Group(label(stage.main), label(stage.child), unit, BigDecimal.ZERO) }
                group.value = group.value.add(amount.toBigDecimal())
            }
        }
        return Rollup(groups.values.map { QuantityTotal(it.main, it.child, it.value.stripTrailingZeros().toPlainString(), it.unit) }, unresolved)
    }

    fun demo(): Project = Project(
        "p0-demo", "Công trình thử offline",
        listOf(
            RoomRow("p0-a101", "A-101", listOf(
                Stage("stage-1", "Trần chính", "Lắp khung", "12", "m²"),
                Stage("stage-2", "Trần chính", "Lắp khung", "3", "bộ"),
                Stage("stage-3", "Vách chính", "Lắp khung", "2.25", "m²")
            )),
            RoomRow("p0-a102", "A-102", listOf(
                Stage("stage-4", "Trần chính", "Lắp  khung", "8", "m2"),
                Stage("stage-5", "Trần chính", "Lắp khung", "5", ""),
                Stage("stage-6", "Trần chính", "Đóng tấm", "0", "tấm")
            ))
        )
    )
}
