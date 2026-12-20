# ReqGen app 4.3.0 (BAS-1218): keep rules for R8 (minifyEnabled, shrinkResources).
# Capacitor finds plugins and their methods by name and by annotation, so every plugin package is kept whole.

# Capacitor core and its bridge to the screens
-keep class com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin public class * { *; }
-keep public class * extends com.getcapacitor.Plugin { *; }
-keepclassmembers class * { @android.webkit.JavascriptInterface <methods>; }
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod,SourceFile,LineNumberTable

# The plugins ReqGen uses
-keep class com.capacitorjs.plugins.** { *; }
-keep class com.ryltsov.alex.plugins.** { *; }
-keep class ee.forgr.biometric.** { *; }
-keep class ee.forgr.capacitor_updater.** { *; }

# Cordova bridge (kept by Capacitor)
-keep class org.apache.cordova.** { *; }

# Libraries used by the plugins: never stop the build over a missing optional class
-dontwarn org.apache.cordova.**
-dontwarn com.google.errorprone.annotations.**
-dontwarn javax.annotation.**
-dontwarn org.jetbrains.annotations.**
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**
