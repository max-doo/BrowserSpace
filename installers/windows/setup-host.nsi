Unicode True
RequestExecutionLevel user

!include "MUI2.nsh"

!ifndef SETUP_EXTENSION_ID
  !define SETUP_EXTENSION_ID "gpoahokcbbpjnbmggoblbnpoflalambn"
!endif

Name "BrowserSpace Local Host"
OutFile "${SETUP_OUTPUT}"
InstallDir "$LOCALAPPDATA\BrowserSpace"
SetCompressor /SOLID lzma
ShowInstDetails show

!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TEXT "此安装包只安装 BrowserSpace 本地服务，不会安装、解压或修改 Chrome 扩展。$\r$\n$\r$\n使用前请先在 Chrome 应用商店安装 BrowserSpace 扩展，否则本地服务不会被任何扩展调用。"
!define MUI_FINISHPAGE_TEXT "本地服务已安装，并已注册到扩展 ID：$\r$\n${SETUP_EXTENSION_ID}$\r$\n$\r$\n请回到 Chrome 重新打开 BrowserSpace 侧栏，「应用管理」中的连接错误应自动消失。"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_LANGUAGE "SimpChinese"

Section "BrowserSpace Local Host"
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File "install.ps1"
  File "..\..\dist\native-host\workspace-local-host.exe"
  ${If} ${Errors}
    DetailPrint "无法解压本地服务安装文件。"
    SetErrorLevel 1
    Abort
  ${EndIf}

  nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\install.ps1" -ExtensionId "${SETUP_EXTENSION_ID}" -HostBinary "$PLUGINSDIR\workspace-local-host.exe"'
  Pop $0
  Pop $1
  ${If} $0 != "0"
    FileOpen $9 "$TEMP\BrowserSpace-LocalHost-install.log" w
    FileWrite $9 "exit=$0$\r$\n$1"
    FileClose $9
    DetailPrint "$1"
    DetailPrint "本地服务安装失败。"
    SetErrorLevel 1
    Abort
  ${EndIf}
SectionEnd
