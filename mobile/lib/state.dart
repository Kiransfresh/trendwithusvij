import 'dart:async';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http/http.dart' as http;
import 'api.dart';
import 'push.dart';

final vaultProvider = Provider<Vault>((_) => SecureVault());
final httpProvider = Provider<http.Client>((ref) { final c = http.Client(); ref.onDispose(c.close); return c; });
final apiProvider = Provider((ref) => Api(ref.watch(httpProvider), ref.watch(vaultProvider)));

enum Stage { starting, unreachable, welcome, signedOut, signedIn }
final sessionProvider = NotifierProvider<Session, Stage>(Session.new);
class Session extends Notifier<Stage> {
  late Api _api;
  @override
  Stage build() {
    _api = ref.watch(apiProvider);
    _api.onSignedOut = dropped;
    Future.microtask(start);
    return Stage.starting;
  }
  Future<void> start() async {
    state = Stage.starting;
    final splash = Future<void>.delayed(const Duration(milliseconds: 1100));
    Stage next;
    try {
      next = await _api.refresh() ? Stage.signedIn : await _api.vault.read('welcomed') == null ? Stage.welcome : Stage.signedOut;
    } on ApiException { next = Stage.unreachable; }
    await splash;
    if (!ref.mounted) return;
    state = next;
    if (next == Stage.signedIn) unawaited(ref.read(pushProvider).resume());
  }
  Future<void> welcomed() async { await _api.vault.write('welcomed', 'yes'); state = Stage.signedOut; }
  Future<void> accept(Json r) async { await _api.accept(r); state = Stage.signedIn; unawaited(ref.read(pushProvider).resume()); }
  Future<void> signOut() async {
    try { await _api.post('/auth/logout'); } on ApiException { /* The device forgets the session either way. */ }
    dropped();
  }
  void dropped() { unawaited(_api.forget()); state = Stage.signedOut; }
}

final configProvider = FutureProvider((ref) async => Config(await ref.watch(apiProvider).get('/config')));
final meProvider = FutureProvider.autoDispose((ref) async => Me(await ref.watch(apiProvider).get('/me')));
final usageProvider = FutureProvider.autoDispose((ref) async {
  final r = await ref.watch(apiProvider).get('/usage');
  if ((r['totals'] as Json)['active'] as int > 0) _again(ref, 2500);
  return r;
});
/// Any GET endpoint, for screens that only list what the server returns.
final fetchProvider = FutureProvider.autoDispose.family<Json, String>((ref, path) => ref.watch(apiProvider).get(path));
void _again(Ref ref, int ms) { final t = Timer(Duration(milliseconds: ms), ref.invalidateSelf); ref.onDispose(t.cancel); }
final activeProvider = FutureProvider.autoDispose((ref) async {
  final r = await ref.watch(apiProvider).get('/downloads?view=active&pageSize=100');
  _again(ref, (r['items'] as List).isEmpty ? 6000 : 1500);
  return r;
});
final batchProvider = FutureProvider.autoDispose.family<Json, String>((ref, id) async {
  final r = await ref.watch(apiProvider).get('/media/batches/$id');
  if (r['status'] == 'VALIDATING' || ((r['downloads'] as Json?)?['active'] ?? 0) as int > 0) _again(ref, 1200);
  return r;
});
final tabProvider = NotifierProvider<TabIndex, int>(TabIndex.new);
class TabIndex extends Notifier<int> {
  @override
  int build() { ref.watch(sessionProvider); return 0; }
  void go(int i) {
    state = i;
    if (i < 2) { ref.invalidate(meProvider); ref.invalidate(usageProvider); }
  }
}
/// Preview links last 15 minutes, so the list is renewed before they expire.
final filesProvider = FutureProvider.autoDispose.family<Json, String>((ref, query) async {
  final r = await ref.watch(apiProvider).get('/files?$query');
  _again(ref, 600000);
  return r;
});
