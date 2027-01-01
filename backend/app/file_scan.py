"""Build and run the hosted YARA scanner in an isolated, short-lived process."""
from __future__ import annotations

from io import BytesIO
from pathlib import Path
import sys
from zipfile import ZipFile

RELEASE = "20261227"
RULES = Path(__file__).with_name("upload.yarc")
MAX_EXPANDED = 40 * 1024 * 1024
MAX_MEMBERS = 1500


def compile_rules(package: Path) -> None:
    import yara

    with ZipFile(package) as archive:
        source = archive.read("packages/core/yara-rules-core.yar").decode("utf-8")
    # The standard harmless antivirus test marker also works inside documents.
    source += r'''
rule Evident_Test_Marker {
    strings:
        $test = "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!"
    condition:
        $test
}
'''
    rules = yara.compile(source=source, includes=False)
    if len(list(rules)) < 5000 or not rules.match(data=b"EICAR-STANDARD-ANTIVIRUS-TEST-FILE!"):
        raise RuntimeError("Incomplete YARA rule package.")
    rules.save(str(RULES))


def blocked(data: bytes, rules) -> bool:
    if rules.match(data=data, timeout=10):
        return True
    if not data.startswith((b"PK\x03\x04", b"PK\x05\x06", b"PK\x07\x08")):
        return False
    # Scan Office package members separately. Reject macros, uninspectable
    # content and oversized archives before they reach the importer.
    with ZipFile(BytesIO(data)) as archive:
        members = archive.infolist()
        if len(members) > MAX_MEMBERS or sum(m.file_size for m in members) > MAX_EXPANDED:
            return True
        remaining = MAX_EXPANDED
        for member in members:
            if member.is_dir():
                continue
            name = member.filename.lower()
            if member.flag_bits & 1 or name.endswith(("vbaproject.bin", ".exe", ".dll", ".js", ".vbs", ".ps1")):
                return True
            with archive.open(member) as stream:
                content = stream.read(remaining + 1)
            remaining -= len(content)
            if remaining < 0 or content.startswith(b"PK\x03\x04") or rules.match(data=content, timeout=5):
                return True
    return False


if __name__ == "__main__":
    import yara

    if len(sys.argv) == 2:
        compile_rules(Path(sys.argv[1]))
    else:
        if blocked(sys.stdin.buffer.read(), yara.load(str(RULES))):
            sys.exit(2)
        print("clean")
