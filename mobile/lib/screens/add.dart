import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../api.dart';
import '../format.dart';
import '../media.dart';
import '../motion.dart';
import '../pay.dart';
import '../state.dart';
import '../theme.dart';
import '../ui.dart';
import 'player.dart';
import 'premium.dart';
import 'profile.dart';

const _rights = {'OWN_CONTENT': 'I created it', 'LICENSED': 'The creator allows it (licence, permission or shared download)', 'PUBLIC_DOMAIN': 'It is in the public domain', 'CREATOR_EXPORT': 'It is from my own creator export'};

class Add extends ConsumerStatefulWidget {
  const Add({super.key});
  @override
  ConsumerState<Add> createState() => _AddState();
}
class _AddState extends ConsumerState<Add> with Runs {
  final _text = TextEditingController();
  bool _own = false, _sure = false;
  String _basis = 'OWN_CONTENT';
  PlatformFile? _file;
  Json? _media;
  @override
  void dispose() { _text.dispose(); super.dispose(); }

  Future<void> _pick() async {
    final f = await FilePicker.pickFile(type: _own ? FileType.any : FileType.custom, allowedExtensions: _own ? null : ['txt', 'csv']);
    if (f != null && mounted) setState(() { _file = f; _media = null; });
  }
  Future<void> _paste() async {
    final t = (await Clipboard.getData(Clipboard.kTextPlain))?.text?.trim() ?? '';
    if (!mounted) return;
    if (t.isEmpty) { toast(context, 'The clipboard is empty.'); return; }
    setState(() => _text.text = [_text.text.trimRight(), t].where((x) => x.isNotEmpty).join('\n'));
  }
  void _submit(Links links) => run('submit', inline: true, () async {
    if (!_sure) throw ApiException(0, 'RIGHTS', 'Please confirm that you have the right to use this media.');
    final api = ref.read(apiProvider), rights = {'rightsBasis': _basis, 'rightsConfirmed': true}, f = _file;
    if (f != null) {
      final size = await f.length() ?? (await f.readAsBytes()).length;
      final r = await api.upload(_own ? '/media/exports' : '/media/bulk/file', {'rightsConfirmed': 'true', 'rightsBasis': _basis}, f.name, size, f.readAsByteStream);
      if (!mounted) return;
      setState(() => _file = null);
      if (_own) { ref.invalidate(filesProvider); toast(context, 'Added to your gallery.'); } else { push(context, BatchScreen(r['id'] as String)); }
      return;
    }
    if (_own) throw ApiException(0, 'EMPTY', 'Choose a file first.');
    if (links.unique.isEmpty) throw ApiException(0, 'EMPTY', 'Paste a link first.');
    if (links.unique.length == 1) { final m = await api.post('/media/validate', {'url': links.unique.first, ...rights}) as Json; if (mounted) setState(() => _media = m); return; }
    final b = await api.post('/media/bulk', {'urls': links.all, ...rights}) as Json;
    if (mounted) push(context, BatchScreen(b['id'] as String));
  });
  void _download() => run('download', () async {
    final r = await ref.read(apiProvider).post('/downloads', {'mediaItemIds': [_media!['id']]}) as Json;
    if (mounted && announce(context, ref, r)) { setState(() { _media = null; _text.clear(); }); ref.read(tabProvider.notifier).go(2); }
  });

