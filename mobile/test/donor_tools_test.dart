import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:bloodlink_mobile/main.dart';

void main() {
  testWidgets(
      'Eligibility Quiz switches from ELIGIBLE to DEFERRED on No answer',
      (WidgetTester tester) async {
    await tester.pumpWidget(const BloodLinkApp());
    await tester.pumpAndSettle();

    await tester.tap(find.text('EN'));
    await tester.pumpAndSettle();

    final scaffold = tester.firstState<ScaffoldState>(find.byType(Scaffold));
    scaffold.openDrawer();
    await tester.pumpAndSettle();

    await tester.tap(find.text('Donor Tools'));
    await tester.pumpAndSettle();

    expect(find.text('5-Question Eligibility Quiz'), findsOneWidget);
    expect(find.text('ELIGIBLE'), findsOneWidget);

    await tester.tap(find.byType(Switch).first);
    await tester.pumpAndSettle();
    expect(find.text('DEFERRED'), findsOneWidget);
  });

  testWidgets(
      'Interactive Blood Compatibility Chart shows donate & receive sets',
      (WidgetTester tester) async {
    await tester.pumpWidget(const BloodLinkApp());
    await tester.pumpAndSettle();

    await tester.tap(find.text('EN'));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Info'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Donor Tools & Blood Banks'));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Types'));
    await tester.pumpAndSettle();

    expect(find.text('O- is the universal RBC donor.'), findsOneWidget);
    await tester.tap(find.text('AB+').first);
    await tester.pumpAndSettle();
    expect(find.text('AB+ is the universal RBC recipient.'), findsOneWidget);
  });

  testWidgets(
      'Blood Banks directory lists major Ethiopian cities with Maps & Call',
      (WidgetTester tester) async {
    await tester.pumpWidget(const BloodLinkApp());
    await tester.pumpAndSettle();

    await tester.tap(find.text('EN'));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Info'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Donor Tools & Blood Banks'));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Banks'));
    await tester.pumpAndSettle();

    expect(
      find.text('Ethiopian National Blood Bank Service'),
      findsOneWidget,
    );
    expect(find.text('Directions'), findsWidgets);
    expect(find.text('Call'), findsWidgets);

    await tester.scrollUntilVisible(
      find.text('Dire Dawa Regional Blood Bank'),
      300,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('Dire Dawa Regional Blood Bank'), findsOneWidget);
  });
}
