import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../api.dart';
import '../format.dart';
import '../media.dart';
import '../motion.dart';
import '../state.dart';
import '../theme.dart';
import '../ui.dart';
import 'downloads.dart';
import 'player.dart';

class Gallery extends ConsumerStatefulWidget {
  const Gallery({super.key});
  @override
  ConsumerState<Gallery> createState() => _GalleryState();
}
class _GalleryState extends ConsumerState<Gallery> {
  final _search = TextEditingController();
  Timer? _typing;
  String _kind = 'VIDEO', _sort = 'newest', _term = '';
  bool _fav = false;
  int _page = 1;
  @override
  void dispose() { _typing?.cancel(); _search.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    final advanced = ref.watch(meProvider).value?.plan.advancedGallery ?? false, image = _kind == 'IMAGE';
    final query = Uri(queryParameters: {'kind': _kind, 'page': '$_page', 'pageSize': '24', if (advanced) ...{'sort': _sort, 'favourites': '$_fav', if (_term.isNotEmpty) 'search': _term}}).query;
    final files = filesProvider(query);
    Future<void> open(Json f) async { await push(context, Viewer(f, advanced: advanced)); ref.invalidate(filesProvider); }
    return Screen(title: 'Gallery', onRefresh: () => ref.refresh(files.future), children: [
      SlidingTabs(items: const {'VIDEO': 'Videos', 'IMAGE': 'Images', 'AUDIO': 'Music'}, value: _kind, onChanged: (k) => setState(() { _kind = k; _page = 1; })), gap,
      if (advanced) ...[
        TextField(controller: _search, decoration: const InputDecoration(hintText: 'Search by name', prefixIcon: Icon(Icons.search)), onChanged: (v) { _typing?.cancel(); _typing = Timer(const Duration(milliseconds: 350), () => setState(() { _term = v.trim(); _page = 1; })); }), const SizedBox(height: 10),
        Row(children: [
          Expanded(child: DropdownButtonFormField<String>(initialValue: _sort, isExpanded: true, dropdownColor: C.solid, items: const [DropdownMenuItem(value: 'newest', child: Text('Newest')), DropdownMenuItem(value: 'oldest', child: Text('Oldest')), DropdownMenuItem(value: 'largest', child: Text('Largest')), DropdownMenuItem(value: 'name', child: Text('Name'))], onChanged: (v) => setState(() => _sort = v!))), const SizedBox(width: 10),
          Semantics(selected: _fav, child: Btn('Favourites', small: true, look: Look.quiet, icon: _fav ? Icons.favorite : Icons.favorite_border, onTap: () => setState(() { _fav = !_fav; _page = 1; }))),
        ]), gap,
      ],
      Swap(child: KeyedSubtree(key: ValueKey(query), child: Loaded(ref.watch(files), retry: () => ref.invalidate(files), builder: (r) {
        final items = (r['items'] as List).cast<Json>();
        if (items.isEmpty) { final filtered = _term.isNotEmpty || _fav; return Empty(icon: Icons.photo_library_outlined, title: filtered ? 'No matches' : 'No ${const {'VIDEO': 'videos', 'IMAGE': 'images'}[_kind] ?? 'music'} yet', action: filtered ? null : Btn('Add media', onTap: () => ref.read(tabProvider.notifier).go(1))); }
        return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          if (!image) for (final (i, f) in items.indexed) Padding(padding: const EdgeInsets.only(bottom: 10), child: Rise(index: i, child: Press(child: Panel(padding: const EdgeInsets.all(12), onTap: () => open(f), child: Row(children: [
            Container(width: 72, height: 52, decoration: BoxDecoration(color: C.raised, borderRadius: BorderRadius.circular(12)), child: Icon(_kind == 'AUDIO' ? Icons.music_note : Icons.play_arrow_rounded, color: C.secondary, size: 30)), const SizedBox(width: 14),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text('${f['filename']}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600)), Text(fileLine(f['sizeBytes'] as num, '${f['createdAt']}'), style: mutedText.copyWith(fontSize: 13))])),
            if (f['favourite'] == true) const Icon(Icons.favorite, size: 18, color: C.accent, semanticLabel: 'Favourite'),
          ])))))
          else GridView.builder(shrinkWrap: true, physics: const NeverScrollableScrollPhysics(), padding: EdgeInsets.zero, gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(maxCrossAxisExtent: 220, mainAxisSpacing: 10, crossAxisSpacing: 10), itemCount: items.length, itemBuilder: (_, i) {
            final f = items[i];
            return Rise(index: i, child: Press(child: Semantics(button: true, label: '${f['filename']}', child: GestureDetector(onTap: () => open(f), child: ClipRRect(borderRadius: BorderRadius.circular(16), child: ColoredBox(color: C.raised, child: Stack(fit: StackFit.expand, children: [
              Hero(tag: 'file-${f['id']}', child: Image.network(ref.read(apiProvider).absolute(f['previewUrl']), fit: BoxFit.cover, cacheWidth: 480, frameBuilder: (_, w, frame, sync) => sync ? w : AnimatedOpacity(opacity: frame == null ? 0 : 1, duration: const Duration(milliseconds: 350), child: w), errorBuilder: (_, _, _) => const Icon(Icons.broken_image_outlined, color: C.muted))),
              if (f['favourite'] == true) const Positioned(right: 10, top: 10, child: Icon(Icons.favorite, size: 20, color: C.accent)),
            ])))))));
          }),
          Pager(page: _page, total: r['total'] as int, size: 24, onPage: (p) => setState(() => _page = p)),
        ]);
      }))),
    ]);
  }
}

