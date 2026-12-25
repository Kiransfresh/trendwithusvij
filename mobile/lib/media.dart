import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'api.dart';
import 'format.dart';
import 'motion.dart';
import 'state.dart';
import 'theme.dart';
import 'ui.dart';

const _logos = {'YOUTUBE', 'FACEBOOK', 'INSTAGRAM', 'LINKEDIN', 'X', 'TIKTOK', 'GOOGLE_DRIVE', 'DROPBOX'};
final _hosts = [
  ('YOUTUBE', RegExp(r'(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$')), ('FACEBOOK', RegExp(r'(^|\.)(facebook\.com|fb\.com|fb\.watch)$')), ('INSTAGRAM', RegExp(r'(^|\.)(instagram\.com|instagr\.am)$')),
  ('LINKEDIN', RegExp(r'(^|\.)(linkedin\.com|lnkd\.in)$')), ('X', RegExp(r'(^|\.)(x\.com|twitter\.com|t\.co)$')), ('TIKTOK', RegExp(r'(^|\.)tiktok\.com$')), ('GOOGLE_DRIVE', RegExp(r'^(drive|docs)\.google\.com$')), ('DROPBOX', RegExp(r'(^|\.)(dropbox\.com|dropboxusercontent\.com)$')),
  ('CLOUD_STORAGE', RegExp(r'(^|\.)(amazonaws\.com|r2\.dev|r2\.cloudflarestorage\.com|storage\.googleapis\.com|blob\.core\.windows\.net|digitaloceanspaces\.com|backblazeb2\.com)$')), ('WIKIMEDIA', RegExp(r'(^|\.)wikimedia\.org$')),
  ('INTERNET_ARCHIVE', RegExp(r'(^|\.)archive\.org$')), ('MEDIA_CCC', RegExp(r'(^|\.)media\.ccc\.de$')), ('PEERTUBE', RegExp(r'^(framatube\.org|video\.blender\.org|tilvids\.com|diode\.zone|makertube\.net)$')),
];
const platformNames = {'YOUTUBE': 'YouTube', 'FACEBOOK': 'Facebook', 'INSTAGRAM': 'Instagram', 'LINKEDIN': 'LinkedIn', 'X': 'X', 'TIKTOK': 'TikTok', 'GOOGLE_DRIVE': 'Google Drive', 'DROPBOX': 'Dropbox', 'CLOUD_STORAGE': 'Cloud storage', 'WIKIMEDIA': 'Wikimedia', 'INTERNET_ARCHIVE': 'Internet Archive', 'MEDIA_CCC': 'media.ccc.de', 'PEERTUBE': 'PeerTube', 'DIRECT': 'Direct file'};
const kindNames = {'VIDEO': 'Video', 'IMAGE': 'Image', 'AUDIO': 'Music'};
IconData kindIcon(Object? kind) => switch (kind) { 'VIDEO' => Icons.movie_outlined, 'IMAGE' => Icons.image_outlined, 'AUDIO' => Icons.music_note_outlined, _ => Icons.link };

class PlatformIcon extends StatelessWidget {
  const PlatformIcon(this.code, {super.key, this.kind, this.size = 22});
  final String? code;
  final Object? kind;
  final double size;
  @override
  Widget build(BuildContext context) => _logos.contains(code) ? SvgPicture.asset('assets/brands/${code!.toLowerCase()}.svg', width: size, height: size, excludeFromSemantics: true)
    : Icon(code == 'CLOUD_STORAGE' ? Icons.cloud_outlined : kindIcon(kind), size: size, color: C.muted);
}

/// Splits pasted text the way the server does, to count links while typing. The server decides what each link really is.
class Links {
  Links(String text) {
    for (final line in text.split('\n').map((l) => l.trim()).where((l) => l.isNotEmpty)) {
      final found = RegExp(r'https?://\S+', caseSensitive: false).allMatches(line).expand((m) => m[0]!.split(RegExp(r'[,;](?=https?://)', caseSensitive: false))).map((s) => s.replaceAll(RegExp(r'''[.,;"'<>)\]]+$'''), ''));
      all.addAll(found.isEmpty ? [line] : found);
    }
    unique = all.toSet().toList();
    for (final l in unique) {
      final host = l.toLowerCase().startsWith('http') ? Uri.tryParse(l)?.host ?? '' : '';
      if (host.isEmpty) { invalid++; continue; }
      final code = _hosts.where((h) => h.$2.hasMatch(host)).firstOrNull?.$1 ?? 'DIRECT';
      by[code] = (by[code] ?? 0) + 1;
    }
  }
  final all = <String>[];
  final by = <String, int>{};
  late final List<String> unique;
  int invalid = 0;
  int get extra => all.length - unique.length;
}

