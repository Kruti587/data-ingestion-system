# Data Ingestion System — Demo & Viva Guide
*Print this. At the BEL office you will have no phone, no AI and probably no internet, so everything you need is on these pages.*

---

## 0. Before you go — the checklist (do this at home, WITH internet)

| # | Task | Done |
|---|------|------|
| 1 | Ask the BEL contact: **what machine will you demo on** (your laptop or theirs), **which OS**, and **is a USB drive / your own laptop allowed**? Plan around the answer. | ☐ |
| 2 | On your laptop run `scripts/build.sh` (needs internet once). It must end with `backend/target/data-ingestion.jar`. If it fails, fix it now — see section 9. | ☐ |
| 3 | Install **PostgreSQL** and **Java 17** on the demo machine (or confirm they are there). Run the 3 commands in section 5.2 to create the database. | ☐ |
| 4 | Do a **full dry run offline** (Wi-Fi off): start app → upload all 6 sample files → export Excel/PDF. Compare numbers with section 6. | ☐ |
| 5 | Carry: the jar, the `samples/` folder, this guide (printed), PostgreSQL + JDK installers if installing on their machine. | ☐ |
| 6 | If they want RHEL: build the RPM on a RHEL/Rocky/Alma machine (section 7) and test `dnf install` once. | ☐ |

**Rule:** never type the demo from memory the first time in front of people. Follow section 6 line by line.

---

## 1. The project in 60 seconds (say this out loud)

> "The Data Ingestion System collects data from CSV, Excel, JSON, TXT and PDF files, from another database and from a REST API. For every source it runs a pipeline: **extract, validate, clean, transform and load** into a central PostgreSQL database. Bad records are not lost — they are stored with the exact reason. Duplicates and missing values are handled. Every step is logged, a live dashboard monitors the jobs, and each job can be exported as an Excel or PDF report. The front end is React, the back end Spring Boot, the database PostgreSQL. It is packaged as an RPM for RHEL and is configured for 500+ concurrent users."

**Why a pipeline?** Real-world data is dirty. Loading it blindly corrupts the central database; so we check it first, fix what can be fixed safely, reject what cannot, and record everything.

---

## 2. Architecture

```
 BROWSER (React UI)
   Dashboard | Ingest (upload) | Job details | Database viewer
        |                                   ^
        | REST / JSON                       | polls every 2 seconds
        v                                   |
 SPRING BOOT BACK END (port 8080)  -- also serves the React files
   Controllers: IngestionController, MonitorController
        |  create a job row, return the job id at once
        v  (@Async thread pool: 8-16 threads)
   IngestionService = THE PIPELINE
     1. EXTRACT                      FileExtractor, TextParsers
     2. VALIDATE + CLEAN + TRANSFORM RecordProcessor
     3. LOAD (one transaction)       JobRepository
   ReportService -> Excel (POI) / PDF (OpenPDF)
        |
        |  JDBC
        v
 POSTGRESQL
   ingestion_job | ingestion_log | failed_record | customer_data
```

**Why this design (viva answers)**
- **Asynchronous jobs** – an upload returns immediately with a job id; processing happens in a thread pool. Many users can upload at the same time and nobody waits for a big file.
- **One jar** – the React build is copied into Spring Boot's `static/` folder, so one process, one port, one RPM.
- **Core logic has no framework dependencies** (`RecordProcessor`) – easy to unit test.
- **Load is one transaction per job** – either all valid records of that job are stored or none (no half-loaded jobs).

| Layer | Technology | Requirement |
|---|---|---|
| OS | RHEL 8.2 / 10 (also runs on Windows/macOS for development) | NFR 1 |
| Front end | React 18 (Vite build) | NFR 2 |
| Back end | Spring Boot 3.2, Java 17 | NFR 3 |
| Database | PostgreSQL | NFR 4 |
| File formats | Excel (Apache POI), CSV (Commons CSV), JSON (Jackson), TXT, PDF (PDFBox) | NFR 5 |
| Package | RPM + systemd service + install scripts | NFR 6 |
| 500+ users | Tomcat 500 threads, DB pool 50, async job pool | NFR 7 |
| Reports | Excel (POI) and PDF (OpenPDF) | NFR 8 |

