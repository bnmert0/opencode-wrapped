@echo off
setlocal EnableExtensions
chcp 65001 >nul 2>nul
cd /d "%~dp0"

echo.
echo ==========================================
echo   OpenCode Wrapped
echo ==========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [HATA] Node.js bulunamadi.
  echo.
  echo Node.js 22 veya ustunu kurun:
  echo   https://nodejs.org/
  echo.
  echo Kurulumdan sonra bu dosyayi tekrar calistirin.
  echo.
  pause
  exit /b 1
)

for /f "tokens=*" %%v in ('node --version') do set NODEVER=%%v
echo Node.js surumu: %NODEVER%
echo.

echo Wrapped hazirlaniyor...
echo.
node "%~dp0scripts\wrapped.mjs" %*
set EXITCODE=%ERRORLEVEL%

echo.
if not "%EXITCODE%"=="0" (
  echo [HATA] Islem tamamlanamadi.
  echo.
  echo Olas? nedenler:
  echo - Node.js surumu 22+ olmayabilir (node --version)
  echo - OpenCode hic kullanilmamis olabilir
  echo - Bu yil icin kayit bulunamayabilir (ornegin: calistir.bat -- --year 2025)
  echo.
  pause
  exit /b %EXITCODE%
)

echo Tamamlandi.
echo Cikti klasoru: %USERPROFILE%\opencode-wrapped
echo Tarayici otomatik acilmazsa HTML dosyasini cift tiklayip acabilirsiniz.
echo.
pause
