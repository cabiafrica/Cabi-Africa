import 'dart:async';
import 'dart:convert';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:http/http.dart' as http;
import '../config/app_config.dart';

const String kDriverRideOffersChannelId = 'cabi_ride_offers';
const String kDriverTripUpdatesChannelId = 'cabi_trip_updates';

@pragma('vm:entry-point')
Future<void> cabiDriverBackgroundMessageHandler(RemoteMessage message) async {
  try {
    if (Firebase.apps.isEmpty) {
      await Firebase.initializeApp();
    }
  } catch (_) {}

  final plugin = FlutterLocalNotificationsPlugin();
  const initSettings = InitializationSettings(
    android: AndroidInitializationSettings('@mipmap/launcher_icon'),
  );
  await plugin.initialize(initSettings);

  final data = message.data;
  final type = (data['type'] ?? '').toString().toUpperCase();
  final isOffer = type == 'NEW_RIDE_REQUEST';

  final title = message.notification?.title ??
      data['title']?.toString() ??
      (isOffer ? 'New Ride Request' : 'CABI Drive Update');
  final body = message.notification?.body ??
      data['body']?.toString() ??
      (isOffer ? 'Tap to view and accept this ride request.' : 'Open CABI Drive for details.');

  final androidDetails = AndroidNotificationDetails(
    isOffer ? kDriverRideOffersChannelId : kDriverTripUpdatesChannelId,
    isOffer ? 'Incoming Ride Requests' : 'Trip Status Updates',
    channelDescription: isOffer
        ? 'Urgent incoming ride request alerts with ringtone'
        : 'Real-time updates for active CABI Drive trips',
    importance: Importance.max,
    priority: Priority.max,
    fullScreenIntent: isOffer,
    category: isOffer
        ? AndroidNotificationCategory.call
        : AndroidNotificationCategory.status,
    visibility: NotificationVisibility.public,
    sound: isOffer
        ? const RawResourceAndroidNotificationSound('cabi_ride_ring')
        : null,
    playSound: true,
    enableVibration: true,
    timeoutAfter: isOffer ? 25000 : null,
    autoCancel: true,
  );

  await plugin.show(
    (data['rideId'] ?? DateTime.now().millisecondsSinceEpoch).hashCode,
    title,
    body,
    NotificationDetails(android: androidDetails),
    payload: jsonEncode(data),
  );
}

class PushNotificationService {
  static final PushNotificationService instance =
      PushNotificationService._internal();
  PushNotificationService._internal();

  final FlutterLocalNotificationsPlugin _localNotifications =
      FlutterLocalNotificationsPlugin();

  final StreamController<Map<String, dynamic>> _rideOfferController =
      StreamController<Map<String, dynamic>>.broadcast();
  final StreamController<Map<String, dynamic>> _tripEventController =
      StreamController<Map<String, dynamic>>.broadcast();

  Stream<Map<String, dynamic>> get onRideOfferPush =>
      _rideOfferController.stream;
  Stream<Map<String, dynamic>> get onTripEventPush =>
      _tripEventController.stream;

  bool _initialized = false;
  bool _firebaseReady = false;
  String? _currentFcmToken;
  String? _lastJwtToken;

  Future<void> initialize() async {
    if (_initialized || kIsWeb) return;
    _initialized = true;

    try {
      const initSettings = InitializationSettings(
        android: AndroidInitializationSettings('@mipmap/launcher_icon'),
      );
      await _localNotifications.initialize(
        initSettings,
        onDidReceiveNotificationResponse: (resp) {
          if (resp.payload != null && resp.payload!.isNotEmpty) {
            try {
              final decoded = jsonDecode(resp.payload!);
              if (decoded is Map) {
                _routePushPayload(Map<String, dynamic>.from(decoded));
              }
            } catch (_) {}
          }
        },
      );

      final androidPlugin = _localNotifications
          .resolvePlatformSpecificImplementation<
              AndroidFlutterLocalNotificationsPlugin>();
      await androidPlugin?.requestNotificationsPermission();

      await androidPlugin?.createNotificationChannel(
        const AndroidNotificationChannel(
          kDriverRideOffersChannelId,
          'Incoming Ride Requests',
          description: 'Urgent incoming ride offers with CABI ringtone',
          importance: Importance.max,
          sound: RawResourceAndroidNotificationSound('cabi_ride_ring'),
          playSound: true,
          enableVibration: true,
        ),
      );
      await androidPlugin?.createNotificationChannel(
        const AndroidNotificationChannel(
          kDriverTripUpdatesChannelId,
          'Trip Status Updates',
          description: 'Passenger cancellations and active trip alerts',
          importance: Importance.high,
          playSound: true,
          enableVibration: true,
        ),
      );
    } catch (e) {
      debugPrint('[DRIVER_PUSH] Local notifications init skipped: $e');
    }

    try {
      if (Firebase.apps.isEmpty) {
        await Firebase.initializeApp();
      }
      _firebaseReady = true;
      FirebaseMessaging.onBackgroundMessage(cabiDriverBackgroundMessageHandler);

      final messaging = FirebaseMessaging.instance;
      await messaging.requestPermission(
        alert: true,
        badge: true,
        sound: true,
        criticalAlert: true,
      );

      _currentFcmToken = await messaging.getToken();
      if (_currentFcmToken != null && _lastJwtToken != null) {
        unawaited(syncTokenWithBackend(_lastJwtToken!));
      }

      messaging.onTokenRefresh.listen((newToken) {
        _currentFcmToken = newToken;
        if (_lastJwtToken != null) {
          unawaited(syncTokenWithBackend(_lastJwtToken!));
        }
      });

      FirebaseMessaging.onMessage.listen((RemoteMessage message) {
        final data = Map<String, dynamic>.from(message.data);
        _routePushPayload(data);
        // Show local heads-up alert as backup if app is background-visible or notification tray desired
        final type = (data['type'] ?? '').toString().toUpperCase();
        if (type != 'NEW_RIDE_REQUEST') {
          showLocalNotification(
            title: message.notification?.title ?? 'CABI Drive Update',
            body: message.notification?.body ?? '',
            isRideOffer: false,
            payload: data,
          );
        }
      });

      FirebaseMessaging.onMessageOpenedApp.listen((RemoteMessage message) {
        _routePushPayload(Map<String, dynamic>.from(message.data));
      });

      final initialMsg = await messaging.getInitialMessage();
      if (initialMsg != null) {
        _routePushPayload(Map<String, dynamic>.from(initialMsg.data));
      }

      debugPrint('[DRIVER_PUSH] FCM initialized successfully.');
    } catch (e) {
      debugPrint('[DRIVER_PUSH] Firebase init deferred (google-services not present or test env): $e');
    }
  }

