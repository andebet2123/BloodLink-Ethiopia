import 'package:flutter/material.dart';

/// BloodLink Ethiopia — Centralized Material 3 Design Tokens (v2.1: Light / Dark / System)
class AppTheme {
  // Light Theme Tokens
  static const Color primaryRed = Color(0xFFD62839);
  static const Color accentRed = Color(0xFFE03A4A);
  static const Color darkRed = Color(0xFFA61E2D);
  static const Color softRed = Color(0xFFFDEEF0);
  static const Color navy = Color(0xFF172B4D);
  static const Color lightBg = Color(0xFFF5F7FB);
  static const Color lightBorder = Color(0xFFE6EAF0);
  static const Color textPrimary = Color(0xFF182230);
  static const Color textSecondary = Color(0xFF667085);
  static const Color emerald = Color(0xFF16865B);
  static const Color amber = Color(0xFFE9A23B);
  static const Color danger = Color(0xFFDC3545);

  // Dark Theme Tokens
  static const Color darkPrimary = Color(0xFFF05260);
  static const Color darkPrimaryContainer = Color(0xFF54212B);
  static const Color darkBg = Color(0xFF10141D);
  static const Color darkSurface = Color(0xFF191F2B);
  static const Color darkSurfaceElevated = Color(0xFF222B39);
  static const Color darkBorder = Color(0xFF303B4D);
  static const Color darkTextPrimary = Color(0xFFF4F6FA);
  static const Color darkTextSecondary = Color(0xFFA6B0C0);
  static const Color darkSuccess = Color(0xFF42C994);
  static const Color darkWarning = Color(0xFFF5BE57);
  static const Color darkError = Color(0xFFFF6B75);

  static const double maxContentWidth = 480.0;

  static ThemeData light() {
    const scheme = ColorScheme(
      brightness: Brightness.light,
      primary: primaryRed,
      onPrimary: Colors.white,
      primaryContainer: softRed,
      onPrimaryContainer: darkRed,
      secondary: navy,
      onSecondary: Colors.white,
      secondaryContainer: Color(0xFFEAF0F8),
      onSecondaryContainer: navy,
      error: danger,
      onError: Colors.white,
      surface: Colors.white,
      onSurface: textPrimary,
      surfaceContainerHighest: Color(0xFFEEF2F7),
      outline: lightBorder,
      outlineVariant: Color(0xFFCDD5E3),
    );
    return ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      scaffoldBackgroundColor: lightBg,
      appBarTheme: const AppBarTheme(
        backgroundColor: Colors.white,
        foregroundColor: navy,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        centerTitle: false,
      ),
      textTheme: const TextTheme(
        titleLarge: TextStyle(
            color: textPrimary,
            fontWeight: FontWeight.w800,
            letterSpacing: -0.3),
        titleMedium: TextStyle(
            color: textPrimary,
            fontWeight: FontWeight.w700,
            letterSpacing: -0.2),
        bodyMedium: TextStyle(color: textPrimary),
        bodySmall: TextStyle(color: textSecondary),
        labelMedium:
            TextStyle(color: textSecondary, fontWeight: FontWeight.w600),
      ),
      cardTheme: CardThemeData(
        color: Colors.white,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(18),
          side: const BorderSide(color: lightBorder),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: Colors.white,
        contentPadding:
            const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: Color(0xFFCDD5E3)),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: Color(0xFFCDD5E3)),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: primaryRed, width: 1.8),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: primaryRed,
          foregroundColor: Colors.white,
          minimumSize: const Size.fromHeight(46),
          shape:
              RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
          textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
        ),
      ),
    );
  }

  static ThemeData dark() {
    const scheme = ColorScheme(
      brightness: Brightness.dark,
      primary: darkPrimary,
      onPrimary: Color(0xFF1A080C),
      primaryContainer: darkPrimaryContainer,
      onPrimaryContainer: Color(0xFFFFDADF),
      secondary: Color(0xFF93C5FD),
      onSecondary: Color(0xFF0B1220),
      secondaryContainer: darkSurfaceElevated,
      onSecondaryContainer: darkTextPrimary,
      error: darkError,
      onError: Color(0xFF1A080C),
      surface: darkSurface,
      onSurface: darkTextPrimary,
      surfaceContainerHighest: darkSurfaceElevated,
      outline: darkBorder,
      outlineVariant: Color(0xFF415068),
    );
    return ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      scaffoldBackgroundColor: darkBg,
      appBarTheme: const AppBarTheme(
        backgroundColor: darkSurface,
        foregroundColor: darkTextPrimary,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        centerTitle: false,
      ),
      textTheme: const TextTheme(
        titleLarge: TextStyle(
            color: darkTextPrimary,
            fontWeight: FontWeight.w800,
            letterSpacing: -0.3),
        titleMedium: TextStyle(
            color: darkTextPrimary,
            fontWeight: FontWeight.w700,
            letterSpacing: -0.2),
        bodyMedium: TextStyle(color: darkTextPrimary),
        bodySmall: TextStyle(color: darkTextSecondary),
        labelMedium:
            TextStyle(color: darkTextSecondary, fontWeight: FontWeight.w600),
      ),
      cardTheme: CardThemeData(
        color: darkSurface,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(18),
          side: const BorderSide(color: darkBorder),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: darkSurfaceElevated,
        contentPadding:
            const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: darkBorder),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: darkBorder),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: darkPrimary, width: 1.8),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: darkPrimary,
          foregroundColor: const Color(0xFF1A080C),
          minimumSize: const Size.fromHeight(46),
          shape:
              RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
          textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
        ),
      ),
    );
  }
}
