import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../api.dart';
import '../format.dart';
import '../media.dart';
import '../motion.dart';
import '../pay.dart';
import '../state.dart';
import '../theme.dart';
import '../ui.dart';
import 'add.dart';
import 'premium.dart';

class Home extends ConsumerStatefulWidget {
  const Home({super.key});
  @override
  ConsumerState<Home> createState() => _HomeState();
}
class _HomeState extends ConsumerState<Home> with Runs {
  @override
  Widget build(BuildContext context) => Loaded(ref.watch(meProvider), retry: () => ref.invalidate(meProvider), builder: (me) {
    final ad = ref.watch(sellsProvider) ? me.ad : null, title = Theme.of(context).textTheme.titleMedium, go = ref.read(tabProvider.notifier).go, stats = ref.watch(usageProvider), left = (me.usage['video'] as Json)['remaining'] as int?;
    return Screen(title: 'Hello, ${me.name.split(' ').first}', onRefresh: () { ref.invalidate(usageProvider); return ref.refresh(meProvider.future); }, children: [
      Rise(child: DecoratedBox(decoration: BoxDecoration(borderRadius: BorderRadius.circular(20), gradient: LinearGradient(colors: [C.primary.withValues(alpha: 0.5), C.accent.withValues(alpha: 0.32)]), border: Border.all(color: C.line)), child: Padding(padding: const EdgeInsets.all(18), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Add media from links', style: title), const SizedBox(height: 4), const Text('One link or a whole list, from any mix of sources you may use.', style: TextStyle(color: Color(0xFFDDD3EA))), const SizedBox(height: 14), Btn('Add links', icon: Icons.playlist_add, onTap: () => go(1)),
      ])))), gap,
      Loaded(stats, retry: () => ref.invalidate(usageProvider), builder: (s) {
        final t = s['totals'] as Json, days = (s['days'] as List).cast<Json>(), recent = (s['recent'] as List).cast<Json>();
        final tiles = [('Downloads', t['all'], C.text), ('Successful', t['completed'], C.success), ('Failed', t['failed'], (t['failed'] as int) > 0 ? C.danger : C.text), (me.video.lifetime ? 'Free videos left' : 'Videos left today', left, C.text)];
        return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          for (var i = 0; i < 4; i += 2) Padding(padding: const EdgeInsets.only(bottom: 10), child: IntrinsicHeight(child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [for (final (n, (name, value, color)) in tiles.sublist(i, i + 2).indexed) ...[if (n > 0) const SizedBox(width: 10), Expanded(child: Rise(index: i + n, child: Panel(padding: const EdgeInsets.all(15), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            value == null ? const Text('No limit', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700)) : Count(value as int, style: TextStyle(fontSize: 28, fontWeight: FontWeight.w700, color: color)), Text(name, style: mutedText.copyWith(fontSize: 13)),
          ]))))]]))),
          const SizedBox(height: 6),
          if (s['activeBatches'] != 0) const _Running(),
          Rise(index: 3, child: Panel(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            SizedBox(width: double.infinity, child: Wrap(alignment: WrapAlignment.spaceBetween, crossAxisAlignment: WrapCrossAlignment.center, children: [Text(me.plan.name, style: title), LinkText(me.plan.tier > 0 ? 'Manage' : ref.watch(sellsProvider) ? 'Upgrade' : 'Details', onTap: () => push(context, const Premium()))])), const SizedBox(height: 8),
            _Usage('Videos', me.video), gap, _Usage('Images', me.image), gap, _Usage('Music', me.music), gap,
            Text('Daily limits reset ${dateTime(me.usage['resetsAt'] as String)}. Only successful downloads count.', style: mutedText.copyWith(fontSize: 13)),
          ]))), gap,
          Rise(index: 4, child: Panel(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text('Last 7 days', style: title), Text(plural(days.fold(0, (n, d) => n + (d['completed'] as int)), 'successful download'), style: mutedText.copyWith(fontSize: 13)), const SizedBox(height: 16), _Week(days)]))),
          if (recent.isNotEmpty) ...[
            const SizedBox(height: 20), Wrap(alignment: WrapAlignment.spaceBetween, crossAxisAlignment: WrapCrossAlignment.center, children: [Text('Recent activity', style: title), LinkText('All downloads', onTap: () => go(2))]), const SizedBox(height: 6),
            for (final (i, j) in recent.indexed) Padding(key: ValueKey(j['id']), padding: const EdgeInsets.only(bottom: 10), child: Rise(index: i, child: JobRow(j, busy: busy == j['id'], onSave: () => run('${j['id']}', () => saveFile(context, ref, '${j['fileId']}')), onAct: (w) => run('${j['id']}', () async { await ref.read(apiProvider).post('/downloads/${j['id']}/$w'); refreshQueue(ref); })))),
          ],
        ]);
      }),
      if (ad != null) Padding(padding: const EdgeInsets.only(top: 16), child: Rise(index: 2, child: Panel(onTap: '${ad['linkUrl']}'.isEmpty ? null : () => openLink(context, '${ad['linkUrl']}'), child: Row(children: [
        if ('${ad['imageUrl']}'.isNotEmpty) Padding(padding: const EdgeInsets.only(right: 14), child: ClipRRect(borderRadius: BorderRadius.circular(12), child: Image.network('${ad['imageUrl']}', width: 60, height: 60, fit: BoxFit.cover, errorBuilder: (_, _, _) => const SizedBox.shrink()))),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text('Advertisement', style: mutedText.copyWith(fontSize: 12)), Text('${ad['title']}', style: const TextStyle(fontWeight: FontWeight.w600)), Text('${ad['body']}', style: mutedText)])),
      ])))),
    ]);
  });
}

