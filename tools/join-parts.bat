@echo off
rem join-parts.bat — يجمع أجزاء كل حلقة في ملف واحد (ويندوز)
rem ضع هذا الملف داخل مجلد الأجزاء ثم شغّله بالنقر المزدوج.
rem الأسماء المتوقعة: S01E01 - part 1 of 7 [720p].mp4
rem لا يحذف هذا الملف الأجزاء الأصلية، ولا يعيد بناء ملف موجود بالفعل.
setlocal enabledelayedexpansion
chcp 65001 >nul
cd /d "%~dp0"

set "found_any=0"
for %%A in ("* - part 1 of *") do call :join "%%~nxA"
if "%found_any%"=="0" echo لا توجد ملفات أجزاء في هذا المجلد.
echo.
pause
exit /b 0

:join
set "one=%~1"
rem نفصل الاسم عند " - part 1 of " لنحصل على اسم الحلقة وما بعده
set "tmp=!one: - part 1 of =|!"
if "!tmp!"=="!one!" exit /b 0
for /f "tokens=1,2 delims=|" %%X in ("!tmp!") do (
  set "base=%%X"
  set "after=%%Y"
)
rem after = "7 [720p].mp4"  ->  العدد 7 والذيل [720p].mp4
for /f "tokens=1,* delims= " %%P in ("!after!") do (
  set "total=%%P"
  set "tail=%%Q"
)
set /a total+=0 2>nul
if !total! LSS 2 exit /b 0
set "found_any=1"

rem الاسم الناتج: "... - joined [720p].mp4"
if defined tail (
  set "out=!base! - joined !tail!"
  set "ptail= !tail!"
) else (
  for %%E in ("!one!") do set "out=!base! - joined%%~xE"
  for %%E in ("!one!") do set "ptail=%%~xE"
)
if exist "!out!" (
  echo موجود بالفعل: !out!
  exit /b 0
)

rem نتأكد إن كل الأجزاء موجودة قبل ما نبدأ
for /L %%I in (1,1,!total!) do (
  if not exist "!base! - part %%I of !total!!ptail!" (
    echo تخطّيت !base!: الجزء %%I غير موجود
    exit /b 0
  )
)

where ffmpeg >nul 2>nul
if errorlevel 1 goto :bytes

rem ffmpeg يدمج بدون إعادة ترميز
set "list=%TEMP%\join-parts-%RANDOM%.txt"
if exist "!list!" del "!list!"
rem ffmpeg يقرأ المسارات نسبةً لمكان القائمة، فنكتب مسارًا كاملًا
for /L %%I in (1,1,!total!) do echo file '%CD%\!base! - part %%I of !total!!ptail!'>>"!list!"
ffmpeg -hide_banner -loglevel error -f concat -safe 0 -i "!list!" -c copy "!out!"
del "!list!" >nul 2>nul
if exist "!out!" (
  echo تم: !out! ^(!total! أجزاء^)
) else (
  echo فشل دمج !base!. جرّب تشغيل الأجزاء يدويًا.
)
exit /b 0

:bytes
rem بدون ffmpeg: دمج بايتي، وينجح فقط مع الأجزاء المقسومة بايتًا
set "args="
for /L %%I in (1,1,!total!) do set "args=!args!+"!base! - part %%I of !total!!ptail!"
copy /b !args! "!out!" >nul
if exist "!out!" (
  echo تم: !out! ^(!total! أجزاء، دمج بايتي^) — نزّل ffmpeg لنتيجة أضمن
) else (
  echo فشل دمج !base!.
)
exit /b 0
