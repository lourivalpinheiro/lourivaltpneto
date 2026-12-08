' Inicia o sincronizador do painel sem abrir janela (usado pela tarefa agendada do Windows).
Set fso = CreateObject("Scripting.FileSystemObject")
pasta = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = pasta
sh.Run "node scripts\sincronizar.mjs --vigiar", 0, False
