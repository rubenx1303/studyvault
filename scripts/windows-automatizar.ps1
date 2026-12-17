# `npm run windows:automatizar` — deja StudyVault funcionando solo en Windows:
#   • Tarea «StudyVault - Resumen diario»: a las 21:00, al iniciar sesión y al despertar el PC
#     (solo envía si el resumen de ese día no se ha enviado ya: npm run daily:if-due).
#   • Acceso directo en la carpeta Inicio: arranca el servidor oculto al iniciar sesión.
# `npm run windows:automatizar -- -Quitar` deshace ambas cosas.
param([switch]$Quitar)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$home2 = if ($env:STUDYVAULT_HOME) { $env:STUDYVAULT_HOME } else { Join-Path $env:LOCALAPPDATA 'StudyVault' }
$log = Join-Path $home2 'daily.log'
$tarea = 'StudyVault - Resumen diario'
$atajo = Join-Path ([Environment]::GetFolderPath('Startup')) 'StudyVault (servidor).lnk'

if ($Quitar) {
  Unregister-ScheduledTask -TaskName $tarea -Confirm:$false -ErrorAction SilentlyContinue
  Remove-Item $atajo -ErrorAction SilentlyContinue
  Write-Host 'Automatización de StudyVault eliminada.'
  return
}

New-Item -ItemType Directory -Force $home2 | Out-Null
$sid = ([System.Security.Principal.WindowsIdentity]::GetCurrent()).User.Value
$inicio = (Get-Date).Date.AddHours(21).ToString('yyyy-MM-ddTHH:mm:ss')
$xml = @"
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.3" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>Resumen diario de StudyVault: sincroniza el campus (solo lectura), procesa videoclases y genera el resumen. A las 21:00, al iniciar sesión y al despertar el PC; solo si el de hoy no se ha enviado.</Description></RegistrationInfo>
  <Principals><Principal id="Author"><UserId>$sid</UserId><LogonType>InteractiveToken</LogonType></Principal></Principals>
  <Settings>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <ExecutionTimeLimit>PT2H</ExecutionTimeLimit>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <StartWhenAvailable>true</StartWhenAvailable>
    <WakeToRun>true</WakeToRun>
  </Settings>
  <Triggers>
    <CalendarTrigger><StartBoundary>$inicio</StartBoundary><ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay></CalendarTrigger>
    <LogonTrigger><UserId>$sid</UserId><Delay>PT3M</Delay></LogonTrigger>
    <EventTrigger><Delay>PT2M</Delay><Subscription>&lt;QueryList&gt;&lt;Query Id="0" Path="System"&gt;&lt;Select Path="System"&gt;*[System[Provider[@Name='Microsoft-Windows-Power-Troubleshooter'] and EventID=1]]&lt;/Select&gt;&lt;/Query&gt;&lt;/QueryList&gt;</Subscription></EventTrigger>
  </Triggers>
  <Actions Context="Author"><Exec><Command>cmd.exe</Command><Arguments>/c cd /d "$repo" &amp;&amp; npm run daily:if-due &gt;&gt; "$log" 2&gt;&amp;1</Arguments><WorkingDirectory>$repo</WorkingDirectory></Exec></Actions>
</Task>
"@
Register-ScheduledTask -TaskName $tarea -Xml $xml -Force | Out-Null
Write-Host "✓ Tarea programada «$tarea» (21:00, al iniciar sesión y al despertar)."

$s = (New-Object -ComObject WScript.Shell).CreateShortcut($atajo)
$s.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
$s.Arguments = '"' + (Join-Path $repo 'scripts\servidor-oculto.vbs') + '"'
$s.WorkingDirectory = $repo
$s.Description = 'Arranca StudyVault oculto al iniciar sesión'
$s.Save()
Write-Host '✓ StudyVault arrancará oculto al iniciar sesión (carpeta Inicio).'
Write-Host 'Para deshacerlo: npm run windows:automatizar -- -Quitar'
