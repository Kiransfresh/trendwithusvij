# Razorpay checkout talks to its page through a JavaScript bridge and reflection.
-keepattributes *Annotation*,JavascriptInterface
-keepclassmembers class * { @android.webkit.JavascriptInterface <methods>; }
-keep class com.razorpay.** { *; }
-dontwarn com.razorpay.**
-dontwarn proguard.annotation.**
