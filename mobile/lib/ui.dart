import 'dart:async';
import 'dart:ui' show ImageFilter;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';
import 'api.dart';
import 'motion.dart';
import 'theme.dart';

class Brand extends StatelessWidget {
  const Brand({super.key, this.size = 20});
  final double size;
  @override
  Widget build(BuildContext context) => Row(mainAxisSize: MainAxisSize.min, children: [
    // Shown once the client's own file is added; it is never redrawn or recoloured.
    Image.asset('assets/brand/kvkm-logo.png', height: size * 1.7, semanticLabel: 'KVKM SOLUTIONS', frameBuilder: (_, logo, _, _) => Padding(padding: const EdgeInsets.only(right: 8), child: logo), errorBuilder: (_, _, _) => const SizedBox.shrink()),
    Flexible(child: Text('TREND WITH US', style: TextStyle(fontSize: size, fontWeight: FontWeight.w800))),
  ]);
}

enum Look { primary, quiet, danger }
class Btn extends StatelessWidget {
  const Btn(this.label, {super.key, required this.onTap, this.look = Look.primary, this.busy = false, this.icon, this.small = false});
  final String label;
  final VoidCallback? onTap;
  final Look look;
  final bool busy, small;
  final IconData? icon;
  @override
  Widget build(BuildContext context) {
    final on = onTap != null && !busy, r = BorderRadius.circular(14);
    final fg = look == Look.danger ? C.danger : C.text;
    return Press(enabled: on, child: Semantics(button: true, enabled: on, child: AnimatedOpacity(
      opacity: on || busy ? 1 : 0.45, duration: const Duration(milliseconds: 200),
      child: Sheen(on: look == Look.primary && on, child: Material(color: Colors.transparent, child: Ink(
        decoration: BoxDecoration(borderRadius: r, gradient: look == Look.primary ? C.brand : null, border: look == Look.danger ? null : Border.all(color: look == Look.primary ? const Color(0x55FFFFFF) : C.line), boxShadow: look == Look.primary && on ? const [BoxShadow(color: Color(0x66C026FF), blurRadius: 22, offset: Offset(0, 10), spreadRadius: -10)] : null, color: switch (look) { Look.primary => null, Look.quiet => C.raised, Look.danger => C.danger.withValues(alpha: 0.15) }),
        child: InkWell(borderRadius: r, onTap: on ? onTap : null, child: ConstrainedBox(
          constraints: BoxConstraints(minHeight: small ? 44 : 50),
          child: Padding(padding: EdgeInsets.symmetric(horizontal: small ? 14 : 20, vertical: 8), child: Row(mainAxisSize: MainAxisSize.min, mainAxisAlignment: MainAxisAlignment.center, children: [
            if (busy) Padding(padding: const EdgeInsets.only(right: 10), child: SizedBox.square(dimension: 16, child: CircularProgressIndicator(strokeWidth: 2, color: fg)))
            else if (icon != null) Padding(padding: const EdgeInsets.only(right: 8), child: Icon(icon, size: 18, color: fg)),
            Flexible(child: Text(label, textAlign: TextAlign.center, style: TextStyle(color: fg, fontSize: small ? 14 : 15.5, fontWeight: FontWeight.w600))),
          ])),
        )),
      ))),
    )));
  }
}

/// One still light behind every screen, for the clear panels to show.
class GlassPage extends StatelessWidget {
  const GlassPage({super.key, required this.body, this.appBar, this.bottom});
  final Widget body;
  final PreferredSizeWidget? appBar;
  final Widget? bottom;
  @override
  Widget build(BuildContext context) => ColoredBox(color: C.bg, child: Stack(fit: StackFit.expand, children: [
    const RepaintBoundary(child: CustomPaint(painter: _Light())),
    Scaffold(backgroundColor: Colors.transparent, extendBody: bottom != null, appBar: appBar, body: body, bottomNavigationBar: bottom),
  ]));
}
class _Light extends CustomPainter {
  const _Light();
  @override
  void paint(Canvas canvas, Size s) {
    void glow(double x, double y, double r, Color c) {
      final at = Offset(x * s.width, y * s.height), size = r * s.longestSide;
      canvas.drawCircle(at, size, Paint()..shader = RadialGradient(colors: [c, c.withValues(alpha: 0)]).createShader(Rect.fromCircle(center: at, radius: size)));
    }
    glow(0.05, -0.04, 0.52, C.primary.withValues(alpha: 0.46));
    glow(1.1, 0.28, 0.42, C.accent.withValues(alpha: 0.24));
    glow(0.35, 1.06, 0.5, const Color(0xFF6E28FF).withValues(alpha: 0.36));
  }
  @override
  bool shouldRepaint(_Light old) => false;
}

/// Blurs what is behind it. Only for parts that float over content: blur is slow to draw many times.
class Frost extends StatelessWidget {
  const Frost({super.key, required this.child, this.radius = 28});
  final Widget child;
  final double radius;
  @override
  Widget build(BuildContext context) {
    final r = BorderRadius.circular(radius), plain = MediaQuery.highContrastOf(context);
    final body = DecoratedBox(decoration: BoxDecoration(color: plain ? C.solid : null, gradient: plain ? null : C.frost, borderRadius: r, border: Border.all(color: C.line)), child: Material(type: MaterialType.transparency, child: child));
    return ClipRRect(borderRadius: r, child: plain ? body : BackdropFilter(filter: ImageFilter.blur(sigmaX: 22, sigmaY: 22), child: body));
  }
}

