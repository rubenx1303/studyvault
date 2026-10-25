' Lanza scripts\servidor.cmd sin ventana (acceso directo en la carpeta Inicio de Windows, al iniciar sesión).
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
CreateObject("WScript.Shell").Run "cmd.exe /c """ & dir & "\servidor.cmd""", 0, False
