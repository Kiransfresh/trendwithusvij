// The replacement (register/onRegistered) returns installation ids; the server still sends to tokens.
// ignore_for_file: deprecated_member_use
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'api.dart';
import 'state.dart';

const _options = FirebaseOptions(
  apiKey: String.fromEnvironment('FIREBASE_API_KEY'), appId: String.fromEnvironment('FIREBASE_APP_ID'),
  messagingSenderId: String.fromEnvironment('FIREBASE_SENDER_ID'), projectId: String.fromEnvironment('FIREBASE_PROJECT_ID'),
);
final pushProvider = Provider(Push.new);

/// Push needs the Firebase values given at build time; without them the app relies on its own notification list.
class Push {
  Push(this._ref);
  final Ref _ref;
  bool _started = false;
  bool get available => _options.apiKey.isNotEmpty;

  Future<void> _start() async {
    if (_started) return;
    await Firebase.initializeApp(options: _options);
    _started = true;
    FirebaseMessaging.instance.onTokenRefresh.listen(_send);
    FirebaseMessaging.onMessage.listen((_) => _ref.invalidate(meProvider));
  }
  Future<void> _send(String? token) async {
    if (token == null || _ref.read(sessionProvider) != Stage.signedIn) return;
    try { await _ref.read(apiProvider).call('PUT', '/me/push-token', {'token': token}); } on ApiException { /* Sent again at the next start. */ }
  }
  static bool _ok(NotificationSettings s) => s.authorizationStatus == AuthorizationStatus.authorized || s.authorizationStatus == AuthorizationStatus.provisional;

  /// Registers quietly after sign-in when the customer has already allowed notifications.
  Future<void> resume() async {
    if (!available) return;
    try { await _start(); if (await allowed()) await _send(await FirebaseMessaging.instance.getToken()); } catch (_) { /* Google Play services may be missing. */ }
  }
  Future<bool> allowed() async { if (!available) return false; await _start(); return _ok(await FirebaseMessaging.instance.getNotificationSettings()); }
  Future<bool> ask() async {
    await _start();
    if (!_ok(await FirebaseMessaging.instance.requestPermission())) return false;
    await _send(await FirebaseMessaging.instance.getToken());
    return true;
  }
}
