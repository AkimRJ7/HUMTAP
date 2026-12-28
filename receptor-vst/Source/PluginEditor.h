#pragma once

#include <juce_gui_basics/juce_gui_basics.h>
#include "PluginProcessor.h"

// Ventana del spike 3A: un área de arrastre que pone dos WAV de prueba en
// el ratón para soltarlos en la Playlist de FL Studio. Lo que se valida
// aquí es solo el arrastre externo múltiple; el buzón llega en el 3B.
class HumtapReceptorEditor final : public juce::AudioProcessorEditor,
                                   public juce::DragAndDropContainer
{
public:
    explicit HumtapReceptorEditor(HumtapReceptorProcessor&);
    ~HumtapReceptorEditor() override = default;

    void paint(juce::Graphics&) override;
    void resized() override;
    void mouseDown(const juce::MouseEvent&) override;
    void mouseDrag(const juce::MouseEvent&) override;

private:
    // Genera (una vez) los dos WAV de prueba en una carpeta estable y
    // devuelve sus rutas. Estable importa: el DAW referencia los archivos.
    juce::StringArray archivosDePrueba();

    HumtapReceptorProcessor& procesador;
    juce::Label titulo;
    juce::Label ayuda;
    juce::Rectangle<int> zonaArrastre;
    bool arrastreIniciado = false;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(HumtapReceptorEditor)
};
