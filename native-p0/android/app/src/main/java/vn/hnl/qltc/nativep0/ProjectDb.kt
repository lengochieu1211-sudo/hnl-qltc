package vn.hnl.qltc.nativep0

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONArray
import org.json.JSONObject

class ProjectDb(context: Context) : SQLiteOpenHelper(context, "qltc-native-test.db", null, 1) {
    override fun onConfigure(db: SQLiteDatabase) = db.setForeignKeyConstraintsEnabled(true)

    // SQLiteOpenHelper calls onCreate in its migration transaction. Seed once, with no remote inputs.
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE project (id TEXT PRIMARY KEY, name TEXT NOT NULL)")
        db.execSQL("CREATE TABLE room (id TEXT PRIMARY KEY, name TEXT NOT NULL, project_id TEXT NOT NULL REFERENCES project(id), ordinal INTEGER NOT NULL)")
        db.execSQL("CREATE TABLE stage (room_id TEXT NOT NULL REFERENCES room(id), id TEXT NOT NULL, main TEXT NOT NULL, child TEXT NOT NULL, quantity TEXT NOT NULL, unit TEXT, ordinal INTEGER NOT NULL, PRIMARY KEY (room_id,id))")
        val seed = Domain.demo()
        db.insertOrThrow("project", null, ContentValues().apply { put("id",seed.id); put("name",seed.name) })
        seed.rooms.forEachIndexed { index, room ->
            db.insertOrThrow("room", null, ContentValues().apply {
                put("id",room.id); put("name",room.name); put("project_id",seed.id); put("ordinal",index)
            })
            room.items.forEachIndexed { order, item ->
                db.insertOrThrow("stage", null, stageValues(item).apply {
                    put("room_id", room.id); put("id",item.id); put("ordinal",order)
                })
            }
        }
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        error("Chưa có lộ trình nâng cấp dữ liệu P0: $oldVersion → $newVersion.")
    }

    private fun stageValues(stage: Stage) = ContentValues().apply {
        put("main",stage.main)
        put("child",stage.child)
        put("quantity",stage.quantity)
        if (stage.unit == null) putNull("unit") else put("unit",stage.unit)
    }

    fun readProject(): Project {
        val db = readableDatabase
        val head = db.rawQuery("SELECT id,name FROM project", null).use { c ->
            check(c.moveToFirst())
            c.getString(0) to c.getString(1)
        }
        val rooms = db.rawQuery("SELECT id,name FROM room WHERE project_id=? ORDER BY ordinal,id", arrayOf(head.first)).use { c ->
            buildList { while (c.moveToNext()) add(c.getString(0) to c.getString(1)) }
        }
        return Project(head.first, head.second, rooms.map { (id,name) ->
            val stages = db.rawQuery("SELECT id,main,child,quantity,unit FROM stage WHERE room_id=? ORDER BY ordinal,id", arrayOf(id)).use { c ->
                buildList {
                    while (c.moveToNext()) add(Stage(c.getString(0), c.getString(1), c.getString(2), c.getString(3), if(c.isNull(4)) null else c.getString(4)))
                }
            }
            RoomRow(id,name,stages)
        })
    }

    fun saveStage(roomId: String, stage: Stage) {
        require(stage.main.isNotBlank() && stage.child.isNotBlank())
        require(stage.main.length <= 80 && stage.child.length <= 80)
        require(Domain.canonicalQuantity(stage.quantity) == stage.quantity)
        require(stage.unit == null || Domain.canonicalUnit(stage.unit) == stage.unit)
        val db = writableDatabase
        db.beginTransaction()
        try {
            check(db.update("stage", stageValues(stage), "room_id=? AND id=?", arrayOf(roomId,stage.id)) == 1)
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    fun exportJson(): String {
        val project = readProject()
        return JSONObject().put("format","hnl-qltc-native-p0").put("version",1)
            .put("project",JSONObject().put("id",project.id).put("name",project.name))
            .put("rooms",JSONArray().apply {
                for (room in project.rooms) put(JSONObject().put("id",room.id).put("name",room.name)
                    .put("items",JSONArray().apply {
                        for (item in room.items) put(JSONObject().put("id",item.id).put("main",item.main).put("child",item.child)
                            .put("quantity",checkNotNull(Domain.canonicalQuantity(item.quantity)))
                            .put("unit",Domain.canonicalUnit(item.unit).orEmpty()))
                    }))
            }).toString(2)
    }
}
