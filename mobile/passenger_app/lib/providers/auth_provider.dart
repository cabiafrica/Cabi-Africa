import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import '../services/auth_service.dart';
import '../services/analytics_service.dart';
import '../services/push_notification_service.dart';

// Define the possible states for authentication
abstract class AuthState {
  const AuthState();
}

class AuthInitial extends AuthState {
  const AuthInitial();
}

class AuthLoading extends AuthState {
  const AuthLoading();
}

class Authenticated extends AuthState {
  final String token;
  final Map<String, dynamic>? user;
  const Authenticated(this.token, [this.user]);

  String? get userId => user?['id']?.toString() ?? user?['userId']?.toString();
}

class Unauthenticated extends AuthState {
  const Unauthenticated();
}

// The StateNotifier that will manage the AuthState
class AuthNotifier extends StateNotifier<AuthState> {
  final AuthService _authService;
  final FlutterSecureStorage _storage;
  final AnalyticsService _analyticsService;

  AuthNotifier(this._authService, this._storage, this._analyticsService)
      : super(const AuthInitial()) {
    tryAutoLogin();
  }

  Future<void> login(String email, String password,
      {bool rememberMe = true}) async {
    try {
      state = const AuthLoading();
      final result =
          await _authService.signIn(identifier: email, password: password);
      if (!result.isSignedIn) {
        throw Exception(result.error ?? 'Login failed');
      }
      final token = result.token!;
      AuthService.activeToken = token;

      // Persistent Storage: Only store if 'Remember Me' is checked
      if (rememberMe) {
        await _storage.write(key: 'jwt_token', value: token);
      } else {
        await _storage.delete(
            key: 'jwt_token'); // Ensure any previous session is cleared
      }

      // --- Analytics Tracking ---
      await _analyticsService.setUserId(email); // Use email as a stable user ID
      await _analyticsService.setUserProperty('account_type', 'passenger');
      await _analyticsService.logEvent('login_success');
      // --------------------------

      state = Authenticated(token, result.user);
    } catch (e) {
      state = const Unauthenticated();
      rethrow;
    }
  }

  Future<void> logout() async {
    final current = state;
    if (current is Authenticated) {
      PushNotificationService.instance.unregisterFromBackend(current.token);
    }
    AuthService.activeToken = null;
    await _storage.delete(key: 'jwt_token');
    await _analyticsService.setUserId(null); // Clear user ID on logout
    state = const Unauthenticated();
  }

  Future<void> tryAutoLogin() async {
    try {
      final storedToken = await _storage
          .read(key: 'jwt_token')
          .timeout(const Duration(seconds: 4));
      if (!mounted) return;
      if (storedToken != null) {
        // Fetch full profile to populate user object and userId
        final result = await _authService.getMe(storedToken);
        if (!mounted) return;
        if (result.isSignedIn) {
          state = Authenticated(storedToken, result.user);
          await _analyticsService.setUserId(result.user?['email'] ?? 'auto_logged_in');
        } else {
          // If profile fetch fails (e.g. token expired), clear and set unauthenticated
          await _storage.delete(key: 'jwt_token');
          if (!mounted) return;
          state = const Unauthenticated();
        }
      } else {
        state = const Unauthenticated();
      }
    } catch (e) {
      if (!mounted) return;
      state = const Unauthenticated();
    }
  }

  void updateUser(Map<String, dynamic> updatedFields) {
    if (!mounted) return;
    if (state is Authenticated) {
      final current = state as Authenticated;
      final updated = Map<String, dynamic>.from(current.user ?? {});
      updated.addAll(updatedFields);
      state = Authenticated(current.token, updated);
    }
  }

  Future<void> setSession(String token, Map<String, dynamic>? user) async {
    AuthService.activeToken = token;
    await _storage.write(key: 'jwt_token', value: token);
    if (!mounted) return;
    state = Authenticated(token, user);
  }
}

class AuthProvider extends ChangeNotifier {
  String? _token;
  Map<String, dynamic>? _user;

  bool get isAuthenticated => _token != null;
  String? get token => _token;
  Map<String, dynamic>? get user => _user;
  String? get userId =>
      _user?['id']?.toString() ?? _user?['userId']?.toString();

  void login(String token, [Map<String, dynamic>? user]) {
    AuthService.activeToken = token;
    _token = token;
    _user = user;
    notifyListeners();
  }

  void updateUser(Map<String, dynamic> updatedFields) {
    if (_user != null) {
      _user = {..._user!, ...updatedFields};
    } else {
      _user = Map<String, dynamic>.from(updatedFields);
    }
    notifyListeners();
  }

  void logout() {
    AuthService.activeToken = null;
    _token = null;
    _user = null;
    notifyListeners();
  }

  Future<void> tryAutoLogin() async {}
}

// -- Riverpod Providers --
final analyticsServiceProvider = Provider((ref) => AnalyticsService());
final authServiceProvider = Provider((ref) => AuthService());
final secureStorageProvider = Provider((ref) => const FlutterSecureStorage());

final passengerAuthProvider =
    StateNotifierProvider<AuthNotifier, AuthState>((ref) {
  return AuthNotifier(
    ref.watch(authServiceProvider),
    ref.watch(secureStorageProvider),
    ref.watch(analyticsServiceProvider),
  );
});
