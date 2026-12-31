; Personalização do instalador padrão do Tauri. A janela que a pessoa vê é installer/Setup.cs;
; este pacote roda em silêncio com as opções abaixo:
;
;   /EMFFMPEG=1|0  /EMWHISPER=1|0  /EMAULAS=1|0  /EMGRAVADOR=1|0  /EMDESKTOP=1|0   o que instalar (padrão: tudo)
;   /EMMEDIA="<pasta>"                              onde ficam FFmpeg e Whisper
;   /EMRESULT="<arquivo.ini>"                       recebe Status=ok quando tudo terminou
;   /EMDELETEAPPDATA=1                              (desinstalador) apaga também as preferências
;
; build-installer.ps1 deixa os arquivos em src-tauri\resources antes de compilar.

!include LogicLib.nsh
!include FileFunc.nsh

!define EM_RESOURCES "${__FILEDIR__}\..\resources"
!define EM_LEGACY_DATA "Edit Master"

; Um arquivo bloqueado interrompe a instalação em vez de deixar uma versão misturada.
AllowSkipFiles off

Var EM_Ffmpeg
Var EM_Whisper
Var EM_Aulas
Var EM_Gravador
Var EM_Desktop
Var EM_MediaRoot
Var EM_OldMediaRoot
Var EM_Result

; Lê uma opção da linha de comando ou usa o valor padrão.
!macro EM_ReadOption OUTPUT NAME DEFAULT
  ClearErrors
  ${GetParameters} $R8
  ${GetOptions} $R8 "${NAME}" ${OUTPUT}
  ${If} ${Errors}
    StrCpy ${OUTPUT} "${DEFAULT}"
  ${EndIf}
  ClearErrors
!macroend

; Pasta atual das ferramentas, inclusive a registrada pela versão Alpha em ProgramData.
!macro EM_ReadMediaRoot OUTPUT
  ReadINIStr ${OUTPUT} "$INSTDIR\media-tools.ini" "MediaTools" "Path"
  ${If} ${OUTPUT} == ""
    ReadEnvStr $R8 "ProgramData"
    ReadINIStr ${OUTPUT} "$R8\${EM_LEGACY_DATA}\MediaTools.ini" "MediaTools" "Path"
  ${EndIf}
  ${If} ${OUTPUT} == ""
    StrCpy ${OUTPUT} "$INSTDIR\resources"
  ${EndIf}
  ClearErrors
!macroend

; Remove só as pastas criadas por este instalador. Um caminho estranho no .ini é ignorado.
!macro EM_RemoveMediaTools ROOT
  StrCpy $R8 "${ROOT}" "" -11
  ${If} $R8 == "\MediaTools"
  ${OrIf} "${ROOT}" == "$INSTDIR\resources"
    RMDir /r "${ROOT}\ffmpeg"
    RMDir /r "${ROOT}\whisper"
    RMDir "${ROOT}"
    ${If} $R8 == "\MediaTools"
      ${GetParent} "${ROOT}" $R8
      RMDir "$R8"
    ${EndIf}
  ${EndIf}
  ClearErrors
!macroend

