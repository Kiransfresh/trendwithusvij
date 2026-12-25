import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../api.dart';
import '../format.dart';
import '../motion.dart';
import '../pay.dart';
import '../state.dart';
import '../theme.dart';
import '../ui.dart';

const _pay = {'PAID': 'Paid', 'FAILED': 'Failed', 'REFUND_PENDING': 'Refund in progress', 'REFUNDED': 'Refunded'};
class Premium extends ConsumerStatefulWidget {
  const Premium({super.key});
  @override
  ConsumerState<Premium> createState() => _PremiumState();
}
class _PremiumState extends ConsumerState<Premium> with Runs {
  int _days = 1;
  String? _note, _coupon;
  Map<String, Json> _off = const {};
  final _code = TextEditingController();
  @override
  void dispose() { _code.dispose(); super.dispose(); }
  /// The server prices every order. A coupon that does not fit a plan leaves its price unchanged.
  Future<void> _quote(String code) async {
    final api = ref.read(apiProvider), found = <String, Json>{};
    Object? wrong;
    for (final p in (await ref.read(configProvider.future)).plans.where((p) => p.price > 0)) {
      try { found[p.code] = await api.post('/payments/quote', {'planCode': p.code, 'days': _days, 'couponCode': code}) as Json; } on ApiException catch (e) { wrong ??= e; }
    }
    if (!mounted) return;
    setState(() { _off = found; _coupon = found.isEmpty ? null : code; });
    if (found.isEmpty) throw wrong!;
  }
  void _day(int n) { setState(() { _days = n; _off = const {}; }); final c = _coupon; if (c != null) run('coupon', inline: true, () => _quote(c)); }
  void _reload() { ref.invalidate(meProvider); ref.invalidate(fetchProvider('/subscriptions')); ref.invalidate(fetchProvider('/payments')); }

  void _buy(Plan p, Me me) => run(p.code, inline: true, () async {
    setState(() => _note = null);
    final api = ref.read(apiProvider);
    try {
      final o = await api.post('/payments/orders', {'planCode': p.code, 'days': _days, if (_off.containsKey(p.code)) 'couponCode': _coupon}) as Json;
      final paid = await ref.read(checkoutProvider)({
        'key': o['keyId'], 'order_id': o['orderId'], 'amount': o['amountPaise'], 'currency': o['currency'], 'name': 'TREND WITH US', 'description': '${o['planName']}, ${plural(o['days'] as int, 'day')}',
        'prefill': {'name': me.name, 'email': me.user['email']}, 'theme': {'color': '#941EFF'},
      });
      if (paid == null) return;
      final r = await api.post('/payments/verify', paid) as Json;
      if (!mounted) return;
      if (r['status'] == 'PAID') { HapticFeedback.mediumImpact(); toast(context, '${o['planName']} is active.'); } else { setState(() => _note = 'Your payment is still being confirmed. Your plan will start as soon as it is.'); }
    } finally { if (mounted) _reload(); }
  });