  void _routePushPayload(Map<String, dynamic> data) {
    final type = (data['type'] ?? '').toString().toUpperCase();
    if (type == 'NEW_RIDE_REQUEST') {
      _rideOfferController.add(data);
    } else if (data.isNotEmpty) {
      _tripEventController.add(data);
    }
  }

  Future<void> showLocalNotification({
    required String title,
    required String body,
    bool isRideOffer = false,
    Map<String, dynamic>? payload,
  }) async {
    if (kIsWeb) return;
    try {
      final androidDetails = AndroidNotificationDetails(
        isRideOffer ? kDriverRideOffersChannelId : kDriverTripUpdatesChannelId,
        isRideOffer ? 'Incoming Ride Requests' : 'Trip Status Updates',
        importance: isRideOffer ? Importance.max : Importance.high,
        priority: isRideOffer ? Priority.max : Priority.high,
        fullScreenIntent: isRideOffer,
        category: isRideOffer
            ? AndroidNotificationCategory.call
            : AndroidNotificationCategory.status,
        visibility: NotificationVisibility.public,
        sound: isRideOffer
            ? const RawResourceAndroidNotificationSound('cabi_ride_ring')
            : null,
        playSound: true,
        enableVibration: true,
        timeoutAfter: isRideOffer ? 25000 : null,
        autoCancel: true,
      );
      await _localNotifications.show(
        (payload?['rideId'] ?? DateTime.now().millisecondsSinceEpoch).hashCode,
        title,
        body,
        NotificationDetails(android: androidDetails),
        payload: payload != null ? jsonEncode(payload) : null,
      );
    } catch (e) {
      debugPrint('[DRIVER_PUSH] showLocalNotification error: $e');
    }
  }

  Future<void> syncTokenWithBackend(String jwtToken) async {
    if (kIsWeb || jwtToken.isEmpty) return;
    _lastJwtToken = jwtToken;
    if (!_firebaseReady) {
      await initialize();
    }
    if (!_firebaseReady) return;

    try {
      _currentFcmToken ??= await FirebaseMessaging.instance.getToken();
      final token = _currentFcmToken;
      if (token == null || token.isEmpty) return;

      final uri = Uri.parse('${AppConfig.dispatchApiUrl}/dispatch/device-tokens');
      await http
          .post(
            uri,
            headers: {
              'Authorization': 'Bearer $jwtToken',
              'Content-Type': 'application/json',
            },
            body: jsonEncode({
              'token': token,
              'platform': defaultTargetPlatform == TargetPlatform.iOS
                  ? 'IOS'
                  : 'ANDROID',
              'appType': 'DRIVER',
            }),
          )
          .timeout(const Duration(seconds: 8));
      debugPrint('[DRIVER_PUSH] Registered FCM token with dispatch backend.');
    } catch (e) {
      debugPrint('[DRIVER_PUSH] Token sync skipped: $e');
    }
  }

  Future<void> unregisterFromBackend(String jwtToken) async {
    if (kIsWeb || jwtToken.isEmpty) return;
    _lastJwtToken = null;
    try {
      final uri = Uri.parse('${AppConfig.dispatchApiUrl}/dispatch/device-tokens');
      await http
          .delete(
            uri,
            headers: {
              'Authorization': 'Bearer $jwtToken',
              'Content-Type': 'application/json',
            },
            body: jsonEncode({
              if (_currentFcmToken != null) 'token': _currentFcmToken,
            }),
          )
          .timeout(const Duration(seconds: 5));
    } catch (e) {
      debugPrint('[DRIVER_PUSH] Token unregister error: $e');
    }
  }
}
