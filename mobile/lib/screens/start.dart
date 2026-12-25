import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:google_sign_in/google_sign_in.dart';
import '../api.dart';
import '../motion.dart';
import '../state.dart';
import '../theme.dart';
import '../ui.dart';
import 'legal.dart';

class Splash extends StatelessWidget {
  const Splash({super.key});
  @override
  Widget build(BuildContext context) => GlassPage(body: Center(child: TweenAnimationBuilder<double>(
    tween: Tween(begin: 0, end: 1), duration: Duration(milliseconds: still(context) ? 0 : 900), curve: soft,
    builder: (_, v, child) => Opacity(opacity: v, child: Transform.scale(scale: 0.92 + 0.08 * v, child: child)),
    child: Column(mainAxisSize: MainAxisSize.min, children: [
      const Brand(size: 28), const SizedBox(height: 10), const Text('Your media. Your way.', style: mutedText), const SizedBox(height: 28),
      const SizedBox(width: 120, child: ProgressBar(value: 1, label: 'Starting', live: true)),
    ]),
  )));
}

class Unreachable extends ConsumerWidget {
  const Unreachable({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) => GlassPage(body: Center(child: Empty(icon: Icons.cloud_off_outlined, title: "We can't reach the service", text: 'Check your connection, then try again.', action: Btn('Try again', onTap: ref.read(sessionProvider.notifier).start))));
}

class Welcome extends ConsumerStatefulWidget {
  const Welcome({super.key});
  @override
  ConsumerState<Welcome> createState() => _WelcomeState();
}
class _WelcomeState extends ConsumerState<Welcome> {
  static const _pages = [
    (Icons.verified_user_outlined, 'Confirm your rights', 'Tell us why you may use the media: you made it, you have a licence, or it is in the public domain.'),
    (Icons.playlist_add_check, 'Add your links', 'Paste links from any mix of sources, or import a TXT or CSV list. Every link is checked first.'),
    (Icons.photo_library_outlined, 'Keep it organised', 'Videos, music and images land in your private gallery, ready to save to your phone.'),
  ];
  final _c = PageController();
  int _at = 0;
  @override
  void dispose() { _c.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    final done = ref.read(sessionProvider.notifier).welcomed, last = _at == _pages.length - 1;
    return GlassPage(body: SafeArea(child: Column(children: [
      Padding(padding: const EdgeInsets.fromLTRB(20, 8, 8, 0), child: Row(children: [const Expanded(child: Align(alignment: Alignment.centerLeft, child: Brand())), LinkText('Skip', onTap: done)])),
      Expanded(child: PageView.builder(controller: _c, itemCount: _pages.length, onPageChanged: (i) => setState(() => _at = i), itemBuilder: (_, i) {
        final (icon, title, text) = _pages[i];
        return AnimatedBuilder(
          animation: _c,
          // The picture trails the text a little while swiping.
          builder: (context, words) {
            final off = _c.hasClients && _c.position.haveDimensions && !still(context) ? (_c.page! - i) : 0.0;
            return Center(child: SingleChildScrollView(padding: const EdgeInsets.all(28), child: Column(children: [
              Transform.translate(offset: Offset(off * 90, 0), child: Transform.scale(scale: 1 - off.abs().clamp(0, 1) * 0.25, child: Container(
                padding: const EdgeInsets.all(34), decoration: BoxDecoration(gradient: const LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [C.primary, C.accent]), borderRadius: BorderRadius.circular(40)), child: Icon(icon, size: 72, color: Colors.white)))),
              const SizedBox(height: 40), words!,
            ])));
          },
          child: Column(children: [Text(title, style: Theme.of(context).textTheme.headlineMedium, textAlign: TextAlign.center), const SizedBox(height: 10), Text(text, style: mutedText.copyWith(fontSize: 16, height: 1.5), textAlign: TextAlign.center)]),
        );
      })),
      Semantics(label: 'Page ${_at + 1} of ${_pages.length}', child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [for (var i = 0; i < _pages.length; i++) AnimatedContainer(duration: const Duration(milliseconds: 300), curve: soft, margin: const EdgeInsets.all(4), width: i == _at ? 26 : 8, height: 8, decoration: BoxDecoration(color: i == _at ? C.secondary : C.line, borderRadius: BorderRadius.circular(4)))])),
      Padding(padding: const EdgeInsets.all(20), child: SizedBox(width: double.infinity, child: Btn(last ? 'Get started' : 'Next', onTap: last ? done : () => _c.nextPage(duration: const Duration(milliseconds: 420), curve: soft)))),
    ])));
  }
}

String? _email(String? v) => RegExp(r'^\S+@\S+\.\S+$').hasMatch(v?.trim() ?? '') ? null : 'Enter a valid email address.';

class SignIn extends ConsumerStatefulWidget {
  const SignIn({super.key});
  @override
  ConsumerState<SignIn> createState() => _SignInState();
}
class _SignInState extends ConsumerState<SignIn> with Runs {
  final _form = GlobalKey<FormState>(), _name = TextEditingController(), _mail = TextEditingController(), _pass = TextEditingController();
  bool _new = false, _show = false;
  @override
  void dispose() { _name.dispose(); _mail.dispose(); _pass.dispose(); super.dispose(); }

