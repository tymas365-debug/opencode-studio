Option Explicit
' Stops the OpenCode Studio server on port 5273. The OpenCode service itself
' is left running, because other clients share it.

Dim shell
Set shell = CreateObject("WScript.Shell")
shell.Run "powershell -NoProfile -WindowStyle Hidden -Command ""Get-NetTCPConnection -LocalPort 5273 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }""", 0, True
