plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
}

// Set by scripts/relay-build.mjs: the version (minutes since 2026, so each build is newer) and this
// computer's own Relay key. Without them (a build from Android Studio) it's signed with the debug key.
val relayVersionCode = (project.findProperty("relayVersionCode") as String?)?.toIntOrNull() ?: 1
val relayVersionName = (project.findProperty("relayVersionName") as String?) ?: "dev"
val relayKeystore: String? = System.getenv("RELAY_KEYSTORE")
// The LiferOS website the phone signs in to and runs itself with the computer off (OnlineRunner); empty: typed on the phone.
val liferosWebsite: String = (System.getenv("LIFEROS_WEBSITE") ?: "").trim().trimEnd('/')
// Only for looking inside the phone's own LiferOS from a computer over USB (chrome://inspect), while
// finding out what it does: -PrelayWebDebug=true. Never in a build that phones are offered (relay:build doesn't set it).
val relayWebDebug = (project.findProperty("relayWebDebug") as String?) == "true"

android {
    namespace = "app.liferos.relay"
    // Android 17's SDK (Compose needs it to build); minSdk below decides which phones it installs on.
    compileSdk {
        version = release(37) {
            minorApiLevel = 2
        }
    }

    defaultConfig {
        applicationId = "app.liferos.relay"
        minSdk = 29
        targetSdk = 36
        versionCode = relayVersionCode
        versionName = relayVersionName
        buildConfigField("String", "LIFEROS_WEBSITE", "\"$liferosWebsite\"")
        buildConfigField("boolean", "WEB_DEBUG", relayWebDebug.toString())
        // MapLibre draws with native code: only the phones' own (64- and 32-bit ARM), so the download stays small.
        ndk {
            abiFilters += listOf("arm64-v8a", "armeabi-v7a")
        }
    }

    signingConfigs {
        create("relay") {
            if (relayKeystore != null) {
                storeFile = file(relayKeystore)
                storeType = "PKCS12"
                storePassword = System.getenv("RELAY_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("RELAY_KEY_ALIAS")
                keyPassword = System.getenv("RELAY_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        getByName("release") {
            // Shrunk: a few MB for the phone to download instead of twenty.
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = if (relayKeystore != null) signingConfigs.getByName("relay") else signingConfigs.getByName("debug")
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

    // The Academy's games' pictures (WebP, about 25 MB: the bosses' animations, moving and still), the web app's own copies: the Games tab draws them.
    sourceSets {
        getByName("main") {
            assets.srcDir("../../../public/games/pictures")
            // The games' sounds (Ogg: GameSounds).
            assets.srcDir("../../../public/games/sounds")
            // The gear's pictures (64, as <kind>.webp and <kind>-256.webp, about 3.2 MB): the gear sheet.
            assets.srcDir("../../../public/games/gear")
        }
    }

    // Screen tests draw LiferCompanion's screens on the computer (Robolectric and Roborazzi): npm run relay:shots.
    testOptions {
        unitTests {
            isIncludeAndroidResources = true
            all { test ->
                test.systemProperty("roborazzi.test.record", "true")
                // Robolectric reaches into Java's file handles, which Java 21 keeps closed unless opened for it.
                test.jvmArgs("--add-opens=java.base/java.io=ALL-UNNAMED", "--add-exports=java.base/jdk.internal.access=ALL-UNNAMED")
                (project.findProperty("shots") as String?)?.let { test.systemProperty("liferos.shots", it) }
            }
        }
    }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2026.09.00")
    implementation(composeBom)
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.activity:activity-compose:1.13.0")
    implementation("androidx.core:core-ktx:1.19.1")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.11.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")
    // Health Connect: steps, workouts, sleep, heart and more for the Temple (Health.kt), read on the phone only.
    implementation("androidx.health.connect:connect-client:1.1.0")
    // Barcodes for the food log: Google's code scanner (its own screen through Play services; no camera permission here).
    implementation("com.google.android.gms:play-services-code-scanner:16.1.0")
    // The scanner brings an old Fragment; the activity-result calls need 1.3 or later.
    implementation("androidx.fragment:fragment-ktx:1.8.5")
    // Runs, walks and rides: Android's fused location for GPS every second, and MapLibre
    // (BSD-2-Clause) for maps drawn from OpenFreeMap's free tiles (no key, no account).
    implementation("com.google.android.gms:play-services-location:21.4.0")
    implementation("org.maplibre.gl:android-sdk:13.8.0")

    testImplementation("junit:junit:4.13.2")
    // Drawing the screens on the computer (only in tests: none of it goes into the app).
    testImplementation(composeBom)
    testImplementation("androidx.compose.ui:ui-test-junit4")
    testImplementation("org.robolectric:robolectric:4.17")
    testImplementation("io.github.takahirom.roborazzi:roborazzi:1.76.0")
    testImplementation("io.github.takahirom.roborazzi:roborazzi-compose:1.76.0")
    debugImplementation("androidx.compose.ui:ui-test-manifest")
    // Android's own org.json isn't there in tests that run on the computer.
    testImplementation("org.json:json:20260814")
}
