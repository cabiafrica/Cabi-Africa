import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:driver_app/screens/forgot_password_screen.dart';
import 'package:driver_app/screens/reset_password_screen.dart';
import 'package:google_fonts/google_fonts.dart';

void main() {
  setUpAll(() {
    GoogleFonts.config.allowRuntimeFetching = false;
  });

  group('Driver ForgotPasswordScreen & ResetPasswordScreen', () {
    testWidgets('validates identifier, accepts @cabi.africa email, and pre-fills ResetPasswordScreen', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: ThemeData.dark(),
          home: const ForgotPasswordScreen(),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('CAPTAIN RECOVERY'), findsOneWidget);
      expect(find.text('SEND RESET CODE'), findsOneWidget);

      // 1. Empty submission
      await tester.tap(find.text('SEND RESET CODE'));
      await tester.pumpAndSettle();
      expect(find.text('Please enter your email or phone number'), findsOneWidget);

      // 2. Invalid identifier
      await tester.enterText(find.byType(TextFormField), 'bad-input');
      await tester.tap(find.text('SEND RESET CODE'));
      await tester.pumpAndSettle();
      expect(find.text('Enter a valid email address or phone number'), findsOneWidget);

      // 3. @cabi.africa email passes validation and hands off to ResetPasswordScreen
      await tester.enterText(find.byType(TextFormField), 'captain@cabi.africa');
      await tester.tap(find.text('Already have a verification code?'));
      await tester.pumpAndSettle();

      expect(find.byType(ResetPasswordScreen), findsOneWidget);
      expect(find.text('SET NEW PASSWORD'), findsOneWidget);
      expect(find.text('captain@cabi.africa'), findsOneWidget);
    });

    testWidgets('ResetPasswordScreen enforces OTP identifier, strong password policy, and confirm match', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: ThemeData.dark(),
          home: const ResetPasswordScreen(),
        ),
      );
      await tester.pumpAndSettle();

      final fields = find.byType(TextFormField);
      expect(fields, findsNWidgets(4));

      await tester.enterText(fields.at(1), '654321');
      await tester.enterText(fields.at(2), 'short');
      await tester.enterText(fields.at(3), 'mismatch');

      await tester.ensureVisible(find.text('UPDATE PASSWORD'));
      await tester.tap(find.text('UPDATE PASSWORD'));
      await tester.pumpAndSettle();

      expect(find.text('Enter the email or phone used to request the 6-digit code'), findsOneWidget);
      expect(find.text('Password must be at least 8 characters'), findsOneWidget);
      expect(find.text('Passwords do not match'), findsOneWidget);
    });
  });
}
