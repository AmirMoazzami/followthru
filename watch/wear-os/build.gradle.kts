// Declaring the Kotlin compiler plugins here also pins the Kotlin Gradle plugin version used by
// AGP's built-in Kotlin support (AGP 9 no longer needs org.jetbrains.kotlin.android).
plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.kotlin.compose) apply false
    alias(libs.plugins.kotlin.serialization) apply false
}
