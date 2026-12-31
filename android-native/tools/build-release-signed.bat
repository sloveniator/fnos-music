@echo off
setlocal
cd /d "%~dp0.."
if "%JAVA_HOME%"=="" (
  echo [ERROR] JAVA_HOME is not set.
  exit /b 1
)
if "%ANDROID_HOME%"=="" set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
set "SIGNING=keystore\signing.properties"
if not exist "%SIGNING%" (
  echo [ERROR] Missing %SIGNING% ^(release keystore credentials^).
  exit /b 1
)
for /f "usebackq tokens=1,* delims==" %%A in ("%SIGNING%") do (
  if "%%A"=="storeFile" set "STORE_FILE=%%B"
  if "%%A"=="keyAlias" set "KEY_ALIAS=%%B"
  if "%%A"=="storePassword" set "STORE_PASS=%%B"
  if "%%A"=="keyPassword" set "KEY_PASS=%%B"
)
if not exist "%STORE_FILE%" (
  echo [ERROR] Missing keystore: %STORE_FILE%
  exit /b 1
)
set "TOOLS=%ANDROID_HOME%\build-tools\35.0.0"
if not exist "%TOOLS%\apksigner.bat" (
  echo [ERROR] apksigner not found in %TOOLS%
  exit /b 1
)
if not exist "out" mkdir "out"
call gradlew.bat testDebugUnitTest assembleDebug assembleRelease --no-daemon --console=plain
if errorlevel 1 exit /b 1
set "UNSIGNED=app\build\outputs\apk\release\app-release-unsigned.apk"
set "ALIGNED=out\gusi-music-local-1.0.45-aligned.apk"
set "SIGNED=out\gusi-music-local-1.0.45-release.apk"
"%TOOLS%\zipalign.exe" -p -f 4 "%UNSIGNED%" "%ALIGNED%"
if errorlevel 1 exit /b 1
call "%TOOLS%\apksigner.bat" sign --ks "%STORE_FILE%" --ks-key-alias "%KEY_ALIAS%" --ks-pass "pass:%STORE_PASS%" --key-pass "pass:%KEY_PASS%" --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true "%ALIGNED%"
if errorlevel 1 exit /b 1
move /Y "%ALIGNED%" "%SIGNED%" >nul
if errorlevel 1 exit /b 1
call "%TOOLS%\apksigner.bat" verify --verbose --print-certs "%SIGNED%"
if errorlevel 1 exit /b 1
"%TOOLS%\aapt.exe" dump badging "%SIGNED%" | findstr /C:"package:" /C:"sdkVersion:" /C:"targetSdkVersion:"
echo.
echo SIGNED_APK=%SIGNED%
if not exist "..\release" mkdir "..\release"
copy /Y "%SIGNED%" "..\release\gusi-music-latest.apk" >nul
if errorlevel 1 exit /b 1
node "..\tools\write-app-release.mjs" "..\release\gusi-music-latest.apk" 46 "1.0.45"
if errorlevel 1 exit /b 1
endlocal