class Verdict extends StatelessWidget {
  const Verdict(this.m, {super.key});
  final Json m;
  @override
  Widget build(BuildContext context) {
    final (icon, label, color) = switch (m['outcome']) {
      'READY_TO_DOWNLOAD' => (Icons.check_circle_outline, 'Ready to download', C.success), 'DOWNLOAD_COMPLETED' => (Icons.check_circle, 'Download completed', C.success),
      'PREVIEW_AVAILABLE' => (Icons.visibility_outlined, 'Preview available', C.secondary), 'CREATOR_PERMISSION_REQUIRED' => (Icons.lock_outline, 'Creator permission required', C.warn),
      'PLATFORM_DOWNLOAD_RESTRICTED' => (Icons.block, 'Platform download restricted', C.warn), 'UNSUPPORTED_URL' => (Icons.help_outline, 'Unsupported URL', C.warn),
      'CHECKING' => (Icons.hourglass_empty, 'Checking', C.muted), _ => (Icons.error_outline, 'Could not be checked', C.danger),
    };
    return Row(mainAxisSize: MainAxisSize.min, children: [Icon(icon, size: 16, color: color), const SizedBox(width: 6), Flexible(child: Text(label, style: TextStyle(color: color, fontSize: 13, fontWeight: FontWeight.w600)))]);
  }
}

/// Opens a public post in its platform's own player, in the browser or the platform's app.
class PreviewButton extends StatelessWidget {
  const PreviewButton(this.m, {super.key});
  final Json m;
  @override
  Widget build(BuildContext context) => m['embedUrl'] == null ? const SizedBox.shrink() : Align(alignment: Alignment.centerLeft, child: Padding(padding: const EdgeInsets.only(top: 6), child: LinkText('Watch on ${(m['platform'] as Json)['name']}', onTap: () => openLink(context, '${m['sourceUrl']}'))));
}

/// One checked link, before it is downloaded.
class MediaRow extends StatelessWidget {
  const MediaRow(this.m, {super.key, this.chosen, this.onChosen});
  final Json m;
  final bool? chosen;
  final ValueChanged<bool>? onChosen;
  @override
  Widget build(BuildContext context) {
    final ok = m['status'] == 'AUTHORIZED', why = m['statusReason'], next = m['nextStep'], thumb = m['thumbnailUrl'] as String?, code = (m['platform'] as Json?)?['code'] as String?;
    final icon = Container(width: 44, height: 44, alignment: Alignment.center, decoration: BoxDecoration(color: C.raised, borderRadius: BorderRadius.circular(13)), child: PlatformIcon(code, kind: m['kind']));
    return Panel(padding: const EdgeInsets.all(13), border: chosen == true ? C.secondary : C.line, onTap: onChosen == null ? null : () => onChosen!(!chosen!), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
      thumb == null ? icon : ClipRRect(borderRadius: BorderRadius.circular(13), child: Image.network(thumb, width: 44, height: 44, fit: BoxFit.cover, errorBuilder: (_, _, _) => icon)), const SizedBox(width: 13),
      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('${m['title']}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600)), if (m['author'] != null) Text('By ${m['author']}', maxLines: 1, overflow: TextOverflow.ellipsis, style: mutedText.copyWith(fontSize: 13)), const SizedBox(height: 4), Verdict(m),
        if (ok) Padding(padding: const EdgeInsets.only(top: 3), child: Text('${kindNames[m['kind']] ?? 'File'}, ${bytes(m['sizeBytes'] as num?)}', style: mutedText.copyWith(fontSize: 13)))
        else if (why != null) Padding(padding: const EdgeInsets.only(top: 4), child: Text('$why', style: const TextStyle(fontSize: 13))),
        if (next != null) Padding(padding: const EdgeInsets.only(top: 4), child: Text('$next', style: mutedText.copyWith(fontSize: 13))),
        PreviewButton(m),
      ])),
      if (onChosen != null) Semantics(label: 'Choose ${m['title']}', child: Checkbox(value: chosen, onChanged: (v) => onChosen!(v!))),
    ]));
  }
}

/// Opens the short-lived link; the browser or download manager saves the file.
Future<void> saveFile(BuildContext context, WidgetRef ref, String id) async {
  final r = await ref.read(apiProvider).get('/files/$id/link');
  if (context.mounted) await openLink(context, ref.read(apiProvider).absolute(r['url']));
}
void refreshQueue(WidgetRef ref) { ref.invalidate(activeProvider); ref.invalidate(meProvider); ref.invalidate(usageProvider); ref.invalidate(batchProvider); }
/// Says what was queued and what was skipped. Returns whether anything was added.
bool announce(BuildContext context, WidgetRef ref, Json r) {
  final ok = (r['accepted'] as List).length, no = r['rejected'] as List;
  refreshQueue(ref);
  toast(context, ok == 0 ? (no.isEmpty ? 'Nothing was added.' : '${no.first['message']}') : '${plural(ok, 'download')} added${no.isEmpty ? '' : '. ${no.length} skipped: ${no.first['message']}'}');
  return ok > 0;
}

