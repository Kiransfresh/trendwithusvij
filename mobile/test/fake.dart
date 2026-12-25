import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:trend_with_us/api.dart';
import 'package:trend_with_us/main.dart';
import 'package:trend_with_us/pay.dart';
import 'package:trend_with_us/state.dart';

class MemoryVault implements Vault {
  MemoryVault([Map<String, String>? start]) : data = {...?start};
  final Map<String, String> data;
  @override
  Future<String?> read(String key) async => data[key];
  @override
  Future<void> write(String key, String? value) async { if (value == null) { data.remove(key); } else { data[key] = value; } }
}

Json plan(String code, String name, int paise, int tier) => {
  'id': code, 'code': code, 'name': name, 'description': '', 'pricePaise': paise, 'tier': tier, 'videoLifetimeLimit': tier == 0 ? 20 : null, 'videoDailyLimit': tier == 1 ? 49 : null, 'imageDailyLimit': tier == 0 ? 20 : tier == 1 ? 200 : null, 'audioDailyLimit': tier == 0 ? 20 : tier == 1 ? 200 : null,
  'fairUseDailyVideos': tier == 2 ? 500 : null, 'showAds': tier == 0, 'bulkImport': tier > 0, 'advancedGallery': tier == 2, 'priorityProcessing': tier > 0,
};
final plans = [plan('FREE', 'Free', 0, 0), plan('DAILY_MINI', 'Daily Mini', 500, 1), plan('DAILY_UNLIMITED', 'Daily Unlimited', 1000, 2)];
const day = '2026-12-23T18:30:00.000Z';
const tokens = {'accessToken': 'access', 'refreshToken': 'refresh-2'};
Json job(String id, String status, {int progress = 0, String? file, String? error}) => {'id': id, 'title': 'Clip $id with quite a long file name.mp4', 'kind': 'VIDEO', 'status': status, 'progress': progress, 'bytesDownloaded': 1048576 * progress, 'sizeBytes': 104857600, 'errorMessage': error, 'fileId': file, 'createdAt': day, 'platform': {'code': 'GOOGLE_DRIVE', 'name': 'Google Drive'}, 'bytesPerSecond': status == 'PROCESSING' ? 2097152 : null, 'finishedAt': file == null ? null : day};
Json batch(String id, String status, List<Json> items, [Json? downloads]) {
  int n(String s) => items.where((i) => i['status'] == s).length;
  return {'id': id, 'status': status, 'source': 'PASTE', 'totalCount': items.isEmpty ? 4 : items.length, 'checkedCount': items.length, 'createdAt': day, 'items': [for (final i in items) {'outcome': i['status'] == 'AUTHORIZED' ? 'READY_TO_DOWNLOAD' : 'PLATFORM_DOWNLOAD_RESTRICTED', ...i}], 'counts': {'submitted': items.length, 'valid': items.length, 'checking': 0, 'ready': n('AUTHORIZED'), 'restricted': n('UNAUTHORIZED'), 'unsupported': 0, 'invalid': 0, 'duplicates': 0, 'failed': 0}, 'downloads': downloads ?? {'total': 0, 'completed': 0, 'failed': 0, 'cancelled': 0, 'active': 0, 'progress': 0}};
}
Json file(String id, String kind) => {'id': id, 'kind': kind, 'filename': 'File $id.${kind == 'VIDEO' ? 'mp4' : kind == 'AUDIO' ? 'mp3' : 'jpg'}', 'sizeBytes': 5242880, 'favourite': false, 'createdAt': day, 'expiresAt': null, 'previewUrl': 'https://files.test/$id'};

