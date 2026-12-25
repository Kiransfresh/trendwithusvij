import 'dart:async';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:razorpay_flutter/razorpay_flutter.dart';
import 'api.dart';

/// Opens the payment sheet. Gives the signed result, or null when the customer closes it.
typedef Checkout = Future<Json?> Function(Map<String, Object?> options);
/// Google Play allows no other seller of digital plans inside its apps. The Play build (--dart-define=PLAY_STORE=true) sells
/// nothing and shows no prices; plans bought on the website still work in it.
final sellsProvider = Provider<bool>((_) => !const bool.fromEnvironment('PLAY_STORE'));
final checkoutProvider = Provider<Checkout>((_) => _razorpay);

Future<Json?> _razorpay(Map<String, Object?> options) async {
  final r = Razorpay(), done = Completer<Json?>();
  r.on(Razorpay.EVENT_PAYMENT_SUCCESS, (PaymentSuccessResponse p) => done.complete({'orderId': p.orderId, 'paymentId': p.paymentId, 'signature': p.signature}));
  r.on(Razorpay.EVENT_PAYMENT_ERROR, (PaymentFailureResponse f) => f.code == Razorpay.PAYMENT_CANCELLED ? done.complete(null) : done.completeError(ApiException(0, 'PAYMENT', 'The payment did not go through. You have not been given a plan; please try again.')));
  try { r.open(options); return await done.future; } finally { r.clear(); }
}
