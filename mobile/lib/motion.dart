import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'theme.dart';

bool still(BuildContext c) => MediaQuery.disableAnimationsOf(c);

/// Fades and lifts its child into place once. Give list items their index so they arrive in turn.
class Rise extends StatefulWidget {
  const Rise({super.key, this.index = 0, required this.child});
  final int index;
  final Widget child;
  @override
  State<Rise> createState() => _RiseState();
}
class _RiseState extends State<Rise> with SingleTickerProviderStateMixin {
  late final int _wait = math.min(widget.index, 6) * 45;
  late final _c = AnimationController(vsync: this, duration: Duration(milliseconds: 420 + _wait));
  late final _t = CurvedAnimation(parent: _c, curve: Interval(_wait / (420 + _wait), 1, curve: soft));
  @override
  void didChangeDependencies() { super.didChangeDependencies(); if (still(context)) { _c.value = 1; } else if (!_c.isCompleted) { _c.forward(); } }
  @override
  void dispose() { _t.dispose(); _c.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => FadeTransition(opacity: _t, child: AnimatedBuilder(animation: _t, child: widget.child, builder: (_, w) => Transform.translate(offset: Offset(0, 14 * (1 - _t.value)), child: w)));
}

/// Shrinks slightly while pressed.
class Press extends StatefulWidget {
  const Press({super.key, required this.child, this.enabled = true});
  final Widget child;
  final bool enabled;
  @override
  State<Press> createState() => _PressState();
}
class _PressState extends State<Press> {
  bool _down = false;
  void _set(bool v) { if (_down != v) setState(() => _down = v); }
  @override
  Widget build(BuildContext context) => Listener(
    onPointerDown: (_) => _set(widget.enabled), onPointerUp: (_) => _set(false), onPointerCancel: (_) => _set(false),
    child: AnimatedScale(scale: _down && !still(context) ? 0.97 : 1, duration: const Duration(milliseconds: 140), curve: Curves.easeOut, child: widget.child),
  );
}

/// Choices with a highlight that slides to the selected one.
class SlidingTabs<T> extends StatelessWidget {
  const SlidingTabs({super.key, required this.items, required this.value, required this.onChanged});
  final Map<T, String> items;
  final T value;
  final ValueChanged<T> onChanged;
  @override
  Widget build(BuildContext context) {
    final keys = items.keys.toList(), n = keys.length, at = keys.indexOf(value);
    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(color: C.field, borderRadius: BorderRadius.circular(14), border: Border.all(color: C.line)),
      child: Stack(children: [
        Positioned.fill(child: AnimatedAlign(
          alignment: Alignment(n == 1 ? 0 : -1 + 2 * at / (n - 1), 0), duration: Duration(milliseconds: still(context) ? 0 : 320), curve: soft,
          child: FractionallySizedBox(widthFactor: 1 / n, heightFactor: 1, child: DecoratedBox(decoration: BoxDecoration(color: C.raised, borderRadius: BorderRadius.circular(10)))),
        )),
        Row(children: [for (final k in keys) Expanded(child: Semantics(
          button: true, selected: k == value,
          child: InkWell(
            borderRadius: BorderRadius.circular(10), onTap: () => onChanged(k),
            child: ConstrainedBox(constraints: const BoxConstraints(minHeight: 44), child: Center(child: Padding(padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 6), child: AnimatedDefaultTextStyle(
              duration: const Duration(milliseconds: 200), textAlign: TextAlign.center,
              style: TextStyle(fontFamily: 'PlusJakartaSans', fontSize: 13, fontWeight: FontWeight.w600, color: k == value ? C.text : C.muted), child: Text(items[k]!),
            )))),
          ),
        ))]),
      ]),
    );
  }
}

/// A bar that fills to its value. While work is running, light passes over it.
class ProgressBar extends StatefulWidget {
  const ProgressBar({super.key, required this.value, required this.label, this.live = false});
  final double value;
  final String label;
  final bool live;
  @override
  State<ProgressBar> createState() => _ProgressBarState();
}
class _ProgressBarState extends State<ProgressBar> with SingleTickerProviderStateMixin {
  late final _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1600));
  void _run() { if (widget.live && !still(context)) { if (!_c.isAnimating) _c.repeat(); } else { _c.stop(); } }
  @override
  void didChangeDependencies() { super.didChangeDependencies(); _run(); }
  @override
  void didUpdateWidget(ProgressBar old) { super.didUpdateWidget(old); _run(); }
  @override
  void dispose() { _c.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    final v = widget.value.clamp(0.0, 1.0);
    return Semantics(label: widget.label, value: '${(v * 100).round()}%', child: ClipRRect(borderRadius: BorderRadius.circular(4), child: Container(
      height: 8, color: C.raised, alignment: Alignment.centerLeft,
      child: TweenAnimationBuilder<double>(
        tween: Tween(begin: 0, end: v), duration: Duration(milliseconds: still(context) ? 0 : 700), curve: soft,
        builder: (_, w, child) => FractionallySizedBox(widthFactor: w, heightFactor: 1, child: child),
        child: ClipRRect(borderRadius: BorderRadius.circular(4), child: Stack(fit: StackFit.expand, children: [
          const DecoratedBox(decoration: BoxDecoration(gradient: LinearGradient(colors: [C.primary, C.accent]))),
          if (widget.live) AnimatedBuilder(animation: _c, builder: (_, w) => FractionalTranslation(translation: Offset(-1 + 2 * _c.value, 0), child: w), child: const DecoratedBox(decoration: BoxDecoration(gradient: LinearGradient(colors: [Colors.transparent, Color(0x73FFFFFF), Colors.transparent])))),
        ])),
      ),
    )));
  }
}