  @override
  Widget build(BuildContext context) => Loaded(ref.watch(meProvider), retry: () => ref.invalidate(meProvider), builder: (me) {
    final config = ref.watch(configProvider).value, max = (config?.setting('limits.maxBulkUrls') as num?)?.toInt() ?? 100, mb = config?.setting('limits.maxFileSizeMb') ?? '';
    final links = Links(_text.text), n = links.unique.length, many = !_own && (_file != null || n > 1), locked = many && !me.plan.bulkImport, over = _file == null && !_own && n > max;
    return Screen(title: 'Bulk downloader', sub: 'Paste links from different sources together. Each one is checked before anything is downloaded.', onRefresh: () => ref.refresh(meProvider.future), children: [
      Rise(child: Panel(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        SlidingTabs(items: const {false: 'Links', true: 'My files'}, value: _own, onChanged: (v) => setState(() { _own = v; _file = null; _media = null; error = null; })), gap,
        if (_file != null || _own) Panel(onTap: _pick, border: _file == null ? C.line : C.secondary, padding: const EdgeInsets.symmetric(vertical: 30, horizontal: 14), child: Column(children: [
          const Icon(Icons.upload_file_outlined, color: C.secondary, size: 32), const SizedBox(height: 10), Text(_file?.name ?? 'Choose a file', style: const TextStyle(fontWeight: FontWeight.w600), textAlign: TextAlign.center), const SizedBox(height: 2),
          Text(_own ? 'Video, music or image up to $mb MB, for example your own video from YouTube Studio' : 'TXT or CSV with up to $max links', style: mutedText.copyWith(fontSize: 13), textAlign: TextAlign.center),
          if (_file != null) LinkText('Remove file', onTap: () => setState(() => _file = null)),
        ])) else ...[
          Semantics(label: 'Links, one on each line', child: TextField(key: const Key('link'), controller: _text, minLines: 6, maxLines: 12, keyboardType: TextInputType.multiline, autocorrect: false, enableSuggestions: false, onChanged: (_) => setState(() => _media = null), decoration: const InputDecoration(hintText: 'https://example.com/my-video.mp4\nhttps://drive.google.com/file/d/…'))), const SizedBox(height: 10),
          Wrap(spacing: 8, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
            Btn('Paste', small: true, look: Look.quiet, icon: Icons.content_paste, onTap: _paste), Btn('TXT or CSV', small: true, look: Look.quiet, icon: Icons.upload_file_outlined, onTap: _pick),
            if (links.extra > 0) Btn('Remove ${plural(links.extra, 'duplicate')}', small: true, look: Look.quiet, onTap: () => setState(() => _text.text = links.unique.join('\n'))),
            if (n > 0) Btn('Clear', small: true, look: Look.quiet, onTap: () => setState(() { _text.clear(); _media = null; error = null; })), Text('$n / $max', style: mutedText),
          ]),
          if (n > 0) Padding(padding: const EdgeInsets.only(top: 12), child: Wrap(spacing: 8, runSpacing: 8, children: [
            for (final e in links.by.entries) _Chip(PlatformIcon(e.key, size: 16), platformNames[e.key]!, e.value), if (links.invalid > 0) _Chip(const Icon(Icons.link_off, size: 16, color: C.warn), 'Not a link', links.invalid),
          ])),
        ], gap,
        if (locked) Empty(icon: Icons.lock_outline, title: ref.watch(sellsProvider) ? 'Several links at once are part of the Daily plans' : 'Your plan takes one link at a time', text: ref.watch(sellsProvider) ? 'On the Free plan, add one link at a time.' : 'Remove the other links to continue.', action: Btn(ref.watch(sellsProvider) ? 'See plans' : 'Your plan', onTap: () => push(context, const Premium())))
        else ...[
          if (!_own) ...[Labeled('If it can be downloaded, why may you save it?', child: DropdownButtonFormField<String>(initialValue: _basis, isExpanded: true, dropdownColor: C.solid, items: [for (final r in _rights.entries) DropdownMenuItem(value: r.key, child: Text(r.value, overflow: TextOverflow.ellipsis))], onChanged: (v) => setState(() => _basis = v!))), const SizedBox(height: 8)],
          CheckboxListTile(key: const Key('sure'), value: _sure, onChanged: (v) => setState(() => _sure = v!), controlAffinity: ListTileControlAffinity.leading, contentPadding: EdgeInsets.zero, title: Text(_own ? 'I confirm that I have the right to store this media.' : 'I will only download media that I have the right to save.', style: const TextStyle(fontSize: 14))),
          const SizedBox(height: 8), if (over) ...[Note('Up to $max links can be checked at once. Remove ${n - max}.'), const SizedBox(height: 12)], if (error != null) ...[Note(error!), const SizedBox(height: 12)],
          Btn(_own ? 'Add to gallery' : _file != null ? 'Check this list' : n > 1 ? 'Check $n links' : 'Check link', key: const Key('check'), busy: busy == 'submit', onTap: over ? null : () => _submit(links)),
        ],
      ]))),
      if (_media != null) Padding(padding: const EdgeInsets.only(top: 16), child: Rise(key: ValueKey(_media!['id']), child: _Preview(_media!, busy: busy == 'download', onDownload: _download))),
      gap, const ConnectedAccounts(),
    ]);
  });
}
class _Chip extends StatelessWidget {
  const _Chip(this.icon, this.name, this.count);
  final Widget icon;
  final String name;
  final int count;
  @override
  Widget build(BuildContext context) => Container(padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7), decoration: BoxDecoration(color: C.raised, borderRadius: BorderRadius.circular(20)), child: Row(mainAxisSize: MainAxisSize.min, children: [icon, const SizedBox(width: 7), Flexible(child: Text(name, style: const TextStyle(fontSize: 13))), const SizedBox(width: 7), Text('$count', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700))]));
}