class Viewer extends ConsumerStatefulWidget {
  const Viewer(this.file, {super.key, required this.advanced});
  final Json file;
  final bool advanced;
  @override
  ConsumerState<Viewer> createState() => _ViewerState();
}
class _ViewerState extends ConsumerState<Viewer> with Runs {
  late Json _f = widget.file;
  String get _path => '/files/${_f['id']}';
  Future<void> _delete() async {
    final sure = await showDialog<bool>(context: context, builder: (c) => AlertDialog(title: const Text('Delete this file?'), content: const Text('This cannot be undone.', style: mutedText), actions: [Btn('Keep file', small: true, look: Look.quiet, onTap: () => Navigator.pop(c, false)), Btn('Delete file', small: true, look: Look.danger, onTap: () => Navigator.pop(c, true))]));
    if (sure != true || !mounted) return;
    await run('delete', () async { await ref.read(apiProvider).call('DELETE', _path); if (mounted) { toast(context, 'File deleted.'); Navigator.pop(context); } });
  }
  @override
  Widget build(BuildContext context) {
    final fav = _f['favourite'] == true, kind = '${_f['kind']}', url = ref.read(apiProvider).absolute(_f['previewUrl']), until = _f['expiresAt'] as String?;
    return Screen(pushed: true, children: [
      if (kind != 'IMAGE') MediaView(url: url, kind: kind) else ClipRRect(borderRadius: BorderRadius.circular(14), child: ConstrainedBox(constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.6), child: InteractiveViewer(maxScale: 5, child: Hero(tag: 'file-${_f['id']}', child: Image.network(url, semanticLabel: '${_f['filename']}', errorBuilder: (_, _, _) => const Empty(icon: Icons.broken_image_outlined, title: 'This image cannot be shown')))))), gap,
      Text('${_f['filename']}', style: Theme.of(context).textTheme.titleMedium), const SizedBox(height: 4),
      Text('${fileLine(_f['sizeBytes'] as num, '${_f['createdAt']}')}${until == null ? '' : '. Kept until ${date(until)}'}', style: mutedText), const SizedBox(height: 20),
      Btn('Save to device', icon: Icons.save_alt, busy: busy == 'save', onTap: () => run('save', () => saveFile(context, ref, '${_f['id']}'))), const SizedBox(height: 10),
      Row(children: [
        if (widget.advanced) ...[Expanded(child: Semantics(selected: fav, child: Btn('Favourite', small: true, look: Look.quiet, icon: fav ? Icons.favorite : Icons.favorite_border, onTap: () { HapticFeedback.lightImpact(); run('fav', () async { final r = await ref.read(apiProvider).call('PATCH', _path, {'favourite': !fav}) as Json; if (mounted) setState(() => _f = {..._f, 'favourite': r['favourite']}); }); }))), const SizedBox(width: 10)],
        Expanded(child: Btn('Delete', small: true, look: Look.danger, icon: Icons.delete_outline, busy: busy == 'delete', onTap: _delete)),
      ]),
    ]);
  }
}
