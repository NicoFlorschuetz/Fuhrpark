#!/usr/bin/env python3
"""Run native calendar model checks on macOS, without launching an iOS simulator.

The temporary package compiles the production models and fixture unchanged.
Only UIKit-dependent app/network/UI sections are omitted from this host harness.
"""
from pathlib import Path
import os
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
source = root / "Fuhrpark"
with tempfile.TemporaryDirectory(prefix="fuhrpark-calendar-") as temporary:
    package = Path(temporary)
    production = package / "Sources/CalendarLogic"
    tests = package / "Tests/CalendarLogicTests"
    production.mkdir(parents=True)
    tests.mkdir(parents=True)
    (package / "Package.swift").write_text('''// swift-tools-version: 6.0
import PackageDescription
let package = Package(name: "CalendarLogic", platforms: [.macOS(.v14)],
    targets: [.target(name: "CalendarLogic"),
              .testTarget(name: "CalendarLogicTests", dependencies: ["CalendarLogic"])],
    swiftLanguageModes: [.v5])
''')
    service = (source / "FleetService.swift").read_text()
    types = service[service.index("typealias Fields"):service.index("private enum Credential")]
    dates = service[service.index("func key()"):]
    (production / "Support.swift").write_text("import Foundation\nimport SwiftUI\n" + types + dates + '''
enum FleetTheme {
    static let accent = Color.blue
    static let amber = Color.orange
    static let green = Color.green
}
''')
    model = (source / "CalendarModel.swift").read_text()
    model = model[:model.index("extension FleetStore")] + model[model.index("struct CalendarSource"):]
    (production / "CalendarModel.swift").write_text(model)
    (production / "CalendarPlanningModel.swift").write_text((source / "CalendarPlanningModel.swift").read_text())
    fixture = (source / "CalendarFixture.swift").read_text()
    fixture = fixture.removeprefix("#if targetEnvironment(simulator)\n")
    (production / "CalendarFixture.swift").write_text(fixture[:fixture.index("struct CalendarFixtureRoot")])
    (tests / "CalendarTargetsTests.swift").write_text((root / "Tests/CalendarTargetsTests.swift").read_text())
    environment = os.environ.copy()
    environment["CLANG_MODULE_CACHE_PATH"] = str(package / "clang-cache")
    environment["SWIFTPM_MODULECACHE_OVERRIDE"] = str(package / "swift-cache")
    subprocess.run(["swift", "test", "--disable-sandbox", "--disable-xctest", "--package-path", temporary,
                    "--cache-path", str(package / "package-cache")], env=environment, check=True)
