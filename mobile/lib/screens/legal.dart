import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../state.dart';
import '../theme.dart';
import '../ui.dart';

// The same plain descriptions as on the website. Have them reviewed by a lawyer before launch.
class Legal extends ConsumerWidget {
  const Legal({super.key, required this.terms});
  final bool terms;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final config = ref.watch(configProvider).value, keep = config?.setting('media.retentionDays'), mail = '${config?.setting('support.email') ?? ''}';
    final parts = terms ? [
      ('Only media you may use', 'Add only media that you made, are licensed to use, or that is in the public domain. You confirm this each time. We may suspend accounts that break this rule.'),
      ('Sources that forbid downloads', 'We do not download from services that do not permit it. No plan changes that.'),
      ('Plans', 'Paid plans last 24 hours for each day bought and do not renew by themselves. Daily limits reset at midnight, India time. Only successful downloads count. Unlimited plans follow the fair-use limit shown with the plan.'),
      ('Cancelling and refunds', 'Cancelling stops reminders, and paid time runs to its end. Ask Support about refunds; approved refunds go to your original payment method.'),
    ] : [
      ('Who we are', 'TREND WITH US is operated by KVKM SOLUTIONS.'),
      ('What we store', 'Your name and email, a protected form of your password, the links you add and the rights you confirm, the files you save, your download counts, payments, messages to support, and the devices you sign in with, including their IP address.'),
      ('Why', 'To run your account, apply plan limits, take payments, keep the service secure and answer you.'),
      ('Who else is involved', 'Razorpay processes payments; we never see your card or UPI details. If you choose them, Google confirms your sign-in, Meta shares your own Facebook Page and Instagram media, previews of public posts open at their platform, and Firebase delivers notifications. Files are held with our storage provider.'),
      ('How long', 'Files are deleted ${keep is num && keep > 0 ? 'after $keep days' : 'after the period shown in the app'}. Other data is kept until you delete your account. Payment records are then kept without your personal details.'),
      ('Your choices', 'You can download a copy of your data or delete your account at any time under Profile, Privacy and your data.'),
    ];
    return Screen(pushed: true, title: terms ? 'Terms of Use' : 'Privacy Policy', children: [
      for (final (h, t) in [...parts, ('Contact', mail.isEmpty ? 'Use the Support page in your profile with any question.' : 'Write to $mail with any question.')])
        Padding(padding: const EdgeInsets.only(bottom: 20), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Semantics(header: true, child: Text(h, style: Theme.of(context).textTheme.titleMedium)), const SizedBox(height: 6), Text(t, style: mutedText.copyWith(height: 1.55))])),
    ]);
  }
}