/// Answers like the real API. Change [on] to alter one endpoint; read [log] to see what the app sent.
class FakeServer {
  int tier = 0;
  bool payments = true, meta = false;
  final log = <String>[];
  final sent = <String, dynamic>{};
  final on = <String, http.Response Function(dynamic body)>{};
  static http.Response json(Object? body, [int status = 200]) => http.Response.bytes(utf8.encode(jsonEncode(body)), status, headers: {'content-type': 'application/json'});
  static http.Response fail(int status, String code, String message) => json({'error': {'code': code, 'message': message}}, status);
  Json page(List items) => {'total': items.length, 'items': items, 'unread': 1};
  late final client = MockClient((q) async {
    final path = q.url.path.replaceFirst('/api/v1', ''), key = '${q.method} $path';
    final body = q.headers['content-type']?.startsWith('application/json') == true && q.body.isNotEmpty ? jsonDecode(q.body) : null;
    log.add(key); if (body != null) sent[key] = body;
    final custom = on['$key?${q.url.query}'] ?? on[key];
    if (custom != null) return custom(body);
    return switch (key) {
      'POST /auth/refresh' || 'POST /auth/login' || 'POST /auth/register' => json(tokens),
      'GET /config' => json({'settings': {'limits.maxBulkUrls': 100, 'limits.maxFileSizeMb': 500, 'subscriptions.maxDays': 30, 'media.retentionDays': 30, 'support.email': 'help@example.com', 'support.phone': ''}, 'plans': plans, 'platforms': [], 'features': {'google': false, 'googleClientId': null, 'payments': payments, 'meta': meta, 'passwordReset': true}}),
      'GET /me' => json({'user': {'id': 'u', 'email': 'asha@example.com', 'name': 'Asha Rao', 'hasPassword': true, 'googleLinked': false, 'createdAt': day}, 'unreadNotifications': 1, 'ad': tier == 0 ? {'title': 'Try Daily Mini', 'body': 'No advertisements for a day.', 'linkUrl': '', 'imageUrl': ''} : null, 'usage': {'plan': plans[tier], 'expiresAt': null, 'resetsAt': day, 'video': {'dailyLimit': tier == 1 ? 49 : tier == 2 ? 500 : null, 'usedToday': 3, 'lifetimeLimit': tier == 0 ? 20 : null, 'usedLifetime': 7, 'pending': 0, 'isFairUse': tier == 2, 'remaining': 13}, 'image': {'dailyLimit': tier == 2 ? null : 20, 'usedToday': 2, 'lifetimeLimit': null, 'usedLifetime': null, 'pending': 0, 'isFairUse': false, 'remaining': 18}, 'audio': {'dailyLimit': tier == 2 ? null : 20, 'usedToday': 1, 'lifetimeLimit': null, 'usedLifetime': null, 'pending': 0, 'isFairUse': false, 'remaining': 19}}}),
      'GET /usage' => json({'totals': {'all': 12, 'completed': 9, 'failed': 1, 'cancelled': 1, 'active': 1}, 'activeBatches': 1, 'recent': [job('a', 'PROCESSING', progress: 42), job('c', 'COMPLETED', progress: 100, file: 'f1')], 'days': [for (var i = 0; i < 7; i++) {'date': '2026-12-${17 + i}', 'completed': i * 3 % 7}]}),
      'GET /media/batches' => json(page([batch('b1', 'QUEUED', const [], {'total': 4, 'completed': 1, 'failed': 1, 'cancelled': 0, 'active': 2, 'progress': 60})])),
      'GET /downloads' => json(page(q.url.queryParameters['view'] == 'active' ? [job('a', 'PROCESSING', progress: 42), job('b', 'QUEUED')] : [job('c', 'COMPLETED', progress: 100, file: 'f1'), job('d', 'FAILED', error: 'The source did not respond.')])),
      'GET /files' => json(page([file('one', q.url.queryParameters['kind']!), file('two', q.url.queryParameters['kind']!)])),
      'GET /subscriptions' => json(page([{'id': 's', 'planCode': 'DAILY_MINI', 'planName': 'Daily Mini', 'startsAt': day, 'expiresAt': day, 'cancelledAt': null, 'status': 'ACTIVE'}])),
      'GET /payments' => json(page([{'id': 'p', 'planName': 'Daily Mini', 'days': 2, 'amountPaise': 1000, 'status': 'PAID', 'createdAt': day}])),
      'GET /notifications' => json(page([{'id': 'n', 'title': 'Payment received', 'body': 'Daily Mini is active.', 'readAt': null, 'createdAt': day}])),
      'GET /me/sessions' => json(page([{'id': 'x', 'client': 'mobile', 'userAgent': null, 'lastUsedAt': day, 'current': true}, {'id': 'y', 'client': 'web', 'userAgent': null, 'lastUsedAt': day, 'current': false}])),
      'GET /support/tickets' => json(page([{'id': 't', 'subject': 'Slow download', 'message': 'It took an hour.', 'reply': 'This is fixed now.', 'status': 'ANSWERED', 'createdAt': day}])),
      'GET /accounts' => json(page([])),
      'POST /downloads' => json({'accepted': ['j'], 'rejected': []}),
      'POST /payments/orders' => json({'orderId': 'order_1', 'keyId': 'rzp_test', 'amountPaise': 1000, 'currency': 'INR', 'planName': 'Daily Mini', 'days': 2}),
      'POST /payments/verify' => json({'status': 'PAID'}),
      _ => http.Response('', 204),
    };
  });
}

extension Go on WidgetTester {
  /// Polling and spinners never settle, so time is moved on by hand.
  Future<void> settle([int steps = 8]) async { for (var i = 0; i < steps; i++) { await pump(const Duration(milliseconds: 100)); } }
  Future<void> hit(Finder f) async { await settle(2); await ensureVisible(f); await settle(4); await ensureVisible(f); await settle(1); await tap(f); await settle(); }
  /// Scrolls the page down until `f` has been built; long lists build only what is near.
  Future<void> seek(Finder f) async { for (var i = 0; i < 12 && f.evaluate().isEmpty; i++) { await drag(find.byType(ListView).first, const Offset(0, -300), warnIfMissed: false); await settle(2); } expect(f, findsOneWidget); }
  Future<void> open(FakeServer s, {Map<String, String> vault = const {'refresh': 'r', 'welcomed': 'yes'}, bool sells = true, Checkout? checkout, bool motion = false, MemoryVault? store}) async {
    if (view.physicalSize == const Size(2400, 1800)) { view..physicalSize = const Size(393, 852)..devicePixelRatio = 1; addTearDown(view.reset); }
    platformDispatcher.accessibilityFeaturesTestValue = FakeAccessibilityFeatures(disableAnimations: !motion);
    addTearDown(platformDispatcher.clearAccessibilityFeaturesTestValue);
    await pumpWidget(ProviderScope(retry: (_, _) => null, overrides: [vaultProvider.overrideWithValue(store ?? MemoryVault(vault)), httpProvider.overrideWithValue(s.client), if (!sells) sellsProvider.overrideWithValue(false), if (checkout != null) checkoutProvider.overrideWithValue(checkout)], child: const App()));
    await settle(16);
  }
  /// Removes the app so that its polling timers stop before the test ends.
  Future<void> close() async { await pumpWidget(const SizedBox()); await pump(const Duration(seconds: 2)); }
}