---

## 3. Requirement → where it is implemented

| Req | Requirement | Where / how |
|---|---|---|
| FR1 | Collect from CSV, Excel, DB, APIs | `IngestionController` (`/api/upload`, `/api/ingest/database`, `/api/ingest/api`); `TextParsers.database`, `FileExtractor.api` |
| FR2 | Upload files | UI "Ingest" tab, drag & drop, multiple files; `POST /api/upload` (multipart) |
| FR3 | Extract | `FileExtractor.extract()` → one `List<Map<column,value>>` for every source type |
| FR4 | Validate | `RecordProcessor.process()` — required fields, e-mail, phone, amount, date formats |
| FR5 | Clean (duplicates + missing) | Missing optional values filled (city→`UNKNOWN`, amount→`0.00`); duplicates removed inside the file (`IngestionService`) and against the DB (`JobRepository.loadCustomers`) |
| FR6 | Transform | Name Title Case, e-mail lower-case, phone digits only, amount 2 decimals, date → ISO `yyyy-MM-dd` |
| FR7 | Load | `JobRepository.loadCustomers()` → table `customer_data` (batch insert, one transaction) |
| FR8 | Error handling | Rejected rows → `failed_record` (row no, reason, raw data); job-level errors (corrupt file, DB down) → job `FAILED` with message; `ApiExceptionHandler` for HTTP errors |
| FR9 | Monitoring | Dashboard + `GET /api/monitor/summary`, `GET /api/jobs`, per-job log table `ingestion_log` |
| FR10 | Reports | `GET /api/jobs/{id}/report?format=xlsx\|pdf` (processed + failed records + log) and `GET /api/reports/summary` |

---

## 4. The pipeline in detail (know this cold)

### 4.1 Header normalisation (so different files "fit")
`Customer ID`, `cust_id`, `id` → **customer_id**; `Name`, `Customer Name` → **full_name**; `E-mail`, `Email Address` → **email**; `Mobile`, `Contact` → **phone**; `Total`, `Order Amount` → **amount**; `Date` → **order_date**. This is why the Excel sample (different headings) loads into the same table as the CSV.

### 4.2 Rules
| Field | Required? | Validation (reject the row if it fails) | Cleaning / transformation |
|---|---|---|---|
| customer_id | **Yes** | not empty, ≤ 50 chars | trimmed; unique key |
| full_name | **Yes** | not empty | `rAVI kumar` → `Ravi Kumar` |
| email | **Yes** | regex `name@domain.tld` | lower-case |
| phone | No | if present: 10–13 digits after removing symbols | `+91 98450-12345` → `919845012345` |
| city | No | – | empty → `UNKNOWN` (counted as "missing filled"); else Title Case |
| amount | No | numeric, not negative (commas / ₹ / $ allowed) | empty → `0.00`; always 2 decimals |
| order_date | No | one of `yyyy-MM-dd`, `dd-MM-yyyy`, `dd/MM/yyyy`, `yyyy/MM/dd`, and a *real* date (31/02 is rejected) | stored as ISO date |

**Design decision to explain:** *required* fields missing ⇒ row **rejected** (we must not invent an id or e-mail). *Optional* fields missing ⇒ **filled with a safe default** and counted.

### 4.3 Duplicates
1. Same `customer_id` twice **in one file** → first kept, others skipped (WARN in the log).
2. `customer_id` already in the **database** → skipped (checked before insert; `ON CONFLICT DO NOTHING` + a UNIQUE constraint protect against two users loading at the same moment).

**Invariant you can always check:** `total = loaded + failed + duplicates`.

