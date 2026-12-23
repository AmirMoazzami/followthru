import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

// The same upload key as the phone app: watch and phone ship under one Play listing.
val keystoreFile = rootProject.file("../../android/keystore.properties")
val keystoreProperties = Properties().apply { if (keystoreFile.exists()) keystoreFile.inputStream().use(::load) }

// Set in gradle.properties, ~/.gradle/gradle.properties, with -PfollowthruApiBaseUrl=... or the
// ORG_GRADLE_PROJECT_followthruApiBaseUrl environment variable.
val apiBaseUrl: String = providers.gradleProperty("followthruApiBaseUrl")
    .orElse("https://followthru.advizion.ai")
    .get()
    .trim()
    .trimEnd('/')

android {
    namespace = "com.advizion.followthru.wear"
    // Wear Compose / Compose UI need Android 37.1+. 37.2 is the installed platform.
    compileSdk {
        version = release(37) {
            minorApiLevel = 2
        }
    }

    defaultConfig {
        // Same applicationId as the phone app so both ship under one Play listing.
        applicationId = "com.advizion.followthru"
        minSdk = 30
        // Targeting 37 would put 10.0.2.2 behind Android 17's ACCESS_LOCAL_NETWORK runtime
        // permission, which breaks the emulator -> local dev server workflow.
        targetSdk = 36
        // Play wants a different number for every app in the listing. The phone app counts from 1.
        versionCode = 1_000_001
        versionName = "1.0.0"

        buildConfigField(
            "String",
            "API_BASE_URL",
            "\"" + apiBaseUrl.replace("\\", "\\\\").replace("\"", "\\\"") + "\"",
        )
    }

    signingConfigs {
        if (keystoreFile.exists()) {
            create("release") {
                storeFile = file(keystoreProperties.getProperty("storeFile"))
                storePassword = keystoreProperties.getProperty("storePassword")
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.findByName("release")
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.datastore.preferences)

    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.foundation)

    implementation(libs.wear.compose.material3)
    implementation(libs.wear.compose.foundation)
    implementation(libs.wear.compose.navigation)
    implementation(libs.wear.input)

    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.okhttp)

    testImplementation(libs.junit)
}
