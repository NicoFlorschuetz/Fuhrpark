import json
from pathlib import Path
import sqlite3
import unittest


class VehicleChangeMail(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        for migration in sorted((Path(__file__).resolve().parents[1] / "drizzle").glob("*.sql")):
            self.db.executescript(migration.read_text())
        self.db.execute("INSERT INTO settings VALUES ('mailTokens', '{}')")
        self.row = dict(status="Freigegeben", vehicle="Anhänger A", towVehicle="GW 1",
                        notifyEmail="test@example.invalid", requestGroup="group")
        self.db.execute("INSERT INTO requests(id,data) VALUES ('req',?)", (json.dumps(self.row),))

    def edit(self, **fields):
        self.db.execute("DELETE FROM mail_queue")
        self.row.update(fields)
        self.db.execute("UPDATE requests SET data=?,version=version+1", (json.dumps(self.row),))
        return [json.loads(data) for data, in self.db.execute(
            "SELECT event_data FROM mail_queue WHERE kind='decision'")]

    def test_existing_request_and_tow_vehicle(self):
        self.assertEqual(self.edit(vehicleId="a", towVehicleId="gw1"), [])
        self.assertEqual(self.edit(towVehicle="GW 01"), [])
        mail, = self.edit(towVehicleId="gw2", towVehicle="GW 2")
        self.assertEqual(mail["previousAssignment"], {"vehicle": "Anhänger A", "towVehicle": "GW 01"})
        self.assertEqual(mail["towVehicle"], "GW 2")
        self.assertEqual(self.edit(syncState="synced"), [])

    def test_proposal_and_vehicle_change_generate_one_message(self):
        self.edit(proposal={"vehicle": "Anhänger B"})
        mail, = self.edit(vehicle="Anhänger B", proposal=None)
        self.assertEqual(mail["previousAssignment"]["vehicle"], "Anhänger A")
        self.assertEqual(mail["vehicle"], "Anhänger B")

    def test_no_recipient_or_decision_consent(self):
        self.assertEqual(self.edit(vehicle="Anhänger B", notifyEmail=""), [])
        self.assertEqual(self.edit(vehicle="Anhänger A", notifyEmail="test@example.invalid",
                                   notifyKinds={"decision": False}), [])


if __name__ == "__main__":
    unittest.main()
