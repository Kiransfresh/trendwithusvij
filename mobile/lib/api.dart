import 'dart:async';
import 'dart:convert';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

typedef Json = Map<String, dynamic>;
const apiUrl = String.fromEnvironment('API_URL', defaultValue: 'https://trendwithus.kvkmsolutions.com/api/v1');

class ApiException implements Exception {
  ApiException(this.status, this.code, this.message);
  final int status;
  final String code, message;
  @override
  String toString() => message;
}
String errorText(Object? e) => e is ApiException ? e.message : 'Something went wrong. Please try again.';

/// Small secrets on the device, kept in the Android Keystore or iOS Keychain.
abstract interface class Vault {
  Future<String?> read(String key);
  Future<void> write(String key, String? value);
}
class SecureVault implements Vault {
  final _s = const FlutterSecureStorage();
  // Restored or damaged storage cannot be decrypted; signing in again is the way out.
  @override
  Future<String?> read(String key) async { try { return await _s.read(key: key); } catch (_) { await _s.deleteAll(); return null; } }
  @override
  Future<void> write(String key, String? value) => _s.write(key: key, value: value);
}

class Api {
  Api(this._http, this.vault, {this.base = apiUrl});
  final http.Client _http;
  final Vault vault;
  final String base;
  void Function()? onSignedOut;
  String? _access;
  Future<bool>? _pending;

  Uri uri(String path) => Uri.parse('$base$path');
  /// Files kept on our own server come with a link that has no host name.
  String absolute(Object? link) => Uri.parse(base).resolve('$link').toString();
  Map<String, String> get _headers => {'x-client': 'mobile', if (_access != null) 'authorization': 'Bearer $_access'};

  Future<void> accept(Json r) async {
    _access = r['accessToken'] as String;
    await vault.write('refresh', r['refreshToken'] as String);
  }
  Future<void> forget() async { _access = null; await vault.write('refresh', null); }

  /// Refresh tokens work once, so requests that find the session stale share a single refresh.
  Future<bool> refresh() => _pending ??= _refresh().whenComplete(() => _pending = null);
  Future<bool> _refresh() async {
    final token = await vault.read('refresh');
    if (token == null) return false;
    final r = await _guard(() => _http.post(uri('/auth/refresh'), headers: {..._headers, 'content-type': 'application/json'}, body: jsonEncode({'refreshToken': token})));
    if (r.statusCode == 401) { await forget(); return false; }
    await accept(_decode(r) as Json);
    return true;
  }

  Future<http.Response> _guard(Future<http.Response> Function() f, [Duration limit = const Duration(seconds: 30)]) async {
    try { return await f().timeout(limit); }
    on TimeoutException { throw ApiException(0, 'OFFLINE', 'The service is taking too long. Please try again.'); }
    on Exception { throw ApiException(0, 'OFFLINE', 'You appear to be offline. Check your connection and try again.'); }
  }
  dynamic _decode(http.Response r) {
    if (r.statusCode == 204) return null;
    dynamic j;
    try { j = jsonDecode(utf8.decode(r.bodyBytes)); } on FormatException { j = null; }
    if (r.statusCode < 400 && j != null) return j;
    final e = j is Map ? j['error'] : null;
    throw ApiException(r.statusCode, e is Map ? '${e['code']}' : 'ERROR', e is Map ? '${e['message']}' : 'Something went wrong. Please try again.');
  }
  Future<dynamic> _send(Future<http.Response> Function() f, [Duration limit = const Duration(seconds: 30)]) async {
    final had = _access;
    var r = await _guard(f, limit);
    if (r.statusCode == 401 && had != null) {
      // Another request may already have renewed the session.
      if (_access != had && _access != null || await refresh()) {
        r = await _guard(f, limit);
      } else {
        onSignedOut?.call();
      }
    }
    return _decode(r);
  }

  Future<dynamic> call(String method, String path, [Object? body]) => _send(() async {
    final q = http.Request(method, uri(path))..headers.addAll(_headers);
    if (body != null) { q.headers['content-type'] = 'application/json'; q.body = jsonEncode(body); }
    return http.Response.fromStream(await _http.send(q));
  });
  Future<Json> get(String path) async => await call('GET', path) as Json;
  Future<dynamic> post(String path, [Object? body]) => call('POST', path, body ?? const {});
  Future<Json> upload(String path, Map<String, String> fields, String name, int length, Stream<List<int>> Function() open) async => await _send(() async {
    final q = http.MultipartRequest('POST', uri(path))..headers.addAll(_headers)..fields.addAll(fields)..files.add(http.MultipartFile('file', open(), length, filename: name));
    return http.Response.fromStream(await _http.send(q));
  }, const Duration(minutes: 30)) as Json;
}

class Plan {
  Plan(this.j);
  final Json j;
  String get id => j['id'] as String;
  String get code => j['code'] as String;
  String get name => j['name'] as String;
  int get price => j['pricePaise'] as int;
  int get tier => j['tier'] as int;
  bool get bulkImport => j['bulkImport'] == true;
  bool get advancedGallery => j['advancedGallery'] == true;
  List<String> get points {
    String n(Object? v, String what) => v == null ? 'Unlimited $what' : '$v $what a day';
    return [
      j['videoLifetimeLimit'] != null ? 'First ${j['videoLifetimeLimit']} video downloads'
          : j['videoDailyLimit'] == null && j['fairUseDailyVideos'] != null ? 'Unlimited eligible videos (fair use: ${j['fairUseDailyVideos']} a day)'
          : n(j['videoDailyLimit'], 'video downloads'),
      n(j['imageDailyLimit'], 'images'), n(j['audioDailyLimit'], 'music files'),
      j['showAds'] == true ? 'Shows advertisements' : 'No advertisements',
      if (bulkImport) 'Bulk downloader',
      if (j['priorityProcessing'] == true) 'Priority processing',
      advancedGallery ? 'Advanced gallery' : 'Basic gallery',
    ];
  }
}
class Config {
  Config(this.j);
  final Json j;
  List<Plan> get plans => [for (final p in j['plans'] as List) Plan(p as Json)];
  dynamic setting(String k) => (j['settings'] as Json)[k];
  bool feature(String k) => (j['features'] as Json)[k] == true;
  String? get googleClientId => (j['features'] as Json)['googleClientId'] as String?;
}
class Allowance {
  Allowance(this.j);
  final Json j;
  bool get lifetime => j['lifetimeLimit'] != null;
  int? get limit => (lifetime ? j['lifetimeLimit'] : j['dailyLimit']) as int?;
  int get used => ((lifetime ? j['usedLifetime'] : j['usedToday']) ?? 0) as int;
  bool get fairUse => j['isFairUse'] == true;
}
class Me {
  Me(this.j);
  final Json j;
  Json get user => j['user'] as Json;
  Json get usage => j['usage'] as Json;
  String get name => user['name'] as String;
  Plan get plan => Plan(usage['plan'] as Json);
  Allowance get video => Allowance(usage['video'] as Json);
  Allowance get image => Allowance(usage['image'] as Json);
  Allowance get music => Allowance(usage['audio'] as Json);
  int get unread => j['unreadNotifications'] as int;
  Json? get ad => j['ad'] as Json?;
}
