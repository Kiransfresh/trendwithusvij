import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:trend_with_us/api.dart';
import 'package:trend_with_us/format.dart';
import 'fake.dart';

void main() {
  test('money, sizes and India time', () {
    expect(rupees(500), '₹5'); expect(rupees(12345600), '₹1,23,456'); expect(rupees(1050), '₹10.50'); expect(rupees(100000), '₹1,000'); expect(rupees(1234567800), '₹1,23,45,678');
    expect(bytes(null), 'Size unknown'); expect(bytes(900), '900 B'); expect(bytes(1536), '1.5 KB'); expect(bytes(52428800), '50 MB');
    expect(date('2026-12-23T18:30:00.000Z'), '24 Dec 2026'); expect(dateTime('2026-12-23T18:29:00.000Z'), '23 Dec, 11:59 pm'); expect(dateTime(day), '24 Dec, 12:00 am');
    expect(plural(1, 'day'), '1 day'); expect(plural(3, 'day'), '3 days');
  });
  test('plan points state the published limits', () {
    expect(Plan(plans[0]).points, containsAll(['First 20 video downloads', 'Shows advertisements', 'Basic gallery']));
    expect(Plan(plans[2]).points, containsAll(['Unlimited eligible videos (fair use: 500 a day)', 'No advertisements', 'Bulk downloader', 'Advanced gallery']));
  });

  Api api(Future<http.Response> Function(http.Request) f, MemoryVault v) => Api(MockClient(f), v, base: 'https://api.test/api/v1');
  test('requests that go stale together share one refresh', () async {
    var refreshes = 0, good = 'a1';
    final v = MemoryVault({'refresh': 'r1'});
    final a = api((q) async {
      if (q.url.path.endsWith('/auth/refresh')) { refreshes++; expect(jsonDecode(q.body)['refreshToken'], refreshes == 1 ? 'r1' : 'r2'); return FakeServer.json({'accessToken': 'a$refreshes', 'refreshToken': 'r${refreshes + 1}'}); }
      return q.headers['authorization'] == 'Bearer $good' ? FakeServer.json({'ok': true}) : FakeServer.fail(401, 'AUTH', 'Expired');
    }, v);
    expect(await a.refresh(), true);
    good = 'a2';
    final r = await Future.wait([for (var i = 0; i < 6; i++) a.get('/me')]);
    expect(r.every((x) => x['ok'] == true), true); expect(refreshes, 2); expect(v.data['refresh'], 'r3');
  });
  test('file links work with and without a host name', () {
    final a = api((_) async => http.Response('', 204), MemoryVault());
    expect(a.absolute('/api/v1/files/raw/x.y'), 'https://api.test/api/v1/files/raw/x.y'); expect(a.absolute('https://bucket.test/k?sig=1%2F2'), 'https://bucket.test/k?sig=1%2F2');
  });
  test('losing the network keeps the session; a refused refresh ends it', () async {
    var online = false, out = 0;
    final v = MemoryVault({'refresh': 'r1'});
    final a = api((q) async => online ? FakeServer.fail(401, 'AUTH', 'Signed out') : throw http.ClientException('no network'), v)..onSignedOut = () => out++;
    await expectLater(a.refresh(), throwsA(isA<ApiException>().having((e) => e.code, 'code', 'OFFLINE')));
    expect(v.data['refresh'], 'r1');
    await a.accept(tokens); online = true;
    await expectLater(a.get('/me'), throwsA(isA<ApiException>()));
    expect(out, 1); expect(v.data['refresh'], null);
  });
  test('shows the reason given by the server, and a plain one otherwise', () async {
    await expectLater(api((_) async => FakeServer.fail(403, 'QUOTA', 'You have used all downloads for today.'), MemoryVault()).get('/x'), throwsA(isA<ApiException>().having((e) => e.message, 'message', 'You have used all downloads for today.')));
    await expectLater(api((_) async => http.Response('<html>Bad gateway</html>', 502), MemoryVault()).get('/x'), throwsA(isA<ApiException>().having((e) => e.message, 'message', 'Something went wrong. Please try again.')));
  });
}
