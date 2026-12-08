# Cria a tarefa do Windows que deixa o sincronizador do painel rodando sempre que você entra no PC
# (sem janela). Rode uma vez:  powershell -ExecutionPolicy Bypass -File painel\scripts\instalar-sincronizador.ps1
$vbs = Join-Path $PSScriptRoot "sincronizar-oculto.vbs"
$acao = New-ScheduledTaskAction -Execute "wscript.exe" -Argument "`"$vbs`""
$gatilho = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$conf = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 5)
Register-ScheduledTask -TaskName "Painel lourivaltpneto - sincronizar" -Action $acao -Trigger $gatilho -Settings $conf `
  -Description "Liga as pastas locais ao painel na nuvem e executa os pedidos do painel." -Force | Out-Null
Start-ScheduledTask -TaskName "Painel lourivaltpneto - sincronizar"
Write-Host "Sincronizador instalado e iniciado. Log em logs\sincronizar.log"
