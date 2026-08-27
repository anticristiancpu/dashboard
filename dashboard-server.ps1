# ============================================================
#  Dashboard - server locale + icona nella barra delle applicazioni
#
#  Avvio normale (nessuna finestra):  doppio clic su Dashboard.vbs
#  Avvio con log a schermo (debug):   powershell -File dashboard-server.ps1 -NoTray
#
#  Nessuna dipendenza esterna: il server e' un TcpListener su localhost.
# ============================================================
param(
  [int]$Port = 8787,
  [switch]$Boot,      # avviato da Windows: non aprire il browser
  [switch]$NoTray     # modalita' debug: niente icona, log in console
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Definition
$rootFull = [IO.Path]::GetFullPath($root)
$url  = "http://localhost:$Port/"

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

# ---------- avvio del server ----------
$listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $Port)
try{
  $listener.Start()
}catch{
  if(-not $NoTray){
    [System.Windows.Forms.MessageBox]::Show(
      "La dashboard risulta gia' in esecuzione (porta $Port occupata).`r`nApro il browser sulla pagina esistente.",
      'Dashboard', 'OK', 'Information') | Out-Null
    Start-Process $url
  }else{
    Write-Host "Porta $Port gia' occupata."
  }
  exit
}

$mime = @{
  '.html'='text/html; charset=utf-8'; '.htm'='text/html; charset=utf-8'
  '.css' ='text/css; charset=utf-8';  '.js' ='application/javascript; charset=utf-8'
  '.json'='application/json; charset=utf-8'; '.txt'='text/plain; charset=utf-8'
  '.png' ='image/png';  '.jpg'='image/jpeg'; '.jpeg'='image/jpeg'; '.gif'='image/gif'
  '.svg' ='image/svg+xml'; '.webp'='image/webp'; '.ico'='image/x-icon'
  '.woff'='font/woff'; '.woff2'='font/woff2'; '.ttf'='font/ttf'
}

function Write-Http($stream, [string]$status, [string]$type, [byte[]]$body){
  $head = "HTTP/1.1 $status`r`n" +
          "Content-Type: $type`r`n" +
          "Content-Length: $($body.Length)`r`n" +
          "Cache-Control: no-cache`r`n" +
          "Connection: close`r`n`r`n"
  $hb = [Text.Encoding]::ASCII.GetBytes($head)
  $stream.Write($hb, 0, $hb.Length)
  if($body.Length -gt 0){ $stream.Write($body, 0, $body.Length) }
  $stream.Flush()
}

