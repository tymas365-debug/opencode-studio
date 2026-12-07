Option Explicit
' Launches OpenCode Studio: starts the local server if it is not running,
' then opens it in the default browser. Runs without a console window.

Dim shell, fso, url, dir, i

Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

url = "http://127.0.0.1:5273/"
dir = fso.GetParentFolderName(WScript.ScriptFullName)

If Not IsUp(url) Then
  shell.CurrentDirectory = dir
  shell.Run "cmd /c node server.mjs", 0, False
  For i = 1 To 48
    WScript.Sleep 250
    If IsUp(url) Then Exit For
  Next
End If

shell.Run url, 1, False

Function IsUp(target)
  Dim http
  IsUp = False
  On Error Resume Next
  Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  http.setTimeouts 300, 300, 600, 1200
  http.open "GET", target, False
  http.send
  If Err.Number = 0 Then
    If http.status >= 200 And http.status < 500 Then IsUp = True
  End If
  Err.Clear
  On Error GoTo 0
End Function
