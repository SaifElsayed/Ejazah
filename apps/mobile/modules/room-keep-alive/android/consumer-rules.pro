# For the app's release build (002:T182). R8 refuses a class that is named and not there, and
# io.github.webrtc-sdk:android-prefixed 150.7871.01 (@livekit/react-native-webrtc 150.1.0) carries
# JniZero without JniZeroJni, which only JniZero.setJniClassLoader names; its own rules keep all of
# JniZero, so the call stays. The rooms of the development builds ran without that class. Remove this
# line once an upgrade of the library builds a release without it.
-dontwarn livekit.org.jni_zero.JniZeroJni
