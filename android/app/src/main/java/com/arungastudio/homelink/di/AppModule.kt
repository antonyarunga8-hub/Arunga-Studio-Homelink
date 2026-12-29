package com.arungastudio.homelink.di

import android.content.Context
import android.os.Build
import androidx.room.Room
import com.arungastudio.homelink.BuildConfig
import com.arungastudio.homelink.data.api.BearerInterceptor
import com.arungastudio.homelink.data.api.ClientHeaderInterceptor
import com.arungastudio.homelink.data.api.HomeLinkApi
import com.arungastudio.homelink.data.api.HomeLinkJson
import com.arungastudio.homelink.data.api.RefreshAuthenticator
import com.arungastudio.homelink.data.auth.KeystoreSecretStore
import com.arungastudio.homelink.data.auth.SessionManager
import com.arungastudio.homelink.data.db.CacheDao
import com.arungastudio.homelink.data.db.HomeLinkDatabase
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.util.concurrent.TimeUnit
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
object AppModule {
    private val userAgent = "HomeLink-Android/${BuildConfig.VERSION_NAME} (Android ${Build.VERSION.RELEASE})"

    /** Client without auth handling; used only for token refresh. */
    private fun baseClient(): OkHttpClient.Builder = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .callTimeout(60, TimeUnit.SECONDS)
        .addInterceptor(ClientHeaderInterceptor(userAgent))

    @Provides @Singleton
    fun session(@ApplicationContext context: Context): SessionManager =
        SessionManager(KeystoreSecretStore(context), baseClient().build(), BuildConfig.API_BASE_URL, HomeLinkJson)

    @Provides @Singleton
    fun api(session: SessionManager): HomeLinkApi {
        val client = baseClient()
            .addInterceptor(BearerInterceptor(session))
            .authenticator(RefreshAuthenticator(session))
            .build()
        return Retrofit.Builder()
            .baseUrl(BuildConfig.API_BASE_URL)
            .client(client)
            .addConverterFactory(HomeLinkJson.asConverterFactory("application/json".toMediaType()))
            .build()
            .create(HomeLinkApi::class.java)
    }

    @Provides @Singleton
    fun database(@ApplicationContext context: Context): HomeLinkDatabase =
        Room.databaseBuilder(context, HomeLinkDatabase::class.java, "homelink.db").fallbackToDestructiveMigration().build()

    @Provides
    fun cacheDao(db: HomeLinkDatabase): CacheDao = db.cache()
}
