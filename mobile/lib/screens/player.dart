import 'package:flutter/material.dart';
import 'package:video_player/video_player.dart';
import '../format.dart';
import '../theme.dart';

class MediaView extends StatelessWidget {
  const MediaView({super.key, required this.url, required this.kind, this.fit = BoxFit.contain});
  final String url;
  final String? kind;
  final BoxFit fit;
  @override
  Widget build(BuildContext context) => ClipRRect(borderRadius: BorderRadius.circular(14), child: Container(
    color: Colors.black, constraints: const BoxConstraints(maxHeight: 420),
    child: kind == 'VIDEO' || kind == 'AUDIO' ? _Video(url, sound: kind == 'AUDIO') : Image.network(url, fit: fit, loadingBuilder: (_, w, p) => p == null ? w : const _Wait(), errorBuilder: (_, _, _) => const _Failed('This image cannot be previewed.')),
  ));
}
class _Wait extends StatelessWidget { const _Wait(); @override Widget build(BuildContext context) => const AspectRatio(aspectRatio: 16 / 9, child: Center(child: CircularProgressIndicator(strokeWidth: 3))); }
class _Failed extends StatelessWidget { const _Failed(this.text); final String text; @override Widget build(BuildContext context) => AspectRatio(aspectRatio: 16 / 9, child: Center(child: Text(text, style: mutedText))); }

class _Video extends StatefulWidget {
  const _Video(this.url, {required this.sound});
  final String url;
  final bool sound;
  @override
  State<_Video> createState() => _VideoState();
}
class _VideoState extends State<_Video> {
  late final VideoPlayerController _c = VideoPlayerController.networkUrl(Uri.parse(widget.url));
  bool _failed = false;
  @override
  void initState() { super.initState(); _c.initialize().then((_) { if (mounted) setState(() {}); }).catchError((_) { if (mounted) setState(() => _failed = true); }); }
  @override
  void dispose() { _c.dispose(); super.dispose(); }
  String _t(Duration d) => '${d.inMinutes}:${(d.inSeconds % 60).toString().padLeft(2, '0')}';
  @override
  Widget build(BuildContext context) {
    if (_failed) return _Failed(widget.sound ? 'This music cannot be previewed.' : 'This video cannot be previewed.');
    if (!_c.value.isInitialized) return const _Wait();
    return ValueListenableBuilder(valueListenable: _c, builder: (_, v, _) => AspectRatio(aspectRatio: widget.sound ? 16 / 7 : v.aspectRatio, child: Stack(alignment: Alignment.bottomCenter, children: [
      if (!widget.sound) VideoPlayer(_c),
      Positioned.fill(child: Semantics(button: true, label: v.isPlaying ? 'Pause' : 'Play', child: GestureDetector(behavior: HitTestBehavior.opaque, onTap: () => v.isPlaying ? _c.pause() : _c.play(), child: Center(child: AnimatedOpacity(opacity: v.isPlaying ? 0 : 1, duration: const Duration(milliseconds: 200), child: const CircleAvatar(radius: 28, backgroundColor: Colors.black54, child: Icon(Icons.play_arrow_rounded, size: 36, color: Colors.white))))))),
      Container(color: Colors.black45, padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4), child: Row(children: [Text('${_t(v.position)} / ${_t(v.duration)}', style: const TextStyle(fontSize: 12)), const SizedBox(width: 10), Expanded(child: VideoProgressIndicator(_c, allowScrubbing: true, padding: const EdgeInsets.symmetric(vertical: 10), colors: const VideoProgressColors(playedColor: C.secondary, bufferedColor: C.muted, backgroundColor: C.line)))])),
    ])));
  }
}
String fileLine(num? size, String added) => '${bytes(size)}, added ${date(added)}';
