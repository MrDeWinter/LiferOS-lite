; LiferOS's additions to its installer (electron-builder's NSIS installer).

; Uninstalling asks whether to delete what LiferOS keeps on this computer (C:\Users\<you>\.liferos: the linked WhatsApp,
; paired phones, AI connections, Odin's keys, The Business's state). Updates also run the old uninstaller, silently:
; they never ask and never delete.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Also delete what LiferOS keeps on this computer?$\r$\n$\r$\nThat's your linked WhatsApp, paired phones, AI connections, Odin's keys and The Business's work, in $PROFILE\.liferos. What's in your online account stays there either way.$\r$\n$\r$\nChoose No to keep it for when you install LiferOS again." /SD IDNO IDYES deleteData IDNO keepData
    deleteData:
      RMDir /r "$PROFILE\.liferos"
    keepData:
  ${endIf}
!macroend