  @override
  Widget build(BuildContext context) {
    final config = ref.watch(configProvider), me = ref.watch(meProvider), sells = ref.watch(sellsProvider), title = Theme.of(context).textTheme.titleMedium!;
    final subs = (ref.watch(fetchProvider('/subscriptions')).value?['items'] as List? ?? const []).cast<Json>().where((s) => s['status'] == 'ACTIVE' || s['status'] == 'SCHEDULED');
    final pays = (ref.watch(fetchProvider('/payments')).value?['items'] as List? ?? const []).cast<Json>();
    return Screen(pushed: true, title: sells ? 'Premium' : 'Your plan', sub: sells ? 'Buy one day or several. Nothing renews by itself.' : 'What your account includes.', onRefresh: () async { ref.invalidate(configProvider); _reload(); await ref.read(meProvider.future); }, children: [
      Loaded(config, retry: () => ref.invalidate(configProvider), builder: (c) => Loaded(me, retry: () => ref.invalidate(meProvider), builder: (me) {
        final max = (c.setting('subscriptions.maxDays') as num).toInt(), open = c.feature('payments');
        return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          if (error != null) ...[Note(error!), gap], if (_note != null) ...[Note(_note!, error: false), gap], if (sells) ...[if (!open) ...[const Note('Payments are not available yet.', error: false), gap],
          Row(children: [
            const Expanded(child: Text('Days', style: TextStyle(fontWeight: FontWeight.w600))),
            Container(decoration: BoxDecoration(color: C.raised, borderRadius: BorderRadius.circular(14)), child: Row(children: [
              IconButton(tooltip: 'One day fewer', icon: const Icon(Icons.remove), onPressed: _days > 1 ? () => _day(_days - 1) : null),
              SizedBox(width: 34, child: Semantics(liveRegion: true, child: Center(child: Count(_days, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16))))),
              IconButton(tooltip: 'One day more', icon: const Icon(Icons.add), onPressed: _days < max ? () => _day(_days + 1) : null),
            ])),
          ]), const SizedBox(height: 12),
          Row(children: [
            Expanded(child: TextField(key: const Key('coupon'), controller: _code, autocorrect: false, textCapitalization: TextCapitalization.characters, decoration: const InputDecoration(hintText: 'Coupon code'), onChanged: (_) { if (_coupon != null) setState(() { _coupon = null; _off = const {}; }); })), const SizedBox(width: 10),
            Btn('Apply', look: Look.quiet, busy: busy == 'coupon', onTap: () { final code = _code.text.trim().toUpperCase(); if (code.isNotEmpty) run('coupon', inline: true, () => _quote(code)); }),
          ]), gap],
          for (final (i, p) in c.plans.where((p) => sells || p.code == me.plan.code).indexed) Padding(padding: const EdgeInsets.only(bottom: 14), child: Rise(index: i, child: _card(context, p, me, open, sells))),
          Text('Plans raise your limits on media you have the right to use. They never unlock sources that forbid downloading.', style: mutedText.copyWith(fontSize: 13)),
        ]);
      })),
      if (subs.isNotEmpty) ...[const SizedBox(height: 32), Text('Your time', style: title), const SizedBox(height: 10)],
      for (final s in subs) Padding(padding: const EdgeInsets.only(bottom: 10), child: Panel(padding: const EdgeInsets.all(14), child: Row(children: [
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text('${s['planName']}', style: const TextStyle(fontWeight: FontWeight.w600)), Text('${s['status'] == 'SCHEDULED' ? 'Starts ${dateTime('${s['startsAt']}')}, ends' : 'Ends'} ${dateTime('${s['expiresAt']}')}${s['cancelledAt'] == null ? '' : '. Cancelled'}', style: mutedText.copyWith(fontSize: 13))])),
        if (s['cancelledAt'] == null) LinkText('Cancel plan', onTap: () => run('cancel', () async { await ref.read(apiProvider).post('/subscriptions/${s['id']}/cancel'); if (mounted) { toast(this.context, 'Cancelled. Your paid time still runs to the end.'); _reload(); } })),
      ]))),
      if (pays.isNotEmpty) ...[const SizedBox(height: 32), Text('Payments', style: title), const SizedBox(height: 10)],
      for (final p in pays) Padding(padding: const EdgeInsets.only(bottom: 10), child: Panel(padding: const EdgeInsets.all(14), child: Row(children: [
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text('${p['planName']}, ${plural(p['days'] as int, 'day')}', style: const TextStyle(fontWeight: FontWeight.w600)), Text(date('${p['createdAt']}'), style: mutedText.copyWith(fontSize: 13))])),
        Column(crossAxisAlignment: CrossAxisAlignment.end, children: [Text(rupees(p['amountPaise'] as int), style: const TextStyle(fontWeight: FontWeight.w600)), Text(_pay[p['status']] ?? '${p['status']}', style: mutedText.copyWith(fontSize: 13))]),
      ]))),
    ]);
  }

  Widget _card(BuildContext context, Plan p, Me me, bool open, bool sells) {
    final current = me.plan.code == p.code, top = p.tier == 2;
    final card = Panel(padding: const EdgeInsets.all(20), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(children: [Expanded(child: Text(p.name, style: Theme.of(context).textTheme.titleMedium)), if (current) Container(padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4), decoration: BoxDecoration(color: C.success.withValues(alpha: 0.15), borderRadius: BorderRadius.circular(20)), child: const Text('Current', style: TextStyle(color: C.success, fontSize: 12, fontWeight: FontWeight.w700)))]), const SizedBox(height: 8),
      if (sells) Text.rich(TextSpan(text: rupees(p.price), style: const TextStyle(fontSize: 34, fontWeight: FontWeight.w800), children: [if (p.price > 0) const TextSpan(text: ' a day', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w500, color: C.muted))])), const SizedBox(height: 14),
      for (final x in p.points) Padding(padding: const EdgeInsets.only(bottom: 8), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [const Icon(Icons.check, size: 18, color: C.success), const SizedBox(width: 8), Expanded(child: Text(x))])),
      if (_off[p.code] case final q?) Padding(padding: const EdgeInsets.only(top: 6), child: Text('${q['percentOff']}% off, you save ${rupees(q['discountPaise'] as int)}', style: const TextStyle(color: C.success, fontWeight: FontWeight.w600))),
      if (sells && p.price > 0) Padding(padding: const EdgeInsets.only(top: 12), child: Btn('${current ? 'Extend' : 'Buy'} for ${rupees(_off[p.code]?['amountPaise'] as int? ?? p.price * _days)}', look: top ? Look.primary : Look.quiet, busy: busy == p.code, onTap: open && busy == null ? () => _buy(p, me) : null)),
    ]));
    return top ? ShineBorder(child: card) : card;
  }
}