### 4.4 Job status
`RECEIVED → PROCESSING → COMPLETED` (no rejects) · `COMPLETED_WITH_ERRORS` (some rows rejected, rest loaded) · `FAILED` (whole job could not run: corrupt/empty file, DB error, API down).

---

## 5. Running it

### 5.1 What you need
Java **17+** (`java -version`), PostgreSQL **10+**, and for building: Maven 3.8+, Node 18+. At the demo you only need Java + PostgreSQL + the jar.

### 5.2 Create the database (once) — works on every OS
Open `psql` as the admin user (Windows: "SQL Shell (psql)"; Linux: `sudo -u postgres psql`; macOS: `psql postgres`) and run:
```sql
CREATE USER ingest_user WITH PASSWORD 'ingest_pass';
CREATE DATABASE ingestion_db OWNER ingest_user;
```
(Linux/macOS shortcut: `sudo scripts/db-setup.sh`.) **The tables are created automatically** when the app starts (`schema.sql`).

### 5.3 Build (at home, with internet)
```
scripts/build.sh          # = cd frontend; npm install; npm run build   then   cd backend; mvn clean package
```
Windows without bash, run the two parts by hand:
```
cd frontend  ->  npm install  ->  npm run build
cd ..\backend ->  mvn clean package
```
Result: `backend/target/data-ingestion.jar` (contains the UI too).

### 5.4 Start
```
java -jar backend/target/data-ingestion.jar
```
Wait for `Started IngestionApplication`. Open **http://localhost:8080**.
Different DB password / port:
- Linux/macOS: `DB_PASSWORD=secret DB_URL=jdbc:postgresql://localhost:5432/ingestion_db java -jar data-ingestion.jar`
- Windows PowerShell: `$env:DB_PASSWORD="secret"; java -jar data-ingestion.jar`
- Other port: `java -jar data-ingestion.jar --server.port=9090`

Health check: http://localhost:8080/api/health → `{"status":"UP","database":"UP"}`.

### 5.5 Stop
`Ctrl + C` in the terminal.

---

## 6. The demo script (with the exact numbers you must see)

**Start from a clean state:** Dashboard → **Reset demo data** → OK.

| Step | What you do | What you must see |
|---|---|---|
| 1 | Open Dashboard | all counters 0, "No ingestion jobs yet" |
| 2 | Ingest tab → upload **customers_clean.csv** | Job #1 `COMPLETED` · total 40 · loaded 40 · failed 0 |
| 3 | Upload **customers_dirty.csv** | Job #2 `COMPLETED WITH ERRORS` · total **30** · loaded **20** · failed **7** · duplicates **3** · missing filled **7** |
| 4 | Open job #2 → read the log | EXTRACT 30 rows → 3 duplicate WARNs (D003, D007, D011) → "23 valid, 7 rejected" → LOAD 20 |
| 5 | Scroll to *Failed records* | 7 rows with reasons: invalid email (row 24), missing name (25), invalid phone (26), invalid amount (27), invalid date 31/02/2025 (28), missing customer_id (29), missing email (30) |
| 6 | **Upload customers_dirty.csv again** | Job #3 · loaded **0** · failed 7 · duplicates **23** (3 in file + 20 already in DB) → proves duplicate protection |
| 7 | Upload **customers.xlsx** | total 25 · loaded 23 · failed 2 · (different headings, real date cells — still works) |
| 8 | Upload **customers.json** | total 15 · loaded 13 · failed 2 |
| 9 | Upload **customers.txt** (pipe-delimited) | total 12 · loaded 11 · failed 1 |
| 10 | Upload **customers.pdf** | total 10 · loaded 10 · failed 0 |
| 11 | Upload **empty_header_only.csv** | `FAILED` — "No data rows found" |
| 12 | Upload **corrupt.xlsx** | `FAILED` with the parser's exception message (shows error handling) |
| 13 | Try uploading any `.docx`/`.exe` | red message "Unsupported file type" (nothing is created) |
| 14 | Ingest tab → **REST API** → Ingest (default URL) | total 6 · loaded 3 · failed 3 (bad email, missing name, "abc" amount) |
| 15 | Ingest tab → **Database** → enter the DB password `ingest_pass` → Ingest | reads 5 rows from `customer_data` itself → they are all duplicates (loaded 0). Good to show "database source". |
| 16 | Database tab | shows cleaned data: names Title Case, e-mails lower-case, phones digits only, `UNKNOWN` cities. Search box works. |
| 17 | Job #2 → **Export Excel** and **Export PDF** | Excel has 4 sheets (Summary, Failed Records, Processed Records, Ingestion Log); PDF has the same as tables |
| 18 | Dashboard → **Summary Excel / PDF** | all jobs in one report |
| 19 | Show the totals on Dashboard | check the invariant out loud: *records read = loaded + rejected + duplicates* |

