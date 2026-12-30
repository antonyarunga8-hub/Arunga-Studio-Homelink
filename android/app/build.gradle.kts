plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.ksp)
    alias(libs.plugins.hilt)
}

val releaseApiBaseUrl: String = (project.findProperty("homelinkApiBaseUrl") as String?) ?: "https://api.homelink.invalid/"
require(releaseApiBaseUrl.startsWith("https://")) { "homelinkApiBaseUrl must use HTTPS" }
// Where invitation links point. Only needed when the web app is not served from the API's address.
val releaseWebBaseUrl: String = (project.findProperty("homelinkWebBaseUrl") as String?) ?: releaseApiBaseUrl
require(releaseWebBaseUrl.startsWith("https://")) { "homelinkWebBaseUrl must use HTTPS" }
// Debug builds on a real phone: -PhomelinkDebugHost=localhost together with `adb reverse`.
val debugHost: String = (project.findProperty("homelinkDebugHost") as String?) ?: "10.0.2.2"
require(debugHost in listOf("10.0.2.2", "localhost")) { "homelinkDebugHost must be 10.0.2.2 or localhost" }
val customServer = project.hasProperty("homelinkApiBaseUrl")

android {
    namespace = "com.arungastudio.homelink"
    compileSdk = 35
    buildToolsVersion = "35.0.0"

    defaultConfig {
        // Placeholder application ID until ArungaStudio approves the final one.
        applicationId = "com.arungastudio.homelink"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        vectorDrawables { useSupportLibrary = true }
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
            // 10.0.2.2 is the Android emulator's alias for the host's localhost.
            // Pass homelinkApiBaseUrl to use a real server, for example on a phone.
            buildConfigField("String", "API_BASE_URL", if (customServer) "\"$releaseApiBaseUrl\"" else "\"http://$debugHost:4000/\"")
            buildConfigField("String", "WEB_BASE_URL", if (customServer) "\"$releaseWebBaseUrl\"" else "\"http://$debugHost:5173/\"")
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            buildConfigField("String", "API_BASE_URL", "\"$releaseApiBaseUrl\"")
            buildConfigField("String", "WEB_BASE_URL", "\"$releaseWebBaseUrl\"")
            // No signing config is committed. See docs/MOBILE_RELEASE_GUIDE.md.
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures {
        compose = true
        buildConfig = true
    }
    testOptions { unitTests.isReturnDefaultValues = true }
    packaging { resources.excludes += "/META-INF/{AL2.0,LGPL2.1}" }
}

ksp { arg("room.schemaLocation", "$projectDir/schemas") }

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.process)
    implementation(libs.androidx.navigation.compose)
    implementation(libs.androidx.splashscreen)
    implementation(libs.androidx.biometric)
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.ui.tooling.preview)
    implementation(libs.compose.material3)
    implementation(libs.compose.material.icons)
    implementation(libs.hilt.android)
    ksp(libs.hilt.compiler)
    implementation(libs.androidx.hilt.navigation.compose)
    implementation(libs.androidx.hilt.work)
    ksp(libs.androidx.hilt.compiler)
    implementation(libs.room.runtime)
    implementation(libs.room.ktx)
    ksp(libs.room.compiler)
    implementation(libs.work.runtime)
    implementation(libs.retrofit)
    implementation(libs.retrofit.serialization)
    implementation(libs.okhttp)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.android)
    debugImplementation(libs.compose.ui.tooling)
    debugImplementation(libs.compose.ui.test.manifest)

    testImplementation(libs.junit)
    testImplementation(libs.okhttp.mockwebserver)
    testImplementation(libs.kotlinx.coroutines.test)

    androidTestImplementation(libs.androidx.junit)
    androidTestImplementation(libs.androidx.espresso)
    androidTestImplementation(platform(libs.compose.bom))
    androidTestImplementation(libs.compose.ui.test.junit4)
}
