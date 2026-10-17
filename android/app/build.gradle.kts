import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Release signing: env vars win, else android/keystore.properties (gitignored).
val keystoreProps = Properties().apply {
    val f = rootProject.file("keystore.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}
val storePass: String? = System.getenv("TRKR_ANDROID_KEYSTORE_PASSWORD") ?: keystoreProps.getProperty("storePassword")
val keyPass: String? = System.getenv("TRKR_ANDROID_KEY_PASSWORD") ?: keystoreProps.getProperty("keyPassword")
val keystoreFile = rootProject.file("keystore/trkr-release.jks")

android {
    namespace = "app.trkr"
    compileSdk = 36

    defaultConfig {
        applicationId = "app.trkr"
        minSdk = 28
        targetSdk = 35
        versionCode = 5
        versionName = "0.5.0"
        buildConfigField("String", "BASE_URL", "\"https://trkr-sable.vercel.app\"")
    }

    signingConfigs {
        if (storePass != null && keyPass != null && keystoreFile.exists()) {
            create("release") {
                storeFile = keystoreFile
                storePassword = storePass
                keyAlias = "trkr"
                keyPassword = keyPass
            }
        }
    }

    buildTypes {
        release {
            // No R8 for now: the JS bridge and Health Connect need no keep rules this way.
            isMinifyEnabled = false
            signingConfigs.findByName("release")?.let { signingConfig = it }
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    lint {
        abortOnError = false
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.health.connect:connect-client:1.1.0")
    implementation("androidx.work:work-runtime-ktx:2.10.0")
    implementation("androidx.security:security-crypto:1.1.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.google.android.gms:play-services-location:21.3.0")
    // Play services pulls in an old Fragment; ActivityResult needs 1.3.0 or newer.
    implementation("androidx.fragment:fragment:1.8.5")
}
