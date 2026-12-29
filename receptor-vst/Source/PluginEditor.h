#pragma once

#include <juce_gui_basics/juce_gui_basics.h>
#include "PluginProcessor.h"
#include "BuzonClient.h"

// Ventana del receptor: crear el buzón la primera vez, emparejar el móvil
// con un código de 6 dígitos y arrastrar las ideas recibidas a la Playlist.
// Interfaz dibujada a mano (cristal, luz y movimiento) sobre el render
// software de JUCE; la lógica vive en BuzonClient y no cambia.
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
    void mouseUp(const juce::MouseEvent&) override;
    void mouseDrag(const juce::MouseEvent&) override;
    void mouseMove(const juce::MouseEvent&) override;
    void mouseExit(const juce::MouseEvent&) override;
    void mouseWheelMove(const juce::MouseEvent&,
                        const juce::MouseWheelDetails&) override;

private:
    void timerCallback() override;
    void refrescar();
    void enSegundoPlano(std::function<void()> trabajo);
    void recalcularZonas();
    juce::Image crearFondo() const;
    void dibujarBoton(juce::Graphics&, juce::Rectangle<int>, const juce::String&,
                      bool principal, int id, juce::int64 ahora);
    int zonaEn(juce::Point<int>) const;

    HumtapReceptorProcessor& procesador;
    BuzonClient buzon;

    juce::TextEditor campoActivacion;
    juce::String textoCodigoCorto;
    juce::String mensajeEstado;
    juce::int64 copiadoHasta = 0;

    // Zonas pulsables dibujadas a mano.
    juce::Rectangle<int> zonaPrimaria;
    juce::Rectangle<int> zonaSecundaria;
    juce::Rectangle<int> zonaCopiar;
    juce::Rectangle<int> zonaCrear;
    int zonaHover = -1;   // 0 primaria, 1 secundaria, 2 copiar, 3 crear
    int zonaPulsada = -1;

    struct FilaIdea
    {
        juce::Rectangle<int> zona; // sin desplazamiento aplicado
        BuzonClient::Idea idea;
        bool esNueva = false;
    };
    juce::Array<FilaIdea> filas;
    juce::Rectangle<int> zonaLista;
    float desplazamiento = 0.0f;
    float desplazamientoObjetivo = 0.0f;
    int filaResaltada = -1;
    bool ocupado = false;
    bool arrastreIniciado = false;

    // Animación: reloj de fotogramas solo mientras algo se mueve.
    juce::int64 inicioAnimacion = 0;
    juce::int64 ultimoRecoger = 0;
    juce::Image fondoCache;
    juce::Rectangle<int> fondoTamano;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(HumtapReceptorEditor)
};
