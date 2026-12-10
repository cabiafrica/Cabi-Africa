import '../config/app_config.dart';
import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:geolocator/geolocator.dart';
import 'package:socket_io_client/socket_io_client.dart' as io;

class LocationService {
  static final LocationService instance = LocationService._internal();

  LocationService._internal();
  factory LocationService() => instance;

  io.Socket? _socket;
  StreamSubscription<Position>? _positionStreamSubscription;
  String? _driverId;
  String? _activeTripId;
  bool _isOnline = false;
  final FlutterSecureStorage _storage = const FlutterSecureStorage();

  final StreamController<Map<String, dynamic>> _rideRequestController =
      StreamController<Map<String, dynamic>>.broadcast();
  final StreamController<Map<String, dynamic>> _statusUpdateController =
      StreamController<Map<String, dynamic>>.broadcast();
  final StreamController<Map<String, dynamic>> _rideCancelledController =
      StreamController<Map<String, dynamic>>.broadcast();
  final StreamController<Position> _positionController =
      StreamController<Position>.broadcast();
  final StreamController<void> _reconnectController =
      StreamController<void>.broadcast();

  Stream<Map<String, dynamic>> get onRideRequest => _rideRequestController.stream;
  Stream<Map<String, dynamic>> get onStatusUpdate => _statusUpdateController.stream;
  Stream<Map<String, dynamic>> get onRideCancelled => _rideCancelledController.stream;
  Stream<Position> get onPositionUpdate => _positionController.stream;
  Stream<void> get onReconnect => _reconnectController.stream;

  bool get isConnected => _socket?.connected == true;

  // Base URL for Dispatch Service
  String get _baseUrl => AppConfig.dispatchSocketUrl;

  void init(String driverId, {bool goOnlineImmediately = true}) {
    _driverId = driverId;
    _isOnline = goOnlineImmediately;
    if (_socket != null && _socket!.connected) {
      _socket?.emit('driverJoinRoom', _driverId);
      if (_isOnline) {
        _socket?.emit('driverGoOnline', _driverId);
      }
      if (_activeTripId != null) {
        _socket?.emit('joinTrip', _activeTripId);
      }
      return;
    }
    _connectSocket();
  }

  Future<void> _connectSocket() async {
    final token = await _storage.read(key: 'jwt_token');
    if (token == null || token.isEmpty) {
      debugPrint('Location Socket aborted: missing JWT token');
      return;
    }

    _socket?.dispose();
    _socket = io.io(
      '$_baseUrl/trip-tracking',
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
      debugPrint('Location Socket connected: ${_socket?.id}');
      if (_driverId != null) {
        _socket?.emit('driverJoinRoom', _driverId);
        if (_isOnline) {
          _socket?.emit('driverGoOnline', _driverId);
        }
      }
      if (_activeTripId != null) {
        _socket?.emit('joinTrip', _activeTripId);
      }
    });

    _socket?.onReconnect((_) {
      debugPrint('Location Socket reconnected: ${_socket?.id}');
      if (_driverId != null) {
        _socket?.emit('driverJoinRoom', _driverId);
        if (_isOnline) {
          _socket?.emit('driverGoOnline', _driverId);
        }
      }
      if (_activeTripId != null) {
        _socket?.emit('joinTrip', _activeTripId);
      }
      _reconnectController.add(null);
    });

    _socket?.on('newRideRequest', (data) {
      if (data is Map) {
        _rideRequestController.add(Map<String, dynamic>.from(data));
      }
    });

    _socket?.on('statusUpdate', (data) {
      if (data is Map) {
        _statusUpdateController.add(Map<String, dynamic>.from(data));
      }
    });

    _socket?.on('rideCancelled', (data) {
      if (data is Map) {
        _rideCancelledController.add(Map<String, dynamic>.from(data));
      }
    });

    _socket?.onDisconnect((_) => debugPrint('Location Socket disconnected'));
    _socket?.onError((data) => debugPrint('Location Socket error: $data'));
    _socket?.connect();
  }

  void joinTripRoom(String tripId) {
    _activeTripId = tripId;
    if (_socket?.connected == true) {
      _socket?.emit('joinTrip', tripId);
    }
  }

  Future<void> startTracking({String? tripId}) async {
    _activeTripId = tripId;
    if (tripId != null) {
      joinTripRoom(tripId);
    }

    bool serviceEnabled = await Geolocator.isLocationServiceEnabled();
    if (!serviceEnabled) {
      debugPrint('Location services are disabled.');
      return;
    }

    LocationPermission permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied) {
      permission = await Geolocator.requestPermission();
      if (permission == LocationPermission.denied) {
        debugPrint('Location permissions are denied');
        return;
      }
    }

    if (permission == LocationPermission.deniedForever) {
      debugPrint('Location permissions are permanently denied');
      return;
    }

    await _positionStreamSubscription?.cancel();

    final LocationSettings locationSettings = !kIsWeb && defaultTargetPlatform == TargetPlatform.android
        ? AndroidSettings(
            accuracy: LocationAccuracy.high,
            distanceFilter: 8,
            intervalDuration: const Duration(seconds: 4),
            foregroundNotificationConfig: const ForegroundNotificationConfig(
              notificationTitle: 'CABI Drive — Active Trip Tracking',
              notificationText: 'Sharing live GPS location for dispatch and passenger safety.',
              enableWakeLock: true,
            ),
          )
        : const LocationSettings(
            accuracy: LocationAccuracy.high,
            distanceFilter: 8,
          );

    _positionStreamSubscription =
        Geolocator.getPositionStream(locationSettings: locationSettings)
            .listen((Position position) {
      _positionController.add(position);
      _sendLocationUpdate(position);
    }, onError: (err) {
      debugPrint('GPS stream error: $err');
    });

    debugPrint('Started live GPS location tracking for trip: $tripId');
  }

  void emitManualLocation(double lat, double lng, {double? heading, double? speed, String? tripId}) {
    if (_driverId == null || _socket == null || !_socket!.connected) return;
    _socket?.emit('updateDriverLocation', {
      'driverId': _driverId,
      'tripId': tripId ?? _activeTripId,
      'lat': lat,
      'lng': lng,
      if (heading != null && heading.isFinite) 'heading': heading,
      if (speed != null && speed.isFinite) 'speed': speed,
    });
  }

  void _sendLocationUpdate(Position position) {
    if (_driverId == null || _socket == null) return;

    final payload = {
      'driverId': _driverId,
      'tripId': _activeTripId,
      'lat': position.latitude,
      'lng': position.longitude,
      if (position.heading.isFinite && position.heading >= 0) 'heading': position.heading,
      if (position.speed.isFinite && position.speed >= 0) 'speed': position.speed,
    };

    _socket?.emit('updateDriverLocation', payload);
  }

  void stopTracking() {
    _positionStreamSubscription?.cancel();
    _positionStreamSubscription = null;
    _activeTripId = null;
    debugPrint('Stopped location tracking');
  }

  void goOffline() {
    _isOnline = false;
    if (_driverId != null && _socket != null) {
      _socket?.emit('driverGoOffline', _driverId);
    }
    stopTracking();
  }

  Future<Position> getCurrentLocation() async {
    return await Geolocator.getCurrentPosition();
  }

  void dispose() {
    goOffline();
    _socket?.disconnect();
    _socket?.dispose();
    _socket = null;
  }
}
