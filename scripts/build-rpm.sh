#!/bin/bash
# Builds the RPM. Run this on RHEL / Rocky / Alma / Fedora after scripts/build.sh produced the jar.
#   sudo dnf install -y rpm-build
set -e
cd "$(dirname "$0")/.."
VER=1.0.0
JAR=backend/target/data-ingestion.jar
[ -f "$JAR" ] || { echo "Jar not found. Run scripts/build.sh first."; exit 1; }
command -v rpmbuild >/dev/null || { echo "rpmbuild missing. Run: sudo dnf install -y rpm-build"; exit 1; }

TOP="$(mktemp -d)"
mkdir -p "$TOP"/{SOURCES,SPECS,BUILD,RPMS,SRPMS}
STAGE="$TOP/dataingestion-$VER"
mkdir -p "$STAGE"
cp "$JAR" "$STAGE/data-ingestion.jar"
cp packaging/application.properties packaging/dataingestion.service "$STAGE/"
cp scripts/db-setup.sh "$STAGE/db-init.sh"
tar -C "$TOP" -czf "$TOP/SOURCES/dataingestion-$VER.tar.gz" "dataingestion-$VER"
cp packaging/dataingestion.spec "$TOP/SPECS/"

rpmbuild --define "_topdir $TOP" -bb "$TOP/SPECS/dataingestion.spec"
mkdir -p dist
cp "$TOP"/RPMS/noarch/*.rpm dist/
echo; ls -lh dist/*.rpm
echo "Install with:  sudo dnf install -y dist/dataingestion-$VER-1*.rpm"
