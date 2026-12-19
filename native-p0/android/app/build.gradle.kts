plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}
val hnlSyncPilot = providers.gradleProperty("hnlSyncPilot").map { it == "true" }.orElse(false)
android {
    namespace = "vn.hnl.qltc.nativep0"
    compileSdk = 35
    defaultConfig {
        applicationId = "vn.hnl.qltc.nativep0"
        minSdk = 23
        targetSdk = 35
        versionCode = 1
        versionName = if (hnlSyncPilot.get()) "0.1.0-native-p1-syncpilot-test" else "0.1.0-native-p0-test"
        testInstrumentationRunner = "vn.hnl.qltc.nativep0.P0Instrumentation"
    }
    if (hnlSyncPilot.get()) {
        buildTypes.getByName("debug") {
            // P1 is debug/TEST only. A release build never carries the network overlay.
            applicationIdSuffix = ".syncpilot"
        }
        sourceSets.getByName("debug") {
            manifest.srcFile("src/syncPilot/AndroidManifest.xml")
            res.srcDir("src/syncPilot/res")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
if (hnlSyncPilot.get()) {
    androidComponents.beforeVariants(androidComponents.selector().withBuildType("release")) {
        it.enable = false
    }
}
kotlin { jvmToolchain(17) }
dependencies { testImplementation("junit:junit:4.13.2") }
