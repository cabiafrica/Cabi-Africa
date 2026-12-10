import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:socket_io_client/socket_io_client.dart' as io;
import '../config/app_config.dart';

/// Singleton Socket.IO client for real-time passenger trip tracking on `/trip-tracking`.
/// Subscribes to `locationUpdate`, `statusUpdate`, and `rideCancelled` for the active trip room
/// and automatically rejoins the room whenever the socket reconnects.
class TripTrackingSocketService {
  static final TripTrackingSocketService instance =
      TripTrackingSocketService._internal();

  TripTrackingSocketService._internal();
  factory TripTrackingSocketService() => instance;

  io.Socket? _socket;
  String? _activeTripId;
  bool _isConnecting = false;
  final FlutterSecureStorage _storage = const FlutterSecureStorage();

  final StreamController<Map<String, dynamic>> _locationController =
      StreamController<Map<String, dynamic>>.broadcast();
  final StreamController<Map<String, dynamic>> _statusController =
      StreamController<Map<String, dynamic>>.broadcast();
  final StreamController<Map<String, dynamic>> _cancelledController =
      StreamController<Map<String, dynamic>>.broadcast();
  final StreamController<void> _reconnectController =
      StreamController<void>.broadcast();

  Stream<Map<String, dynamic>> get onLocationUpdate => _locationController.stream;
  Stream<Map<String, dynamic>> get onStatusUpdate => _statusController.stream;
  Stream<Map<String, dynamic>> get onRideCancelled => _cancelledController.stream;
  Stream<void> get onReconnect => _reconnectController.stream;

  bool get isConnected => _socket?.connected == true;
  String? get activeTripId => _activeTripId;

  Future<void> joinTrip(String tripId) async {
    if (tripId.isEmpty) return;
    _activeTripId = tripId;

    if (_socket != null && _socket!.connected) {
      _socket!.emit('joinTrip', tripId);
      return;
    }

    await _ensureConnected();
  }

  void leaveTrip() {
    _activeTripId = null;
  }

  Future<void> _ensureConnected() async {
    if (_isConnecting) return;
    _isConnecting = true;
    try {
      final token = await _storage.read(key: 'jwt_token');
      if (token == null || token.isEmpty) {
        debugPrint('[PASSENGER_SOCKET] Skipping connect: missing JWT token');
        return;
      }

      _socket?.dispose();
      _socket = io.io(
        '${AppConfig.socketUrl}/trip-tracking',
        io.OptionBuilder()
            .setTransports(['websocket'])
            .setAuth({'token': token})
            .setExtraHeaders({'Authorization': 'Bearer $token'})
            .enableReconnection()
            .setReconnectionAttempts(999)
            .setReconnectionDelay(1500)
            .disableAutoConnect()
            .build(),
      );

      _socket?.onConnect((_) {
        debugPrint('[PASSENGER_SOCKET] Connected: ${_socket?.id}');
        if (_activeTripId != null) {
          _socket?.emit('joinTrip', _activeTripId);
        }
      });

      _socket?.onReconnect((_) {
        debugPrint('[PASSENGER_SOCKET] Reconnected: ${_socket?.id}');
        if (_activeTripId != null) {
          _socket?.emit('joinTrip', _activeTripId);
        }
        _reconnectController.add(null);
      });

      _socket?.on('locationUpdate', (data) {
        if (data is Map) {
          _locationController.add(Map<String, dynamic>.from(data));
        }
      });

      _socket?.on('statusUpdate', (data) {
        if (data is Map) {
          _statusController.add(Map<String, dynamic>.from(data));
        }
      });

      _socket?.on('rideCancelled', (data) {
        if (data is Map) {
          _cancelledController.add(Map<String, dynamic>.from(data));
        }
      });

      _socket?.onDisconnect((_) => debugPrint('[PASSENGER_SOCKET] Disconnected'));
      _socket?.onError((err) => debugPrint('[PASSENGER_SOCKET] Error: $err'));
      _socket?.connect();
    } catch (e) {
      debugPrint('[PASSENGER_SOCKET] Connection error: $e');
    } finally {
      _isConnecting = false;
    }
  }

  void disconnect() {
    _activeTripId = null;
    _socket?.disconnect();
    _socket?.dispose();
    _socket = null;
  }
}
