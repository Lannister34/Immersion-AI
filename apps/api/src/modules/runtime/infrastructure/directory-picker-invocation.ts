import { PathPickerUnsupportedError } from '../application/runtime-errors.js';
import type { PickerTool } from './directory-picker-outcome.js';
import { PowerShellScript } from './powershell-script.js';

export interface PickerInvocation {
  readonly args: readonly string[];
  readonly command: PickerTool;
  readonly input: string;
}

const WINDOWS_PICKER_SCRIPT = PowerShellScript.constant`Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class ImmersionForeground {
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, IntPtr processId);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  public static void Claim(IntPtr hWnd) {
    uint foregroundThread = GetWindowThreadProcessId(GetForegroundWindow(), IntPtr.Zero);
    uint currentThread = GetCurrentThreadId();
    AttachThreadInput(foregroundThread, currentThread, true);
    BringWindowToTop(hWnd);
    SetForegroundWindow(hWnd);
    AttachThreadInput(foregroundThread, currentThread, false);
  }
}
"@
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.ShowInTaskbar = $false
$owner.FormBorderStyle = 'None'
$owner.Size = New-Object System.Drawing.Size(1, 1)
$owner.StartPosition = 'Manual'
$owner.Location = New-Object System.Drawing.Point(-4000, -4000)
$owner.Show()
[ImmersionForeground]::Claim($owner.Handle)
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
if ($ImmersionInput) { $dialog.SelectedPath = $ImmersionInput }
$result = $dialog.ShowDialog($owner)
$owner.Close()
@{ path = if ($result -eq 'OK') { $dialog.SelectedPath } else { $null } } | ConvertTo-Json -Compress
`;

const MAC_PICKER_SCRIPT = ['-e', 'POSIX path of (choose folder)'];
const MAC_PICKER_SCRIPT_AT_LOCATION = [
  '-e',
  'on run argv',
  '-e',
  'return POSIX path of (choose folder default location POSIX file (last item of argv))',
  '-e',
  'end run',
];

function buildMacPickerInvocation(initialPath: string): PickerInvocation {
  return {
    args: initialPath ? [...MAC_PICKER_SCRIPT_AT_LOCATION, '--', initialPath] : MAC_PICKER_SCRIPT,
    command: 'osascript',
    input: '',
  };
}

function buildLinuxPickerInvocation(initialPath: string): PickerInvocation {
  const args = ['--file-selection', '--directory'];

  if (initialPath) {
    args.push(`--filename=${initialPath.endsWith('/') ? initialPath : `${initialPath}/`}`);
  }

  return { args, command: 'zenity', input: '' };
}

export function buildPickerInvocation(platform: NodeJS.Platform, initialPath: string): PickerInvocation {
  if (platform === 'win32') {
    return WINDOWS_PICKER_SCRIPT.invocation(initialPath);
  }

  if (platform === 'darwin') {
    return buildMacPickerInvocation(initialPath);
  }

  if (platform === 'linux') {
    return buildLinuxPickerInvocation(initialPath);
  }

  throw new PathPickerUnsupportedError();
}