function Serve-Client($client){
  $client.ReceiveTimeout = 3000
  $stream = $client.GetStream()
  $buf = New-Object byte[] 8192
  $n = $stream.Read($buf, 0, $buf.Length)
  if($n -le 0){ return }
  $line = ([Text.Encoding]::ASCII.GetString($buf, 0, $n) -split "`r`n")[0]
  $parts = $line -split ' '
  if($parts.Count -lt 2){ return }
  $path = $parts[1]

  $rel = ($path -split '\?')[0]
  try{ $rel = [System.Uri]::UnescapeDataString($rel) }catch{}
  if($rel -eq '/' -or $rel -eq ''){ $rel = '/index.html' }

  $target = [IO.Path]::GetFullPath((Join-Path $rootFull ($rel.TrimStart('/') -replace '/', '\')))
  if(-not $target.StartsWith($rootFull, [StringComparison]::OrdinalIgnoreCase)){
    Write-Http $stream '403 Forbidden' 'text/plain' ([Text.Encoding]::UTF8.GetBytes('403'))
    return
  }
  if(Test-Path -LiteralPath $target -PathType Leaf){
    $ext = [IO.Path]::GetExtension($target).ToLower()
    $type = if($mime.ContainsKey($ext)){ $mime[$ext] }else{ 'application/octet-stream' }
    Write-Http $stream '200 OK' $type ([IO.File]::ReadAllBytes($target))
    if($NoTray){ Write-Host "200 $rel" }
  }else{
    Write-Http $stream '404 Not Found' 'text/plain; charset=utf-8' ([Text.Encoding]::UTF8.GetBytes('404 - file non trovato'))
    if($NoTray){ Write-Host "404 $rel" }
  }
}

# ---------- avvio automatico con Windows ----------
$runKey  = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$runName = 'Dashboard'
$vbs     = Join-Path $root 'Dashboard.vbs'
$runCmd  = "wscript.exe `"$vbs`" boot"

function Test-AutoStart{
  $v = (Get-ItemProperty -Path $runKey -Name $runName -ErrorAction SilentlyContinue).$runName
  return ($null -ne $v)
}
function Set-AutoStart([bool]$on){
  if($on){ New-ItemProperty -Path $runKey -Name $runName -Value $runCmd -PropertyType String -Force | Out-Null }
  else   { Remove-ItemProperty -Path $runKey -Name $runName -ErrorAction SilentlyContinue }
}

# ---------- icona nella barra delle applicazioni ----------
$script:running = $true

function New-TrayIcon{
  $bmp = New-Object System.Drawing.Bitmap 32, 32
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $bg = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 78, 108, 240))
  $g.FillEllipse($bg, 1, 1, 30, 30)
  # quattro riquadri: richiama la griglia della dashboard
  $fg = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)
  $g.FillRectangle($fg,  9,  9, 6, 6)
  $g.FillRectangle($fg, 17,  9, 6, 6)
  $g.FillRectangle($fg,  9, 17, 6, 6)
  $g.FillRectangle($fg, 17, 17, 6, 6)
  $g.Dispose()
  $h = $bmp.GetHicon()
  return [System.Drawing.Icon]::FromHandle($h)
}

if($NoTray){
  Write-Host "Dashboard in ascolto su $url  (CTRL+C per fermare)"
}else{
  $tray = New-Object System.Windows.Forms.NotifyIcon
  $tray.Icon = New-TrayIcon
  $tray.Text = "Dashboard attiva - $url"
  $tray.Visible = $true

  $menu = New-Object System.Windows.Forms.ContextMenuStrip

  $miState = New-Object System.Windows.Forms.ToolStripMenuItem("Attiva su localhost:$Port")
  $miState.Enabled = $false
  $menu.Items.Add($miState) | Out-Null
  $menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator)) | Out-Null

  $miOpen = New-Object System.Windows.Forms.ToolStripMenuItem('Apri la dashboard')
  $miOpen.Font = New-Object System.Drawing.Font($menu.Font, [System.Drawing.FontStyle]::Bold)
  $miOpen.add_Click({ Start-Process $url })
  $menu.Items.Add($miOpen) | Out-Null

  $miFolder = New-Object System.Windows.Forms.ToolStripMenuItem('Apri la cartella')
  $miFolder.add_Click({ Start-Process explorer.exe $root })
  $menu.Items.Add($miFolder) | Out-Null

  $menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator)) | Out-Null

  $miBoot = New-Object System.Windows.Forms.ToolStripMenuItem('Avvia con Windows')
  $miBoot.CheckOnClick = $true
  $miBoot.Checked = Test-AutoStart
  $miBoot.add_Click({
    Set-AutoStart $miBoot.Checked
    $msg = if($miBoot.Checked){ 'La dashboard verra' + [char]39 + ' avviata a ogni accensione.' }
           else{ 'Avvio automatico disattivato.' }
    $tray.ShowBalloonTip(2500, 'Dashboard', $msg, [System.Windows.Forms.ToolTipIcon]::Info)
  })
  $menu.Items.Add($miBoot) | Out-Null

  $menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator)) | Out-Null

  $miExit = New-Object System.Windows.Forms.ToolStripMenuItem('Chiudi la dashboard')
  $miExit.add_Click({ $script:running = $false })
  $menu.Items.Add($miExit) | Out-Null

  $tray.ContextMenuStrip = $menu
  $tray.add_MouseDoubleClick({ Start-Process $url })

  if(-not $Boot){
    $tray.ShowBalloonTip(2500, 'Dashboard attiva', "In ascolto su localhost:$Port", [System.Windows.Forms.ToolTipIcon]::Info)
  }
}

if(-not $Boot -and -not $NoTray){ Start-Process $url }

# ---------- ciclo principale ----------
try{
  while($script:running){
    if($listener.Pending()){
      $client = $listener.AcceptTcpClient()
      try{ Serve-Client $client }catch{}
      try{ $client.Close() }catch{}
    }else{
      if(-not $NoTray){ [System.Windows.Forms.Application]::DoEvents() }
      Start-Sleep -Milliseconds 15
    }
  }
}finally{
  try{ $listener.Stop() }catch{}
  if(-not $NoTray){ $tray.Visible = $false; $tray.Dispose() }
}
