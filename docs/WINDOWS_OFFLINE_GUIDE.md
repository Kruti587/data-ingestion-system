# Offline Windows & Mac Run Guide (Restricted / Air-Gapped Environments)

## 1. Restart the Server Manually in VS Code (Mac / Linux)
Open the project folder in **Visual Studio Code** and open the integrated terminal (`Ctrl + \``) — it starts inside the project root automatically:
```bash
java -cp "backend/target/classes:libs/*" com.ingest.IngestionApplication
```
- Stop it anytime with `Ctrl + C`.
- If port `8080` is already in use:
  ```bash
  lsof -ti :8080 | xargs kill -9
  ```
- Verify: `curl --noproxy '*' -s http://localhost:8080/api/health` → `{"status":"UP","database":"UP"}`.

---

## 2. Run Completely Offline on Windows (No Internet, No Maven, No Node, No Admin Scripts)

### What to carry on USB / transfer to Windows
1. The project folder (`dis\`) — specifically `backend\target\classes\`, `samples\`, and `scripts\`.
2. Either:
   - `backend\target\data-ingestion.jar` (if built with Maven beforehand), **OR**
   - A `libs\` folder containing the JAR dependencies from `~/.m2/repository` (copy all `.jar` files from `/tmp/java_cp.txt` into `dis\libs\`).
3. Installers (if not already installed on the Windows machine): **JDK 17+ (`.msi` / `.zip`)** and **PostgreSQL 14–17 (`.exe`)**.

### Start on Windows (`cmd.exe` — avoids PowerShell ExecutionPolicy blocks)
1. Ensure PostgreSQL service is running (`services.msc` → `postgresql-x64-*` → **Start**).
2. Create the database (one-time):
   ```cmd
   scripts\db-setup-windows.bat
   ```
3. Start the application:
   ```cmd
   scripts\run-windows.bat
   ```
4. Open **http://localhost:8080** in Edge/Chrome (`admin` / `admin123` or `student` / `student123`).

---

## 3. Common Restricted-Environment Errors & Exact Fixes

| Error | Cause | Exact Fix |
|---|---|---|
| `'java' is not recognized` | JDK not on `PATH` | Set `set PATH=C:\Program Files\Java\jdk-17\bin;%PATH%` in `cmd.exe` before running `run-windows.bat` (or use portable unzipped JDK). |
| `'psql' is not recognized` | PostgreSQL `bin\` not on `PATH` | Run `set PATH=C:\Program Files\PostgreSQL\17\bin;%PATH%` or run SQL via **pgAdmin 4** Query Tool. |
| `Port 8080 was already in use` | Another service uses 8080 | Run on another port: `scripts\run-windows.bat --server.port=9090` (or `set PORT=9090`). |
| `PSQLException: Connection refused` | PostgreSQL service stopped or blocked | Start `postgresql-x64-*` in `services.msc`, or check `pg_isready -h 127.0.0.1 -p 5432`. |
| `password authentication failed for user "postgres"` | Different `postgres` password set during install | Enter the password you chose during PostgreSQL install when `db-setup-windows.bat` prompts, or create `ingest_user` / `ingestion_db` in pgAdmin 4. |
| PowerShell says `running scripts is disabled` | Organisation GPO blocks `.ps1` | Use **Command Prompt (`cmd.exe`)** and `.bat` files (`scripts\run-windows.bat`), never PowerShell. |
| Corporate proxy blocks `localhost` | System proxy intercepts HTTP | Open `http://127.0.0.1:8080` instead of `localhost:8080` (or bypass proxy for `localhost;127.0.0.1`). |
| Windows Defender / SmartScreen warning | Unsigned local Java/batch file | Click **More info → Run anyway**, or launch directly: `java -cp "backend\target\classes;libs\*" com.ingest.IngestionApplication`. |