/// Swaps its child with a short fade and lift whenever the child's key changes.
class Swap extends StatelessWidget {
  const Swap({super.key, required this.child});
  final Widget child;
  @override
  Widget build(BuildContext context) => AnimatedSwitcher(
    duration: Duration(milliseconds: still(context) ? 0 : 300), reverseDuration: Duration(milliseconds: still(context) ? 0 : 120), switchInCurve: soft, switchOutCurve: Curves.easeIn,
    layoutBuilder: (now, before) => Stack(alignment: Alignment.topCenter, children: [...before, ?now]),
    transitionBuilder: (w, a) => FadeTransition(opacity: a, child: SlideTransition(position: Tween(begin: const Offset(0, 0.025), end: Offset.zero).animate(a), child: w)),
    child: child,
  );
}

/// A text link whose underline draws itself in, and sweeps through again when pressed.
class LinkText extends StatefulWidget {
  const LinkText(this.text, {super.key, required this.onTap, this.size = 14.5});
  final String text;
  final VoidCallback onTap;
  final double size;
  @override
  State<LinkText> createState() => _LinkTextState();
}
class _LinkTextState extends State<LinkText> with SingleTickerProviderStateMixin {
  // 0 to 1 draws the line in; 1 to 2 clears it from the left while a new one follows.
  late final _c = AnimationController(vsync: this, upperBound: 2, duration: const Duration(milliseconds: 900));
  @override
  void didChangeDependencies() { super.didChangeDependencies(); if (still(context)) { _c.value = 1; } else if (_c.value == 0) { _c.animateTo(1, duration: const Duration(milliseconds: 600), curve: soft); } }
  @override
  void dispose() { _c.dispose(); super.dispose(); }
  void _sweep() { if (still(context)) return; _c.value = 1; _c.animateTo(2, duration: const Duration(milliseconds: 520), curve: soft); }
  @override
  Widget build(BuildContext context) => Semantics(link: true, child: InkWell(
    borderRadius: BorderRadius.circular(8), onTapDown: (_) => _sweep(), onTap: widget.onTap,
    child: Padding(padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 12), child: CustomPaint(
      foregroundPainter: _Underline(_c), child: Padding(padding: const EdgeInsets.only(bottom: 3), child: Text(widget.text, style: TextStyle(color: C.text, fontSize: widget.size, fontWeight: FontWeight.w600))),
    )),
  ));
}
class _Underline extends CustomPainter {
  _Underline(this.t) : super(repaint: t);
  final Animation<double> t;
  @override
  void paint(Canvas canvas, Size s) {
    final p = Paint()..color = C.secondary..strokeWidth = 1.6..strokeCap = StrokeCap.round, y = s.height - 0.8;
    void line(double a, double b) { if (b > a) canvas.drawLine(Offset(a * s.width, y), Offset(b * s.width, y), p); }
    final v = t.value;
    if (v <= 1) { line(0, v); return; }
    final k = v - 1;
    line((k * 1.5).clamp(0.0, 1.0), 1);
    line(0, ((k - 0.35) / 0.65).clamp(0.0, 1.0));
  }
  @override
  bool shouldRepaint(_Underline old) => false;
}

