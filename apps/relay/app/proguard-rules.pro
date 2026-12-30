# Relay uses no reflection: Android's own components (activities, the service, receivers) are kept
# through the manifest, and Compose, AndroidX and coroutines bring their own rules.

# The LiferOS website the phone runs itself (OnlineRunner) calls back into the app by these methods' names.
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Google's barcode scanner (the food log's Barcode, ML Kit's code scanner): ML Kit finds its parts by the
# class names in the manifest and makes them through their empty constructors, which R8 took away, so the
# scanner crashed the app the moment it started (2026-12-07).
-keep class * implements com.google.firebase.components.ComponentRegistrar { <init>(); }
-keep class com.google.mlkit.** { *; }
