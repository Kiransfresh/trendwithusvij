import 'package:flutter/cupertino.dart' show CupertinoPageTransitionsBuilder;
import 'package:flutter/material.dart';

abstract final class C {
  static const primary = Color(0xFF941EFF), secondary = Color(0xFFC026FF), accent = Color(0xFFF044D7);
  /// [raised], [line] and [field] are clear, so the light behind them shows through. [solid] is for menus and messages, which must hide what is below.
  static const bg = Color(0xFF090515), solid = Color(0xFF1B1230), raised = Color(0x18FFFFFF), line = Color(0x22FFFFFF), field = Color(0x73090515);
  static const text = Colors.white, muted = Color(0xFFB9AFCB), success = Color(0xFF38D996), danger = Color(0xFFFF7A90), warn = Color(0xFFFFC46B);
  static const brand = LinearGradient(colors: [primary, secondary]);
  static const glass = LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color(0x1CFFFFFF), Color(0x0BFFFFFF), Color(0x14C026FF)], stops: [0, 0.45, 1]);
  static const frost = LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color(0xB02C1C4E), Color(0xC4120B24)]);
}

const mutedText = TextStyle(color: C.muted);
const soft = Cubic(0.22, 1, 0.36, 1);

ThemeData buildTheme() {
  final scheme = ColorScheme.fromSeed(seedColor: C.primary, brightness: Brightness.dark).copyWith(
    primary: C.secondary, onPrimary: Colors.white, secondary: C.accent, surface: C.bg, onSurface: C.text, onSurfaceVariant: C.muted, error: C.danger, outline: C.line,
  );
  OutlineInputBorder edge(Color c, [double w = 1]) => OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: c, width: w));
  final base = ThemeData(useMaterial3: true, colorScheme: scheme, fontFamily: 'PlusJakartaSans', scaffoldBackgroundColor: C.bg);
  return base.copyWith(
    textTheme: base.textTheme.copyWith(
      headlineMedium: const TextStyle(fontFamily: 'PlusJakartaSans', fontSize: 27, fontWeight: FontWeight.w700, letterSpacing: -0.4, height: 1.2),
      titleMedium: const TextStyle(fontFamily: 'PlusJakartaSans', fontSize: 17, fontWeight: FontWeight.w600, height: 1.3),
    ),
    appBarTheme: const AppBarTheme(backgroundColor: Colors.transparent, scrolledUnderElevation: 0, surfaceTintColor: Colors.transparent, centerTitle: false),
    dividerTheme: const DividerThemeData(color: C.line, space: 1, thickness: 1),
    inputDecorationTheme: InputDecorationTheme(
      filled: true, fillColor: C.field, contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14), hintStyle: TextStyle(color: C.muted.withValues(alpha: 0.7)),
      enabledBorder: edge(C.line), focusedBorder: edge(C.secondary, 2), errorBorder: edge(C.danger), focusedErrorBorder: edge(C.danger, 2), errorMaxLines: 3,
    ),
    checkboxTheme: CheckboxThemeData(fillColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? C.primary : null), side: const BorderSide(color: C.muted, width: 1.5)),
    snackBarTheme: SnackBarThemeData(behavior: SnackBarBehavior.floating, backgroundColor: C.solid, contentTextStyle: const TextStyle(fontFamily: 'PlusJakartaSans', color: C.text, fontWeight: FontWeight.w500), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: const BorderSide(color: C.line))),
    dialogTheme: DialogThemeData(backgroundColor: C.solid, surfaceTintColor: Colors.transparent, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24), side: const BorderSide(color: C.line))),
    pageTransitionsTheme: const PageTransitionsTheme(builders: {TargetPlatform.android: FadeForwardsPageTransitionsBuilder(backgroundColor: C.bg), TargetPlatform.iOS: CupertinoPageTransitionsBuilder()}),
  );
}
