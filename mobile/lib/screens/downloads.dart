import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../api.dart';
import '../media.dart';
import '../motion.dart';
import '../state.dart';
import '../theme.dart';
import '../ui.dart';
import 'add.dart';

class Pager extends StatelessWidget {
  const Pager({super.key, required this.page, required this.total, required this.size, required this.onPage});
  final int page, total, size;
  final ValueChanged<int> onPage;
  @override
  Widget build(BuildContext context) {
    final last = (total / size).ceil();
    if (last <= 1) return const SizedBox.shrink();
    return Padding(padding: const EdgeInsets.only(top: 20), child: Wrap(alignment: WrapAlignment.center, crossAxisAlignment: WrapCrossAlignment.center, spacing: 14, children: [
      Btn('Previous', small: true, look: Look.quiet, onTap: page > 1 ? () => onPage(page - 1) : null), Text('Page $page of $last', style: mutedText), Btn('Next', small: true, look: Look.quiet, onTap: page < last ? () => onPage(page + 1) : null),
    ]));
  }
}

class Downloads extends ConsumerStatefulWidget {
  const Downloads({super.key});
  @override
  ConsumerState<Downloads> createState() => _DownloadsState();
}
enum _View { active, history, bulk }
class _DownloadsState extends ConsumerState<Downloads> with Runs {
  _View _view = _View.active;
  bool get _history => _view == _View.history;
  int _page = 1;
  Set<String> _live = {};
  final _landed = <Json>[];
  String get _path => _view == _View.bulk ? '/media/batches?page=$_page' : '/downloads?view=finished&page=$_page';
  dynamic get _source => _view == _View.active ? activeProvider : fetchProvider(_path);
  void _open(_View v) { if (v != _View.active) ref.invalidate(fetchProvider); setState(() { _view = v; _page = 1; _landed.clear(); }); }
  void _remove(String id) => run(id, () async { await ref.read(apiProvider).call('DELETE', '/downloads/$id'); ref.invalidate(fetchProvider(_path)); ref.invalidate(usageProvider); });
  Future<void> _clear() async {
    final sure = await showDialog<bool>(context: context, builder: (c) => AlertDialog(title: const Text('Clear the history?'), content: const Text('Files in your gallery stay.', style: mutedText), actions: [Btn('Keep history', small: true, look: Look.quiet, onTap: () => Navigator.pop(c, false)), Btn('Clear history', small: true, look: Look.danger, onTap: () => Navigator.pop(c, true))]));
    if (sure == true && mounted) _remove('history');
  }

  void _act(Json j, String what) => run('${j['id']}', () async {
    await ref.read(apiProvider).post('/downloads/${j['id']}/$what');
    _landed.removeWhere((x) => x['id'] == j['id']);
    refreshQueue(ref);
    if (_history) ref.invalidate(fetchProvider(_path));
    if (what == 'retry' && mounted) _open(_View.active);
  });
  /// Keeps rows that have just ended in view, so the tick is seen before they live in History only.
  Future<void> _ended(Set<String> ids) async {
    try {
      final r = await ref.read(apiProvider).get('/downloads?view=finished&page=1');
      final rows = (r['items'] as List).cast<Json>().where((j) => ids.contains(j['id']) && j['status'] != 'CANCELLED').toList();
      if (!mounted || rows.isEmpty) return;
      HapticFeedback.lightImpact();
      setState(() => _landed.insertAll(0, rows));
      ref.invalidate(meProvider);
    } on ApiException { /* History still shows them. */ }
  }

  @override
  Widget build(BuildContext context) {
    ref.listen(activeProvider, (_, now) {
      final items = now.value?['items'] as List?;
      if (items == null || now.isLoading) return;
      final ids = {for (final j in items) j['id'] as String}, gone = _live.difference(ids);
      _live = ids;
      if (gone.isNotEmpty) _ended(gone);
    });
    final active = ref.watch(activeProvider), value = _view == _View.active ? active : ref.watch(fetchProvider(_path));
    return Screen(title: 'Downloads', onRefresh: () => ref.refresh(_source.future), children: [
      SlidingTabs(items: const {_View.active: 'In progress', _View.history: 'History', _View.bulk: 'Bulk'}, value: _view, onChanged: _open), gap,
      Swap(child: KeyedSubtree(key: ValueKey((_view, _page)), child: Loaded(value, retry: () => ref.invalidate(_source), builder: (r) {
        final items = [...(r['items'] as List).cast<Json>(), if (_view == _View.active) ..._landed];
        if (items.isEmpty) {
          return _view == _View.bulk ? Empty(icon: Icons.playlist_add_check, title: 'No bulk downloads yet', text: 'Paste several links to start one.', action: Btn('Add links', onTap: () => ref.read(tabProvider.notifier).go(1))) : _history ? const Empty(icon: Icons.history, title: 'No history yet', text: 'Completed, failed and cancelled downloads appear here.')
            : Empty(icon: Icons.download_outlined, title: 'Nothing is downloading', text: 'Finished downloads move to History.', action: Btn('Add media', onTap: () => ref.read(tabProvider.notifier).go(1)));
        }
        return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          if (_history) Align(alignment: Alignment.centerRight, child: LinkText('Clear history', onTap: _clear)),
          for (final (i, j) in items.indexed) Padding(key: ValueKey(j['id']), padding: const EdgeInsets.only(bottom: 10), child: Rise(index: i, child: _view == _View.bulk
            ? BatchCard(j, onTap: () async { await push(context, BatchScreen('${j['id']}')); if (mounted) ref.invalidate(fetchProvider(_path)); })
            : JobRow(j, busy: busy == j['id'], onAct: (w) => _act(j, w), onSave: () => run('${j['id']}', () => saveFile(context, ref, '${j['fileId']}')), onRemove: _history ? () => _remove('${j['id']}') : null))),
          if (_view != _View.active) Pager(page: _page, total: r['total'] as int, size: 20, onPage: (p) => setState(() => _page = p)),
        ]);
      }))),
    ]);
  }
}
