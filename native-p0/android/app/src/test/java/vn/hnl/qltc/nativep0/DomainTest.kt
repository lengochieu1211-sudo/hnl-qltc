package vn.hnl.qltc.nativep0

import org.junit.Assert.*
import org.junit.Test

class DomainTest {
    @Test fun baselineRollsUpUnitAndCategorySeparately() {
        val result = Domain.rollup(Domain.demo().rooms)
        assertEquals(1,result.unresolved)
        assertEquals(listOf(
            QuantityTotal("Trần chính","Lắp khung","20","m²"),
            QuantityTotal("Trần chính","Lắp khung","3","Bộ"),
            QuantityTotal("Vách chính","Lắp khung","2.25","m²"),
            QuantityTotal("Trần chính","Đóng tấm","0","Tấm")
        ), result.totals)
    }

    @Test fun quantityIsCanonicalDecimalAndExact() {
        assertEquals("12.5",Domain.canonicalQuantity(" 012,500 "))
        assertEquals("0",Domain.canonicalQuantity("000,0"))
        assertNull(Domain.canonicalQuantity("1e3"))
        assertNull(Domain.canonicalQuantity("-1"))
        assertNull(Domain.canonicalQuantity("1.000,9"))
        assertNull(Domain.canonicalQuantity("0.0000001"))
        val rows = listOf(RoomRow("a","A",listOf(
            Stage("1","Hạng mục","Con","0.1","m2"),
            Stage("2","Hạng mục","Con","0.2","m²")
        )))
        assertEquals("0.3",Domain.rollup(rows).totals.single().quantity)
    }

    @Test fun unknownOrConflictingUnitNeverContributes() {
        val original = Stage("one","Trần chính","Lắp khung","12","m²")
        val other = Stage("two","Trần chính","Lắp khung","3","m² hoặc bộ")
        val differentSameId = original.copy(unit = "Bộ")
        val room = RoomRow("a","A",listOf(original,original,differentSameId,other))
        val result = Domain.rollup(listOf(room))
        assertEquals(2,result.unresolved)
        assertTrue(result.totals.isEmpty())
        val sameIdentity = Domain.rollup(listOf(room.copy(items=listOf(original,original.copy(unit="m2")))))
        assertEquals("12",sameIdentity.totals.single().quantity)
        assertEquals(0,sameIdentity.unresolved)
    }
}