; Restos da versão Alpha guardados fora da pasta do aplicativo.
!macro EM_RemoveLegacyData
  ReadEnvStr $R8 "ProgramData"
  ${If} $R8 != ""
    Delete "$R8\${EM_LEGACY_DATA}\EditMasterUninstaller.exe"
    Delete "$R8\${EM_LEGACY_DATA}\MediaTools.ini"
    RMDir "$R8\${EM_LEGACY_DATA}"
  ${EndIf}
  ClearErrors
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro EM_ReadOption $EM_Ffmpeg "/EMFFMPEG=" "1"
  !insertmacro EM_ReadOption $EM_Whisper "/EMWHISPER=" "1"
  !insertmacro EM_ReadOption $EM_Aulas "/EMAULAS=" "1"
  !insertmacro EM_ReadOption $EM_Gravador "/EMGRAVADOR=" "1"
  !insertmacro EM_ReadOption $EM_Desktop "/EMDESKTOP=" "1"
  !insertmacro EM_ReadOption $EM_MediaRoot "/EMMEDIA=" "$INSTDIR\resources"
  !insertmacro EM_ReadOption $EM_Result "/EMRESULT=" ""
  !insertmacro EM_ReadMediaRoot $EM_OldMediaRoot
  ; O modelo do Tauri cria os dois atalhos juntos; sem o da área de trabalho, o do menu
  ; Iniciar é criado no fim (NSIS_HOOK_POSTINSTALL).
  ${If} $EM_Desktop != "1"
    StrCpy $NoShortcutMode 1
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; Ferramentas de mídia. A pasta anterior sai antes para não misturar versões.
  !insertmacro EM_RemoveMediaTools "$EM_OldMediaRoot"
  !insertmacro EM_RemoveMediaTools "$EM_MediaRoot"
  !if /FileExists "${EM_RESOURCES}\ffmpeg\ffmpeg.exe"
    ${If} $EM_Ffmpeg == "1"
      SetOutPath "$EM_MediaRoot\ffmpeg"
      File "${EM_RESOURCES}\ffmpeg\*.*"
    ${EndIf}
  !endif
  !if /FileExists "${EM_RESOURCES}\whisper\whisper-cli.exe"
    ${If} $EM_Whisper == "1"
      SetOutPath "$EM_MediaRoot\whisper"
      File "${EM_RESOURCES}\whisper\*.*"
    ${EndIf}
    ; O programa do Whisper é pequeno e vai sempre: assim o editor instala o Whisper depois
    ; baixando só o modelo.
    SetOutPath "$INSTDIR\componentes"
    File "${EM_RESOURCES}\whisper\whisper-cli.exe"
  !endif
  ; As aulas chegam com o editor. Quem não quer fica sem elas e pode instalar pela Ajuda.
  Delete "$INSTDIR\aulas\*.webm"
  Delete "$INSTDIR\aulas\*.ogg"
  ${If} $EM_Aulas != "1"
    RMDir /r "$INSTDIR\aulas"
  ${EndIf}
  ; O que a pessoa escolheu, para uma atualização não trazer de volta o que ela recusou.
  WriteINIStr "$INSTDIR\componentes.ini" "Componentes" "Ffmpeg" "$EM_Ffmpeg"
  WriteINIStr "$INSTDIR\componentes.ini" "Componentes" "Whisper" "$EM_Whisper"
  WriteINIStr "$INSTDIR\componentes.ini" "Componentes" "Aulas" "$EM_Aulas"
  WriteINIStr "$INSTDIR\componentes.ini" "Componentes" "Gravador" "$EM_Gravador"
  SetOutPath "$INSTDIR"
  Delete "$INSTDIR\media-tools.ini"
  ${If} $EM_MediaRoot != "$INSTDIR\resources"
    WriteINIStr "$INSTDIR\media-tools.ini" "MediaTools" "Path" "$EM_MediaRoot"
  ${EndIf}

  ; Desinstalador próprio, aberto pelo Windows e pelo aplicativo.
  !if /FileExists "${EM_RESOURCES}\uninstaller\EditMasterUninstaller.exe"
    File "${EM_RESOURCES}\uninstaller\EditMasterUninstaller.exe"
    WriteRegStr SHCTX "${UNINSTKEY}" "UninstallString" "$\"$INSTDIR\EditMasterUninstaller.exe$\""
    WriteRegStr SHCTX "${UNINSTKEY}" "QuietUninstallString" "$\"$INSTDIR\EditMasterUninstaller.exe$\" /S"
  !endif

  ${If} $EM_Desktop != "1"
    StrCpy $NoShortcutMode 0
    Call CreateOrUpdateStartMenuShortcut
    Delete "$DESKTOP\${PRODUCTNAME}.lnk"
  ${EndIf}

  ; A Alpha instalava só para o usuário atual: sem isto apareceriam duas entradas no Windows.
  RMDir /r "$INSTDIR\resources\uninstaller"
  Delete "$INSTDIR\resources\placeholder.txt"
  RMDir "$INSTDIR\resources"
  DeleteRegKey HKCU "${UNINSTKEY}"
  DeleteRegKey HKCU "Software\editmaster\${PRODUCTNAME}"
  DeleteRegKey /ifempty HKCU "Software\editmaster"
  SetShellVarContext current
  Delete "$DESKTOP\${PRODUCTNAME}.lnk"
  Delete "$SMPROGRAMS\${STARTMENUFOLDER}\${PRODUCTNAME}.lnk"
  RMDir "$SMPROGRAMS\${STARTMENUFOLDER}"
  SetShellVarContext all
  !insertmacro EM_RemoveLegacyData

  ; Tamanho mostrado em Aplicativos instalados.
  ${GetSize} "$INSTDIR" "/S=0K" $R0 $R1 $R2
  ${If} $EM_MediaRoot != "$INSTDIR\resources"
  ${AndIf} ${FileExists} "$EM_MediaRoot\*.*"
    ${GetSize} "$EM_MediaRoot" "/S=0K" $R3 $R1 $R2
    IntOp $R0 $R0 + $R3
  ${EndIf}
  WriteRegDWORD SHCTX "${UNINSTKEY}" "EstimatedSize" $R0

  ${If} $EM_Result != ""
    ${If} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
      WriteINIStr "$EM_Result" "Setup" "Status" "ok"
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro EM_ReadOption $R7 "/EMDELETEAPPDATA=" ""
  ${If} $R7 == "1"
    StrCpy $DeleteAppDataCheckboxState 1
  ${EndIf}
  !insertmacro EM_ReadMediaRoot $EM_OldMediaRoot
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ; Numa atualização as ferramentas continuam onde estão.
  ${If} $UpdateMode <> 1
    !insertmacro EM_RemoveMediaTools "$EM_OldMediaRoot"
    !insertmacro EM_RemoveLegacyData
    Delete "$INSTDIR\media-tools.ini"
    Delete "$INSTDIR\componentes.ini"
    RMDir /r "$INSTDIR\componentes"
    RMDir /r "$INSTDIR\aulas"
    Delete "$INSTDIR\EditMasterUninstaller.exe"
    RMDir "$INSTDIR\resources"
    RMDir "$INSTDIR"
    ; Caminho usado para sugerir a pasta numa próxima instalação.
    DeleteRegKey HKLM "${MANUPRODUCTKEY}"
    DeleteRegKey /ifempty HKLM "${MANUKEY}"
  ${EndIf}
!macroend
