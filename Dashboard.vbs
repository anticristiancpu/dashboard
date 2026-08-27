' ============================================================
'  Avvia la dashboard senza alcuna finestra visibile.
'  Doppio clic su questo file: parte il server e compare
'  l'icona nella barra delle applicazioni (vicino all'orologio).
'  L'argomento "boot" viene usato dall'avvio automatico di
'  Windows: in quel caso il browser non viene aperto.
' ============================================================
Option Explicit

Dim sh, fso, here, ps1, extra, cmd
Set sh  = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

here = fso.GetParentFolderName(WScript.ScriptFullName)
ps1  = fso.BuildPath(here, "dashboard-server.ps1")

extra = ""
If WScript.Arguments.Count > 0 Then
  If LCase(WScript.Arguments(0)) = "boot" Then extra = " -Boot"
End If

cmd = "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & ps1 & """" & extra

' 0 = finestra nascosta, False = non aspettare la fine del processo
sh.CurrentDirectory = here
sh.Run cmd, 0, False