> If a number differs from this table, **stop and look at the job log** — it tells you why. Never bluff; say "let me check the log" and read it. That is exactly what the log is for.

**Showing "live" monitoring:** upload customers_clean.csv and quickly click *Details* — the status flips PROCESSING → COMPLETED while the page refreshes by itself.

---

## 7. RHEL: RPM install (Non-Functional Requirement 6)

### 7.1 Build the RPM (on RHEL/Rocky/Alma, after the jar exists)
```
sudo dnf install -y rpm-build
scripts/build-rpm.sh              # creates dist/dataingestion-1.0.0-1.*.noarch.rpm
```
### 7.2 Install on the target server
```
sudo dnf install -y java-17-openjdk-headless postgresql-server
sudo postgresql-setup --initdb
sudo systemctl enable --now postgresql
```
**Important RHEL gotcha:** by default PostgreSQL uses `ident` authentication for `127.0.0.1`, so the app's password login fails ("Ident authentication failed"). Fix:
```
sudo vi /var/lib/pgsql/data/pg_hba.conf
   # change the two lines for host 127.0.0.1/32 and ::1/128 from "ident" to "md5"   (use scram-sha-256 on RHEL 9/10)
sudo systemctl reload postgresql
```
Then:
```
sudo dnf install -y dist/dataingestion-1.0.0-1*.rpm
sudo /opt/dataingestion/bin/dataingestion-db-init      # creates user + database
sudo systemctl start dataingestion
sudo firewall-cmd --add-port=8080/tcp --permanent && sudo firewall-cmd --reload
```
Browse to `http://<server-ip>:8080`.

### 7.3 Useful operations
| Task | Command |
|---|---|
| Status / logs | `systemctl status dataingestion` · `journalctl -u dataingestion -f` |
| Change DB settings | edit `/etc/dataingestion/application.properties` → `sudo systemctl restart dataingestion` |
| Uninstall | `sudo dnf remove dataingestion` (the scriptlet stops + disables the service; the database is kept) |

### 7.4 What the RPM contains (explain the scripts)
| Part of `dataingestion.spec` | When it runs | What it does |
|---|---|---|
| `%pre` | before files are copied | creates the `dataingestion` system user/group |
| `%install` / `%files` | build / install | puts the jar in `/opt/dataingestion`, config in `/etc/dataingestion` (`%config(noreplace)` → upgrades never overwrite your edits), service file in `/usr/lib/systemd/system` |
| `%post` | after files are copied | `systemctl daemon-reload`, enables the service, prints the next steps |
| `%preun` | before removal | stops + disables the service |
| `%postun` | after removal | `daemon-reload` |

---

## 8. Concurrency — 500+ users (be precise when answering)