class JobRow extends StatelessWidget {
  const JobRow(this.j, {super.key, required this.busy, required this.onAct, required this.onSave, this.onRemove});
  final Json j;
  final bool busy;
  final ValueChanged<String> onAct;
  final VoidCallback onSave;
  final VoidCallback? onRemove;
  @override
  Widget build(BuildContext context) {
    final status = '${j['status']}', title = '${j['title']}', size = j['sizeBytes'] as num?, going = status == 'PROCESSING', failed = status == 'FAILED', speed = j['bytesPerSecond'] as num?;
    final when = dateTime('${j['finishedAt'] ?? j['createdAt']}'), from = platformNames[(j['platform'] as Json?)?['code']];
    final line = switch (status) {
      'QUEUED' => 'Queued, ${bytes(size)}', 'PROCESSING' => (j['bytesDownloaded'] as num) == 0 ? 'Processing' : 'Downloading, ${bytes(j['bytesDownloaded'] as num)}${size == null ? '' : ' of ${bytes(size)}'}${speed == null ? '' : ', ${bytes(speed)}/s'}',
      'COMPLETED' => 'Download completed, $when${size == null ? '' : ', ${bytes(size)}'}', 'CANCELLED' => 'Cancelled, $when', _ => '${j['errorMessage'] ?? 'Failed'}',
    };
    final button = switch (status) {
      'QUEUED' || 'PROCESSING' => IconButton(tooltip: 'Cancel $title', icon: const Icon(Icons.close), onPressed: busy ? null : () => onAct('cancel')),
      'FAILED' || 'CANCELLED' => IconButton(tooltip: 'Retry $title', icon: const Icon(Icons.refresh), onPressed: busy ? null : () => onAct('retry')),
      _ => j['fileId'] == null ? null : IconButton(tooltip: 'Save $title to device', icon: const Icon(Icons.save_alt), onPressed: busy ? null : onSave),
    };
    return Panel(padding: const EdgeInsets.fromLTRB(14, 12, 6, 12), child: Row(children: [
      DownloadMark(mark: switch (status) { 'PROCESSING' => Mark.running, 'COMPLETED' => Mark.done, 'FAILED' || 'CANCELLED' => Mark.failed, _ => Mark.waiting }, progress: (j['progress'] as num) / 100), const SizedBox(width: 14),
      Expanded(child: Semantics(value: going ? '${j['progress']}%' : null, child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600)), const SizedBox(height: 2), Text(line, style: TextStyle(fontSize: 13, color: failed ? C.danger : C.muted)),
        if (from != null) Text('$from, ${kindNames[j['kind']]?.toLowerCase()}', style: mutedText.copyWith(fontSize: 12.5)),
        if (going) Padding(padding: const EdgeInsets.only(top: 8, right: 4), child: Row(children: [Expanded(child: ProgressBar(value: (j['progress'] as num) / 100, label: '$title progress', live: true)), const SizedBox(width: 10), Text('${j['progress']}%', style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600))])),
      ]))),
      ?button, if (onRemove != null) IconButton(tooltip: 'Remove $title from history', icon: const Icon(Icons.delete_outline, color: C.muted), onPressed: busy ? null : onRemove),
    ]));
  }
}

/// Head of one bulk download, for lists.
class BatchCard extends StatelessWidget {
  const BatchCard(this.b, {super.key, required this.onTap});
  final Json b;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) {
    final d = b['downloads'] as Json, c = b['counts'] as Json, checking = b['status'] == 'VALIDATING', total = b['totalCount'] as int;
    return Panel(padding: const EdgeInsets.all(15), onTap: onTap, child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(children: [Expanded(child: Text(plural(total, 'link'), style: const TextStyle(fontWeight: FontWeight.w600))), Expanded(child: Text(dateTime('${b['createdAt']}'), textAlign: TextAlign.end, style: mutedText.copyWith(fontSize: 13))), const Icon(Icons.chevron_right, size: 20, color: C.muted)]), const SizedBox(height: 3),
      Text(checking ? 'Checking ${b['checkedCount']} of $total' : d['total'] == 0 ? '${c['ready']} ready to download' : '${d['completed']} completed, ${d['failed']} failed, ${d['active']} left', style: mutedText.copyWith(fontSize: 13)),
      if (checking || d['total'] != 0) Padding(padding: const EdgeInsets.only(top: 11), child: ProgressBar(value: checking ? (b['checkedCount'] as int) / total : (d['progress'] as num) / 100, label: 'Bulk download', live: checking || d['active'] != 0)),
    ]));
  }
}