/// One pass of light across a surface when it first appears.
class Sheen extends StatefulWidget {
  const Sheen({super.key, required this.child, this.on = true, this.radius = 14});
  final Widget child;
  final bool on;
  final double radius;
  @override
  State<Sheen> createState() => _SheenState();
}
class _SheenState extends State<Sheen> with SingleTickerProviderStateMixin {
  late final _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1500));
  void _run() { if (widget.on && !still(context) && _c.value == 0) _c.forward(); }
  @override
  void didChangeDependencies() { super.didChangeDependencies(); _run(); }
  @override
  void didUpdateWidget(Sheen old) { super.didUpdateWidget(old); _run(); }
  @override
  void dispose() { _c.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => Stack(fit: StackFit.passthrough, children: [widget.child, Positioned.fill(child: IgnorePointer(child: ClipRRect(borderRadius: BorderRadius.circular(widget.radius), child: AnimatedBuilder(
    animation: _c,
    builder: (_, w) => _c.isAnimating ? FractionalTranslation(translation: Offset(-1.2 + 2.4 * Curves.easeInOutCubic.transform(((_c.value - 0.35) / 0.65).clamp(0.0, 1.0)), 0), child: w) : const SizedBox.shrink(),
    child: const DecoratedBox(decoration: BoxDecoration(gradient: LinearGradient(begin: Alignment(-0.5, -0.4), end: Alignment(0.5, 0.4), colors: [Colors.transparent, Color(0x55FFFFFF), Colors.transparent]))),
  ))))]);
}

/// A thin brand-coloured light that travels round the edge. Meant for one highlighted card.
class ShineBorder extends StatefulWidget {
  const ShineBorder({super.key, required this.child, this.radius = 18});
  final Widget child;
  final double radius;
  @override
  State<ShineBorder> createState() => _ShineBorderState();
}
class _ShineBorderState extends State<ShineBorder> with SingleTickerProviderStateMixin {
  late final _c = AnimationController(vsync: this, duration: const Duration(seconds: 5));
  @override
  void didChangeDependencies() { super.didChangeDependencies(); if (still(context)) { _c.stop(); } else if (!_c.isAnimating) { _c.repeat(); } }
  @override
  void dispose() { _c.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => RepaintBoundary(child: CustomPaint(foregroundPainter: _Shine(_c, widget.radius), child: widget.child));
}
class _Shine extends CustomPainter {
  _Shine(this.t, this.radius) : super(repaint: t);
  final Animation<double> t;
  final double radius;
  @override
  void paint(Canvas canvas, Size s) {
    final box = Offset.zero & s;
    canvas.drawRRect(RRect.fromRectAndRadius(box.deflate(0.9), Radius.circular(radius)), Paint()
      ..style = PaintingStyle.stroke..strokeWidth = 1.8
      ..shader = SweepGradient(colors: const [C.line, C.primary, C.secondary, C.accent, C.line, C.line], stops: const [0, 0.14, 0.24, 0.32, 0.42, 1], transform: GradientRotation(t.value * 2 * math.pi)).createShader(box));
  }
  @override
  bool shouldRepaint(_Shine old) => old.radius != radius;
}

/// Counts from the old number to the new one.
class Count extends StatelessWidget {
  const Count(this.value, {super.key, this.format, this.style});
  final int value;
  final String Function(int)? format;
  final TextStyle? style;
  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
    tween: Tween(end: value.toDouble()), duration: Duration(milliseconds: still(context) ? 0 : 500), curve: soft,
    builder: (_, v, _) => Text((format ?? (n) => '$n')(v.round()), style: (style ?? const TextStyle()).copyWith(fontFeatures: const [FontFeature.tabularFigures()])),
  );
}

