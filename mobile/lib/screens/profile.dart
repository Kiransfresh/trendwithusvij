import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:share_plus/share_plus.dart';
import '../api.dart';
import '../format.dart';
import '../media.dart';
import '../motion.dart';
import '../pay.dart';
import '../push.dart';
import '../state.dart';
import '../theme.dart';
import '../ui.dart';
import 'add.dart';
import 'legal.dart';

class Profile extends ConsumerWidget {
  const Profile({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) => Loaded(ref.watch(meProvider), retry: () => ref.invalidate(meProvider), builder: (me) {
    final links = [('Notifications', Icons.notifications_none, const Notifications()), ('Settings', Icons.settings_outlined, const Settings()), ('Support', Icons.support_agent, const Support()), ('Privacy and your data', Icons.shield_outlined, const MyData())];
    return Screen(title: 'Profile', onRefresh: () => ref.refresh(meProvider.future), children: [
      Rise(child: Panel(child: Row(children: [
        Container(width: 56, height: 56, alignment: Alignment.center, decoration: const BoxDecoration(shape: BoxShape.circle, gradient: C.brand), child: ExcludeSemantics(child: Text(me.name.characters.first.toUpperCase(), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700)))), const SizedBox(width: 14),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(me.name, style: Theme.of(context).textTheme.titleMedium), Text('${me.user['email']}', style: mutedText, overflow: TextOverflow.ellipsis), Text('Member since ${date('${me.user['createdAt']}')}', style: mutedText.copyWith(fontSize: 13))])),
      ]))), gap,
      for (final (i, (label, icon, page)) in links.indexed) Padding(padding: const EdgeInsets.only(bottom: 10), child: Rise(index: i + 1, child: Press(child: Panel(padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16), onTap: () => push(context, page), child: Row(children: [
        Icon(icon, color: C.secondary), const SizedBox(width: 14), Expanded(child: Text(label, style: const TextStyle(fontWeight: FontWeight.w600))),
        if (i == 0 && me.unread > 0) Badge(label: Text('${me.unread}'), backgroundColor: C.primary, textColor: C.text), const Icon(Icons.chevron_right, color: C.muted),
      ]))))), const SizedBox(height: 10),
      Btn('Sign out', look: Look.quiet, icon: Icons.logout, onTap: ref.read(sessionProvider.notifier).signOut),
    ]);
  });
}

class Notifications extends ConsumerStatefulWidget {
  const Notifications({super.key});
  @override
  ConsumerState<Notifications> createState() => _NotificationsState();
}
class _NotificationsState extends ConsumerState<Notifications> with Runs {
  int _pages = 1;
  bool? _push;
  String _path(int p) => '/notifications?page=$p';
  @override
  void initState() { super.initState(); final p = ref.read(pushProvider); if (p.available) p.allowed().then((v) { if (mounted) setState(() => _push = v); }).catchError((_) {}); }
  @override
  Widget build(BuildContext context) => Screen(pushed: true, title: 'Notifications', children: [
    if (_push == false) Padding(padding: const EdgeInsets.only(bottom: 16), child: Panel(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [const Text('Get these on your phone as they happen.'), const SizedBox(height: 12), Btn('Turn on notifications', small: true, busy: busy == 'push', onTap: () => run('push', () async { final ok = await ref.read(pushProvider).ask(); if (!mounted) return; setState(() => _push = ok); if (!ok) toast(this.context, 'Notifications are off. You can allow them in your phone settings.'); }))]))),
    Loaded(ref.watch(fetchProvider(_path(1))), retry: () => ref.invalidate(fetchProvider(_path(1))), builder: (first) {
      final items = [...first['items'] as List, for (var p = 2; p <= _pages; p++) ...(ref.watch(fetchProvider(_path(p))).value?['items'] as List? ?? const [])].cast<Json>();
      if (items.isEmpty) return const Empty(icon: Icons.notifications_none, title: 'Nothing new', text: 'Updates about payments, plans and support appear here.');
      return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if ((first['unread'] as int) > 0) Align(alignment: Alignment.centerLeft, child: LinkText('Mark all as read', onTap: () => run('read', () async { await ref.read(apiProvider).post('/notifications/read'); ref.invalidate(meProvider); ref.invalidate(fetchProvider); }))),
        for (final (i, n) in items.indexed) Padding(padding: const EdgeInsets.only(bottom: 10), child: Rise(key: ValueKey(n['id']), index: i, child: Panel(border: n['readAt'] == null ? C.secondary : C.line, padding: const EdgeInsets.all(16), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text('${n['title']}', semanticsLabel: '${n['title']}${n['readAt'] == null ? ', unread' : ''}', style: const TextStyle(fontWeight: FontWeight.w600)), Text('${n['body']}', style: mutedText), const SizedBox(height: 4), Text(dateTime('${n['createdAt']}'), style: mutedText.copyWith(fontSize: 13))])))),
        if (_pages * 20 < (first['total'] as int)) Btn('Show more', look: Look.quiet, onTap: () => setState(() => _pages++)),
      ]);
    }),
  ]);
}

