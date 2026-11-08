Unicode True
RequestExecutionLevel user

!include "MUI2.nsh"
!include "LogicLib.nsh"

Name "BrowserSpace"
OutFile "${SETUP_OUTPUT}"
InstallDir "$LOCALAPPDATA\BrowserSpace\ChromeExtension"
SetCompressor /SOLID lzma
ShowInstDetails show

!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TEXT "此安装包会安装 BrowserSpace 本地组件并解压 Chrome 扩展。安装完成后，需要在 Chrome 的扩展程序页面开启开发者模式，手动加载扩展目录。"
!define MUI_FINISHPAGE_TEXT "本地组件已安装。请在 Chrome 打开 chrome://extensions，开启开发者模式，点击「加载已解压的扩展程序」，然后选择以下目录：$\r$\n$\r$\n$INSTDIR"
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "打开扩展目录"
!define MUI_FINISHPAGE_RUN_FUNCTION OpenExtensionDirectory

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_LANGUAGE "SimpChinese"

Section "BrowserSpace"
  InitPluginsDir
  ClearErrors
  SetOutPath "$INSTDIR"
  File /r "..\..\dist\extension\*"
  SetOutPath "$PLUGINSDIR"
  File "install.ps1"
  File "..\..\dist\native-host\workspace-local-host.exe"
  ${If} ${Errors}
    DetailPrint "无法解压 BrowserSpace 安装文件。"
    SetErrorLevel 1
    Abort
  ${EndIf}

  nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\install.ps1" -ExtensionDirectory "$INSTDIR" -HostBinary "$PLUGINSDIR\workspace-local-host.exe"'
  Pop $0
  Pop $1
  ${If} $0 != "0"
    DetailPrint "$1"
    DetailPrint "本地组件安装失败。"
    SetErrorLevel 1
    Abort
  ${EndIf}
SectionEnd

Function OpenExtensionDirectory
  ExecShell "open" "$INSTDIR"
FunctionEnd
