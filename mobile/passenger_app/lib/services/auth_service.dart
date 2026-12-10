import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:http/http.dart' as http;
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import '../config/app_config.dart';

class AuthResult {
  final bool isSignedIn;
  final bool needsVerification;
  final String? error;
  final Map<String, dynamic>? user;
  final String? token;

  AuthResult({
    required this.isSignedIn,
    this.needsVerification = false,
    this.error,
    this.user,
    this.token,
  });
}

class AuthService {
  static String? activeToken;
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

  Future<AuthResult> signIn(
      {required String identifier, required String password}) async {
    if (!await _isSecureEnvironment()) {
      return AuthResult(isSignedIn: false, error: 'App cannot run on a compromised device.');
    }
    try {
      final response = await http
          .post(
            Uri.parse('$baseUrl/auth/login'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'email':
                  identifier, // Backend usually takes 'email' as the field name even for phone/username
              'password': password
            }),
          )
          .timeout(const Duration(seconds: 12)); // Faster timeout for better UX

      final data = jsonDecode(response.body);

      if (response.statusCode == 200 || response.statusCode == 201) {
        if (data['requiresVerification'] == true) {
          return AuthResult(
            isSignedIn: false,
            error: 'Administrator and Dispatcher accounts must sign in via admin.cabi.africa or dispatch.cabi.africa.',
          );
        }
        final token = data['accessToken'] ?? data['token'];
        if (token is String && token.isNotEmpty) {
          AuthService.activeToken = token;
        }
        return AuthResult(
          isSignedIn: token != null,
          user: data['user'],
          token: token,
        );
      } else {
        // Immediate error from backend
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
    } on TimeoutException {
      return AuthResult(
        isSignedIn: false,
        error:
            'Login request timed out. Please check your internet connection.',
      );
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
    String? email,
    required String phone,
    required String password,
    String? referralCode,
  }) async {
    try {
      final response = await http
          .post(
            Uri.parse('$baseUrl/auth/register'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'firstName': firstName.trim(),
              'lastName': lastName.trim(),
              'email': (email != null && email.trim().isNotEmpty)
                  ? email.trim().toLowerCase()
                  : '${phone.trim().replaceAll(RegExp(r'\s+'), '')}@cabi.africa',
              'phone': phone.trim(),
              'password': password,
              'role': 'passenger',
              'referralCode': referralCode,
            }),
          )
          .timeout(const Duration(seconds: 25));

      final data = jsonDecode(response.body);

      if (response.statusCode == 201 || response.statusCode == 200) {
        final token = data['accessToken'] ?? data['token'];
        final userMap = data['user'] is Map<String, dynamic>
            ? data['user'] as Map<String, dynamic>
            : (data is Map<String, dynamic> ? data : null);
        return AuthResult(
          isSignedIn: token != null,
          needsVerification: token == null,
          user: userMap,
          token: token,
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
    } on TimeoutException {
      return AuthResult(
        isSignedIn: false,
        error: 'Registration timed out. Please try again.',
      );
    } catch (e) {
      return AuthResult(
        isSignedIn: false,
        error: 'Connection error: $e',
      );
    }
  }

  Future<void> signOut() async {
    AuthService.activeToken = null;
    await _storage.delete(key: 'jwt_token');
  }
  
  Future<bool> isSignedIn() async {
    final token = await _storage.read(key: 'jwt_token');
    return token != null;
  }
  
  Future<String?> getToken() async {
    return await _storage.read(key: 'jwt_token');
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

  Future<AuthResult> getMe(String token) async {
    try {
      final payload = _decodeJwt(token);
      final userId = payload?['sub'] ?? payload?['userId'];
      
      if (userId == null) return AuthResult(isSignedIn: false, error: 'Invalid token');

      final response = await http.post(
        Uri.parse('$baseUrl/auth/me'),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer $token',
        },
        body: jsonEncode({'userId': userId}),
      ).timeout(const Duration(seconds: 8));

      if (response.statusCode == 200 || response.statusCode == 201) {
        final data = jsonDecode(response.body);
        AuthService.activeToken = token;
        return AuthResult(
          isSignedIn: true,
          user: data,
          token: token,
        );
      } else {
        return AuthResult(isSignedIn: false, error: 'Failed to fetch profile');
      }
    } catch (e) {
      return AuthResult(isSignedIn: false, error: e.toString());
    }
  }

  Future<AuthResult> verifyOtp(
      {required String phone, required String otp}) async {
    try {
      final response = await http.post(
        Uri.parse('$baseUrl/auth/verify-otp'),
        headers: {'Content-Type': 'application/json'},
        body: json.encode({'phone': phone.trim(), 'otpCode': otp.trim()}),
      );

      if (response.statusCode == 201 || response.statusCode == 200) {
        final data = json.decode(response.body);
        final token = data['accessToken'] ?? data['token'];
        if (token is String && token.isNotEmpty) {
          AuthService.activeToken = token;
        }
        return AuthResult(
          isSignedIn: token != null,
          token: token,
          user: data['user'],
        );
      } else {
        final errorData = json.decode(response.body);
        return AuthResult(
          isSignedIn: false,
          error: errorData['message'] ?? 'Invalid OTP',
        );
      }
    } catch (e) {
      return AuthResult(isSignedIn: false, error: 'Connection failed: $e');
    }
  }

  Future<AuthResult> resendOtp({required String identifier}) async {
    try {
      final response = await http
          .post(
            Uri.parse('$baseUrl/auth/resend-otp'),
            headers: {'Content-Type': 'application/json'},
            body: json.encode({'identifier': identifier.trim()}),
          )
          .timeout(const Duration(seconds: 12));

      final data = json.decode(response.body);
      if (response.statusCode == 200 || response.statusCode == 201) {
        return AuthResult(isSignedIn: false, error: null);
      }
      return AuthResult(
        isSignedIn: false,
        error: data['message']?.toString() ?? 'Could not resend verification code.',
      );
    } catch (e) {
      return AuthResult(isSignedIn: false, error: 'Connection failed: $e');
    }
  }

  Future<AuthResult> updateProfile({
    required String name,
    String? preferredPublicName,
    String? imagePath,
    String? imageUrl,
  }) async {
    try {
      final token = await _storage.read(key: 'jwt_token');
      if (token == null) {
        return AuthResult(isSignedIn: false, error: 'Not authenticated');
      }

      final payload = _decodeJwt(token);
      final userId = payload?['sub'] ?? payload?['userId'];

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
        'fullName': name,
        if (preferredPublicName != null && preferredPublicName.trim().isNotEmpty) ...{
          'preferredPublicName': preferredPublicName.trim(),
          'nickname': preferredPublicName.trim(),
        },
        if (photoData != null) 'passportPhotoUrl': photoData,
        if (photoData != null) 'profilePicture': photoData,
      };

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
        AuthService.activeToken = token;
        return AuthResult(
          isSignedIn: true,
          user: data,
          token: token,
        );
      } else {
        if (userId != null) {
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
        }
        final err = jsonDecode(response.body);
        return AuthResult(isSignedIn: false, error: err['message']?.toString() ?? 'Failed to update profile');
      }
    } catch (e) {
      return AuthResult(isSignedIn: false, error: e.toString());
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
          .timeout(const Duration(seconds: 25));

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
          .timeout(const Duration(seconds: 25));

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
        body: jsonEncode({'reason': reason ?? 'Self-service account deletion'}),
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