class Settings extends ConsumerStatefulWidget {
  const Settings({super.key});
  @override
  ConsumerState<Settings> createState() => _SettingsState();
}
class _SettingsState extends ConsumerState<Settings> with Runs {
  final _name = TextEditingController(), _old = TextEditingController(), _new = TextEditingController();
  bool _filled = false;
  @override
  void dispose() { _name.dispose(); _old.dispose(); _new.dispose(); super.dispose(); }
  void _do(String key, Future<void> Function(Api) f, String said) => run(key, () async { await f(ref.read(apiProvider)); if (!mounted) return; toast(context, said); ref.invalidate(meProvider); ref.invalidate(fetchProvider); });
  @override
  Widget build(BuildContext context) => Screen(pushed: true, title: 'Settings', children: [Loaded(ref.watch(meProvider), retry: () => ref.invalidate(meProvider), builder: (me) {
    if (!_filled) { _filled = true; _name.text = me.name; }
    final has = me.user['hasPassword'] == true, title = Theme.of(context).textTheme.titleMedium;
    final devices = (ref.watch(fetchProvider('/me/sessions')).value?['items'] as List? ?? const []).cast<Json>();
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Panel(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [Labeled('Name', child: TextField(controller: _name, maxLength: 120, decoration: const InputDecoration(counterText: ''), textCapitalization: TextCapitalization.words)), gap, Btn('Save name', look: Look.quiet, small: true, busy: busy == 'name', onTap: () { if (_name.text.trim().isEmpty) { toast(context, 'Enter your name.'); return; } _do('name', (a) => a.call('PATCH', '/me', {'name': _name.text.trim()}), 'Name saved.'); })])), gap,
      Panel(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text(has ? 'Change password' : 'Add a password', style: title), gap,
        if (has) ...[Labeled('Current password', child: TextField(controller: _old, obscureText: true, autofillHints: const [AutofillHints.password])), gap],
        Labeled('New password', hint: 'At least 10 characters.', child: TextField(controller: _new, obscureText: true, autofillHints: const [AutofillHints.newPassword])), gap,
        Btn('Save password', look: Look.quiet, small: true, busy: busy == 'password', onTap: () { if (_new.text.length < 10) { toast(context, 'Use at least 10 characters.'); return; } _do('password', (a) async { await a.post('/me/password', {'newPassword': _new.text, if (has) 'currentPassword': _old.text}); _old.clear(); _new.clear(); }, 'Password saved. Other devices were signed out.'); }),
      ])), gap,
      const ConnectedAccounts(),
      Panel(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text('Signed-in devices', style: title),
        for (final d in devices) Padding(padding: const EdgeInsets.only(top: 12), child: Row(children: [
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text('${d['client'] == 'mobile' ? 'Mobile app' : 'Web browser'}${d['current'] == true ? ' (this device)' : ''}'), Text('Last used ${dateTime('${d['lastUsedAt']}')}', style: mutedText.copyWith(fontSize: 13))])),
          if (d['current'] != true) LinkText('Sign out', onTap: () => _do('device', (a) => a.call('DELETE', '/me/sessions/${d['id']}'), 'Device signed out.')),
        ])),
      ])),
    ]);
  })]);
}

