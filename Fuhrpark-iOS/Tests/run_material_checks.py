#!/usr/bin/env python3
"""Check production material lock grouping on macOS, without a simulator."""
from pathlib import Path
import os
import subprocess
import tempfile
root = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix='fuhrpark-material-') as temporary:
    package = Path(temporary)
    source = package / 'Sources/MaterialLogic'
    tests = package / 'Tests/MaterialLogicTests'
    source.mkdir(parents=True)
    tests.mkdir(parents=True)
    (package / 'Package.swift').write_text('''// swift-tools-version: 6.0
import PackageDescription
let package = Package(name: "MaterialLogic", platforms: [.macOS(.v14)],
    targets: [.target(name: "MaterialLogic"), .testTarget(name: "MaterialLogicTests", dependencies: ["MaterialLogic"])],
    swiftLanguageModes: [.v5])
''')
    service = (root / 'Fuhrpark/FleetService.swift').read_text()
    model = (root / 'Fuhrpark/MaterialOverview.swift').read_text()
    types = service[service.index('typealias Fields'):service.index('private enum Credential')]
    model = model[model.index('struct MaterialLockGroup'):model.index('struct MaterialLocks:')]
    (source / 'Model.swift').write_text('import Foundation\n' + types + model)
    (tests / 'MaterialTests.swift').write_text('''import Testing
@testable import MaterialLogic
@Test func onlyActiveLocksGroupedByVehicle() {
    let rows = [Record(["id":"a", "vehicleId":"car", "callsign":"Car 2", "blocked":true, "status":"Neu"]),
                Record(["id":"b", "vehicleId":"car", "callsign":"Car 2", "blocked":true, "status":"In Bearbeitung"]),
                Record(["id":"c", "vehicleId":"other", "callsign":"Car 10", "blocked":true, "status":"Neu"]),
                Record(["id":"d", "vehicleId":"closed", "blocked":true, "status":"Behoben"]),
                Record(["id":"e", "vehicleId":"free", "blocked":false, "status":"Neu"])]
    let groups = MaterialLockGroup.groups(rows)
    #expect(groups.map(\\.id) == ["car", "other"])
    #expect(groups.first?.reports.count == 2)
}
@Test func lockReasonSurvivesNotesAndRestartsAfterRelease() {
    let history: [Fields] = [["at":1,"blocked":true,"note":"Initial"],
        ["at":2,"kind":"observation","note":"Observation"],
        ["at":3,"blocked":true,"note":"Update"], ["at":4,"blocked":false],
        ["at":5,"blocked":true,"note":"New lock"], ["at":6,"blocked":true,"note":"Another note"]]
    #expect(MaterialLockGroup.activeLock(Record(["history":Array(history.prefix(3))]))?.number("at") == 1)
    #expect(MaterialLockGroup.activeLock(Record(["history":Array(history.prefix(4))])) == nil)
    #expect(MaterialLockGroup.activeLock(Record(["history":history]))?.text("note") == "New lock")
    #expect(MaterialLockGroup.activeLock(Record()) == nil)
}
''')
    env = os.environ.copy()
    env['CLANG_MODULE_CACHE_PATH'] = str(package / 'clang-cache')
    env['SWIFTPM_MODULECACHE_OVERRIDE'] = str(package / 'swift-cache')
    subprocess.run(['swift','test','--disable-sandbox','--disable-xctest','--package-path',temporary,
                    '--cache-path',str(package / 'package-cache')],env=env,check=True)