| Setting | Value | Meaning |
|---|---|---|
| `server.tomcat.threads.max` | 500 | up to 500 requests handled at the same time |
| `server.tomcat.max-connections` / `accept-count` | 10000 / 500 | queue for extra connections |
| `spring.datasource.hikari.maximum-pool-size` | 50 | 50 database connections shared by all threads |
| Async executor | 8 core, 16 max, queue 500 | heavy ingestion work is moved off the web threads |

Why 50 DB connections for 500 users: most requests are short and only borrow a connection for milliseconds; ingestion runs in the background pool. If the job queue is full the user gets a "System busy" FAILED job rather than a crash.

**Be honest:** this is *configured and designed* for 500+ concurrent users; it has not been load-tested with 500 real clients. If asked how to prove it: run Apache JMeter with 500 threads against `/api/jobs` and `/api/monitor/summary`.

---

## 9. Troubleshooting (if something goes wrong at BEL)

| Symptom | Cause | Fix |
|---|---|---|
| `Connection refused` / app won't start, error mentions `localhost:5432` | PostgreSQL not running | Start the PostgreSQL service |
| `password authentication failed for user "ingest_user"` | DB user missing / wrong password | Re-run section 5.2, or start with the right `DB_PASSWORD` |
| `database "ingestion_db" does not exist` | Step 5.2 not done | Run the `CREATE DATABASE` command |
| `Ident authentication failed` (RHEL) | pg_hba.conf uses ident | Section 7.2 gotcha |
| `Port 8080 was already in use` | another program uses 8080 | `java -jar data-ingestion.jar --server.port=9090` |
| `UnsupportedClassVersionError` | Java older than 17 | Install JDK 17+ |
| Page opens but shows red "Cannot reach the server" | back end stopped | Look at the terminal where you started the jar |
| Upload gives red "Unsupported file type" | wrong extension | Allowed: csv, xlsx, xls, json, txt, pdf |
| PDF upload: everything fails validation | PDF is a scanned image or not a delimited table | Only text-based PDFs holding a table with a header line are supported (state this as a limitation) |
| Job stays PROCESSING | very large file still running | Wait; check the log on the job page |
| Numbers differ from section 6 | database was not reset | Dashboard → Reset demo data |
| `mvn` can't download dependencies | no internet | Build at home; carry the jar |

---

## 10. Code map — what each file does

```
backend/src/main/java/com/ingest/
  IngestionApplication.java      starts Spring Boot
  config/AsyncConfig.java        thread pool for background jobs (@EnableAsync)
  core/RecordProcessor.java      THE data-quality rules: normalise headers, validate, clean, transform
  extract/TextParsers.java       CSV/TXT (auto delimiter), JSON, database source
  extract/FileExtractor.java     picks the parser by file type, Excel (POI), PDF (PDFBox), API (HttpClient)
  repo/JobRepository.java        all SQL: create job, logs, failed rows, batch load + duplicate check
  service/IngestionService.java  the pipeline (extract→validate→clean→transform→load), @Async
  service/ReportService.java     builds report sections, exports Excel (POI) / PDF (OpenPDF)
  web/IngestionController.java   upload / database / API endpoints
  web/MonitorController.java     jobs, logs, failed rows, data viewer, reports, health, reset
  web/ApiExceptionHandler.java   turns exceptions into clean JSON error messages
  web/SampleController.java      built-in demo API (works without internet)
backend/src/main/resources/      application.properties (settings), schema.sql (tables), static/ (built UI)
backend/src/test/java/...        JUnit tests (RecordProcessorTest, TextParsersTest)
frontend/src/App.jsx             whole UI: Dashboard, Ingest, Job details, Database viewer
packaging/                       RPM spec, systemd service, /etc config
scripts/                         build.sh, run.sh, db-setup.sh, build-rpm.sh, gen_samples.py
samples/                         the demo input files
```

**Database tables:** `ingestion_job` (one row per ingestion run + counters + status) · `ingestion_log` (every pipeline step) · `failed_record` (rejected rows + reason) · `customer_data` (the cleaned central data; `customer_id` UNIQUE).

