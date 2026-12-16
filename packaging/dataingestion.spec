Name:           dataingestion
Version:        1.0.0
Release:        1%{?dist}
Summary:        Data Ingestion System (React + Spring Boot + PostgreSQL)
License:        Proprietary
BuildArch:      noarch
Source0:        %{name}-%{version}.tar.gz
Requires:       java-17-openjdk-headless
Requires(pre):  shadow-utils

%description
Collects data from CSV, Excel, JSON, TXT, PDF files, databases and APIs; validates,
cleans and transforms it; loads it into PostgreSQL; keeps ingestion logs; monitors jobs
and exports reports to Excel/PDF. Web UI and REST API on port 8080.

%prep
%setup -q

%build
# nothing to compile: the jar is built beforehand by Maven (scripts/build.sh)

%install
rm -rf %{buildroot}
install -d %{buildroot}/opt/dataingestion/bin
install -d %{buildroot}/var/log/dataingestion
install -D -m 0644 data-ingestion.jar            %{buildroot}/opt/dataingestion/data-ingestion.jar
install -D -m 0755 db-init.sh                    %{buildroot}/opt/dataingestion/bin/dataingestion-db-init
install -D -m 0640 application.properties        %{buildroot}/etc/dataingestion/application.properties
install -D -m 0644 dataingestion.service         %{buildroot}/usr/lib/systemd/system/dataingestion.service

%pre
# runs BEFORE files are installed: create the service account
getent group dataingestion >/dev/null || groupadd -r dataingestion
getent passwd dataingestion >/dev/null || useradd -r -g dataingestion -d /opt/dataingestion -s /sbin/nologin -c "Data Ingestion service" dataingestion
exit 0

%post
# runs AFTER files are installed
systemctl daemon-reload >/dev/null 2>&1 || :
if [ "$1" -eq 1 ]; then
  systemctl enable dataingestion.service >/dev/null 2>&1 || :
  echo "------------------------------------------------------------------"
  echo " Data Ingestion System installed."
  echo " 1) Make sure PostgreSQL is running, then create the database:"
  echo "      sudo /opt/dataingestion/bin/dataingestion-db-init"
  echo " 2) Review /etc/dataingestion/application.properties"
  echo " 3) Start:  sudo systemctl start dataingestion"
  echo "    Open :  http://<server>:8080"
  echo "------------------------------------------------------------------"
else
  systemctl try-restart dataingestion.service >/dev/null 2>&1 || :
fi
exit 0

%preun
# runs BEFORE removal (not on upgrade)
if [ "$1" -eq 0 ]; then
  systemctl stop dataingestion.service >/dev/null 2>&1 || :
  systemctl disable dataingestion.service >/dev/null 2>&1 || :
fi
exit 0

%postun
systemctl daemon-reload >/dev/null 2>&1 || :
exit 0

%files
%dir /opt/dataingestion
%dir /opt/dataingestion/bin
/opt/dataingestion/data-ingestion.jar
/opt/dataingestion/bin/dataingestion-db-init
%dir /etc/dataingestion
%attr(0640,root,dataingestion) %config(noreplace) /etc/dataingestion/application.properties
/usr/lib/systemd/system/dataingestion.service
%attr(0750,dataingestion,dataingestion) %dir /var/log/dataingestion

%changelog
* Mon Dec 14 2026 Data Ingestion Team - 1.0.0-1
- Initial release
