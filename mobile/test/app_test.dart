import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trend_with_us/motion.dart';
import 'package:trend_with_us/screens/shell.dart';
import 'package:trend_with_us/ui.dart';
import 'fake.dart';

Finder nav(String s) => find.descendant(of: find.byType(BottomBar), matching: find.text(s));
void main() {
  late FakeServer s;
  setUp(() => s = FakeServer());

  testWidgets('first start: introduction, then registration, then home', (t) async {
    final store = MemoryVault();
    await t.open(s, store: store);
    expect(find.text('Confirm your rights'), findsOneWidget);
    await t.hit(find.text('Skip')); expect(store.data['welcomed'], 'yes');
    await t.hit(find.text('Create account').first);
    await t.enterText(find.byKey(const Key('name')), 'Asha Rao'); await t.enterText(find.byKey(const Key('email')), 'asha@example.com'); await t.enterText(find.byKey(const Key('password')), 'short');
    await t.hit(find.byKey(const Key('submit'))); expect(find.text('Use at least 10 characters.'), findsOneWidget); expect(s.log, isNot(contains('POST /auth/register')));
    await t.enterText(find.byKey(const Key('password')), 'a-long-password'); await t.hit(find.byKey(const Key('submit')));
    expect(find.text('Hello, Asha'), findsOneWidget); expect(store.data['refresh'], 'refresh-2'); expect(s.sent['POST /auth/register']['name'], 'Asha Rao');
    await t.close();
  });
  testWidgets('a wrong password is explained and signs nobody in', (t) async {
    s.on['POST /auth/login'] = (_) => FakeServer.fail(401, 'BAD_LOGIN', 'The email or password is not correct.');
    await t.open(s, vault: {'welcomed': 'yes'});
    await t.enterText(find.byKey(const Key('email')), 'asha@example.com'); await t.enterText(find.byKey(const Key('password')), 'wrong-password'); await t.hit(find.byKey(const Key('submit')));
    expect(find.text('The email or password is not correct.'), findsOneWidget); expect(find.byType(BottomBar), findsNothing);
    await t.close();
  });
  testWidgets('no network at start offers a retry and keeps the session', (t) async {
    final store = MemoryVault({'refresh': 'r', 'welcomed': 'yes'});
    s.on['POST /auth/refresh'] = (_) => throw Exception('offline');
    await t.open(s, store: store);
    expect(find.text("We can't reach the service"), findsOneWidget); expect(store.data['refresh'], 'r');
    s.on.clear(); await t.hit(find.text('Try again')); await t.settle(12); expect(find.byType(BottomBar), findsOneWidget);
    await t.close();
  });

  testWidgets('a link needs confirmed rights before it is checked, then can be downloaded', (t) async {
    s.on['POST /media/validate'] = (_) => FakeServer.json({'id': 'm', 'sourceUrl': 'https://example.com/a.jpg', 'title': 'a.jpg', 'kind': 'IMAGE', 'contentType': 'image/jpeg', 'sizeBytes': 2048, 'thumbnailUrl': null, 'status': 'AUTHORIZED', 'outcome': 'READY_TO_DOWNLOAD', 'statusReason': null});
    await t.open(s); await t.hit(nav('Add media'));
    await t.enterText(find.byKey(const Key('link')), 'https://example.com/a.jpg'); await t.hit(find.byKey(const Key('check')));
    expect(find.text('Please confirm that you have the right to use this media.'), findsOneWidget); expect(s.log, isNot(contains('POST /media/validate')));
    await t.hit(find.byKey(const Key('sure'))); await t.hit(find.byKey(const Key('check')));
    expect(s.sent['POST /media/validate'], {'url': 'https://example.com/a.jpg', 'rightsBasis': 'OWN_CONTENT', 'rightsConfirmed': true});
    await t.hit(find.byKey(const Key('download')));
    expect(s.sent['POST /downloads'], {'mediaItemIds': ['m']}); expect(find.text('History'), findsOneWidget);
    await t.close();
  });
  testWidgets('a source that forbids downloads shows why and has no download button', (t) async {
    s.on['POST /media/validate'] = (_) => FakeServer.json({'id': 'm', 'sourceUrl': 'https://youtube.com/watch?v=1', 'title': 'A video', 'kind': 'VIDEO', 'contentType': null, 'sizeBytes': null, 'thumbnailUrl': null, 'status': 'METADATA_ONLY', 'outcome': 'PREVIEW_AVAILABLE', 'author': 'jawed', 'platform': {'code': 'YOUTUBE', 'name': 'YouTube'}, 'embedUrl': 'https://www.youtube-nocookie.com/embed/x', 'statusReason': 'YouTube does not permit downloads.', 'nextStep': 'Use YouTube Studio for your own videos.'});
    await t.open(s); await t.hit(nav('Add media'));
    await t.enterText(find.byKey(const Key('link')), 'https://youtube.com/watch?v=1'); await t.hit(find.byKey(const Key('sure'))); await t.hit(find.byKey(const Key('check')));
    expect(find.text('Preview available'), findsOneWidget); expect(find.text('By jawed'), findsOneWidget); expect(find.text('Watch on YouTube'), findsOneWidget); expect(find.text('YouTube does not permit downloads.'), findsOneWidget); expect(find.text('Use YouTube Studio for your own videos.'), findsOneWidget); expect(find.byKey(const Key('download')), findsNothing);
    await t.close();
  });
  testWidgets('own accounts can be connected and browsed, and several items imported together', (t) async {
    await t.open(s); await t.hit(nav('Add media')); expect(find.text('Your Facebook and Instagram'), findsNothing); await t.close();
    s.meta = true; await t.open(s); await t.hit(nav('Add media')); await t.seek(find.text('Connect account')); await t.close();
    s.on['GET /accounts'] = (_) => FakeServer.json(s.page([{'id': 'acc', 'displayName': 'Sample Page', 'platform': {'name': 'Facebook'}}]));
    s.on['GET /accounts/acc/media'] = (_) => FakeServer.json({'nextCursor': null, 'items': [{'id': '1', 'title': 'Shop opening day', 'kind': 'VIDEO', 'thumbnailUrl': null}, {'id': '2', 'title': 'New stock', 'kind': 'IMAGE', 'thumbnailUrl': null}]});
    s.on['POST /accounts/acc/media/import'] = (_) => FakeServer.json({'batchId': 'b9', 'accepted': ['x', 'y'], 'rejected': []});
    s.on['GET /media/batches/b9'] = (_) => FakeServer.json(batch('b9', 'READY', [{'id': 'x', 'title': 'Shop opening day', 'status': 'AUTHORIZED', 'kind': 'VIDEO', 'job': job('x', 'QUEUED')}]));
    s.tier = 1; await t.open(s); await t.hit(nav('Add media')); await t.seek(find.text('Connect another account'));
    await t.hit(find.text('Browse')); await t.hit(find.text('Shop opening day')); await t.hit(find.text('New stock')); await t.hit(find.text('Import 2 items'));
    expect(s.sent['POST /accounts/acc/media/import'], {'externalIds': ['1', '2']}); expect(find.text('Bulk download'), findsOneWidget);
    await t.close();
  });
  testWidgets('bulk import is closed on the free plan and open on a paid one', (t) async {
    const two = 'https://a.test/1.mp4\nhttps://drive.google.com/file/d/2/view https://a.test/1.mp4\nhello';
    await t.open(s); await t.seek(find.text('Advertisement')); await t.hit(nav('Add media')); await t.enterText(find.byKey(const Key('link')), two); await t.settle(); expect(find.text('Several links at once are part of the Daily plans'), findsOneWidget); expect(find.byKey(const Key('check')), findsNothing); await t.close();
    s.tier = 1; await t.open(s); expect(find.text('Advertisement'), findsNothing); await t.hit(nav('Add media')); await t.enterText(find.byKey(const Key('link')), two); await t.settle(); expect(find.text('Google Drive'), findsOneWidget); expect(find.text('Not a link'), findsOneWidget); expect(find.text('3 / 100'), findsOneWidget);
    await t.hit(find.text('Remove 1 duplicate')); expect(find.text('Remove 1 duplicate'), findsNothing); expect(find.text('Check 3 links'), findsOneWidget); await t.close();
  });
  testWidgets('an import lists each link and queues only the permitted ones', (t) async {
    s.tier = 1;
    Map<String, dynamic> item(String id, String st, String? why) => {'id': id, 'title': id, 'kind': 'VIDEO', 'sizeBytes': 9, 'status': st, 'statusReason': why};
    s.on['POST /media/bulk'] = (_) => FakeServer.json({'id': 'b1'});
    s.on['GET /media/batches/b1'] = (_) => FakeServer.json(batch('b1', 'READY', [item('good.mp4', 'AUTHORIZED', null), item('bad', 'UNAUTHORIZED', 'This service forbids downloads.')]));
    s.on['POST /media/batches/b1/start'] = (_) => FakeServer.json({'accepted': ['good.mp4'], 'rejected': []});
    await t.open(s); await t.hit(nav('Add media')); await t.enterText(find.byKey(const Key('link')), 'https://a.test/good.mp4\n\nhttps://b.test/bad'); await t.hit(find.byKey(const Key('sure'))); await t.hit(find.byKey(const Key('check')));
    expect(s.sent['POST /media/bulk']['urls'], ['https://a.test/good.mp4', 'https://b.test/bad']); expect(find.text('1 of 2 links can be downloaded.'), findsOneWidget); expect(find.text('This service forbids downloads.'), findsOneWidget);
    s.on['GET /media/batches/b1'] = (_) => FakeServer.json(batch('b1', 'QUEUED', [{...item('good.mp4', 'AUTHORIZED', null), 'job': job('g', 'FAILED', error: 'The source did not respond.')}], {'total': 1, 'completed': 0, 'failed': 1, 'cancelled': 0, 'active': 0, 'progress': 100}));
    await t.hit(find.text('Download 1 item')); expect(s.sent['POST /media/batches/b1/start'], {'mediaItemIds': ['good.mp4']});
    await t.settle(10); expect(find.text('0 completed, 1 failed, 0 cancelled, 0 left'), findsOneWidget); await t.hit(find.text('Retry 1 failed')); expect(s.log, contains('POST /media/batches/b1/retry'));
    await t.close();
  });

  testWidgets('downloads: cancel, a finished one shows its tick, retry from history', (t) async {
    await t.open(s); await t.hit(nav('Downloads'));
    expect(find.textContaining('Downloading, 42 MB of 100 MB, 2.0 MB/s'), findsOneWidget);
    await t.hit(find.byTooltip('Cancel Clip b with quite a long file name.mp4')); expect(s.log, contains('POST /downloads/b/cancel'));
    s.on['GET /downloads?view=active&pageSize=100'] = (_) => FakeServer.json(s.page([]));
    s.on['GET /downloads?view=finished&page=1'] = (_) => FakeServer.json(s.page([job('a', 'COMPLETED', progress: 100, file: 'f1')]));
    await t.settle(20);
    expect(t.widget<DownloadMark>(find.byType(DownloadMark)).mark, Mark.done); expect(find.byTooltip('Save Clip a with quite a long file name.mp4 to device'), findsOneWidget);
    s.on.remove('GET /downloads?view=finished&page=1');
    await t.hit(find.text('History')); expect(find.text('The source did not respond.'), findsOneWidget);
    await t.hit(find.byTooltip('Remove Clip c with quite a long file name.mp4 from history')); expect(s.log, contains('DELETE /downloads/c'));
    await t.hit(find.byTooltip('Retry Clip d with quite a long file name.mp4')); expect(s.log, contains('POST /downloads/d/retry'));
    await t.close();
  });
  testWidgets('gallery: search tools only with the advanced gallery; delete asks first', (t) async {
    await t.open(s); await t.hit(nav('Gallery')); expect(find.text('File one.mp4'), findsOneWidget); expect(find.text('Favourites'), findsNothing); await t.close();
    s.tier = 2; await t.open(s); await t.hit(nav('Gallery')); expect(find.text('Favourites'), findsOneWidget);
    await t.hit(find.text('Images')); await t.hit(find.bySemanticsLabel('File one.jpg').first);
    await t.hit(find.text('Delete')); await t.hit(find.text('Keep file')); expect(s.log, isNot(contains('DELETE /files/one')));
    await t.hit(find.text('Delete')); await t.hit(find.text('Delete file')); expect(s.log, contains('DELETE /files/one'));
    await t.close();
  });

  testWidgets('buying sends the order, then has the server verify the payment', (t) async {
    Map<String, Object?>? seen;
    await t.open(s, checkout: (o) async { seen = o; return {'orderId': 'order_1', 'paymentId': 'pay_1', 'signature': 'sig'}; });
    await t.hit(find.byTooltip('Premium')); await t.hit(find.byTooltip('One day more')); await t.hit(find.text('Buy for ₹10'));
    expect(s.sent['POST /payments/orders'], {'planCode': 'DAILY_MINI', 'days': 2}); expect(seen!['order_id'], 'order_1');
    expect(s.sent['POST /payments/verify'], {'orderId': 'order_1', 'paymentId': 'pay_1', 'signature': 'sig'}); expect(find.text('Daily Mini is active.'), findsOneWidget);
    await t.close();
  });
  testWidgets('the Google Play build sells nothing and shows no prices', (t) async {
    final s = FakeServer(); await t.open(s, sells: false);
    expect(find.text('Upgrade'), findsNothing); expect(find.textContaining('₹'), findsNothing); expect(find.textContaining('Try Dail'), findsNothing);
    await t.hit(find.byTooltip('Your plan')); expect(find.text('Free'), findsWidgets); expect(find.byKey(const Key('coupon')), findsNothing); expect(find.textContaining('Buy'), findsNothing); expect(find.text('₹0'), findsNothing); expect(find.text('Apply'), findsNothing); expect(find.text('Daily Unlimited'), findsNothing);
    await t.close();
  });
  testWidgets('a coupon changes the price that the server confirms, and goes with the order', (t) async {
    s.on['POST /payments/quote'] = (b) => b['planCode'] == 'DAILY_MINI' ? FakeServer.json({'amountPaise': 250, 'discountPaise': 250, 'percentOff': 50}) : FakeServer.fail(400, 'BAD_COUPON', 'This coupon is for another plan.');
    await t.open(s, checkout: (_) async => null); await t.hit(find.byTooltip('Premium')); await t.enterText(find.byKey(const Key('coupon')), 'half'); await t.hit(find.text('Apply'));
    expect(find.text('50% off, you save ₹2.50'), findsOneWidget); expect(find.text('Buy for ₹10'), findsOneWidget); await t.hit(find.text('Buy for ₹2.50'));
    expect(s.sent['POST /payments/orders'], {'planCode': 'DAILY_MINI', 'days': 1, 'couponCode': 'HALF'});
    await t.close();
  });
  testWidgets('closing the payment sheet buys nothing; payments can be unavailable', (t) async {
    await t.open(s, checkout: (_) async => null); await t.hit(find.byTooltip('Premium')); await t.hit(find.text('Buy for ₹5')); expect(s.log, isNot(contains('POST /payments/verify'))); await t.close();
    s = FakeServer()..payments = false; await t.open(s); await t.hit(find.byTooltip('Premium')); expect(find.text('Payments are not available yet.'), findsOneWidget); await t.hit(find.text('Buy for ₹5')); expect(s.log, isNot(contains('POST /payments/orders'))); await t.close();
  });
  testWidgets('deleting the account needs the typed word, then signs out everywhere', (t) async {
    final store = MemoryVault({'refresh': 'r', 'welcomed': 'yes'});
    await t.open(s, store: store); await t.hit(nav('Profile')); await t.hit(find.text('Privacy and your data')); await t.hit(find.text('Delete account'));
    await t.enterText(find.byType(TextField).last, 'my-password'); await t.hit(find.text('Delete my account')); expect(s.log, isNot(contains('DELETE /me')));
    await t.enterText(find.byType(TextField).first, 'DELETE'); await t.hit(find.text('Delete my account'));
    expect(s.sent['DELETE /me'], {'confirm': 'DELETE', 'password': 'my-password'}); expect(find.text('Welcome back'), findsOneWidget); expect(store.data['refresh'], null);
    await t.close();
  });

  for (final (name, size, scale) in [('a small phone with large text', const Size(320, 640), 1.5), ('a usual phone', const Size(393, 852), 1.0)]) {
    testWidgets('every screen fits $name', (t) async {
      t.view..physicalSize = size..devicePixelRatio = 1; t.platformDispatcher.textScaleFactorTestValue = scale;
      addTearDown(t.view.reset); addTearDown(t.platformDispatcher.clearTextScaleFactorTestValue);
      s.tier = 2; await t.open(s, vault: {'welcomed': 'yes'}); expect(t.takeException(), null, reason: 'sign in'); await t.close();
      await t.open(s);
      for (final tab in ['Home', 'Add media', 'Downloads', 'Gallery', 'Profile']) {
        await t.tap(nav(tab)); await t.settle();
        for (var i = 0; i < 6; i++) { await t.drag(find.byType(Scrollable).first, const Offset(0, -400), warnIfMissed: false); await t.settle(2); }
        expect(t.takeException(), null, reason: tab);
      }
      await t.hit(find.byTooltip('Premium')); for (var i = 0; i < 6; i++) { await t.drag(find.byType(Scrollable).first, const Offset(0, -400), warnIfMissed: false); await t.settle(2); } expect(t.takeException(), null, reason: 'Premium'); await t.pageBack(); await t.settle();
      for (final page in ['Notifications', 'Settings', 'Support', 'Privacy and your data']) {
        await t.hit(find.widgetWithText(Panel, page)); expect(t.takeException(), null, reason: page);
        await t.pageBack(); await t.settle();
      }
      await t.close();
    });
  }
  testWidgets('motion runs and ends in the right place', (t) async {
    await t.open(s, motion: true); await t.tap(nav('Gallery')); await t.pump();
    double left() => t.getTopLeft(find.byKey(const Key('spot'))).dx;
    await t.pump(const Duration(milliseconds: 60)); final mid = left(); await t.settle(10); final end = left();
    expect(mid, lessThan(end)); expect(end, closeTo(t.getCenter(nav('Gallery')).dx - 26, 1)); await t.hit(find.byTooltip('Premium')); expect(find.byType(ShineBorder), findsOneWidget);
    await t.close();
  });
}
