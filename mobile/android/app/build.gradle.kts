import java.util.Properties

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// 正式签名：仓库根 mobile/android/key.properties（不进 Git）。不存在时回退 debug 签名仅用于本地验证构建。
val keystorePropertiesFile = rootProject.file("key.properties")
val keystoreProperties = Properties()
val hasReleaseKeystore = keystorePropertiesFile.exists()
if (hasReleaseKeystore) {
    keystorePropertiesFile.inputStream().use { s -> keystoreProperties.load(s) }
}

android {
    namespace = "com.miseva.miseva_mobile"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        applicationId = "com.miseva.miseva_mobile"
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        if (hasReleaseKeystore) {
            create("release") {
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty("keyPassword")
                storeFile = file(keystoreProperties.getProperty("storeFile"))
                storePassword = keystoreProperties.getProperty("storePassword")
            }
        }
    }

    buildTypes {
        release {
            // 安全约束：正式 release 默认禁止静默回退 debug 签名（防止误发 debug 签名包导致覆盖安装冲突）。
            // 确需本地验证构建时，显式传入 -PallowDebugRelease=true 才允许回退 debug 签名。
            val allowDebugRelease = project.findProperty("allowDebugRelease")?.toString() == "true"
            if (!hasReleaseKeystore && !allowDebugRelease) {
                throw GradleException("缺少正式签名 key.properties，已拒绝打 release 包；本地验证请显式加 -PallowDebugRelease=true")
            }
            signingConfig = if (hasReleaseKeystore) signingConfigs.getByName("release") else signingConfigs.getByName("debug")
        }
    }

    lint {
        // AGP 9.x lint 在 JDK 17 上分析部分第三方插件（如 image_picker_android）的 JavaDoc 会崩溃（List.removeLast）；
        // release 构建跳过 lint vital，避免误伤打包（不影响功能）。
        checkReleaseBuilds = false
        abortOnError = false
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}

// 正式发布包只保留 arm64-v8a（主流安卓真机），排除插件自带的其他 ABI native 库（barhopper 等），
// debug 包不受影响。
androidComponents {
    onVariants(selector().withBuildType("release")) { variant ->
        variant.packaging.jniLibs.excludes.addAll(
            "lib/armeabi-v7a/**",
            "lib/x86_64/**"
        )
    }
}
