# On top of the consumer rules bundled with kotlinx.serialization: always keep the API models'
# generated serializers so release builds can decode server JSON.
-keepclassmembers @kotlinx.serialization.Serializable class com.advizion.followthru.wear.data.** {
    *** Companion;
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class com.advizion.followthru.wear.data.**$$serializer { *; }
