import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:trend_with_us/api.dart';
import 'fake.dart';

// Runs against a real backend: TWU_API=http://127.0.0.1:4310/api/v1 flutter test test/server_test.dart
void main() {
  final base = Platform.environment['TWU_API'];
  test('the app works with the real API', skip: base == null ? 'Set TWU_API to run' : false, () async {
    final vault = MemoryVault(), a = Api(http.Client(), vault, base: base!), mail = 'mobile-${DateTime.now().millisecondsSinceEpoch}@example.com';
    final config = Config(await a.get('/config'));
    expect(config.plans.map((p) => p.price), [0, 500, 1000]); expect(config.plans.every((p) => p.points.isNotEmpty), true); expect(config.setting('subscriptions.maxDays'), isA<num>()); config.feature('payments');
    await a.accept(await a.post('/auth/register', {'name': 'Mobile Test', 'email': mail, 'password': 'local-only-pass-1'}) as Json);
    final me = Me(await a.get('/me')); expect(me.name, 'Mobile Test'); expect(me.video.limit, 20); expect(me.video.used, 0); expect(me.unread, isA<int>());
    final first = vault.data['refresh']; expect(await a.refresh(), true); expect(vault.data['refresh'], isNot(first));
    final yt = await a.post('/media/validate', {'url': 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', 'rightsBasis': 'OWN_CONTENT', 'rightsConfirmed': true}) as Json; expect(yt['status'], isNot('AUTHORIZED'));
    await expectLater(a.post('/media/bulk', {'urls': ['https://example.com/a.mp4'], 'rightsBasis': 'OWN_CONTENT', 'rightsConfirmed': true}), throwsA(isA<ApiException>()));
    // A real one-pixel picture travels through the same upload the app uses.
    final png = [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 13, 73, 68, 65, 84, 120, 156, 99, 248, 207, 192, 240, 31, 0, 5, 0, 1, 255, 137, 153, 61, 29, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130];
    await a.upload('/media/exports', {'rightsConfirmed': 'true', 'rightsBasis': 'CREATOR_EXPORT'}, 'dot.png', png.length, () => Stream.value(png));
    final files = await a.get('/files?kind=IMAGE&page=1&pageSize=24'); expect(files['total'], 1);
    final link = await a.get('/files/${files['items'][0]['id']}/link'); expect((await http.get(Uri.parse(a.absolute(link['url'])))).bodyBytes, png);
    for (final p in ['/downloads?view=active&pageSize=100', '/downloads?view=finished&page=1', '/subscriptions', '/payments', '/notifications?page=1', '/me/sessions', '/accounts', '/support/tickets']) { expect((await a.get(p))['items'], isA<List>(), reason: p); }
    await a.post('/support/tickets', {'subject': 'Hello', 'message': 'Sent by the mobile test.'}); expect((await a.get('/support/tickets'))['items'], hasLength(1));
    expect((await a.get('/me/export')).isNotEmpty, true);
    await a.call('DELETE', '/me', {'confirm': 'DELETE', 'password': 'local-only-pass-1'}); expect(await a.refresh(), false);
  });
}
