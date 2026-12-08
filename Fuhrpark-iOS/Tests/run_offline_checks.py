#!/usr/bin/env python3
"""Run platform-independent production offline logic on macOS, never in Simulator."""
from pathlib import Path
import os, subprocess, tempfile
root = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix='fuhrpark-offline-') as temporary:
    package = Path(temporary)
    source = package / 'Sources/OfflineLogic'
    tests = package / 'Tests/OfflineLogicTests'
    source.mkdir(parents=True)
    tests.mkdir(parents=True)
    (package / 'Package.swift').write_text('''// swift-tools-version: 6.0
import PackageDescription
let package = Package(name: "OfflineLogic", platforms: [.macOS(.v14)],
 targets: [.target(name: "OfflineLogic"), .testTarget(name: "OfflineLogicTests", dependencies: ["OfflineLogic"])],
 swiftLanguageModes: [.v5])
''')
    service = (root / 'Fuhrpark/FleetService.swift').read_text()
    model = service[service.index('typealias Fields'):service.index('private enum Credential')]
    snapshot = (root / 'Fuhrpark/ReliableSnapshot.swift').read_text().split('struct RefreshStatus:')[0].replace('import SwiftUI', 'import Foundation\nimport Observation')
    qr = (root / 'Fuhrpark/ReportCamera.swift').read_text()
    qr = qr[qr.index('enum VehicleQR'):qr.index('enum ReportCameraPermission')].replace('FleetStore.origin', '"https://fleet.invalid"')
    (source / 'Model.swift').write_text('import Foundation\n' + model + '\nenum AppArea: String { case fleet, material }\n' + qr)
    (source / 'Snapshot.swift').write_text(snapshot)
    for name in ['SessionAccess.swift', 'ReportDraft.swift']:
        (source / name).write_text((root / 'Fuhrpark' / name).read_text())
    suite = (root / 'OfflineAcceptanceTests/OfflineAcceptanceTests.swift').read_text()
    def function(name):
        start = suite.index('    @Test func ' + name)
        end = suite.find('\n    @Test func ', start + 1)
        return suite[start:end if end >= 0 else suite.rfind('\n}')]
    selected = ['refreshKeepsSameSelectionAndRejectsLateResponses', 'printedQRStrictlyValidatesExistingFormat', 'encryptedDraftSurvivesRestartAndIsAccountSeparated']
    (tests / 'OfflineTests.swift').write_text('import Foundation\nimport Testing\n@testable import OfflineLogic\n@Suite(.serialized) @MainActor struct OfflineTests {\n' + '\n'.join(function(name) for name in selected) + '''
    @Test func legacyChecksBothRolesAndSeparatesSessions() async throws {
        let both = try await SessionAccess.legacy(token: "session-a") { path in
            path == "/api/bootstrap" ? ["vehicles": [] as [Fields]] as Any : [] as [Fields]
        }
        #expect(both.roles == ["fleet", "material"])
        let material = try await SessionAccess.legacy(token: "session-b") { path in
            if path == "/api/bootstrap" { throw FleetError("Denied", statusCode: 403) }
            return [] as [Fields]
        }
        #expect(material.roles == ["material"])
        #expect(material.accountID != both.accountID)
        let fleet = try await SessionAccess.legacy(token: "session-a") { path in
            if path == "/api/material/list" { throw FleetError("Denied", statusCode: 403) }
            return ["vehicles": [] as [Fields]]
        }
        #expect(fleet.roles == ["fleet"])
        #expect(fleet.accountID == both.accountID)
    }
    @Test func legacyNeverGrantsOnErrorsOrMalformedData() async {
        for status in [401, 403, 404, 500] {
            do {
                _ = try await SessionAccess.legacy(token: "x") { _ in throw FleetError("Denied", statusCode: status) }
                Issue.record("Must not grant access")
            } catch { }
        }
        do {
            _ = try await SessionAccess.legacy(token: "x") { _ in throw URLError(.notConnectedToInternet) }
            Issue.record("Must not grant offline access")
        } catch { }
        do {
            _ = try await SessionAccess.legacy(token: "x") { _ in ["unexpected": true] }
            Issue.record("Must not accept malformed response")
        } catch { }
    }
    @Test func withdrawnRoleCannotRestoreRememberedArea() throws {
        let account = "test-" + UUID().uuidString
        defer { UserDefaults.standard.removeObject(forKey: "lastArea." + account) }
        let first = try SessionAccess(Record(["accountId": account, "roles": ["fleet", "material"]]))
        first.remember(.fleet)
        #expect(first.lastArea == .fleet)
        let reduced = try SessionAccess(Record(["accountId": account, "roles": ["material"]]))
        #expect(reduced.lastArea == nil)
        #expect(!reduced.allowsFleet)
        reduced.remember(.material)
        #expect(reduced.lastArea == .material)
    }
}
''')
    env = os.environ.copy()
    env['CLANG_MODULE_CACHE_PATH'] = str(package / 'clang-cache')
    env['SWIFTPM_MODULECACHE_OVERRIDE'] = str(package / 'swift-cache')
    subprocess.run(['swift', 'test', '--disable-sandbox', '--disable-xctest', '--package-path', temporary,
                    '--cache-path', str(package / 'package-cache')], env=env, check=True)