/// Lists the person's own Facebook Pages and Instagram accounts, or offers to connect one.
class ConnectedAccounts extends ConsumerStatefulWidget {
  const ConnectedAccounts({super.key});
  @override
  ConsumerState<ConnectedAccounts> createState() => _ConnectedAccountsState();
}
class _ConnectedAccountsState extends ConsumerState<ConnectedAccounts> with Runs {
  // Connecting happens in the browser, so look again when the person comes back.
  late final AppLifecycleListener _back = AppLifecycleListener(onResume: () => ref.invalidate(fetchProvider('/accounts')));
  @override
  void initState() { super.initState(); _back; }
  @override
  void dispose() { _back.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    final accounts = (ref.watch(fetchProvider('/accounts')).value?['items'] as List? ?? const []).cast<Json>(), meta = ref.watch(configProvider).value?.feature('meta') ?? false;
    if (!meta && accounts.isEmpty) return const SizedBox.shrink();
    return Padding(padding: const EdgeInsets.only(bottom: 16), child: Panel(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Text('Your Facebook and Instagram', style: Theme.of(context).textTheme.titleMedium), const SizedBox(height: 4), const Text('Import media from your own Facebook Pages and linked Instagram professional accounts. After connecting, pasted links to your own posts work too.', style: mutedText),
      for (final a in accounts) Padding(padding: const EdgeInsets.only(top: 8), child: Row(children: [Expanded(child: Text('${(a['platform'] as Json)['name']}: ${a['displayName']}')), LinkText('Browse', onTap: () => push(context, OwnMedia(a))), LinkText('Disconnect', onTap: () => run('drop', () async { await ref.read(apiProvider).call('DELETE', '/accounts/${a['id']}'); if (!mounted) return; toast(this.context, 'Account disconnected.'); ref.invalidate(fetchProvider('/accounts')); }))])),
      if (meta) ...[const SizedBox(height: 14), Btn(accounts.isEmpty ? 'Connect account' : 'Connect another account', small: accounts.isNotEmpty, look: accounts.isEmpty ? Look.primary : Look.quiet, onTap: () => connectAccounts(context)), const SizedBox(height: 8), Text('Opens our website. Sign in there with this same account, then choose Connect.', style: mutedText.copyWith(fontSize: 13))],
    ])));
  }
}
/// Facebook returns to the website, where the connection is completed.
void connectAccounts(BuildContext context) => openLink(context, apiUrl.replaceFirst(RegExp(r'/api/v1$'), '/add'));

