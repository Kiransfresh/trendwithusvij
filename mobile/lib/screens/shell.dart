import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../motion.dart';
import '../pay.dart';
import '../state.dart';
import '../theme.dart';
import '../ui.dart';
import 'add.dart';
import 'downloads.dart';
import 'gallery.dart';
import 'home.dart';
import 'premium.dart';
import 'profile.dart';

class Shell extends ConsumerWidget {
  const Shell({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final at = ref.watch(tabProvider), go = ref.read(tabProvider.notifier).go;
    final unread = ref.watch(meProvider).value?.unread ?? 0;
    return PopScope(
      canPop: at == 0, onPopInvokedWithResult: (done, _) { if (!done) go(0); },
      child: GlassPage(
        appBar: AppBar(title: const Brand(size: 17), titleSpacing: 16, actions: [
          IconButton(tooltip: ref.watch(sellsProvider) ? 'Premium' : 'Your plan', onPressed: () => push(context, const Premium()), icon: const Icon(Icons.auto_awesome_outlined)),
          IconButton(tooltip: unread > 0 ? 'Notifications, $unread unread' : 'Notifications', onPressed: () => push(context, const Notifications()), icon: Badge(isLabelVisible: unread > 0, backgroundColor: C.accent, child: const Icon(Icons.notifications_none))), const SizedBox(width: 4),
        ]),
        body: SlideSwap(index: at, child: const [Home(), Add(), Downloads(), Gallery(), Profile()][at]),
        bottom: BottomBar(at: at, onTap: go),
      ),
    );
  }
}

/// Five sections with a highlight that glides to the current one.
class BottomBar extends StatelessWidget {
  const BottomBar({super.key, required this.at, required this.onTap});
  final int at;
  final ValueChanged<int> onTap;
  static const _items = [(Icons.home_outlined, Icons.home_rounded, 'Home'), (Icons.playlist_add, Icons.playlist_add, 'Add media'), (Icons.download_outlined, Icons.download_rounded, 'Downloads'), (Icons.photo_library_outlined, Icons.photo_library, 'Gallery'), (Icons.person_outline, Icons.person, 'Profile')];
  @override
  Widget build(BuildContext context) => SafeArea(top: false, minimum: const EdgeInsets.fromLTRB(12, 0, 12, 12), child: Frost(
    child: LayoutBuilder(builder: (context, box) {
      final w = box.maxWidth / _items.length, ms = Duration(milliseconds: still(context) ? 0 : 340);
      return Stack(children: [
        AnimatedPositioned(duration: ms, curve: soft, top: 9, left: w * at + (w - 52) / 2, width: 52, height: 30, child: const DecoratedBox(key: Key('spot'), decoration: BoxDecoration(gradient: C.brand, borderRadius: BorderRadius.all(Radius.circular(15))))),
        Row(children: [for (final (i, (off, on, label)) in _items.indexed) Expanded(child: Semantics(selected: i == at, button: true, child: InkResponse(
          onTap: () { if (i != at) { HapticFeedback.selectionClick(); onTap(i); } }, radius: 44,
          child: Padding(padding: const EdgeInsets.only(top: 9, bottom: 9), child: Column(mainAxisSize: MainAxisSize.min, children: [
            SizedBox(height: 30, child: AnimatedScale(scale: i == at ? 1.08 : 1, duration: ms, curve: Curves.easeOutBack, child: Icon(i == at ? on : off, size: 22, color: i == at ? C.text : C.muted))),
            const SizedBox(height: 3), Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, textScaler: MediaQuery.textScalerOf(context).clamp(maxScaleFactor: 1.3), style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w500, color: i == at ? C.text : C.muted)),
          ])),
        )))]),
      ]);
    }),
  ));
}
