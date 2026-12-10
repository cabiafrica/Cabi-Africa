import 'dart:async';
import 'package:flutter/material.dart';

class RideRequestProvider with ChangeNotifier {
  Map<String, dynamic>? _currentRideRequest;
  Timer? _requestTimer;
  int _countdown = 20;
  int _initialCountdown = 20;
  VoidCallback? _onTimeout;

  Map<String, dynamic>? get currentRideRequest => _currentRideRequest;
  int get countdown => _countdown;
  int get initialCountdown => _initialCountdown;

  void setRideRequest(Map<String, dynamic> requestData, {VoidCallback? onTimeout}) {
    _currentRideRequest = requestData;
    _onTimeout = onTimeout;
    int seconds = 20;
    final expiresRaw = requestData['assignmentExpiresAt'];
    if (expiresRaw is String && expiresRaw.isNotEmpty) {
      final parsed = DateTime.tryParse(expiresRaw);
      if (parsed != null) {
        final diff = parsed.difference(DateTime.now()).inSeconds;
        seconds = diff.clamp(5, 30);
      }
    }
    _initialCountdown = seconds;
    _countdown = seconds;
    _startTimer();
    notifyListeners();
  }

  void clearRideRequest() {
    _currentRideRequest = null;
    _onTimeout = null;
    _requestTimer?.cancel();
    notifyListeners();
  }

  void _startTimer() {
    _requestTimer?.cancel();
    _requestTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (_countdown > 0) {
        _countdown--;
        notifyListeners();
      } else {
        final timeoutCb = _onTimeout;
        clearRideRequest();
        timeoutCb?.call();
      }
    });
  }
}
