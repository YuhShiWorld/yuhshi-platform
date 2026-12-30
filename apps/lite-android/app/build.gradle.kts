plugins {
    id("com.android.application")
}

// Where YuhShi is: the live address, or the private one while it is tried.
val host = (findProperty("yuhshiHost") as String?) ?: "app.yuhshi.com"
// YuhShi's own pictures, from the one place they are kept, made into the app's resources as the Android plugin asks for.
abstract class TakePictures : DefaultTask() {
    @get:InputDirectory @get:PathSensitive(PathSensitivity.RELATIVE) abstract val brand: DirectoryProperty
    @get:OutputDirectory abstract val out: DirectoryProperty
    @get:Inject abstract val files: FileSystemOperations
    @TaskAction fun take() {
        val names = mapOf(
            "yuhshi-android-foreground-light.png" to "ic_front.png",
            "yuhshi-android-monochrome-mono.png" to "ic_mono.png",
            "yuhshi-android-notification-mono.png" to "ic_alert.png",
            "yuhshi-splash-icon-light-1024.png" to "splash.png",
        )
        files.sync {
            from(brand) { include(names.keys) }
            rename { names.getValue(it) }
            into(out.dir("drawable-nodpi"))
        }
    }
}
val takePictures = tasks.register<TakePictures>("takePictures") { brand.set(rootProject.layout.projectDirectory.dir("../app/assets/brand")) }
androidComponents { onVariants { it.sources.res?.addGeneratedSourceDirectory(takePictures, TakePictures::out) } }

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

dependencies {
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.8.0")
}
