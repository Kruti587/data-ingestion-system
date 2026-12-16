# Data Ingestion System

React + Spring Boot + PostgreSQL data ingestion platform. See [docs/DEMO_GUIDE.md](docs/DEMO_GUIDE.md) (and `DEMO_GUIDE.pdf`) for architecture, pipeline rules, and viva notes.

## Quick Start (Local)

1. Ensure PostgreSQL is running and create the database/user:
   ```bash
   ./scripts/db-setup.sh
   ```
2. Build the React UI + Spring Boot JAR (requires Node.js, Maven, and Java 17+):
   ```bash
   ./scripts/build.sh
   ```
3. Start the application:
   ```bash
   ./scripts/run.sh
   ```
4. Open **http://localhost:8080** and sign in:
   - **Username**: `admin`
   - **Password**: `admin123`
   *(Override with environment variables `APP_AUTH_USER` and `APP_AUTH_PASS`.)*

---

## RHEL 8.2 / 10 Deployment (24/7 Production Service)

1. **Copy the project folder** to your RHEL server (via `scp`, `rsync`, or USB):
   ```bash
   scp -r /path/to/dis user@<rhel-server-ip>:~/dis
   ```
2. **Install prerequisites & enable PostgreSQL** on the RHEL server:
   ```bash
   cd ~/dis
   sudo dnf install -y java-17-openjdk-devel maven nodejs postgresql-server rpm-build
   sudo postgresql-setup --initdb
   sudo systemctl enable --now postgresql
   ```
3. **Build the executable JAR and RPM package**:
   ```bash
   ./scripts/build.sh
   ./scripts/build-rpm.sh
   ```
4. **Install the RPM and initialize the database**:
   ```bash
   sudo dnf install -y dist/dataingestion-1.0.0-1*.rpm
   sudo /opt/dataingestion/bin/dataingestion-db-init
   ```
5. **Configure production credentials (optional)**:
   - Edit `/etc/dataingestion/application.properties` if using custom PostgreSQL credentials or port.
   - Override the default UI login via systemd:
     ```bash
     sudo systemctl edit dataingestion
     ```
     Add:
     ```ini
     [Service]
     Environment="APP_AUTH_USER=your_admin"
     Environment="APP_AUTH_PASS=your_strong_password"
     ```
6. **Start the 24/7 service and open port 8080**:
   ```bash
   sudo systemctl enable --now dataingestion
   sudo firewall-cmd --add-port=8080/tcp --permanent
   sudo firewall-cmd --reload
   ```
   Verify status with `sudo systemctl status dataingestion` and open `http://<rhel-server-ip>:8080`.

---

## Testing Procedure

Use the **Menu** button (or right-click) to navigate between **Dashboard**, **Ingest**, **Database**, **Light / Dark** theme, **Privacy**, **Terms**, and **Sign out**:

- **Clean & Dirty CSVs**: Upload `samples/customers_clean.csv`, `samples/customers_dirty.csv`, or `samples/customers_30.csv` to verify validation, missing-value defaults (`city` → `UNKNOWN`, `amount` → `0.00`), deduplication, and `failed_record` logging.
- **Excel, JSON, TXT, PDF**: Upload `samples/customers.xlsx`, `samples/customers.json`, `samples/customers.txt`, and `samples/customers.pdf` together to test multi-file extraction and header normalization.
- **Error Handling**: Upload `samples/corrupt.xlsx` or `samples/empty_header_only.csv` to verify `FAILED` job reporting.
- **REST API & PostgreSQL Sources**: In **Ingest**, use the pre-filled `/api/sample/customers` endpoint or run a read-only `SELECT` query against PostgreSQL.
- **Database Viewer & Reports**: Open **Database** to search and filter (Top 20 / 50 / 100 / 200), use **Export** for `.xlsx` / `.pdf` reports, or press and hold **Hold to reset** on the Dashboard to clear all tables.