class _Running extends ConsumerWidget {
  const _Running();
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final items = (ref.watch(fetchProvider('/media/batches?view=active&pageSize=3')).value?['items'] as List? ?? const []).cast<Json>();
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [for (final b in items) Padding(padding: const EdgeInsets.only(bottom: 12), child: BatchCard(b, onTap: () => push(context, BatchScreen('${b['id']}'))))]);
  }
}

class _Week extends StatelessWidget {
  const _Week(this.days);
  final List<Json> days;
  static const _names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  @override
  Widget build(BuildContext context) {
    final most = days.fold(1, (m, d) => (d['completed'] as int) > m ? d['completed'] as int : m);
    return Row(crossAxisAlignment: CrossAxisAlignment.end, children: [for (final d in days) Expanded(child: Semantics(label: '${d['date']}: ${d['completed']}', excludeSemantics: true, child: Column(children: [
      Text(d['completed'] == 0 ? '' : '${d['completed']}', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)), const SizedBox(height: 4),
      TweenAnimationBuilder<double>(tween: Tween(begin: 0, end: (d['completed'] as int) / most), duration: Duration(milliseconds: still(context) ? 0 : 700), curve: soft, builder: (_, v, _) => Container(width: 24, height: 4 + 86 * v, decoration: BoxDecoration(gradient: v == 0 ? null : const LinearGradient(begin: Alignment.bottomCenter, end: Alignment.topCenter, colors: [C.primary, C.accent]), color: v == 0 ? C.raised : null, borderRadius: BorderRadius.circular(6)))),
      const SizedBox(height: 7), Text(_names[DateTime.parse('${d['date']}').weekday - 1], maxLines: 1, overflow: TextOverflow.clip, textScaler: TextScaler.noScaling, style: mutedText.copyWith(fontSize: 11.5)),
    ])))]);
  }
}

class _Usage extends StatelessWidget {
  const _Usage(this.name, this.a);
  final String name;
  final Allowance a;
  @override
  Widget build(BuildContext context) {
    final limit = a.limit;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Wrap(alignment: WrapAlignment.spaceBetween, spacing: 12, children: [Text(name, style: const TextStyle(fontWeight: FontWeight.w500)), Text('${limit == null ? '${a.used} today, no limit' : '${a.used} of $limit ${a.lifetime ? 'in total' : 'today'}'}${a.fairUse ? ' (fair use)' : ''}', style: mutedText.copyWith(fontSize: 13))]),
      if (limit != null) Padding(padding: const EdgeInsets.only(top: 8), child: ProgressBar(value: limit == 0 ? 1 : a.used / limit, label: '$name used')),
    ]);
  }
}
