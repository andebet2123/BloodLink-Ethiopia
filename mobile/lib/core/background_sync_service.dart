import 'dart:async';
import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/foundation.dart';
import 'offline_sync_queue.dart';

enum SyncStatus { idle, syncing, offline, synced, needsAuth, error }

class SyncServiceState {
  final SyncStatus status;
  final int pendingCount;
  final DateTime? lastSyncedAt;
  final String? message;

  const SyncServiceState({
    this.status = SyncStatus.idle,
    this.pendingCount = 0,
    this.lastSyncedAt,
    this.message,
  });

  SyncServiceState copyWith({
    SyncStatus? status,
    int? pendingCount,
    DateTime? lastSyncedAt,
    String? message,
  }) {
    return SyncServiceState(
      status: status ?? this.status,
      pendingCount: pendingCount ?? this.pendingCount,
      lastSyncedAt: lastSyncedAt ?? this.lastSyncedAt,
      message: message,
    );
  }
}

typedef SyncActionCallback = Future<bool> Function(QueuedAction action);
typedef AuthCheckCallback = bool Function();

/// Chapter 3 — Background Sync Service listening for connectivity restore
/// and app lifecycle resume events. Reuses the untouched OfflineSyncQueue
/// and NEVER silently discards queued actions.
class BackgroundSyncService {
  final OfflineSyncQueue queue;
  final SyncActionCallback sendAction;
  final AuthCheckCallback isAuthenticated;
  final Connectivity _connectivity;

  StreamSubscription<List<ConnectivityResult>>? _sub;
  bool _isSyncing = false;
  bool _isOnline = true;

  final ValueNotifier<SyncServiceState> state =
      ValueNotifier(const SyncServiceState());

  BackgroundSyncService({
    required this.queue,
    required this.sendAction,
    required this.isAuthenticated,
    Connectivity? connectivity,
  }) : _connectivity = connectivity ?? Connectivity() {
    refreshCount();
  }

  bool get isOnline => _isOnline;

  void refreshCount() {
    state.value = state.value.copyWith(pendingCount: queue.length);
  }

  void start() {
    _sub?.cancel();
    try {
      _sub = _connectivity.onConnectivityChanged.listen((results) {
        final online = results.any((r) => r != ConnectivityResult.none);
        _isOnline = online;
        if (!online) {
          state.value = state.value.copyWith(
            status: SyncStatus.offline,
            pendingCount: queue.length,
            message: 'Offline — actions queued safely',
          );
          return;
        }
        if (queue.length > 0) {
          syncNow();
        } else {
          state.value = state.value.copyWith(
            status: SyncStatus.idle,
            pendingCount: 0,
            message: 'Online',
          );
        }
      });
    } catch (_) {
      // Headless test environments may lack connectivity platform channel.
    }
  }

  Future<int> onAppResumed() {
    return syncNow();
  }

  Future<int> syncNow({bool assumeOnline = false}) async {
    if (_isSyncing) return 0;
    if (queue.length == 0) {
      state.value = SyncServiceState(
        status: SyncStatus.synced,
        pendingCount: 0,
        lastSyncedAt: state.value.lastSyncedAt ?? DateTime.now().toUtc(),
        message: 'All records synced',
      );
      return 0;
    }
    if (!assumeOnline && !_isOnline) {
      state.value = state.value.copyWith(
        status: SyncStatus.offline,
        pendingCount: queue.length,
        message: 'Offline — ${queue.length} queued',
      );
      return 0;
    }
    if (!isAuthenticated()) {
      state.value = state.value.copyWith(
        status: SyncStatus.needsAuth,
        pendingCount: queue.length,
        message: 'Sign in to sync ${queue.length} pending item(s)',
      );
      return 0;
    }

    _isSyncing = true;
    state.value = state.value.copyWith(
      status: SyncStatus.syncing,
      pendingCount: queue.length,
      message: 'Syncing...',
    );

    try {
      final synced = await queue.flush(sendAction);
      final remaining = queue.length;
      state.value = SyncServiceState(
        status: remaining == 0 ? SyncStatus.synced : SyncStatus.error,
        pendingCount: remaining,
        lastSyncedAt: DateTime.now().toUtc(),
        message: remaining == 0
            ? 'Synced $synced record(s)'
            : 'Synced $synced; $remaining kept offline',
      );
      return synced;
    } catch (_) {
      state.value = state.value.copyWith(
        status: SyncStatus.error,
        pendingCount: queue.length,
        message: 'Sync failed — records kept offline',
      );
      return 0;
    } finally {
      _isSyncing = false;
    }
  }

  void dispose() {
    _sub?.cancel();
    state.dispose();
  }
}
