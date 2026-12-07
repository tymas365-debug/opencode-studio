param([string]$Action = "status", [string]$OutFile = "")

[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$OutputEncoding = [System.Text.Encoding]::UTF8

# Enumerates top-level windows of the OpenCode desktop process and can minimize,
# hide or restore them. Hidden windows keep their handle, so "show" works even
# after "hide" (Process.MainWindowHandle would return 0 for those).

Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class WinScan {
  delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr lParam);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hWnd, StringBuilder s, int max);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr hWnd, uint cmd);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);

  public static List<IntPtr> MainWindows(uint pid) {
    var list = new List<IntPtr>();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      uint p;
      GetWindowThreadProcessId(h, out p);
      if (p != pid) return true;
      if (GetWindow(h, 4) != IntPtr.Zero) return true;        // GW_OWNER: owned windows and dialogs
      if (GetWindowTextLength(h) == 0) return true;            // no title -> not the main window
      list.Add(h);
      return true;
    }, IntPtr.Zero);
    return list;
  }

  public static string Title(IntPtr h) {
    var sb = new StringBuilder(512);
    GetWindowText(h, sb, 512);
    return sb.ToString();
  }
}
"@

$targets = Get-Process -Name OpenCode -ErrorAction SilentlyContinue
$result = @()

foreach ($process in $targets) {
  foreach ($handle in [WinScan]::MainWindows([uint32]$process.Id)) {
    switch ($Action) {
      "minimize" { [WinScan]::ShowWindow($handle, 6) | Out-Null }
      "hide"     { [WinScan]::ShowWindow($handle, 0) | Out-Null }
      "show"     { [WinScan]::ShowWindow($handle, 9) | Out-Null; [WinScan]::SetForegroundWindow($handle) | Out-Null }
    }
    $result += [pscustomobject]@{
      pid       = $process.Id
      handle    = $handle.ToInt64()
      title     = [WinScan]::Title($handle)
      visible   = [WinScan]::IsWindowVisible($handle)
      minimized = [WinScan]::IsIconic($handle)
    }
  }
}

$json = if ($result.Count -eq 0) { "[]" } else { ConvertTo-Json -InputObject @($result) -Compress -Depth 3 }

if ($OutFile -ne "") {
  [System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding $false))
} else {
  $json
}