  void _submit() {
    if (!_form.currentState!.validate()) return;
    run('form', inline: true, () async {
      final r = await ref.read(apiProvider).post(_new ? '/auth/register' : '/auth/login', {'email': _mail.text.trim(), 'password': _pass.text, if (_new) 'name': _name.text.trim()});
      TextInput.finishAutofillContext();
      await ref.read(sessionProvider.notifier).accept(r as Json);
    });
  }
  void _google(String clientId) => run('google', inline: true, () async {
    final String? token;
    try {
      await GoogleSignIn.instance.initialize(serverClientId: clientId);
      token = (await GoogleSignIn.instance.authenticate()).authentication.idToken;
    } on GoogleSignInException catch (e) {
      if (e.code == GoogleSignInExceptionCode.canceled) return;
      throw ApiException(0, 'GOOGLE', 'Google sign-in did not work on this phone. Please use your email instead.');
    }
    await ref.read(sessionProvider.notifier).accept(await ref.read(apiProvider).post('/auth/google', {'idToken': token}) as Json);
  });

  @override
  Widget build(BuildContext context) {
    final config = ref.watch(configProvider).value, google = config?.googleClientId;
    return GlassPage(body: SafeArea(child: Center(child: SingleChildScrollView(padding: const EdgeInsets.all(20), child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 440), child: AutofillGroup(child: Form(key: _form, child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const Rise(child: Align(alignment: Alignment.centerLeft, child: Brand(size: 24))), const SizedBox(height: 28),
      Rise(index: 1, child: Text(_new ? 'Create your account' : 'Welcome back', style: Theme.of(context).textTheme.headlineMedium)), const SizedBox(height: 20),
      Rise(index: 2, child: SlidingTabs(items: const {false: 'Sign in', true: 'Create account'}, value: _new, onChanged: (v) => setState(() { _new = v; error = null; }))), gap,
      if (error != null) ...[Note(error!), gap],
      Grow(child: _new ? Padding(padding: const EdgeInsets.only(bottom: 16), child: Labeled('Name', child: TextFormField(key: const Key('name'), controller: _name, textCapitalization: TextCapitalization.words, autofillHints: const [AutofillHints.name], textInputAction: TextInputAction.next, validator: (v) => v!.trim().isEmpty ? 'Enter your name.' : null))) : const SizedBox(width: double.infinity)),
      Labeled('Email', child: TextFormField(key: const Key('email'), controller: _mail, keyboardType: TextInputType.emailAddress, autocorrect: false, autofillHints: const [AutofillHints.email], textInputAction: TextInputAction.next, validator: _email)), gap,
      Labeled('Password', hint: _new ? 'At least 10 characters.' : null, child: TextFormField(
        key: const Key('password'), controller: _pass, obscureText: !_show, autofillHints: [_new ? AutofillHints.newPassword : AutofillHints.password], onFieldSubmitted: (_) => _submit(),
        validator: (v) => _new && v!.length < 10 ? 'Use at least 10 characters.' : v!.isEmpty ? 'Enter your password.' : null,
        decoration: InputDecoration(suffixIcon: IconButton(tooltip: _show ? 'Hide password' : 'Show password', icon: Icon(_show ? Icons.visibility_off_outlined : Icons.visibility_outlined), onPressed: () => setState(() => _show = !_show))),
      )), const SizedBox(height: 22),
      Btn(_new ? 'Create account' : 'Sign in', key: const Key('submit'), busy: busy == 'form', onTap: busy == null ? _submit : null),
      if (google != null) ...[const SizedBox(height: 12), Btn('Continue with Google', look: Look.quiet, busy: busy == 'google', onTap: busy == null ? () => _google(google) : null)],
      const SizedBox(height: 8),
      if (!_new && config?.feature('passwordReset') == true) Center(child: LinkText('Forgot your password?', onTap: () => push(context, const Forgot()))),
      Wrap(alignment: WrapAlignment.center, crossAxisAlignment: WrapCrossAlignment.center, children: [const Text('By continuing you accept the', style: mutedText), LinkText('Terms', onTap: () => push(context, const Legal(terms: true))), const Text('and', style: mutedText), LinkText('Privacy Policy', onTap: () => push(context, const Legal(terms: false)))]),
    ]))))))));
  }
}

class Forgot extends ConsumerStatefulWidget {
  const Forgot({super.key});
  @override
  ConsumerState<Forgot> createState() => _ForgotState();
}
class _ForgotState extends ConsumerState<Forgot> with Runs {
  final _mail = TextEditingController();
  String? _sent;
  @override
  void dispose() { _mail.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => Screen(pushed: true, title: 'Reset your password', sub: 'We will email you a link that works for 30 minutes.', children: [
    if (error != null) ...[Note(error!), gap],
    if (_sent != null) Note(_sent!, error: false) else ...[
      Labeled('Email', child: TextField(controller: _mail, keyboardType: TextInputType.emailAddress, autocorrect: false)), gap,
      Btn('Send link', busy: busy != null, onTap: () => run('send', inline: true, () async {
        final bad = _email(_mail.text);
        if (bad != null) throw ApiException(0, 'EMAIL', bad);
        final r = await ref.read(apiProvider).post('/auth/forgot-password', {'email': _mail.text.trim()});
        if (mounted) setState(() => _sent = '${r['message']}');
      })),
    ],
  ]);
}
