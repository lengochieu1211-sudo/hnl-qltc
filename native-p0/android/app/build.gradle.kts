plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}
android {
    namespace = "vn.hnl.qltc.nativep0"
    compileSdk = 35
    defaultConfig {
        applicationId = "vn.hnl.qltc.nativep0"
        minSdk = 23
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0-native-p0-test"
        testInstrumentationRunner = "vn.hnl.qltc.nativep0.P0Instrumentation"
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
kotlin { jvmToolchain(17) }
dependencies { testImplementation("junit:junit:4.13.2") }
