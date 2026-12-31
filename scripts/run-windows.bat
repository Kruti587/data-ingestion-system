@echo off
REM Offline Windows launcher for Data Ingestion System (no internet, no PowerShell needed)
cd /d "%~dp0.."

if exist "backend\target\data-ingestion.jar" (
    echo Starting from backend\target\data-ingestion.jar ...
    java -Xms256m -Xmx1g -jar "backend\target\data-ingestion.jar" %*
) else if exist "libs" (
    echo Starting from backend\target\classes and libs\ ...
    java -Xms256m -Xmx1g -cp "backend\target\classes;libs\*" com.ingest.IngestionApplication %*
) else (
    echo ERROR: Neither backend\target\data-ingestion.jar nor libs\ was found.
    echo Copy the libs\ folder or build backend\target\data-ingestion.jar first.
    pause
    exit /b 1
)
