plugins {
    id("com.android.application")
}

// Where YuhShi is: the live address, or the private one while it is tried.
val host = (findProperty("yuhshiHost") as String?) ?: "app.yuhshi.com"
// YuhShi's own pictures, from the one place they are kept.
val brand = rootProject.file("../app/assets/brand")
val pictures = layout.buildDirectory.dir("brand/res")
val takePictures = tasks.register<Copy>("takePictures") {
    from(brand) {
        include("yuhshi-android-foreground-light.png", "yuhshi-android-monochrome-mono.png", "yuhshi-android-notification-mono.png", "yuhshi-splash-icon-light-1024.png")
        rename("yuhshi-android-foreground-light.png", "ic_front.png")
        rename("yuhshi-android-monochrome-mono.png", "ic_mono.png")
        rename("yuhshi-android-notification-mono.png", "ic_alert.png")
        rename("yuhshi-splash-icon-light-1024.png", "splash.png")
    }
    into(pictures.map { it.dir("drawable-nodpi") })
}

android {
    namespace = "com.yuhshi.lite"
    compileSdk = 36
    defaultConfig {
        applicationId = "com.yuhshi.lite"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
        resValue("string", "start", "https://$host/?lite=1")
        resValue("string", "space", "https://$host/settings/storage")
        resValue("string", "asset_statements", """[{ "relation": ["delegate_permission/common.handle_all_urls"], "target": { "namespace": "web", "site": "https://$host" } }]""".replace("\"", "\\\""))
        manifestPlaceholders["host"] = host
    }
    sourceSets["main"].res.srcDir(pictures)
    buildFeatures { resValues = true }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            // A test key made on the machine: fine for trying it on a phone, never for the store.
            signingConfig = signingConfigs.getByName("debug")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
tasks.named("preBuild") { dependsOn(takePictures) }

dependencies {
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.8.0")
}
