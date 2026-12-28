# HUMTAP Receptor VST3 — paso 3

Receptor del buzón dentro del DAW. Primera prueba en FL Studio / Windows.

## Hito 3A: spike de arrastre (actual)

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

## Hitos siguientes

- 3B: identidad del receptor generada en el PC, código de
  emparejamiento, recogida/descifrado del buzón y guardado de ideas en
  carpeta estable. La identidad y los tokens van en ajustes globales
  del plugin, nunca en el estado del proyecto.
- 3C: bandeja de proyectos recibidos con arrastre de mezcla y pistas.
