@echo off
rem DailyTracker - start/stop script for Windows.
rem
rem   dailytracker.bat start     start in the background (default; double-click does this)
rem   dailytracker.bat stop      stop it
rem   dailytracker.bat restart   stop, then start
rem   dailytracker.bat status    is it running?
rem
rem Everything lives next to this script: the jar, and a "data" folder holding the
rem database and your uploads. Needs Java 17 or newer. Set PORT to use another port.
setlocal EnableExtensions
set "HERE=%~dp0"
if "%HERE:~-1%"=="\" set "HERE=%HERE:~0,-1%"
set "JAR=%HERE%\dailytracker.jar"
set "DATA=%HERE%\data"
set "PID_FILE=%DATA%\app.pid"
set "LOG=%DATA%\app.log"
if "%PORT%"=="" set "PORT=8080"

set "ACTION=%~1"
if "%ACTION%"=="" set "ACTION=start"
if /I "%ACTION%"=="start"   goto start
if /I "%ACTION%"=="stop"    goto stop
if /I "%ACTION%"=="restart" ( call :stop_quiet & goto start )
if /I "%ACTION%"=="status"  goto status
echo Usage: %~nx0 {start^|stop^|restart^|status}
exit /b 2

:start
call :is_running && ( echo DailyTracker is already running: http://localhost:%PORT% & goto end )
if not exist "%JAR%" ( echo Can't find %JAR% - keep this script next to dailytracker.jar. & goto fail )
set "JAVA=java"
if defined JAVA_HOME if exist "%JAVA_HOME%\bin\java.exe" set "JAVA=%JAVA_HOME%\bin\java.exe"
"%JAVA%" -version >nul 2>&1 || ( echo Java is not installed. Install Java 17 or newer from https://adoptium.net and run this again. & goto fail )
if not exist "%DATA%" mkdir "%DATA%"
set "DT_DB_PATH=%DATA%\dailytracker.db"
set "DT_FILES_PATH=%DATA%\files"
set "DT_PICTURES_PATH=%DATA%\pictures"
set "DT_AVATARS_PATH=%DATA%\avatars"
set "DT_VIDEOS_PATH=%DATA%\videos"
if not defined DT_ADMIN_USERNAME set "DT_ADMIN_USERNAME="
for /f "delims=" %%F in ('where ffmpeg 2^>nul') do if not defined FFMPEG_PATH set "FFMPEG_PATH=%%F"
for /f "delims=" %%F in ('where ffprobe 2^>nul') do if not defined FFPROBE_PATH set "FFPROBE_PATH=%%F"
echo Starting DailyTracker...
powershell -NoProfile -Command "$p = Start-Process -FilePath '%JAVA%' -ArgumentList '-jar','\"%JAR%\"','--server.port=%PORT%' -RedirectStandardOutput '%LOG%' -RedirectStandardError '%LOG%.err' -WindowStyle Hidden -PassThru; Set-Content -Path '%PID_FILE%' -Value $p.Id"
powershell -NoProfile -Command "for ($i=0; $i -lt 60; $i++) { try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 'http://localhost:%PORT%/' | Out-Null; exit 0 } catch { Start-Sleep 1 } }; exit 1"
if errorlevel 1 ( echo Still not responding after 60 seconds - check %LOG% & goto fail )
echo Ready: http://localhost:%PORT%
echo First time? Click Sign up - the first account becomes the admin.
start "" "http://localhost:%PORT%"
goto end

:stop
call :is_running || ( echo DailyTracker is not running. & goto end )
call :stop_quiet
echo Stopped.
goto end

:stop_quiet
if not exist "%PID_FILE%" exit /b 0
set /p PID=<"%PID_FILE%"
powershell -NoProfile -Command "Stop-Process -Id %PID% -ErrorAction SilentlyContinue" >nul 2>&1
del "%PID_FILE%" >nul 2>&1
exit /b 0

:status
call :is_running && ( echo Running: http://localhost:%PORT% ) || ( echo Not running. )
goto end

:is_running
if not exist "%PID_FILE%" exit /b 1
set /p PID=<"%PID_FILE%"
powershell -NoProfile -Command "if (Get-Process -Id %PID% -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }" >nul 2>&1
exit /b %errorlevel%

:fail
endlocal
exit /b 1

:end
endlocal
exit /b 0
