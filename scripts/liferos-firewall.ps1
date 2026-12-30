# LiferOS's firewall rules, tidied. Run in PowerShell as administrator:
#   powershell -ExecutionPolicy Bypass -File <this file>            (shows what it would do)
#   powershell -ExecutionPolicy Bypass -File <this file> -Apply     (does it)
#
# - LiferOS (the installed app, release builds and Electron in development) may accept connections on Private
#   networks only, so nobody on a café's Wi-Fi reaches it.
# - Copies made by tests under %TEMP% lose their rules (they're gone or throwaway).
# - The Business's and Automation's Node.js lose theirs: they listen on 127.0.0.1 and need no rule at all.
#
# Set your home network to Private first (Windows Settings -> Network & internet -> Ethernet -> Private network),
# or LiferCompanion can't reach the computer at home once LiferOS is Private-only.
param([switch]$Apply)

$elevated = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if ($Apply -and -not $elevated) { Write-Host 'Run this as administrator to apply it.' -ForegroundColor Yellow; exit 1 }

$temp = [IO.Path]::GetFullPath($env:TEMP).ToLower()
$filters = Get-NetFirewallApplicationFilter | Where-Object { $_.Program -match 'liferos|\\electron\\dist\\electron\.exe$' }
foreach ($filter in $filters) {
    $program = $filter.Program.ToLower()
    $rule = $filter | Get-NetFirewallRule
    if ($rule.Direction -ne 'Inbound' -or $rule.Action -ne 'Allow') { continue }
    $isTempCopy = $program.StartsWith($temp + '\liferos-')
    $isPartNode = $program -match '\\parts\\(business|automation)\\node\\node\.exe$'
    $isLiferos = $program -match '\\liferos\.exe$' -or ($program -match '\\electron\\dist\\electron\.exe$' -and $program -match 'liferos')
    if ($isTempCopy -or $isPartNode) {
        Write-Host "remove   $($rule.Profile)  $program"
        if ($Apply) { $rule | Remove-NetFirewallRule }
    } elseif ($isLiferos -and $rule.Profile -ne 'Private') {
        Write-Host "private  ($($rule.Profile) -> Private)  $program"
        if ($Apply) { $rule | Set-NetFirewallRule -Profile Private }
    }
}
if (-not $Apply) { Write-Host "`nNothing changed. Run again with -Apply, as administrator, to do it." }
