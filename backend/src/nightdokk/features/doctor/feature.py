from nightdokk.core.ports import ClockPort
from nightdokk.features.doctor.service import (
    DoctorService,
    DoctorSetup,
    HostProbe,
    image_label,
    render,
)
from nightdokk.features.doctor_database.service import database_checks
from nightdokk.features.doctor_database.sqlite import SqliteDatabaseProbe

__all__ = ["DoctorSetup", "image_label", "run"]


def run(host: HostProbe, clock: ClockPort, setup: DoctorSetup, *, as_json: bool) -> int:
    probe = SqliteDatabaseProbe(setup.database)
    stored = database_checks(probe, clock, setup.database, setup.backups)
    report = DoctorService(host, setup).report(stored)
    print(report.model_dump_json(indent=2) if as_json else render(report))
    return 1 if any(check.status == "fail" for check in report.checks) else 0
