import 'dart:convert';
import 'dart:io';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:http/http.dart' as http;
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import '../config/app_config.dart';

class AuthResult {
  final bool isSignedIn;
  final bool requiresVerification;
  final String? error;
  final Map<String, dynamic>? user;
  final String? token;

  AuthResult({
    required this.isSignedIn,
    this.requiresVerification = false,
    this.error,
    this.user,
    this.token,
  });
}

class AuthService {
  final _storage = const FlutterSecureStorage();
  
  String get baseUrl => AppConfig.authApiUrl;

  static const _rootIndicatorPaths = [
    '/system/app/Superuser.apk',
    '/sbin/su',
    '/system/bin/su',
    '/system/xbin/su',
    '/data/local/xbin/su',
    '/data/local/bin/su',
    '/system/sd/xbin/su',
    '/data/adb/magisk',
  ];

  Future<bool> _isSecureEnvironment() async {
    if (kIsWeb) return true;
    try {
      if (Platform.isAndroid) {
        for (final path in _rootIndicatorPaths) {
          if (await File(path).exists()) {
            return false;
          }
        }
      }
      return true;
    } catch (_) {
      return true;
    }
  }

  Future<AuthResult> signIn(String email, String password) async {
    if (!await _isSecureEnvironment()) {
      return AuthResult(isSignedIn: false, error: 'App cannot run on a compromised device.');
    }
    try {
      final response = await http.post(
        Uri.parse('$baseUrl/auth/login'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({'email': email, 'password': password}),
      );

      final data = jsonDecode(response.body);

      if (response.statusCode == 200 || response.statusCode == 201) {
        if (data['requiresVerification'] == true) {
          return AuthResult(
            isSignedIn: false,
            error: 'Administrator and Dispatcher accounts must sign in via admin.cabi.africa or dispatch.cabi.africa.',
          );
        }
        final token = data['accessToken'] ?? data['token'];
        return AuthResult(
          isSignedIn: token != null,
          user: data['user'],
          token: token,
        );
      } else {
        String errorMessage = 'Login failed';
        if (data['message'] != null) {
          if (data['message'] is List) {
            errorMessage = (data['message'] as List).join('\n');
          } else {
            errorMessage = data['message'].toString();
          }
        }
        return AuthResult(
          isSignedIn: false,
          error: errorMessage,
        );
      }
    } catch (e) {
      return AuthResult(
        isSignedIn: false,
        error: 'Connection error: $e',
      );
    }
  }

  Future<AuthResult> register({
    required String firstName,
    required String lastName,
    required String email,
    required String phone,
    required String password,
    String? licenseNumber,
  }) async {
    try {
      final response = await http.post(
        Uri.parse('$baseUrl/auth/register'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'firstName': firstName,
          'lastName': lastName,
          'email': email,
          'phone': phone,
          'password': password,
          'role': 'driver',
          'licenseNumber': licenseNumber,
        }),
      );

      final data = jsonDecode(response.body);

      if (response.statusCode == 201 || response.statusCode == 200) {
        final token = data['accessToken'] ?? data['token'];
        if (token != null) {
          final userMap = data['user'] is Map<String, dynamic>
              ? data['user'] as Map<String, dynamic>
              : (data is Map<String, dynamic> ? data : null);
          return AuthResult(
            isSignedIn: true,
            user: userMap,
            token: token,
          );
        }

        // Account created with pending 6-digit verification code; require OTP verification before dashboard entry
        return AuthResult(
          isSignedIn: false,
          requiresVerification: true,
          user: data is Map<String, dynamic> ? data : {'email': email.trim().toLowerCase(), 'phone': phone.trim()},
        );
      } else {
        String errorMessage = 'Registration failed';
        if (data['message'] != null) {
          if (data['message'] is List) {
            errorMessage = (data['message'] as List).join('\n');
          } else {
            errorMessage = data['message'].toString();
          }
        }
        return AuthResult(
          isSignedIn: false,
          error: errorMessage,
        );
      }
    } catch (e) {
      return AuthResult(
        isSignedIn: false,
        error: 'Connection error: $e',
      );
    }
  }

