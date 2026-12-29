import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:bloodlink_mobile/main.dart';

void main() {
  testWidgets('BloodLinkApp renders Hero Donor ID Card and core metadata',
      (WidgetTester tester) async {
    await tester.pumpWidget(const BloodLinkApp());
    await tester.pumpAndSettle();

    expect(find.text('ብለድሊንክ ኢትዮጵያ'), findsWidgets);
    await tester.scrollUntilVisible(
      find.text('BL-ET-0001 • O- (Verified) • ELIGIBLE'),
      250,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('BL-ET-0001 • O- (Verified) • ELIGIBLE'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('የPDF ሰርተፊኬት አውርድ'),
      250,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('የPDF ሰርተፊኬት አውርድ'), findsOneWidget);
  });

  testWidgets('Bottom navigation Info tab opens Notifications and marks read',
      (WidgetTester tester) async {
    await tester.pumpWidget(const BloodLinkApp());
    await tester.pumpAndSettle();

    await tester.tap(find.text('መረጃ'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('ማሳወቂያዎች'));
    await tester.pumpAndSettle();
    expect(find.text('አስቸኳይ የO- ደም ጥሪ'), findsOneWidget);

    await tester.tap(find.text('ሁሉንም አንብብ'));
    await tester.pumpAndSettle();
    expect(find.text('ሁሉንም አንብብ'), findsOneWidget);
  });

  testWidgets('Language toggle switches UI between Amharic and English',
      (WidgetTester tester) async {
    await tester.pumpWidget(const BloodLinkApp());
    await tester.pumpAndSettle();

    await tester.tap(find.text('EN'));
    await tester.pumpAndSettle();
    expect(find.text('BloodLink Ethiopia'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('Download PDF Certificate'),
      250,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('Download PDF Certificate'), findsOneWidget);
  });

  testWidgets(
      'Role switcher displays Blood Bank Queue and Hospital Requests views',
      (WidgetTester tester) async {
    await tester.pumpWidget(const BloodLinkApp());
    await tester.pumpAndSettle();

    await tester.tap(find.text('EN'));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Info'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Profile & Settings'));
    await tester.pumpAndSettle();

    await tester.tap(find.text('hospitalStaff'));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Home'));
    await tester.pumpAndSettle();
    expect(find.text('Hospital Blood Requests'), findsOneWidget);
    expect(find.text('CRITICAL'), findsOneWidget);
  });

  testWidgets('Theme toggle switches to Dark Mode cleanly',
      (WidgetTester tester) async {
    await tester.pumpWidget(const BloodLinkApp());
    await tester.pumpAndSettle();

    await tester.tap(find.byIcon(Icons.dark_mode_outlined));
    await tester.pumpAndSettle();
    expect(find.byIcon(Icons.light_mode_outlined), findsOneWidget);
  });

  testWidgets('Navigation Drawer opens About Us and shows PDPP rights',
      (WidgetTester tester) async {
    await tester.pumpWidget(const BloodLinkApp());
    await tester.pumpAndSettle();

    await tester.tap(find.text('EN'));
    await tester.pumpAndSettle();

    final scaffoldState =
        tester.firstState<ScaffoldState>(find.byType(Scaffold));
    scaffoldState.openDrawer();
    await tester.pumpAndSettle();

    await tester.tap(find.descendant(
        of: find.byType(Drawer), matching: find.text('About Us')));
    await tester.pumpAndSettle();
    expect(find.text('ABOUT US'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('Our Mission'),
      250,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('Our Mission'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('Voluntary Donation Policy'),
      250,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('Voluntary Donation Policy'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('PDPP Proc. 1321/2024 Privacy Rights'),
      250,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('PDPP Proc. 1321/2024 Privacy Rights'), findsOneWidget);
  });

  testWidgets('Contact Us screen displays 907 hotline and validates form',
      (WidgetTester tester) async {
    await tester.pumpWidget(const BloodLinkApp());
    await tester.pumpAndSettle();

    await tester.tap(find.text('EN'));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Info'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Contact Us'));
    await tester.pumpAndSettle();

    expect(find.text('Emergency Hotline: 907'), findsOneWidget);

    final sendBtn = find.text('Send Message');
    await tester.scrollUntilVisible(
      sendBtn,
      250,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.ensureVisible(sendBtn);
    await tester.pumpAndSettle();
    await tester.tap(sendBtn);
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(
      find.text('Enter your name.'),
      -250,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('Enter your name.'), findsOneWidget);
  });

  testWidgets('Login screen validates required fields and toggles SMS OTP',
      (WidgetTester tester) async {
    await tester.pumpWidget(const BloodLinkApp());
    await tester.pumpAndSettle();

    await tester.tap(find.text('EN'));
    await tester.pumpAndSettle();

    final scaffoldState =
        tester.firstState<ScaffoldState>(find.byType(Scaffold));
    scaffoldState.openDrawer();
    await tester.pumpAndSettle();

    final drawerLogin =
        find.descendant(of: find.byType(Drawer), matching: find.text('Login'));
    await tester.scrollUntilVisible(
      drawerLogin,
      200,
      scrollable: find.descendant(
          of: find.byType(Drawer), matching: find.byType(Scrollable)),
    );
    await tester.tap(drawerLogin);
    await tester.pumpAndSettle();

    expect(find.text('Welcome Back'), findsOneWidget);
    await tester.tap(find.text('Sign In'));
    await tester.pumpAndSettle();
    expect(find.text('This field is required.'), findsOneWidget);

    await tester.tap(find.text('SMS OTP'));
    await tester.pumpAndSettle();
    expect(find.text('Send OTP'), findsOneWidget);
  });

  testWidgets('Register screen shows blood type dropdown and validates inputs',
      (WidgetTester tester) async {
    await tester.pumpWidget(const BloodLinkApp());
    await tester.pumpAndSettle();

    await tester.tap(find.text('EN'));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Register'));
    await tester.pumpAndSettle();

    expect(find.text('Create Donor Account'), findsOneWidget);
    expect(find.text('Blood Type (self-reported)'), findsOneWidget);

    final regBtn = find.text('Register Voluntarily');
    await tester.scrollUntilVisible(
      regBtn,
      250,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.ensureVisible(regBtn);
    await tester.pumpAndSettle();
    await tester.tap(regBtn);
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(
      find.text('Enter your full name.'),
      -250,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('Enter your full name.'), findsOneWidget);
  });

  testWidgets('Login password is hidden by default and toggles Show/Hide',
      (WidgetTester tester) async {
    await tester.pumpWidget(const BloodLinkApp());
    await tester.pumpAndSettle();

    await tester.tap(find.text('EN'));
    await tester.pumpAndSettle();

    await tester.tap(find.byTooltip('Open navigation menu'));
    await tester.pumpAndSettle();
    final drawerLogin = find.descendant(
      of: find.byType(Drawer),
      matching: find.text('Login'),
    );
    await tester.scrollUntilVisible(
      drawerLogin,
      120,
      scrollable: find.descendant(
          of: find.byType(Drawer), matching: find.byType(Scrollable)),
    );
    await tester.ensureVisible(drawerLogin);
    await tester.pumpAndSettle();
    await tester.tap(drawerLogin);
    await tester.pumpAndSettle();

    final pwEditable = find.byType(EditableText).last;
    expect(tester.widget<EditableText>(pwEditable).obscureText, isTrue);

    await tester.tap(find.byTooltip('Show password'));
    await tester.pumpAndSettle();
    expect(tester.widget<EditableText>(pwEditable).obscureText, isFalse);

    await tester.tap(find.byTooltip('Hide password'));
    await tester.pumpAndSettle();
    expect(tester.widget<EditableText>(pwEditable).obscureText, isTrue);
  });

  testWidgets(
      'Register password and confirm password toggle independently and validate match',
      (WidgetTester tester) async {
    await tester.pumpWidget(const BloodLinkApp());
    await tester.pumpAndSettle();

    await tester.tap(find.text('EN'));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Register'));
    await tester.pumpAndSettle();

    final fields = find.byType(TextFormField);
    await tester.enterText(fields.at(0), 'Abebe Bikila');
    await tester.enterText(fields.at(1), '+251911223344');
    await tester.enterText(fields.at(2), 'abebe@example.org');

    final pwField = find.widgetWithText(TextFormField, 'Password');
    final confirmField = find.widgetWithText(TextFormField, 'Confirm Password');
    await tester.scrollUntilVisible(
      confirmField,
      200,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.pumpAndSettle();

    // Both hidden by default
    expect(
      tester.widget<EditableText>(find.descendant(of: pwField, matching: find.byType(EditableText))).obscureText,
      isTrue,
    );
    expect(
      tester.widget<EditableText>(find.descendant(of: confirmField, matching: find.byType(EditableText))).obscureText,
      isTrue,
    );

    // Toggle only Password — Confirm Password stays hidden
    await tester.tap(find.descendant(of: pwField, matching: find.byTooltip('Show password')));
    await tester.pumpAndSettle();
    expect(
      tester.widget<EditableText>(find.descendant(of: pwField, matching: find.byType(EditableText))).obscureText,
      isFalse,
    );
    expect(
      tester.widget<EditableText>(find.descendant(of: confirmField, matching: find.byType(EditableText))).obscureText,
      isTrue,
    );

    // Toggle Confirm Password independently
    await tester.tap(find.descendant(of: confirmField, matching: find.byTooltip('Show password')));
    await tester.pumpAndSettle();
    expect(
      tester.widget<EditableText>(find.descendant(of: confirmField, matching: find.byType(EditableText))).obscureText,
      isFalse,
    );

    // Mismatched passwords block submission with clear error
    await tester.enterText(pwField, 'StrongPass1!');
    await tester.enterText(confirmField, 'DifferentPass2!');
    final regBtn = find.text('Register Voluntarily');
    await tester.scrollUntilVisible(
      regBtn,
      200,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.ensureVisible(regBtn);
    await tester.pumpAndSettle();
    await tester.tap(regBtn);
    await tester.pumpAndSettle();
    expect(find.text('Passwords do not match.'), findsOneWidget);

    // Matching passwords clear mismatch validation
    await tester.enterText(confirmField, 'StrongPass1!');
    await tester.tap(regBtn);
    await tester.pump();
    expect(find.text('Passwords do not match.'), findsNothing);
  });
}
