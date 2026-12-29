#pragma once

#include <juce_gui_basics/juce_gui_basics.h>
#include "PluginProcessor.h"
#include "BuzonClient.h"

// Ventana del receptor: crear el buzón la primera vez, emparejar el móvil
// con un código de 6 dígitos y arrastrar las ideas recibidas a la Playlist.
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
    void mouseMove(const juce::MouseEvent&) override;
    void mouseExit(const juce::MouseEvent&) override;

private:
    void timerCallback() override;
    void refrescar();
    void enSegundoPlano(std::function<void()> trabajo);

    HumtapReceptorProcessor& procesador;
    BuzonClient buzon;

    juce::Label titulo;
    juce::Label subtitulo;
    juce::Label estado;
    juce::Label etiquetaActivacion;
    juce::TextEditor campoActivacion;
    juce::TextButton botonCrear { juce::String::fromUTF8("Crear mi buzón") };
    juce::Label codigoCorto;
    juce::TextButton botonCodigoCorto { juce::String::fromUTF8("Emparejar móvil") };
    juce::TextButton botonCopiarLargo { juce::String::fromUTF8("Copiar código largo") };
    juce::TextButton botonRecoger { "Recoger ahora" };
    juce::Label etiquetaIdeas;
    juce::String textoCodigoCorto;

    struct FilaIdea
    {
        juce::Rectangle<int> zona;
        BuzonClient::Idea idea;
    };
    juce::Array<FilaIdea> filas;
    bool ocupado = false;
    bool arrastreIniciado = false;
    int filaResaltada = -1;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(HumtapReceptorEditor)
};
