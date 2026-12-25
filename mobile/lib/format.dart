String bytes(num? n) {
  if (n == null) return 'Size unknown';
  const units = ['B', 'KB', 'MB', 'GB'];
  var i = 0;
  var v = n.toDouble();
  while (v >= 1024 && i < 3) { v /= 1024; i++; }
  return '${v.toStringAsFixed(i > 0 && v < 10 ? 1 : 0)} ${units[i]}';
}

/// Rupees with Indian grouping: 1,23,456.
String rupees(int paise) {
  var s = (paise ~/ 100).toString();
  if (s.length > 3) s = '${s.substring(0, s.length - 3).replaceAllMapped(RegExp(r'\B(?=(\d{2})+$)'), (_) => ',')},${s.substring(s.length - 3)}';
  return '₹$s${paise % 100 == 0 ? '' : '.${(paise % 100).toString().padLeft(2, '0')}'}';
}

const _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Plans and limits follow India time, wherever the phone is.
DateTime _india(String iso) => DateTime.parse(iso).toUtc().add(const Duration(hours: 5, minutes: 30));
String date(String iso) { final d = _india(iso); return '${d.day} ${_months[d.month - 1]} ${d.year}'; }
String dateTime(String iso) {
  final d = _india(iso);
  return '${d.day} ${_months[d.month - 1]}, ${d.hour % 12 == 0 ? 12 : d.hour % 12}:${d.minute.toString().padLeft(2, '0')} ${d.hour < 12 ? 'am' : 'pm'}';
}
String plural(int n, String one) => '$n $one${n == 1 ? '' : 's'}';