  Future<AuthResult> verifyOtp({
    required String identifier,
    required String otpCode,
    String? email,
    String? phone,
  }) async {
    try {
      final response = await http
          .post(
            Uri.parse('$baseUrl/auth/verify-otp'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'identifier': identifier.trim(),
              if (email != null && email.trim().isNotEmpty) 'email': email.trim().toLowerCase(),
              if (phone != null && phone.trim().isNotEmpty) 'phone': phone.trim(),
              'otpCode': otpCode.trim(),
            }),
          )
          .timeout(const Duration(seconds: 15));

      final data = jsonDecode(response.body);
      if (response.statusCode == 200 || response.statusCode == 201) {
        final token = data['accessToken'] ?? data['token'];
        return AuthResult(
          isSignedIn: token != null,
          token: token?.toString(),
          user: data['user'] is Map<String, dynamic> ? data['user'] as Map<String, dynamic> : null,
        );
      }
      final msg = data['message'] is List
          ? (data['message'] as List).join('\n')
          : (data['message']?.toString() ?? 'Invalid or expired verification code.');
      return AuthResult(isSignedIn: false, error: msg);
    } catch (e) {
      return AuthResult(isSignedIn: false, error: 'Connection error. Please try again.');
    }
  }

  Future<AuthResult> resendOtp({required String identifier}) async {
    try {
      final response = await http
          .post(
            Uri.parse('$baseUrl/auth/resend-otp'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({'identifier': identifier.trim()}),
          )
          .timeout(const Duration(seconds: 15));

      final data = jsonDecode(response.body);
      if (response.statusCode == 200 || response.statusCode == 201) {
        return AuthResult(
          isSignedIn: false,
          requiresVerification: true,
          user: data is Map<String, dynamic> ? data : null,
        );
      }
      return AuthResult(
        isSignedIn: false,
        error: data['message']?.toString() ?? 'Unable to resend verification code.',
      );
    } catch (e) {
      return AuthResult(isSignedIn: false, error: 'Connection error. Please try again.');
    }
  }

  Future<void> setDriverOffline(String driverId) async {
    try {
      final token = await _storage.read(key: 'jwt_token');
      await http.post(
        Uri.parse('${AppConfig.dispatchApiUrl}/dispatch/drivers/$driverId/toggle-status'),
        headers: {
          'Content-Type': 'application/json',
          if (token != null) 'Authorization': 'Bearer $token',
        },
        body: jsonEncode({'isOnline': false}),
      ).timeout(const Duration(seconds: 4));
    } catch (e) {
      // Non-blocking cleanup
    }
  }

  Future<void> signOut() async {
    await _storage.delete(key: 'jwt_token');
  }

  Future<bool> isSignedIn() async {
    final token = await _storage.read(key: 'jwt_token');
    return token != null;
  }
  
  Future<String?> getToken() async {
    return await _storage.read(key: 'jwt_token');
  }

  Future<AuthResult> getMe(String token) async {
    try {
      final response = await http.get(
        Uri.parse('$baseUrl/auth/me'),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer $token',
        },
      ).timeout(const Duration(seconds: 8));

      if (response.statusCode == 200 || response.statusCode == 201) {
        final data = jsonDecode(response.body);
        return AuthResult(
          isSignedIn: true,
          user: data,
          token: token,
        );
      } else {
        return AuthResult(isSignedIn: false, error: 'Failed to fetch driver profile');
      }
    } catch (e) {
      return AuthResult(isSignedIn: false, error: e.toString());
    }
  }

  Future<AuthResult> updateProfile({
    required String userId,
    String? name,
    String? preferredPublicName,
    String? imagePath,
    String? imageUrl,
  }) async {
    try {
      final token = await getToken();
      if (token == null) {
        return AuthResult(isSignedIn: false, error: 'Driver is not authenticated');
      }

      String? photoData = imageUrl;
      if (imagePath != null && photoData == null) {
        final file = File(imagePath);
        if (await file.exists()) {
          final bytes = await file.readAsBytes();
          final ext = imagePath.split('.').last.toLowerCase();
          final mime = ext == 'png' ? 'image/png' : 'image/jpeg';
          photoData = 'data:$mime;base64,${base64Encode(bytes)}';
        } else if (imagePath.startsWith('http') || imagePath.startsWith('data:')) {
          photoData = imagePath;
        }
      }

      final body = <String, dynamic>{
        if (name != null && name.trim().isNotEmpty) 'fullName': name.trim(),
        if (preferredPublicName != null && preferredPublicName.trim().isNotEmpty) ...{
          'preferredPublicName': preferredPublicName.trim(),
          'nickname': preferredPublicName.trim(),
        },
        if (photoData != null) 'passportPhotoUrl': photoData,
        if (photoData != null) 'profilePicture': photoData,
      };

      // Try PUT /auth/profile first
      final response = await http.put(
        Uri.parse('$baseUrl/auth/profile'),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer $token',
        },
        body: jsonEncode(body),
      ).timeout(const Duration(seconds: 15));

      if (response.statusCode == 200 || response.statusCode == 201) {
        final data = jsonDecode(response.body);
        return AuthResult(
          isSignedIn: true,
          user: data,
          token: token,
        );
      } else {
        // Fallback to /users/:id/profile
        final fallbackRes = await http.put(
          Uri.parse('$baseUrl/users/$userId/profile'),
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer $token',
          },
          body: jsonEncode(body),
        ).timeout(const Duration(seconds: 15));

        if (fallbackRes.statusCode == 200 || fallbackRes.statusCode == 201) {
          final data = jsonDecode(fallbackRes.body);
          return AuthResult(
            isSignedIn: true,
            user: data,
            token: token,
          );
        }

        final err = jsonDecode(response.body);
        return AuthResult(isSignedIn: false, error: err['message']?.toString() ?? 'Failed to update profile');
      }
    } catch (e) {
      return AuthResult(isSignedIn: false, error: e.toString());
    }
  }

  Future<bool> verifyBiometrics(String userId) async {
    try {
      final token = await getToken();
      final response = await http.post(
        Uri.parse('$baseUrl/users/$userId/verify-biometric'),
        headers: {
          'Content-Type': 'application/json',
          if (token != null) 'Authorization': 'Bearer $token',
        },
      );
      return response.statusCode == 200 || response.statusCode == 201;
    } catch (e) {
      return false;
    }
  }

  String _extractApiMessage(dynamic data, String fallback) {
    if (data is Map && data['message'] != null) {
      final msg = data['message'];
      if (msg is List) return msg.join(' ');
      return msg.toString();
    }
    return fallback;
  }

  Future<AuthResult> forgotPassword(String identifier) async {
    try {
      final clean = identifier.trim();
      final isEmail = RegExp(r'^[\w\-\.\+]+@([\w\-]+\.)+[\w\-]{2,}$').hasMatch(clean);
      final compactPhone = clean.replaceAll(RegExp(r'[\s\-().]'), '');

      final Map<String, dynamic> body = {'identifier': isEmail ? clean.toLowerCase() : compactPhone};
      if (isEmail) {
        body['email'] = clean.toLowerCase();
      } else {
        body['phone'] = compactPhone;
      }

      final response = await http
          .post(
            Uri.parse('$baseUrl/auth/forgot-password'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode(body),
          )
          .timeout(const Duration(seconds: 15));

      final data = jsonDecode(response.body);

      if (response.statusCode == 200 || response.statusCode == 201) {
        return AuthResult(
          isSignedIn: false,
          user: data is Map<String, dynamic> ? data : {'message': data.toString()},
        );
      } else {
        return AuthResult(
          isSignedIn: false,
          error: _extractApiMessage(data, 'Failed to request password reset'),
        );
      }
    } catch (e) {
      return AuthResult(isSignedIn: false, error: 'Connection error. Please check your network and try again.');
    }
  }

  Future<AuthResult> resetPassword(
    String tokenOrOtp,
    String newPassword, {
    String? identifier,
  }) async {
    try {
      final cleanCode = tokenOrOtp.trim();
      final isOtp = RegExp(r'^\d{6}$').hasMatch(cleanCode);
      final Map<String, dynamic> body = {
        'token': cleanCode,
        'newPassword': newPassword,
      };
      if (isOtp) {
        body['otp'] = cleanCode;
      }
      if (identifier != null && identifier.trim().isNotEmpty) {
        body['identifier'] = identifier.trim();
      }

      final response = await http
          .post(
            Uri.parse('$baseUrl/auth/reset-password'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode(body),
          )
          .timeout(const Duration(seconds: 15));

      final data = jsonDecode(response.body);

      if (response.statusCode == 200 || response.statusCode == 201) {
        return AuthResult(
          isSignedIn: false,
          user: data is Map<String, dynamic> ? data : {'message': data.toString()},
        );
      } else {
        return AuthResult(
          isSignedIn: false,
          error: _extractApiMessage(data, 'Failed to reset password'),
        );
      }
    } catch (e) {
      return AuthResult(isSignedIn: false, error: 'Connection error. Please check your network and try again.');
    }
  }

  Map<String, dynamic>? _decodeJwt(String token) {
    try {
      final parts = token.split('.');
      if (parts.length != 3) return null;
      final payload = parts[1];
      final String normalized = base64Url.normalize(payload);
      final String resp = utf8.decode(base64Url.decode(normalized));
      return json.decode(resp);
    } catch (e) {
      return null;
    }
  }

  Future<AuthResult> deleteAccount({String? reason}) async {
    try {
      final token = await _storage.read(key: 'jwt_token');
      if (token == null) {
        return AuthResult(isSignedIn: false, error: 'Not authenticated');
      }

      final payload = _decodeJwt(token);
      final userId = payload?['sub'] ?? payload?['userId'] ?? 'me';

      final response = await http.delete(
        Uri.parse('$baseUrl/users/$userId'),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer $token',
        },
        body: jsonEncode({'reason': reason ?? 'Driver requested account closure'}),
      ).timeout(const Duration(seconds: 12));

      if (response.statusCode == 200 || response.statusCode == 204) {
        await signOut();
        return AuthResult(isSignedIn: false);
      } else {
        String msg = 'Failed to delete account';
        try {
          final data = jsonDecode(response.body);
          if (data['message'] != null) msg = data['message'].toString();
        } catch (_) {}
        return AuthResult(isSignedIn: true, error: msg);
      }
    } catch (e) {
      return AuthResult(isSignedIn: true, error: 'Connection error: $e');
    }
  }
}
