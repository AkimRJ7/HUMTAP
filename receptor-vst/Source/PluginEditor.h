#pragma once

#include <juce_gui_basics/juce_gui_basics.h>
#include "PluginProcessor.h"
#include "BuzonClient.h"

// Ventana del receptor (paso 3B): crear el buzón la primera vez, mostrar
// el código de emparejamiento para el móvil y arrastrar las ideas
// recibidas a la Playlist.
class HumtapReceptorEditor final : public juce::AudioProcessorEditor,
                                   public juce::DragAndDropContainer,
                                   private juce::Timer
{
public:
    explicit HumtapReceptorEditor(HumtapReceptorProcessor&);
    ~HumtapReceptorEditor() override;

    void paint(juce::Graphics&) override;
    void resized() override;
    void mouseDown(const juce::MouseEvent&) override;
    void mouseDrag(const juce::MouseEvent&) override;

private:
    void timerCallback() override;
    void refrescar();
    void enSegundoPlano(std::function<void()> trabajo);

    HumtapReceptorProcessor& procesador;
    BuzonClient buzon;

    juce::Label titulo;
    juce::Label estado;
    juce::Label etiquetaActivacion;
    juce::TextEditor campoActivacion;
    juce::TextButton botonCrear { juce::String::fromUTF8("Crear mi buzón") };
    juce::Label etiquetaCodigo;
    juce::TextEditor campoCodigo;
    juce::TextButton botonCopiar { juce::String::fromUTF8("Copiar código") };
    juce::TextButton botonRecoger { "Recoger ahora" };
    juce::Label etiquetaIdeas;

    struct FilaIdea
    {
        juce::Rectangle<int> zona;
        BuzonClient::Idea idea;
    };
    juce::Array<FilaIdea> filas;
    bool ocupado = false;
    bool arrastreIniciado = false;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(HumtapReceptorEditor)
};
