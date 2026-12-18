@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>&1
if not errorlevel 1 (
  node.exe tools\refresh.mjs
) else (
  powershell.exe -NoProfile -Command "$runtime = Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' | Sort-Object Version -Descending | Select-Object -First 1; if (!$runtime) { throw 'Install Node.js 24 to refresh games.' }; $node = Get-ChildItem -LiteralPath $runtime.InstallLocation -Filter node.exe -Recurse | Where-Object { $_.FullName -like '*\node\bin\node.exe' } | Select-Object -First 1; if (!$node) { throw 'Install Node.js 24 to refresh games.' }; & $node.FullName tools/refresh.mjs; exit $LASTEXITCODE"
)
if errorlevel 1 echo Refresh failed. Check the messages above.
pause