**REST API**
| Method & path | Purpose |
|---|---|
| `POST /api/upload` (multipart `files`) | upload one or many files |
| `POST /api/ingest/database` `{jdbcUrl,username,password,query}` | ingest from a database (SELECT only) |
| `POST /api/ingest/api` `{url}` | ingest from a REST API |
| `GET /api/monitor/summary`, `GET /api/jobs`, `GET /api/jobs/{id}` | monitoring |
| `GET /api/jobs/{id}/logs`, `/failed` | log lines, rejected rows |
| `GET /api/data?page&size&q` | view loaded data |
| `GET /api/jobs/{id}/report?format=xlsx\|pdf`, `GET /api/reports/summary?format=` | reports |
| `GET /api/health`, `DELETE /api/data` | health check, demo reset |

---

## 11. Unit test cases (SDLC "Test Case" format — same style as your Exam Simulator deck)

| Req | Test ID | Method | Input | Expected output | Remarks |
|---|---|---|---|---|---|
| FR4/FR6 | UNT_VAL_01 | `RecordProcessor.process` | valid row, messy case, `1,200.5`, `15/01/2024` | accepted; `Ravi Kumar`, lower-case e-mail, phone digits, `1200.50`, `2024-01-15` | validate + transform |
| FR5 | UNT_CLN_01 | `process` | row with no city/amount | accepted; city `UNKNOWN`, amount `0.00`, 2 filled | missing values |
| FR4 | UNT_VAL_02 | `process` | empty id/name, `bad@`, phone `123`, amount `abc`, date `31/02/2024` | rejected with 6 errors | all errors reported together |
| FR4 | UNT_VAL_03 | `process` | amount `-5` | rejected | negative amount |
| FR3 | UNT_EXT_01 | `TextParsers.delimited` | CSV with BOM, quoted comma, blank line | 2 rows; `Doe, John` intact | CSV edge cases |
| FR3 | UNT_EXT_02 | `delimited` | pipe-delimited text | delimiter auto-detected | TXT |
| FR3 | UNT_EXT_03 | `TextParsers.json` | array / `{"data":[…]}` | rows extracted | JSON |
| FR8 | UNT_EXT_04 | `json` | `[1,2]` | `IOException` | invalid JSON |
| FR1 | UNT_EXT_05 | `database` | `DELETE FROM t` | `IllegalArgumentException` | only SELECT allowed |
| FR2 | UNT_EXT_06 | `FileExtractor.typeOf` | `a.XLSX`, `a.pdf`, `a.exe` | `EXCEL`, `PDF`, `null` | file type check |

Run them: `cd backend && mvn test`.

**Integration / black-box test cases** = the 19 steps of section 6 (each has an exact expected result).

---

## 12. Viva — questions you may get, and answers

