; Instalador de HUMTAP Receptor (Inno Setup). Lo compila GitHub Actions.
#define Nombre "HUMTAP Receptor"
#define Version "0.8.0"

[Setup]
AppName={#Nombre}
AppVersion={#Version}
AppPublisher=Akim Rodríguez
DefaultDirName={commoncf64}\VST3
DisableDirPage=yes
DisableProgramGroupPage=yes
OutputBaseFilename=HUMTAP-Receptor-{#Version}-Setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=admin

[Files]
Source: "build\HUMTAPReceptor_artefacts\Release\VST3\HUMTAP Receptor.vst3\*"; DestDir: "{commoncf64}\VST3\HUMTAP Receptor.vst3"; Flags: recursesubdirs createallsubdirs ignoreversion

[Messages]
WelcomeLabel2=This will install the HUMTAP Receiver VST3 plugin.%n%nAfter installing, rescan plugins in your DAW and load "HUMTAP Receptor" on any mixer track.
FinishedLabel=HUMTAP Receiver is installed. Open your DAW, rescan plugins, and load it on a mixer track.
