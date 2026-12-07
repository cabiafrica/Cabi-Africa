import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:in_app_update/in_app_update.dart';
import 'package:shorebird_code_push/shorebird_code_push.dart';

/// Zero-touch silent auto-update manager for CABI Drive.
///
/// Layer 1 (Dart/UI/logic patches): Uses Shorebird Code Push to silently
/// download OTA patches in the background on launch & resume; patches take
/// effect automatically on the next app restart without Play Store prompts.
///
/// Layer 2 (Native Android/SDK updates): Falls back to Google Play's official
/// In-App Update API to download and install native store updates seamlessly
/// inside the app.
class AppAutoUpdateService with WidgetsBindingObserver {
  AppAutoUpdateService._();

  static final AppAutoUpdateService instance = AppAutoUpdateService._();

  final ShorebirdUpdater _shorebirdUpdater = ShorebirdUpdater();
  bool _initialized = false;
  bool _checkInFlight = false;
  DateTime? _lastCheckedAt;

  static const Duration _minCheckInterval = Duration(minutes: 15);

  /// Starts observing app lifecycle and triggers a delayed silent update check.
  void initialize() {
    if (_initialized || kIsWeb || kDebugMode) return;
    _initialized = true;
    WidgetsBinding.instance.addObserver(this);

    // Delay slightly so initial frame rendering stays 60fps.
    unawaited(
      Future<void>.delayed(const Duration(seconds: 3), () => checkAndApplyUpdates(force: true)),
    );
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      unawaited(checkAndApplyUpdates());
    }
  }

  Future<void> checkAndApplyUpdates({bool force = false}) async {
    if (kIsWeb || kDebugMode || _checkInFlight) return;
    if (!force &&
        _lastCheckedAt != null &&
        DateTime.now().difference(_lastCheckedAt!) < _minCheckInterval) {
      return;
    }

    _checkInFlight = true;
    _lastCheckedAt = DateTime.now();

    try {
      await _checkShorebirdOtaPatch();
      if (defaultTargetPlatform == TargetPlatform.android) {
        await _checkAndroidPlayStoreUpdate();
      }
    } finally {
      _checkInFlight = false;
    }
  }

  Future<void> _checkShorebirdOtaPatch() async {
    try {
      if (!_shorebirdUpdater.isAvailable) return;
      final status = await _shorebirdUpdater.checkForUpdate();
      if (status == UpdateStatus.outdated) {
        debugPrint('[AUTO-UPDATE] Downloading Shorebird OTA patch silently...');
        await _shorebirdUpdater.update();
        debugPrint('[AUTO-UPDATE] Shorebird OTA patch staged for next restart.');
      }
    } on UpdateException catch (e) {
      debugPrint('[AUTO-UPDATE] Shorebird update skipped: ${e.message}');
    } catch (e) {
      debugPrint('[AUTO-UPDATE] Shorebird check error: $e');
    }
  }

  Future<void> _checkAndroidPlayStoreUpdate() async {
    try {
      final info = await InAppUpdate.checkForUpdate();
      if (info.updateAvailability != UpdateAvailability.updateAvailable) {
        return;
      }

      if (info.flexibleUpdateAllowed) {
        debugPrint('[AUTO-UPDATE] Downloading Google Play flexible update...');
        final result = await InAppUpdate.startFlexibleUpdate();
        if (result == AppUpdateResult.success) {
          await InAppUpdate.completeFlexibleUpdate();
        }
      } else if (info.immediateUpdateAllowed) {
        debugPrint('[AUTO-UPDATE] Starting Google Play immediate update...');
        await InAppUpdate.performImmediateUpdate();
      }
    } catch (e) {
      // Expected on sideloaded APKs, emulators, or devices without Play Store.
      debugPrint('[AUTO-UPDATE] Play in-app update skipped: $e');
    }
  }
}
