package com.arungastudio.homelink.data.db

import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.RoomDatabase

/**
 * Last successful API responses, so screens can show something useful while
 * offline. Always shown with the time it was saved; cleared on sign-out.
 */
@Entity(tableName = "cached_response")
data class CachedResponse(
    @PrimaryKey val key: String,
    val json: String,
    val savedAt: Long,
)

@Dao
interface CacheDao {
    @Query("SELECT * FROM cached_response WHERE `key` = :key")
    suspend fun get(key: String): CachedResponse?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun put(entry: CachedResponse)

    @Query("DELETE FROM cached_response")
    suspend fun clear()
}

@Database(entities = [CachedResponse::class], version = 1, exportSchema = true)
abstract class HomeLinkDatabase : RoomDatabase() {
    abstract fun cache(): CacheDao
}