class OwnMedia extends ConsumerStatefulWidget {
  const OwnMedia(this.account, {super.key});
  final Json account;
  @override
  ConsumerState<OwnMedia> createState() => _OwnMediaState();
}
class _OwnMediaState extends ConsumerState<OwnMedia> with Runs {
  final _after = <String>[''];
  final _chosen = <String>{};
  /// One item goes straight to the queue; several become one bulk download, which the Daily plans include.
  void _import() => run('import', () async {
    final api = ref.read(apiProvider), base = '/accounts/${widget.account['id']}/media', nav = Navigator.of(context);
    final Json r;
    if (_chosen.length > 1) { r = await api.post('$base/import', {'externalIds': [..._chosen]}) as Json; }
    else { final m = await api.post('$base/${_chosen.first}/import') as Json; r = await api.post('/downloads', {'mediaItemIds': [m['id']]}) as Json; }
    if (!mounted || !announce(context, ref, r)) return;
    final batch = r['batchId'];
    if (batch != null) { nav.pushReplacement(MaterialPageRoute<void>(builder: (_) => BatchScreen('$batch'))); return; }
    nav.popUntil((x) => x.isFirst); ref.read(tabProvider.notifier).go(2);
  });
  String _path(String after) => '/accounts/${widget.account['id']}/media${after.isEmpty ? '' : '?after=${Uri.encodeQueryComponent(after)}'}';
  @override
  Widget build(BuildContext context) => Screen(pushed: true, title: 'Media from ${widget.account['displayName']}', children: [Loaded(ref.watch(fetchProvider(_path(''))), retry: () => ref.invalidate(fetchProvider(_path(''))), builder: (_) {
    final pages = [for (final a in _after) ?ref.watch(fetchProvider(_path(a))).value], items = [for (final p in pages) ...(p['items'] as List).cast<Json>()], next = pages.length == _after.length ? pages.last['nextCursor'] as String? : null;
    final many = ref.watch(meProvider).value?.plan.bulkImport ?? false;
    void pick(String id) => setState(() { if (_chosen.remove(id)) return; if (!many) _chosen.clear(); if (_chosen.length < 100) _chosen.add(id); });
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (items.isEmpty) const Empty(icon: Icons.photo_library_outlined, title: 'No media found', text: 'Meta leaves out some videos, such as those with licensed music.'),
      if (items.isNotEmpty) ...[Text(many ? 'Choose one or several, then import them together.' : ref.watch(sellsProvider) ? 'Choose one item. The Daily plans import several at once.' : 'Choose one item.', style: mutedText), const SizedBox(height: 12)],
      for (final m in items) Padding(padding: const EdgeInsets.only(bottom: 10), child: Panel(padding: const EdgeInsets.all(10), border: _chosen.contains(m['id']) ? C.secondary : C.line, onTap: () => pick('${m['id']}'), child: Row(children: [
        ClipRRect(borderRadius: BorderRadius.circular(12), child: Image.network('${m['thumbnailUrl']}', width: 64, height: 64, fit: BoxFit.cover, errorBuilder: (_, _, _) => Container(width: 64, height: 64, color: C.raised, child: Icon(kindIcon(m['kind']), color: C.muted)))), const SizedBox(width: 12), Expanded(child: Text('${m['title']}', maxLines: 2, overflow: TextOverflow.ellipsis)),
        Semantics(label: 'Choose ${m['title']}', child: Checkbox(value: _chosen.contains(m['id']), onChanged: (_) => pick('${m['id']}'))),
      ]))),
      if (items.isNotEmpty) Padding(padding: const EdgeInsets.only(bottom: 10), child: Btn('Import ${plural(_chosen.length, 'item')}', busy: busy == 'import', onTap: _chosen.isEmpty ? null : _import)),
      if (next != null) Btn('Show more', look: Look.quiet, onTap: () => setState(() => _after.add(next))),
    ]);
  })]);
}

class Support extends ConsumerStatefulWidget {
  const Support({super.key});
  @override
  ConsumerState<Support> createState() => _SupportState();
}
class _SupportState extends ConsumerState<Support> with Runs {
  final _subject = TextEditingController(), _message = TextEditingController();
  @override
  void dispose() { _subject.dispose(); _message.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    final config = ref.watch(configProvider).value, mail = '${config?.setting('support.email') ?? ''}', phone = '${config?.setting('support.phone') ?? ''}';
    final tickets = (ref.watch(fetchProvider('/support/tickets')).value?['items'] as List? ?? const []).cast<Json>();
    return Screen(pushed: true, title: 'Support', children: [
      Panel(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (error != null) ...[Note(error!), gap],
        Labeled('Subject', child: TextField(controller: _subject, maxLength: 150, decoration: const InputDecoration(counterText: ''))), gap,
        Labeled('How can we help?', child: TextField(controller: _message, minLines: 4, maxLines: 8, maxLength: 5000, decoration: const InputDecoration(counterText: ''))), gap,
        Btn('Send', busy: busy == 'send', onTap: () => run('send', inline: true, () async {
          if (_subject.text.trim().length < 3 || _message.text.trim().length < 10) throw ApiException(0, 'SHORT', 'Add a subject and a few words about the problem.');
          await ref.read(apiProvider).post('/support/tickets', {'subject': _subject.text.trim(), 'message': _message.text.trim()});
          if (!mounted) return;
          _subject.clear(); _message.clear(); toast(this.context, 'Sent. We will reply here.'); ref.invalidate(fetchProvider('/support/tickets'));
        })),
        if (mail.isNotEmpty || phone.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 12), child: Wrap(crossAxisAlignment: WrapCrossAlignment.center, children: [const Text('You can also reach us at', style: mutedText), if (mail.isNotEmpty) LinkText(mail, onTap: () => openLink(context, 'mailto:$mail')), if (phone.isNotEmpty) LinkText(phone, onTap: () => openLink(context, 'tel:$phone'))])),
      ])), gap,
      for (final (i, t) in tickets.indexed) Padding(padding: const EdgeInsets.only(bottom: 10), child: Rise(key: ValueKey(t['id']), index: i, child: Panel(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text('${t['subject']}', style: Theme.of(context).textTheme.titleMedium), Text(const {'OPEN': 'Waiting for reply', 'ANSWERED': 'Answered', 'CLOSED': 'Closed'}[t['status']] ?? '', style: TextStyle(fontSize: 13, color: t['status'] == 'ANSWERED' ? C.success : C.muted)), const SizedBox(height: 6), Text('${t['message']}', style: mutedText),
        if (t['reply'] != null) Container(margin: const EdgeInsets.only(top: 12), padding: const EdgeInsets.all(14), decoration: BoxDecoration(color: C.raised, borderRadius: BorderRadius.circular(14)), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [const Text('Our reply', style: TextStyle(fontWeight: FontWeight.w600)), Text('${t['reply']}')])),
        const SizedBox(height: 8), Text(dateTime('${t['createdAt']}'), style: mutedText.copyWith(fontSize: 13)),
      ])))),
    ]);
  }
}

