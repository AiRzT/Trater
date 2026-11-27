; makensis -DAPP_VERSION=1.0.1 -DPUBLISH_DIR=/path/to/win-x64-publish -DSETUP_EXE=/path/to/Trater-setup.exe installer/TraterSetup.nsi
Unicode true
!include "MUI2.nsh"
!include "x64.nsh"

!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Trater.Setup.x64"
!define APP_ICON "../src/LanTransfer.Native/Assets/app.ico"

!macro RemoveLegacyShortcuts
  Delete "$SMPROGRAMS\Trater (x64)\Trater.lnk"
  RMDir "$SMPROGRAMS\Trater (x64)"
  Delete "$DESKTOP\Trater (x64).lnk"
!macroend

Name "Trater"
OutFile "${SETUP_EXE}"
RequestExecutionLevel user
SetCompressor /SOLID lzma
VIProductVersion "${APP_VERSION}.0"
VIAddVersionKey "ProductName" "Trater"
VIAddVersionKey "ProductVersion" "${APP_VERSION}"
VIAddVersionKey "FileDescription" "Trater Setup for Windows x64"
VIAddVersionKey "FileVersion" "${APP_VERSION}.0"
VIAddVersionKey "CompanyName" "Trater"
VIAddVersionKey "LegalCopyright" ""

!define MUI_ICON "${APP_ICON}"
!define MUI_UNICON "${APP_ICON}"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "SimpChinese"

LangString Windows64Required ${LANG_ENGLISH} "Trater requires 64-bit Windows."
LangString Windows64Required ${LANG_SIMPCHINESE} "Trater 需要 64 位 Windows。"
LangString UninstallIncomplete ${LANG_ENGLISH} "Some Trater files could not be removed. Close Trater and run the uninstaller again."
LangString UninstallIncomplete ${LANG_SIMPCHINESE} "部分 Trater 文件未能删除。请关闭 Trater 后再次运行卸载程序。"

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "$(Windows64Required)" /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}

  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\Trater Setup"
  SetRegView 64
FunctionEnd

Section "Trater"
  SetShellVarContext current
  SetOutPath "$INSTDIR\app"
  File /r /x "*.pdb" "${PUBLISH_DIR}/*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  ; The MSI uses the Trater subfolder in the Start menu.
  CreateShortcut "$SMPROGRAMS\Trater.lnk" "$INSTDIR\app\Trater.exe"
  ReadRegDWORD $0 HKCU "Software\Trater" "desktopShortcut"
  ${If} $0 != 1
  ${AndIfNot} ${FileExists} "$DESKTOP\Trater.lnk"
    ClearErrors
    CreateShortcut "$DESKTOP\Trater.lnk" "$INSTDIR\app\Trater.exe"
    ${IfNot} ${Errors}
      WriteRegDWORD HKCU "${UNINSTALL_KEY}" "OwnsDesktopShortcut" 1
    ${EndIf}
  ${EndIf}
  !insertmacro RemoveLegacyShortcuts

  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayName" "Trater"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "Publisher" "Trater"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayIcon" '"$INSTDIR\app\Trater.exe",0'
  WriteRegStr HKCU "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNINSTALL_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoRepair" 1
SectionEnd

Function un.onInit
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\Trater Setup"
  SetRegView 64
FunctionEnd

Section "Uninstall"
  SetShellVarContext current
  SetOutPath "$TEMP"
  ${If} ${FileExists} "$INSTDIR\app\*.*"
    ClearErrors
    RMDir /r "$INSTDIR\app"
    ${If} ${Errors}
      MessageBox MB_OK|MB_ICONEXCLAMATION "$(UninstallIncomplete)" /SD IDOK
      SetErrorLevel 1
      Abort
    ${EndIf}
  ${EndIf}

  Delete "$SMPROGRAMS\Trater.lnk"
  ReadRegDWORD $0 HKCU "${UNINSTALL_KEY}" "OwnsDesktopShortcut"
  ReadRegDWORD $1 HKCU "Software\Trater" "desktopShortcut"
  ${If} $0 == 1
  ${AndIf} $1 != 1
    Delete "$DESKTOP\Trater.lnk"
  ${EndIf}
  !insertmacro RemoveLegacyShortcuts
  DeleteRegKey HKCU "${UNINSTALL_KEY}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
