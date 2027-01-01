package com.arungastudio.homelink.ui.theme

import androidx.annotation.DrawableRes
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import com.arungastudio.homelink.R

/** ArungaStudio brand palette. */
object Brand {
    val DeepNavy = Color(0xFF081426)
    val NavyBlue = Color(0xFF102B50)
    val ElectricBlue = Color(0xFF287BFA)
    val LightBlue = Color(0xFFA8D5FF)
    val CloudWhite = Color(0xFFF4F7FC)
    val Teal = Color(0xFF0D9B91)
    val Amber = Color(0xFFE2A23B)
    val Red = Color(0xFFE5484D)
}

/** Tokens for glass surfaces and status tones that Material3 has no slot for. */
@Immutable
data class HomeLinkTokens(
    val background: Brush,
    val glass: Color,
    val glassBorder: Color,
    val muted: Color,
    val good: Color,
    val warn: Color,
    val bad: Color,
    val accent: Color,
    @DrawableRes val logo: Int,
)

val LocalTokens = staticCompositionLocalOf {
    HomeLinkTokens(Brush.verticalGradient(listOf(Brand.CloudWhite, Brand.CloudWhite)), Color.White, Color.Black, Color.Gray, Brand.Teal, Brand.Amber, Brand.Red, Brand.ElectricBlue, R.drawable.logo_on_light)
}

private val DarkColors = darkColorScheme(
    primary = Brand.ElectricBlue,
    onPrimary = Color.White,
    secondary = Brand.LightBlue,
    secondaryContainer = Color(0xFF1D4A86), // selected tab and filter
    onSecondaryContainer = Brand.CloudWhite,
    tertiary = Brand.Teal,
    background = Brand.DeepNavy,
    onBackground = Brand.CloudWhite,
    surface = Brand.NavyBlue,
    onSurface = Brand.CloudWhite,
    surfaceVariant = Color(0xFF16365F),
    onSurfaceVariant = Color(0xFFB9C7DC),
    error = Color(0xFFFF8589),
    outline = Color(0x33A8D5FF),
)

private val LightColors = lightColorScheme(
    primary = Color(0xFF1F63D1),
    onPrimary = Color.White,
    secondary = Brand.NavyBlue,
    secondaryContainer = Color(0xFFCFE2FC),
    onSecondaryContainer = Brand.DeepNavy,
    tertiary = Color(0xFF0A7E76),
    background = Brand.CloudWhite,
    onBackground = Brand.DeepNavy,
    surface = Color.White,
    onSurface = Brand.DeepNavy,
    surfaceVariant = Color(0xFFE6EEF9),
    onSurfaceVariant = Color(0xFF41536D),
    error = Color(0xFFC62E33),
    outline = Color(0x22102B50),
)

private val AppTypography = Typography(
    headlineSmall = TextStyle(fontWeight = FontWeight.SemiBold, fontSize = 24.sp, lineHeight = 30.sp, letterSpacing = (-0.3).sp),
    titleMedium = TextStyle(fontWeight = FontWeight.SemiBold, fontSize = 17.sp, lineHeight = 23.sp),
    bodyMedium = TextStyle(fontSize = 15.sp, lineHeight = 21.sp),
    bodySmall = TextStyle(fontSize = 13.sp, lineHeight = 18.sp),
    labelSmall = TextStyle(fontWeight = FontWeight.SemiBold, fontSize = 11.sp, letterSpacing = 1.2.sp),
)

@Composable
fun HomeLinkTheme(themePref: String = "system", content: @Composable () -> Unit) {
    val dark = when (themePref) {
        "dark" -> true
        "light" -> false
        else -> isSystemInDarkTheme()
    }
    val tokens = if (dark) {
        HomeLinkTokens(
            background = Brush.verticalGradient(listOf(Brand.DeepNavy, Color(0xFF0B1D38), Brand.DeepNavy)),
            glass = Color(0x1AA8D5FF),
            glassBorder = Color(0x26A8D5FF),
            muted = Color(0xFFA9B8CF),
            good = Color(0xFF2CC4B8),
            warn = Brand.Amber,
            bad = Color(0xFFFF7B80),
            accent = Brand.ElectricBlue,
            logo = R.drawable.logo_on_dark,
        )
    } else {
        HomeLinkTokens(
            background = Brush.verticalGradient(listOf(Brand.CloudWhite, Color(0xFFE8F1FD), Brand.CloudWhite)),
            glass = Color(0xB3FFFFFF),
            glassBorder = Color(0x1A102B50),
            muted = Color(0xFF52627A),
            good = Color(0xFF0A7E76),
            warn = Color(0xFF9A6200),
            bad = Color(0xFFC62E33),
            accent = Color(0xFF1F63D1),
            logo = R.drawable.logo_on_light,
        )
    }
    val colors = if (dark) DarkColors else LightColors
    // Text that is not inside a Material surface would otherwise be black, also on the dark background.
    CompositionLocalProvider(LocalTokens provides tokens, LocalContentColor provides colors.onBackground) {
        MaterialTheme(colorScheme = colors, typography = AppTypography, content = content)
    }
}
