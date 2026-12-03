package com.advizion.followthru.wear.ui.theme

import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.wear.compose.material3.ColorScheme
import androidx.wear.compose.material3.MaterialTheme

/** FollowThru brand palette ("Bet on yourself."), from `docs/watch-api.md`. */
object Brand {
    val Background = Color(0xFF0A0A0B)
    val Surface = Color(0xFF1A1A1E)
    val Volt = Color(0xFFC6F135)
    val OnVolt = Color(0xFF000000)
    val Text = Color(0xFFF5F5F5)
    val MutedText = Color(0xFF9A9AA2)
    val Success = Color(0xFF34D399)
    val Warning = Color(0xFFFBBF24)
    val Danger = Color(0xFFF87171)

    // Derived shades for Material roles the brand sheet does not cover.
    internal val SurfaceLow = Color(0xFF131316)
    internal val SurfaceHigh = Color(0xFF26262C)
    internal val VoltDim = Color(0xFF9DC21F)
    internal val VoltContainer = Color(0xFF2B3510)
    internal val Outline = Color(0xFF3A3A42)
    internal val OutlineVariant = Color(0xFF2A2A30)
}

private val FollowThruColors = ColorScheme(
    primary = Brand.Volt,
    primaryDim = Brand.VoltDim,
    primaryContainer = Brand.VoltContainer,
    onPrimary = Brand.OnVolt,
    onPrimaryContainer = Brand.Volt,
    secondary = Brand.Text,
    secondaryDim = Brand.MutedText,
    secondaryContainer = Brand.SurfaceHigh,
    onSecondary = Brand.Background,
    onSecondaryContainer = Brand.Text,
    tertiary = Brand.Success,
    tertiaryDim = Color(0xFF22A97A),
    tertiaryContainer = Color(0xFF0F3327),
    onTertiary = Color.Black,
    onTertiaryContainer = Brand.Success,
    surfaceContainerLow = Brand.SurfaceLow,
    surfaceContainer = Brand.Surface,
    surfaceContainerHigh = Brand.SurfaceHigh,
    onSurface = Brand.Text,
    onSurfaceVariant = Brand.MutedText,
    outline = Brand.Outline,
    outlineVariant = Brand.OutlineVariant,
    background = Brand.Background,
    onBackground = Brand.Text,
    error = Brand.Danger,
    errorDim = Color(0xFFE25C5C),
    errorContainer = Color(0xFF3D1717),
    onError = Color.Black,
    onErrorContainer = Brand.Danger,
)

@Composable
fun FollowThruTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = FollowThruColors, content = content)
}