class MyData extends ConsumerStatefulWidget {
  const MyData({super.key});
  @override
  ConsumerState<MyData> createState() => _MyDataState();
}
class _MyDataState extends ConsumerState<MyData> with Runs {
  @override
  Widget build(BuildContext context) {
    final title = Theme.of(context).textTheme.titleMedium;
    return Screen(pushed: true, title: 'Privacy and your data', children: [
      Panel(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [Text('Get a copy', style: title), const SizedBox(height: 4), const Text('Your profile, links, downloads, payments and messages in one file.', style: mutedText), gap, Btn('Save my data', look: Look.quiet, small: true, busy: busy == 'export', onTap: () => run('export', () async {
        final r = await ref.read(apiProvider).get('/me/export');
        await SharePlus.instance.share(ShareParams(files: [XFile.fromData(utf8.encode(const JsonEncoder.withIndent('  ').convert(r)), mimeType: 'application/json')], fileNameOverrides: ['trend-with-us-data.json']));
      }))])), gap,
      Panel(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [Text('Delete your account', style: title), const SizedBox(height: 4), const Text('Your files, history and personal details are erased, and any paid time left is lost. Payment records are kept without your name, as accounting requires.', style: mutedText), gap, Btn('Delete account', look: Look.danger, small: true, onTap: () => push(context, const DeleteAccount()))])), const SizedBox(height: 8),
      Row(children: [LinkText('Privacy Policy', onTap: () => push(context, const Legal(terms: false))), LinkText('Terms', onTap: () => push(context, const Legal(terms: true)))]),
    ]);
  }
}

class DeleteAccount extends ConsumerStatefulWidget {
  const DeleteAccount({super.key});
  @override
  ConsumerState<DeleteAccount> createState() => _DeleteAccountState();
}
class _DeleteAccountState extends ConsumerState<DeleteAccount> with Runs {
  final _word = TextEditingController(), _pass = TextEditingController();
  @override
  void dispose() { _word.dispose(); _pass.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    final has = ref.watch(meProvider).value?.user['hasPassword'] != false;
    return Screen(pushed: true, title: 'Delete your account?', sub: 'This cannot be undone.', children: [
      if (error != null) ...[Note(error!), gap],
      Labeled('Type DELETE to confirm', child: TextField(controller: _word, autocorrect: false, textCapitalization: TextCapitalization.characters)), gap,
      if (has) ...[Labeled('Your password', child: TextField(controller: _pass, obscureText: true)), gap],
      Btn('Delete my account', look: Look.danger, busy: busy != null, onTap: () => run('delete', inline: true, () async {
        if (_word.text.trim() != 'DELETE') throw ApiException(0, 'CONFIRM', 'Type DELETE in capital letters to confirm.');
        await ref.read(apiProvider).call('DELETE', '/me', {'confirm': 'DELETE', if (has) 'password': _pass.text});
        ref.read(sessionProvider.notifier).dropped();
      })),
    ]);
  }
}