class _Preview extends ConsumerWidget {
  const _Preview(this.m, {required this.busy, required this.onDownload});
  final Json m;
  final bool busy;
  final VoidCallback onDownload;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ok = m['status'] == 'AUTHORIZED', shown = m['previewUrl'], thumb = m['thumbnailUrl'] as String?;
    return Panel(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (ok && shown != null) ...[MediaView(url: ref.read(apiProvider).absolute(shown), kind: m['kind'] as String?), const SizedBox(height: 14)] else if (thumb != null) ...[MediaView(url: thumb, kind: 'IMAGE'), const SizedBox(height: 14)],
      Row(children: [PlatformIcon((m['platform'] as Json?)?['code'] as String?, kind: m['kind']), const SizedBox(width: 10), Expanded(child: Verdict(m))]), const SizedBox(height: 8), Text('${m['title']}', style: Theme.of(context).textTheme.titleMedium), if (m['author'] != null) Text('By ${m['author']}', style: mutedText), const SizedBox(height: 2),
      Text(ok ? '${kindNames[m['kind']] ?? 'File'}, ${bytes(m['sizeBytes'] as num?)}' : '${m['statusReason'] ?? ''}', style: mutedText), if (m['nextStep'] != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text('${m['nextStep']}')), PreviewButton(m),
      if (ok) Padding(padding: const EdgeInsets.only(top: 16), child: Btn('Download', key: const Key('download'), icon: Icons.download_rounded, busy: busy, onTap: onDownload)),
    ]));
  }
}

