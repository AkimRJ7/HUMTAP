# HUMTAP Receptor VST3 — paso 3

Receptor del buzón dentro del DAW. Primera prueba en FL Studio / Windows.

## Hito 3A: spike de arrastre (validado el 2026-12-28 en FL Studio 21)

Plugin mínimo con JUCE: una ventana con un recuadro que, al arrastrar
desde él, pone dos WAV de prueba (mezcla + pista, generados en
`Documentos/HUMTAP/spike-arrastre/`) en el ratón mediante arrastre
externo nativo, para soltarlos en la Playlist de FL Studio.

Qué valida: que FL Studio acepta el arrastre múltiple desde un VST3 y
coloca cada WAV en su pista, alineados. Sin red ni buzón todavía.

### Compilar en GitHub Actions (sin instalar nada en el PC)

El workflow `.github/workflows/build-vst3.yml` compila en Windows y
deja el `.vst3` como artefacto descargable. Requiere que esta carpeta
esté en el repo (la ruta del workflow asume `receptor-vst/` en la raíz
y el YAML en `.github/workflows/` de la raíz).

### Compilar en el PC (Windows)

Requiere Visual Studio 2022 Build Tools (carga de trabajo de C++) y
CMake. Desde esta carpeta:

```powershell
cmake -S . -B build -A x64
cmake --build build --config Release --target HUMTAPReceptor_VST3
```

El plugin queda en
`build/HUMTAPReceptor_artefacts/Release/VST3/HUMTAP Receptor.vst3`.

### Probar en FL Studio

1. Copiar `HUMTAP Receptor.vst3` a `C:\Program Files\Common Files\VST3\`.
2. En FL Studio: Options → Manage plugins → Find more plugins.
3. Cargar «HUMTAP Receptor» en un canal del Channel Rack o del mixer.
4. Abrir su ventana, arrastrar desde el recuadro hasta la Playlist y
   soltar. Deben aparecer dos clips de audio alineados.

## Hito 3B: buzón propio en el PC (actual)

El plugin genera su identidad ECDH P-256 en el PC, crea su buzón en el
relay con un código de activación (solo la primera vez), muestra el
código de emparejamiento para el botón DAW del móvil y recoge las
ideas: descarga, descifra (ECDH + HKDF + AES-GCM con BCrypt),
descomprime y guarda los WAV en `Documentos/HUMTAP/ideas/`, desde
donde se arrastran a la Playlist. La identidad y los tokens viven en
`%APPDATA%/HUMTAP/receptor.json`, nunca en el estado del proyecto.
Mientras la ventana está abierta, recoge solo cada 20 segundos.

## Hito siguiente

- 3C: metadatos de sesión (BPM, compases) en la bandeja y pulido.
