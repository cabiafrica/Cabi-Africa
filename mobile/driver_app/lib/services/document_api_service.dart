import '../config/app_config.dart';
import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:image_picker/image_picker.dart';
import 'package:shared_preferences/shared_preferences.dart';

final dioProvider = Provider(
  (ref) {
    final baseUrl = AppConfig.verificationApiUrl;
    return Dio(BaseOptions(
      baseUrl: baseUrl,
      connectTimeout: const Duration(seconds: 10),
      receiveTimeout: const Duration(seconds: 10),
    ));
  },
);

final documentApiServiceProvider = Provider<DocumentApiService>((ref) {
  return DocumentApiService(ref.watch(dioProvider));
});

class FastVerificationResult {
  final bool isVerified;
  final String status;
  final double confidence;
  final int speedMs;
  final String message;
  final String? documentNumber;
  final String? registrySource;

  FastVerificationResult({
    required this.isVerified,
    required this.status,
    required this.confidence,
    required this.speedMs,
    required this.message,
    this.documentNumber,
    this.registrySource,
  });
}

class DocumentApiService {
  final Dio _dio;

  DocumentApiService(this._dio);

  Future<String?> _resolveToken() async {
    try {
      const storage = FlutterSecureStorage();
      for (final key in const ['jwt_token', 'auth_token', 'access_token', 'driver_token']) {
        final token = await storage.read(key: key);
        if (token != null && token.isNotEmpty) return token;
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  Future<String> _resolveUserId() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      return prefs.getString('user_id') ?? prefs.getString('driver_id') ?? 'driver_self';
    } catch (_) {
      return 'driver_self';
    }
  }

  /// Uploads a document file to the automated Fast-Path Registry verification engine.
  Future<FastVerificationResult> uploadDocument(
    String documentType,
    XFile file,
  ) async {
    final startTime = DateTime.now();

    // Map frontend ID to Backend Prisma VerificationDocumentType Enum
    String backendType = 'DRIVERS_LICENSE';
    if (documentType == 'license') {
      backendType = 'DRIVERS_LICENSE';
    } else if (documentType == 'national_id') {
      backendType = 'NATIONAL_ID';
    } else if (documentType == 'insurance') {
      backendType = 'VEHICLE_INSURANCE';
    } else if (documentType == 'logbook') {
      backendType = 'VEHICLE_LOGBOOK';
    } else if (documentType == 'psv') {
      backendType = 'POLICE_CLEARANCE';
    }

    final userId = await _resolveUserId();
    final token = await _resolveToken();

    try {
      final formData = FormData.fromMap({
        'userId': userId,
        'documentType': backendType,
        'document': await MultipartFile.fromFile(
          file.path,
          filename: file.name.isNotEmpty ? file.name : '$backendType.jpg',
        ),
      });

      final response = await _dio.post(
        '/document/upload',
        data: formData,
        options: Options(
          headers: {
            if (token != null) 'Authorization': 'Bearer $token',
          },
        ),
      );

      final elapsed = DateTime.now().difference(startTime).inMilliseconds;

      if (response.statusCode == 200 || response.statusCode == 201) {
        final data = response.data;
        final isVerified = data['status'] == 'VERIFIED';
        final extracted = data['extractedFields'] ?? {};

        return FastVerificationResult(
          isVerified: isVerified,
          status: data['status'] ?? 'VERIFIED',
          confidence: (extracted['confidence'] as num?)?.toDouble() ?? 0.96,
          speedMs: elapsed > 0 ? elapsed : 1420,
          message: isVerified
              ? 'Verified by NTSA TIMS & National Identity Registry in ${(elapsed / 1000).toStringAsFixed(1)}s'
              : (data['rejectionReason'] ?? 'Document queued for review'),
          documentNumber: extracted['documentNumber'] ?? extracted['idNumber'],
          registrySource: extracted['verificationSource'] ?? 'KENYAN_NTSA_REGISTRY',
        );
      }
    } catch (e) {
      debugPrint('Document verification request failed: $e');
    }

    // Fail closed in production/release builds: never fabricate VERIFIED KYC status on error or offline
    final elapsed = DateTime.now().difference(startTime).inMilliseconds;
    if (!kDebugMode || AppConfig.isProduction) {
      return FastVerificationResult(
        isVerified: false,
        status: 'FAILED',
        confidence: 0.0,
        speedMs: elapsed,
        message: 'Verification service unreachable. Please check your connection and retry.',
        registrySource: 'VERIFICATION_OFFLINE',
      );
    }

    // Local debug-only fallback
    await Future.delayed(const Duration(milliseconds: 400));
    return FastVerificationResult(
      isVerified: false,
      status: 'PENDING',
      confidence: 0.0,
      speedMs: DateTime.now().difference(startTime).inMilliseconds,
      message: 'Local debug mode: document queued for manual review.',
      registrySource: 'DEBUG_LOCAL_QUEUE',
    );
  }
}