enum _Show { all, ready, no }
class BatchScreen extends ConsumerStatefulWidget {
  const BatchScreen(this.id, {super.key});
  final String id;
  @override
  ConsumerState<BatchScreen> createState() => _BatchState();
}
class _BatchState extends ConsumerState<BatchScreen> with Runs {
  final _off = <String>{};
  _Show _show = _Show.all;
  String get _path => '/media/batches/${widget.id}';
  void _do(String key, String path, [Object? body]) => run(key, () async {
    final r = await ref.read(apiProvider).post(path, body);
    if (!mounted) return;
    if (r is Json && r['accepted'] != null) { announce(context, ref, r); } else { refreshQueue(ref); }
  });
  @override
  Widget build(BuildContext context) {
    final batch = batchProvider(widget.id);
    return Screen(pushed: true, title: 'Bulk download', onRefresh: () => ref.refresh(batch.future), children: [Loaded(ref.watch(batch), retry: () => ref.invalidate(batch), builder: (b) {
      final items = (b['items'] as List).cast<Json>(), total = b['totalCount'] as int, c = b['counts'] as Json, d = b['downloads'] as Json, checking = b['status'] == 'VALIDATING', ready = c['ready'] as int, active = d['active'] as int, failed = d['failed'] as int;
      bool can(Json i) => i['status'] == 'AUTHORIZED' || i['status'] == 'PENDING';
      final free = [for (final i in items) if (i['status'] == 'AUTHORIZED' && i['job'] == null) i['id'] as String], chosen = free.where((i) => !_off.contains(i)).toList(), usable = items.where(can).length;
      final rows = items.where((i) => _show == _Show.all || (_show == _Show.ready) == can(i)).toList();
      final tiles = [('Submitted', c['submitted'], C.text), ('Ready', ready, C.success), ('Restricted', c['restricted'], C.warn), ('Unsupported', c['unsupported'], C.warn), ('Invalid', c['invalid'], C.warn), ('Duplicates', c['duplicates'], C.text)];
      return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text(checking ? 'Checking ${b['checkedCount']} of $total links' : ready == 0 ? 'None of these links can be downloaded here.' : '$ready of ${plural(c['submitted'] as int, 'link')} can be downloaded.', style: mutedText), const SizedBox(height: 14),
        if (checking) Padding(padding: const EdgeInsets.only(bottom: 16), child: ProgressBar(value: (b['checkedCount'] as int) / total, label: 'Links checked', live: true)),
        Panel(padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 6), child: LayoutBuilder(builder: (_, box) => Wrap(runSpacing: 12, children: [for (final (name, n, color) in tiles) SizedBox(width: box.maxWidth / 3, child: Column(children: [Count(n as int, style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700, color: n > 0 ? color : C.text)), Text(name, style: mutedText.copyWith(fontSize: 12), maxLines: 1, overflow: TextOverflow.ellipsis)]))]))), gap,
        if (d['total'] != 0) ...[Panel(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(active > 0 ? 'Downloading' : 'Finished', style: Theme.of(context).textTheme.titleMedium), Text('${d['completed']} completed, $failed failed, ${d['cancelled']} cancelled, $active left', style: mutedText.copyWith(fontSize: 13)), const SizedBox(height: 12),
          ProgressBar(value: (d['progress'] as num) / 100, label: 'Whole bulk download', live: active > 0),
          if (active > 0 || failed > 0) Padding(padding: const EdgeInsets.only(top: 14), child: Wrap(spacing: 8, runSpacing: 8, children: [if (active > 0) Btn('Cancel the rest', small: true, look: Look.quiet, icon: Icons.close, busy: busy == 'cancel', onTap: () => _do('cancel', '$_path/cancel')), if (failed > 0) Btn('Retry $failed failed', small: true, look: Look.quiet, icon: Icons.refresh, busy: busy == 'retry', onTap: () => _do('retry', '$_path/retry'))])),
        ])), gap],
        SlidingTabs(items: {_Show.all: 'All ${items.length}', _Show.ready: 'Ready $usable', _Show.no: 'Not available ${items.length - usable}'}, value: _show, onChanged: (v) => setState(() => _show = v)), const SizedBox(height: 12),
        if (!checking && free.isNotEmpty) ...[
          CheckboxListTile(contentPadding: EdgeInsets.zero, controlAffinity: ListTileControlAffinity.leading, tristate: true, value: chosen.length == free.length ? true : chosen.isEmpty ? false : null, title: const Text('Choose all ready', style: TextStyle(fontSize: 14.5)), onChanged: (_) => setState(() => chosen.length == free.length ? _off.addAll(free) : _off.clear())),
          Btn('Download ${plural(chosen.length, 'item')}', icon: Icons.download_rounded, busy: busy == 'go', onTap: chosen.isEmpty ? null : () => _do('go', '$_path/start', {'mediaItemIds': chosen})), gap,
        ],
        for (final (n, i) in rows.indexed) Padding(key: ValueKey(i['id']), padding: const EdgeInsets.only(bottom: 9), child: Rise(index: n, child: i['job'] is Json
          ? JobRow(i['job'] as Json, busy: busy == i['id'], onAct: (w) => _do('${i['id']}', '/downloads/${(i['job'] as Json)['id']}/$w'), onSave: () => run('${i['id']}', () => saveFile(context, ref, '${(i['job'] as Json)['fileId']}')))
          : MediaRow(i, chosen: !checking && free.contains(i['id']) ? !_off.contains(i['id']) : null, onChosen: !checking && free.contains(i['id']) ? (v) => setState(() => v ? _off.remove(i['id']) : _off.add('${i['id']}')) : null))),
        if (rows.isEmpty) const Padding(padding: EdgeInsets.all(28), child: Text('Nothing here.', style: mutedText, textAlign: TextAlign.center)),
      ]);
    })]);
  }
}
