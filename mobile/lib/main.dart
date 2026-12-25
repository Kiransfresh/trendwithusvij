import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'motion.dart';
import 'screens/shell.dart';
import 'screens/start.dart';
import 'state.dart';
import 'theme.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setSystemUIOverlayStyle(const SystemUiOverlayStyle(statusBarColor: Colors.transparent, statusBarIconBrightness: Brightness.light, systemNavigationBarColor: Colors.transparent, systemNavigationBarIconBrightness: Brightness.light));
  SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
  runApp(ProviderScope(retry: (_, _) => null, child: const App()));
}

class App extends ConsumerWidget {
  const App({super.key});
  static final _nav = GlobalKey<NavigatorState>();
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    // Signing out from a deeper screen must not leave it open.
    ref.listen(sessionProvider, (before, now) { if (before == Stage.signedIn || now == Stage.signedIn) _nav.currentState?.popUntil((r) => r.isFirst); });
    final stage = ref.watch(sessionProvider);
    return MaterialApp(
      title: 'TREND WITH US', navigatorKey: _nav, debugShowCheckedModeBanner: false, theme: buildTheme(),
      home: Swap(child: KeyedSubtree(key: ValueKey(stage), child: switch (stage) {
        Stage.starting => const Splash(), Stage.unreachable => const Unreachable(), Stage.welcome => const Welcome(), Stage.signedOut => const SignIn(), Stage.signedIn => const Shell(),
      })),
    );
  }
}
