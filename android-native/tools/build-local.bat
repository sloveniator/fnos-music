@echo off
setlocal
cd /d "%~dp0.."
if "%JAVA_HOME%"=="" (
  echo [ERROR] JAVA_HOME is not set. Please set JDK 17 path.
  exit /b 1
)
if "%ANDROID_HOME%"=="" set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
call gradlew.bat testDebugUnitTest assembleDebug assembleRelease --no-daemon --console=plain
if errorlevel 1 exit /b 1
echo.
echo APK_DEBUG=app\build\outputs\apk\debug\app-debug.apk
echo APK_RELEASE_UNSIGNED=app\build\outputs\apk\release\app-release-unsigned.apk
endlocal
