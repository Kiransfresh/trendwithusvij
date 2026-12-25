import 'dart:io';
import 'dart:ui' as ui;
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trend_with_us/screens/shell.dart';
import 'fake.dart';

// Draws the main screens of the Play build to pictures for looking at: SHOTS=build/shots flutter test test/shots_test.dart
void main() {
  final out = Platform.environment['SHOTS'];
  testWidgets('pictures of the main screens', skip: out == null, (t) async {
    await t.runAsync(() async {
      final text = FontLoader('PlusJakartaSans');
      for (final f in Directory('assets/fonts').listSync().whereType<File>().where((f) => f.path.endsWith('.ttf'))) { text.addFont(f.readAsBytes().then(ByteData.sublistView)); }
      await text.load(); await (FontLoader('MaterialIcons')..addFont(rootBundle.load('fonts/MaterialIcons-Regular.otf'))).load();
    });
    t.view..physicalSize = const Size(786, 1704)..devicePixelRatio = 2; addTearDown(t.view.reset);
    Future<void> shot(String name) async {
      final layer = t.binding.rootElement!.renderObject!.debugLayer ?? t.renderObject(find.byType(MaterialApp)).debugLayer;
      RenderObject? r = t.renderObject(find.byType(Navigator).first); while (r != null && !r.isRepaintBoundary) { r = r.parent; }
      final l = (r?.debugLayer ?? layer) as OffsetLayer;
      await t.runAsync(() async { final i = await l.toImage(const Rect.fromLTWH(0, 0, 786, 1704), pixelRatio: 0.7); File('$out/$name.png').writeAsBytesSync((await i.toByteData(format: ui.ImageByteFormat.png))!.buffer.asUint8List()); });
    }
    final s = FakeServer();
    await t.open(s, vault: {}, sells: false); await shot('1-welcome'); await t.hit(find.text('Skip')); await shot('2-sign-in'); await t.close();
    await t.open(s, motion: true, sells: false); await shot('3-home');
    for (final (i, tab) in ['Add media', 'Downloads', 'Gallery', 'Profile'].indexed) {
      await t.tap(find.descendant(of: find.byType(BottomBar), matching: find.text(tab)));
      if (i == 0) { await t.pump(); await t.pump(const Duration(milliseconds: 90)); await shot('4-moving'); }
      await t.settle(12);
      await shot('${i + 5}-${tab.toLowerCase()}');
    }
    await t.tap(find.byTooltip('Your plan')); await t.settle(12); await shot('9-plan');
    await t.close();
  });
}