1. **What is data ingestion?** Collecting data from different sources and bringing it into one central store in a clean, consistent form.
2. **Why validate before loading?** Bad data in the central DB spreads into every report that uses it.
3. **Why reject instead of fix a missing e-mail?** We cannot invent required business data; optional fields get safe defaults, required fields cause rejection, and the rejected row is kept with a reason so someone can correct it.
4. **How do you detect duplicates?** By `customer_id`: in memory inside the file (a `HashSet`), then against the table (query before insert) and finally the UNIQUE constraint + `ON CONFLICT DO NOTHING` for concurrent loads.
5. **What if the file is corrupt?** The extractor throws an exception, the service catches it, marks the job `FAILED`, stores the message in the log. The system keeps running.
6. **Why `@Async`?** So uploads return immediately and long jobs don't block web threads.
7. **What is a transaction and where do you use it?** All-or-nothing database unit. `loadCustomers` is `@Transactional`, so a job never half-loads.
8. **Why batch insert?** One round-trip for hundreds of rows — much faster than row by row.
9. **How does the UI get live status?** It polls `/api/monitor/summary` and `/api/jobs` every 2 seconds (simple and reliable; WebSockets would be an improvement).
10. **How are different file formats handled with one pipeline?** Each parser converts its format into the same structure (list of column→value maps); everything after extraction is format-independent.
11. **How are different column names handled?** Header normalisation + alias table (`RecordProcessor.normalizeHeader`).
12. **Why PostgreSQL?** Required; reliable, ACID, `ON CONFLICT`, strong concurrency (MVCC).
13. **How is SQL injection prevented?** All SQL uses `?` placeholders (prepared statements). The one dynamic query is the user's database-source SELECT, which is restricted to a single read-only SELECT on a read-only connection.
14. **Security limitations?** No login/roles (not in the requirements), passwords for DB source are sent over HTTP — in production use HTTPS and authentication (Spring Security).
15. **What does the RPM do?** Installs jar + config + systemd unit, creates a service user, enables the service. See section 7.4.
16. **Why systemd?** Starts the app at boot, restarts it on failure, standard logs via `journalctl`.
17. **How do you scale beyond one server?** Put several instances behind a load balancer (the app is stateless; state is in PostgreSQL), and add a message queue (Kafka/RabbitMQ) for jobs.
18. **How would you ingest a very large file?** Stream it instead of loading it in memory; the current version reads a file fully (limit 100 MB).
19. **How would you add a new data type (e.g. products)?** Add a new target table + a new `RecordProcessor` rule set; extractors and pipeline are reusable.
20. **Which SDLC model did you follow?** Waterfall: Initiation → Planning → Design → Implementation → Testing → Release & Deployment → Closure (per your SDLC sheet).
21. **What are the limitations?** Fixed target schema (customer records); PDF must be a text-based table; DB source supports PostgreSQL only; no authentication; not load-tested with 500 real clients.
22. **What is the difference between Excel `.xls` and `.xlsx`?** Old binary vs. zipped-XML format; Apache POI's `WorkbookFactory` opens both.
23. **What does `COMPLETED_WITH_ERRORS` mean?** The job ran, valid rows were loaded, some rows were rejected and are listed with reasons.
24. **What is the invariant on the dashboard?** `records read = loaded + rejected + duplicates`.

---

## 13. SDLC sheet — where each phase stands

Your SDLC sheet lists documents per phase. **The software (Implementation, Release & Deployment) and the unit/black-box test cases are covered by this package.** The written/graphical deliverables still have to be produced from this material — ask for them and they can be built from the content above:

| Phase | Deliverables | Status |
|---|---|---|
| 1 Initiation | Project overview, abstract (1–2 pages), report template | ☐ to write (overview text = section 1) |
| 2 Planning | Workout plan, requirement labelling (REQ index) | requirement index = section 3 · ☐ plan document |
| 3 Design | Flowchart, Activity, Use-case, Class, Sequence diagrams, architecture | architecture = section 2 · ☐ UML diagrams |
| 4 Implementation | Code with screenshots, unit test cases | ✔ code + test cases (section 11) · ☐ screenshots |
| 5 Testing | Black-box procedure, validation report, bug closure | procedure = section 6 · ☐ validation report with your results |
| 6 Release | Build, target-system setup, issue/risk log | ✔ jar + RPM · ☐ logs |
| 7 Closure | Presentation, final report | ☐ |

---

## 14. Last-minute cheat sheet
```
Start DB   →   check:  psql -U ingest_user -d ingestion_db -h localhost   (password ingest_pass)
Start app  →   java -jar data-ingestion.jar     →   http://localhost:8080
Health     →   http://localhost:8080/api/health
Reset      →   Dashboard → "Reset demo data"
Order      →   clean.csv → dirty.csv → dirty.csv again → xlsx → json → txt → pdf → empty → corrupt → API → DB → reports
Say        →   "total = loaded + failed + duplicates"
```