enum Mark { waiting, running, done, failed }
/// A ring that fills around a falling arrow; on success the arrow becomes a tick and the ring opens outwards.
class DownloadMark extends StatefulWidget {
  const DownloadMark({super.key, required this.mark, this.progress = 0, this.size = 44});
  final Mark mark;
  final double progress, size;
  @override
  State<DownloadMark> createState() => _DownloadMarkState();
}
class _DownloadMarkState extends State<DownloadMark> with TickerProviderStateMixin {
  late final _fall = AnimationController(vsync: this, duration: const Duration(milliseconds: 1300));
  late final _end = AnimationController(vsync: this, duration: const Duration(milliseconds: 700), value: widget.mark == Mark.done ? 1 : 0);
  void _run() {
    if (widget.mark == Mark.running && !still(context)) { if (!_fall.isAnimating) _fall.repeat(); } else { _fall..stop()..value = 0; }
    if (widget.mark != Mark.done) { _end.value = 0; } else if (_end.value == 0) { still(context) ? _end.value = 1 : _end.forward(); }
  }
  @override
  void didChangeDependencies() { super.didChangeDependencies(); _run(); }
  @override
  void didUpdateWidget(DownloadMark old) { super.didUpdateWidget(old); _run(); }
  @override
  void dispose() { _fall.dispose(); _end.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => ExcludeSemantics(child: TweenAnimationBuilder<double>(
    tween: Tween(end: widget.mark == Mark.running ? widget.progress.clamp(0.0, 1.0) : widget.mark == Mark.done ? 1 : 0), duration: Duration(milliseconds: still(context) ? 0 : 600), curve: soft,
    builder: (_, p, _) => CustomPaint(size: Size.square(widget.size), painter: _MarkPainter(p, widget.mark, _fall, _end)),
  ));
}
class _MarkPainter extends CustomPainter {
  _MarkPainter(this.p, this.mark, this.fall, this.end) : super(repaint: Listenable.merge([fall, end]));
  final double p;
  final Mark mark;
  final Animation<double> fall, end;
  @override
  void paint(Canvas canvas, Size s) {
    final m = s.center(Offset.zero), r = s.width / 2 - 3, e = end.value;
    final ring = mark == Mark.done ? C.success : mark == Mark.failed ? C.danger : C.secondary;
    Paint stroke(Color c, double w) => Paint()..color = c..style = PaintingStyle.stroke..strokeWidth = w..strokeCap = StrokeCap.round..strokeJoin = StrokeJoin.round;
    canvas.drawCircle(m, r, stroke(C.line, 2.5));
    if (p > 0) canvas.drawArc(Rect.fromCircle(center: m, radius: r), -math.pi / 2, 2 * math.pi * p, false, stroke(ring, 2.5));
    if (e > 0 && e < 1) canvas.drawCircle(m, r + 9 * soft.transform(e), stroke(C.success.withValues(alpha: 0.7 * (1 - e)), 2));
    final u = s.width / 44;
    if (mark == Mark.done) {
      final tick = Path()..moveTo(m.dx - 7 * u, m.dy + 0.5 * u)..lineTo(m.dx - 2 * u, m.dy + 5.5 * u)..lineTo(m.dx + 7.5 * u, m.dy - 5 * u);
      final measure = tick.computeMetrics().first;
      canvas.drawPath(measure.extractPath(0, measure.length * soft.transform(e)), stroke(C.success, 2.6));
    } else if (mark == Mark.failed) {
      canvas..drawLine(m + Offset(-5 * u, -5 * u), m + Offset(5 * u, 5 * u), stroke(C.danger, 2.6))..drawLine(m + Offset(5 * u, -5 * u), m + Offset(-5 * u, 5 * u), stroke(C.danger, 2.6));
    } else {
      // Leaves through the bottom of the ring and comes back in at the top.
      final f = fall.value, y = f == 0 ? 0.0 : (f < 0.5 ? Curves.easeIn.transform(f * 2) * 26 : -26 * (1 - soft.transform((f - 0.5) * 2))) * u;
      canvas..save()..clipPath(Path()..addOval(Rect.fromCircle(center: m, radius: r - 2)));
      final c = m.translate(0, y), pen = stroke(mark == Mark.waiting ? C.muted : C.text, 2.4);
      canvas..drawLine(c + Offset(0, -7 * u), c + Offset(0, 7 * u), pen)..drawPath(Path()..moveTo(c.dx - 5.5 * u, c.dy + 1.5 * u)..lineTo(c.dx, c.dy + 7 * u)..lineTo(c.dx + 5.5 * u, c.dy + 1.5 * u), pen)..restore();
    }
  }
  @override
  bool shouldRepaint(_MarkPainter old) => old.p != p || old.mark != mark;
}

/// Moves between neighbouring sections in the direction of travel.
class SlideSwap extends StatefulWidget {
  const SlideSwap({super.key, required this.index, required this.child});
  final int index;
  final Widget child;
  @override
  State<SlideSwap> createState() => _SlideSwapState();
}
class _SlideSwapState extends State<SlideSwap> {
  double _way = 1;
  @override
  void didUpdateWidget(SlideSwap old) { super.didUpdateWidget(old); if (old.index != widget.index) _way = widget.index > old.index ? 1 : -1; }
  @override
  Widget build(BuildContext context) => AnimatedSwitcher(
    duration: Duration(milliseconds: still(context) ? 0 : 360), reverseDuration: Duration(milliseconds: still(context) ? 0 : 90), switchInCurve: soft, switchOutCurve: Curves.easeIn,
    transitionBuilder: (w, a) => FadeTransition(opacity: a, child: SlideTransition(position: Tween(begin: Offset((w.key == ValueKey(widget.index) ? 0.12 : -0.06) * _way, 0), end: Offset.zero).animate(a), child: w)),
    child: KeyedSubtree(key: ValueKey(widget.index), child: widget.child),
  );
}

/// Eases to its child's new height. Changes at once when the phone is set to remove animations.
class Grow extends StatelessWidget {
  const Grow({super.key, required this.child});
  final Widget child;
  @override
  Widget build(BuildContext context) => still(context) ? child : AnimatedSize(duration: const Duration(milliseconds: 280), curve: soft, alignment: Alignment.topCenter, child: child);
}