class Panel extends StatelessWidget {
  const Panel({super.key, required this.child, this.border = C.line, this.padding = const EdgeInsets.all(18), this.onTap});
  final Widget child;
  final Color border;
  final EdgeInsets padding;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) => DecoratedBox(
    decoration: BoxDecoration(gradient: C.glass, borderRadius: BorderRadius.circular(20), border: Border.all(color: border)),
    child: Material(type: MaterialType.transparency, child: InkWell(borderRadius: BorderRadius.circular(20), onTap: onTap, child: Padding(padding: padding, child: child))),
  );
}

class Note extends StatelessWidget {
  const Note(this.text, {super.key, this.error = true});
  final String text;
  final bool error;
  @override
  Widget build(BuildContext context) => Rise(child: Semantics(liveRegion: true, child: Container(
    width: double.infinity, padding: const EdgeInsets.all(13), decoration: BoxDecoration(color: error ? C.danger.withValues(alpha: 0.12) : C.raised, borderRadius: BorderRadius.circular(14)),
    child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Icon(error ? Icons.error_outline : Icons.info_outline, size: 18, color: error ? C.danger : C.text), const SizedBox(width: 8), Expanded(child: Text(text, style: TextStyle(color: error ? C.danger : C.text)))]),
  )));
}

class Empty extends StatelessWidget {
  const Empty({super.key, required this.icon, required this.title, this.text, this.action});
  final IconData icon;
  final String title;
  final String? text;
  final Widget? action;
  @override
  Widget build(BuildContext context) => Rise(child: Padding(padding: const EdgeInsets.symmetric(vertical: 40, horizontal: 16), child: Column(children: [
    Container(padding: const EdgeInsets.all(14), decoration: BoxDecoration(color: C.raised, borderRadius: BorderRadius.circular(18)), child: Icon(icon, color: C.secondary)),
    const SizedBox(height: 16), Text(title, style: Theme.of(context).textTheme.titleMedium, textAlign: TextAlign.center),
    if (text != null) Padding(padding: const EdgeInsets.only(top: 6), child: Text(text!, style: mutedText, textAlign: TextAlign.center)),
    if (action != null) Padding(padding: const EdgeInsets.only(top: 20), child: action),
  ])));
}

/// Shows the last data while newer data loads, and a retry when there is nothing to show.
class Loaded<T> extends StatelessWidget {
  const Loaded(this.value, {super.key, required this.retry, required this.builder});
  final AsyncValue<T> value;
  final VoidCallback retry;
  final Widget Function(T) builder;
  @override
  Widget build(BuildContext context) {
    final v = value.value;
    if (v != null) return builder(v);
    if (value.hasError) return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Note(errorText(value.error)), const SizedBox(height: 12), Btn('Try again', small: true, look: Look.quiet, onTap: retry)]);
    return const Padding(padding: EdgeInsets.symmetric(vertical: 64), child: Center(child: CircularProgressIndicator(strokeWidth: 3)));
  }
}

/// A scrolling screen with a large title and pull to refresh.
class Screen extends StatelessWidget {
  const Screen({super.key, this.title, this.sub, required this.children, this.onRefresh, this.pushed = false});
  final String? title, sub;
  final List<Widget> children;
  final Future<void> Function()? onRefresh;
  final bool pushed;
  @override
  Widget build(BuildContext context) {
    final list = ListView(
      physics: const AlwaysScrollableScrollPhysics(), padding: EdgeInsets.fromLTRB(16, pushed ? 0 : 12, 16, 32 + MediaQuery.paddingOf(context).bottom),
      children: [
        if (title != null) Padding(padding: const EdgeInsets.only(bottom: 20), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Semantics(header: true, child: Text(title!, style: Theme.of(context).textTheme.headlineMedium)),
          if (sub != null) Padding(padding: const EdgeInsets.only(top: 4), child: Text(sub!, style: mutedText)),
        ])),
        ...children,
      ],
    );
    final body = onRefresh == null ? list : RefreshIndicator(onRefresh: onRefresh!, color: C.secondary, backgroundColor: C.solid, child: list);
    return pushed ? GlassPage(appBar: AppBar(), body: body) : body;
  }
}

class Labeled extends StatelessWidget {
  const Labeled(this.label, {super.key, required this.child, this.hint});
  final String label;
  final String? hint;
  final Widget child;
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
    ExcludeSemantics(child: Text(label, style: const TextStyle(fontWeight: FontWeight.w500))), const SizedBox(height: 6), Semantics(label: label, child: child),
    if (hint != null) Padding(padding: const EdgeInsets.only(top: 6), child: Text(hint!, style: mutedText.copyWith(fontSize: 13))),
  ]);
}

const gap = SizedBox(height: 16);
void toast(BuildContext c, String text) => ScaffoldMessenger.of(c)..hideCurrentSnackBar()..showSnackBar(SnackBar(content: Text(text)));
Future<T?> push<T>(BuildContext c, Widget w) => Navigator.of(c).push<T>(MaterialPageRoute(builder: (_) => w));
Future<void> openLink(BuildContext c, String url) async {
  final u = Uri.tryParse(url);
  final ok = u != null && const {'https', 'http', 'mailto', 'tel'}.contains(u.scheme) && await launchUrl(u, mode: LaunchMode.externalApplication).catchError((_) => false);
  if (!ok && c.mounted) toast(c, 'This link could not be opened.');
}

/// Adds busy and error handling for one action at a time.
mixin Runs<W extends ConsumerStatefulWidget> on ConsumerState<W> {
  String? busy, error;
  Future<void> run(String what, Future<void> Function() f, {bool inline = false}) async {
    if (busy != null) return;
    setState(() { busy = what; error = null; });
    try { await f(); }
    catch (e) { if (mounted) { if (inline) { setState(() => error = errorText(e)); } else { toast(context, errorText(e)); } } }
    finally { if (mounted) setState(() => busy = null); }
  }
}
