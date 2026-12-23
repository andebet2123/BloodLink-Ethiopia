import 'dart:convert';

/// Offline-first durable action queue for BloodLink Ethiopia mobile app.
/// Uses idempotency keys so retries never duplicate appointments or screenings.
class QueuedAction {
  final String id;
  final String method;
  final String path;
  final Map<String, dynamic> body;
  final String idempotencyKey;
  final DateTime createdAtUtc;
  final int attempts;

  const QueuedAction({
    required this.id,
    required this.method,
    required this.path,
    required this.body,
    required this.idempotencyKey,
    required this.createdAtUtc,
    this.attempts = 0,
  });

  QueuedAction copyWith({int? attempts}) => QueuedAction(
        id: id,
        method: method,
        path: path,
        body: body,
        idempotencyKey: idempotencyKey,
        createdAtUtc: createdAtUtc,
        attempts: attempts ?? this.attempts,
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'method': method,
        'path': path,
        'body': body,
        'idempotencyKey': idempotencyKey,
        'createdAtUtc': createdAtUtc.toIso8601String(),
        'attempts': attempts,
      };

  factory QueuedAction.fromJson(Map<String, dynamic> json) => QueuedAction(
        id: json['id'] as String,
        method: json['method'] as String,
        path: json['path'] as String,
        body: Map<String, dynamic>.from(json['body'] as Map),
        idempotencyKey: json['idempotencyKey'] as String,
        createdAtUtc: DateTime.parse(json['createdAtUtc'] as String).toUtc(),
        attempts: (json['attempts'] as int?) ?? 0,
      );
}

typedef ActionSender = Future<bool> Function(QueuedAction action);

class OfflineSyncQueue {
  final List<QueuedAction> _pending = [];
  final int maxAttempts;

  OfflineSyncQueue({this.maxAttempts = 5});

  List<QueuedAction> get pending => List.unmodifiable(_pending);
  int get length => _pending.length;

  void enqueue(QueuedAction action) {
    final alreadyExists = _pending.any((a) => a.idempotencyKey == action.idempotencyKey);
    if (!alreadyExists) {
      _pending.add(action);
    }
  }

  String serialize() => jsonEncode(_pending.map((a) => a.toJson()).toList());

  void restore(String rawJson) {
    final decoded = jsonDecode(rawJson) as List<dynamic>;
    _pending
      ..clear()
      ..addAll(decoded.map((item) => QueuedAction.fromJson(Map<String, dynamic>.from(item as Map))));
  }

  /// Flushes queued actions in FIFO order. Returns number of synced items.
  Future<int> flush(ActionSender send) async {
    var synced = 0;
    final remaining = <QueuedAction>[];
    for (final action in _pending) {
      final ok = await send(action);
      if (ok) {
        synced += 1;
      } else if (action.attempts + 1 < maxAttempts) {
        remaining.add(action.copyWith(attempts: action.attempts + 1));
      }
    }
    _pending
      ..clear()
      ..addAll(remaining);
    return synced;
  }
}
