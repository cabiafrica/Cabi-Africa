import 'dart:async';
import 'dart:convert';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:http/http.dart' as http;
import '../config/app_config.dart';

const String kPassengerTripUpdatesChannelId = 'cabi_trip_updates';

@pragma('vm:entry-point')
Future<void> cabiPassengerBackgroundMessageHandler(RemoteMessage message) async {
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
  final title = message.notification?.title ??
      data['title']?.toString() ??
      'Cabi Go Trip Update';
  final body = message.notification?.body ??
      data['body']?.toString() ??
      'Open Cabi Go to view your live trip status.';

  const androidDetails = AndroidNotificationDetails(
    kPassengerTripUpdatesChannelId,
    'Trip Status Updates',
    channelDescription: 'Real-time driver match, arrival, and trip updates',
    importance: Importance.max,
    priority: Priority.high,
    visibility: NotificationVisibility.public,
    playSound: true,
    enableVibration: true,
    autoCancel: true,
  );

  await plugin.show(
    (data['rideId'] ?? DateTime.now().millisecondsSinceEpoch).hashCode,
    title,
    body,
    const NotificationDetails(android: androidDetails),
    payload: jsonEncode(data),
  );
}

class PushNotificationService {
  static final PushNotificationService instance =
      PushNotificationService._internal();
  PushNotificationService._internal();

  final FlutterLocalNotificationsPlugin _localNotifications =
      FlutterLocalNotificationsPlugin();

  final StreamController<Map<String, dynamic>> _tripPushController =
      StreamController<Map<String, dynamic>>.broadcast();

  Stream<Map<String, dynamic>> get onTripPush => _tripPushController.stream;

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
                _tripPushController.add(Map<String, dynamic>.from(decoded));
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
          kPassengerTripUpdatesChannelId,
          'Trip Status Updates',
          description: 'Driver match, arrival, trip progress, and receipt alerts',
          importance: Importance.max,
          playSound: true,
          enableVibration: true,
        ),
      );
    } catch (e) {
      debugPrint('[PASSENGER_PUSH] Local notifications init skipped: $e');
    }

    try {
      if (Firebase.apps.isEmpty) {
        await Firebase.initializeApp();
      }
      _firebaseReady = true;
      FirebaseMessaging.onBackgroundMessage(
          cabiPassengerBackgroundMessageHandler);

      final messaging = FirebaseMessaging.instance;
      await messaging.requestPermission(
        alert: true,
        badge: true,
        sound: true,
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
        if (data.isNotEmpty) {
          _tripPushController.add(data);
        }
        showLocalNotification(
          title: message.notification?.title ?? 'Cabi Go Update',
          body: message.notification?.body ?? '',
          payload: data,
        );
      });

      FirebaseMessaging.onMessageOpenedApp.listen((RemoteMessage message) {
        _tripPushController.add(Map<String, dynamic>.from(message.data));
      });

      final initialMsg = await messaging.getInitialMessage();
      if (initialMsg != null) {
        _tripPushController.add(Map<String, dynamic>.from(initialMsg.data));
      }

      debugPrint('[PASSENGER_PUSH] FCM initialized successfully.');
    } catch (e) {
      debugPrint('[PASSENGER_PUSH] Firebase init deferred (google-services not present or test env): $e');
    }
  }

  Future<void> showLocalNotification({
    required String title,
    required String body,
    Map<String, dynamic>? payload,
  }) async {
    if (kIsWeb) return;
    try {
      const androidDetails = AndroidNotificationDetails(
        kPassengerTripUpdatesChannelId,
        'Trip Status Updates',
        importance: Importance.max,
        priority: Priority.high,
        visibility: NotificationVisibility.public,
        playSound: true,
        enableVibration: true,
        autoCancel: true,
      );
      await _localNotifications.show(
        (payload?['rideId'] ?? DateTime.now().millisecondsSinceEpoch).hashCode,
        title,
        body,
        const NotificationDetails(android: androidDetails),
        payload: payload != null ? jsonEncode(payload) : null,
      );
    } catch (e) {
      debugPrint('[PASSENGER_PUSH] showLocalNotification error: $e');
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
              'appType': 'PASSENGER',
            }),
          )
          .timeout(const Duration(seconds: 8));
      debugPrint('[PASSENGER_PUSH] Registered FCM token with dispatch backend.');
    } catch (e) {
      debugPrint('[PASSENGER_PUSH] Token sync skipped: $e');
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
      debugPrint('[PASSENGER_PUSH] Token unregister error: $e');
    }
  }
}
