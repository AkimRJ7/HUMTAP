#include "PluginEditor.h"

HumtapReceptorEditor::HumtapReceptorEditor(HumtapReceptorProcessor& p)
    : AudioProcessorEditor(&p), procesador(p)
{
    titulo.setText("HUMTAP Receptor", juce::dontSendNotification);
    titulo.setFont(juce::FontOptions(20.0f, juce::Font::bold));
    titulo.setJustificationType(juce::Justification::centred);
    addAndMakeVisible(titulo);

    estado.setJustificationType(juce::Justification::centred);
    addAndMakeVisible(estado);

    etiquetaActivacion.setText(juce::String::fromUTF8("Pega tu código de activación para crear tu buzón:"),
                               juce::dontSendNotification);
    addAndMakeVisible(etiquetaActivacion);
    campoActivacion.setPasswordCharacter(0x2022);
    addAndMakeVisible(campoActivacion);
    addAndMakeVisible(botonCrear);
    botonCrear.onClick = [this] {
        const auto activacion = campoActivacion.getText();
        enSegundoPlano([this, activacion] {
            const auto error = buzon.crearBuzon(activacion);
            if (error.isNotEmpty())
                estado.setText(error, juce::dontSendNotification);
        });
    };

    etiquetaCodigo.setText(juce::String::fromUTF8("Código para el botón DAW del móvil:"),
                           juce::dontSendNotification);
    addAndMakeVisible(etiquetaCodigo);
    campoCodigo.setReadOnly(true);
    campoCodigo.setMultiLine(true);
    addAndMakeVisible(campoCodigo);
    addAndMakeVisible(botonCopiar);
    botonCopiar.onClick = [this] {
        juce::SystemClipboard::copyTextToClipboard(buzon.codigoEmparejamiento());
        estado.setText(juce::String::fromUTF8("Código copiado."), juce::dontSendNotification);
    };

    addAndMakeVisible(botonRecoger);
    botonRecoger.onClick = [this] {
        enSegundoPlano([this] { buzon.recogerIdeas(); });
    };

    etiquetaIdeas.setText("Tus ideas (arrastra a la Playlist):",
                          juce::dontSendNotification);
    addAndMakeVisible(etiquetaIdeas);

    setSize(420, 520);
    refrescar();
    startTimer(20000); // recoger solo mientras la ventana está abierta
    if (buzon.tieneIdentidad())
        enSegundoPlano([this] { buzon.recogerIdeas(); });
}

HumtapReceptorEditor::~HumtapReceptorEditor()
{
    stopTimer();
}

void HumtapReceptorEditor::enSegundoPlano(std::function<void()> trabajo)
{
    if (ocupado)
        return;
    ocupado = true;
    estado.setText(juce::String::fromUTF8("Trabajando…"), juce::dontSendNotification);
    juce::Thread::launch([this, trabajo] {
        trabajo();
        juce::MessageManager::callAsync([this] {
            ocupado = false;
            refrescar();
        });
    });
}

void HumtapReceptorEditor::timerCallback()
{
    if (buzon.tieneIdentidad() && !ocupado)
        enSegundoPlano([this] { buzon.recogerIdeas(); });
}

void HumtapReceptorEditor::refrescar()
{
    const bool conBuzon = buzon.tieneIdentidad();
    etiquetaActivacion.setVisible(!conBuzon);
    campoActivacion.setVisible(!conBuzon);
    botonCrear.setVisible(!conBuzon);
    etiquetaCodigo.setVisible(conBuzon);
    campoCodigo.setVisible(conBuzon);
    botonCopiar.setVisible(conBuzon);
    botonRecoger.setVisible(conBuzon);
    etiquetaIdeas.setVisible(conBuzon);
    if (conBuzon)
        campoCodigo.setText(buzon.codigoEmparejamiento(), juce::dontSendNotification);
    if (!ocupado && buzon.estado().isNotEmpty())
        estado.setText(buzon.estado(), juce::dontSendNotification);
    resized();
    repaint();
}

void HumtapReceptorEditor::paint(juce::Graphics& g)
{
    g.fillAll(juce::Colour(0xff111621));
    for (const auto& fila : filas)
    {
        g.setColour(juce::Colour(0xff171e2c));
        g.fillRoundedRectangle(fila.zona.toFloat(), 12.0f);
        g.setColour(juce::Colour(0xff38bdf8));
        g.drawRoundedRectangle(fila.zona.toFloat(), 12.0f, 1.5f);
        g.setColour(juce::Colours::white);
        g.setFont(juce::FontOptions(15.0f, juce::Font::bold));
        const auto texto = fila.idea.nombre + juce::String::fromUTF8("  ·  ")
                           + juce::String(fila.idea.archivos.size())
                           + (fila.idea.archivos.size() == 1 ? " WAV" : " WAVs");
        g.drawText(texto, fila.zona.reduced(14, 0), juce::Justification::centredLeft);
    }
    if (buzon.tieneIdentidad() && filas.isEmpty())
    {
        g.setColour(juce::Colour(0xff9aa5b8));
        g.setFont(juce::FontOptions(14.0f));
        g.drawText(juce::String::fromUTF8("Aún no hay ideas. Graba una en el móvil y pulsa «Al DAW»."),
                   getLocalBounds().removeFromBottom(120).reduced(20),
                   juce::Justification::centredTop);
    }
}

void HumtapReceptorEditor::resized()
{
    auto area = getLocalBounds().reduced(20);
    titulo.setBounds(area.removeFromTop(32));
    estado.setBounds(area.removeFromTop(40));
    area.removeFromTop(8);

    if (!buzon.tieneIdentidad())
    {
        etiquetaActivacion.setBounds(area.removeFromTop(24));
        campoActivacion.setBounds(area.removeFromTop(36));
        area.removeFromTop(10);
        botonCrear.setBounds(area.removeFromTop(40));
        filas.clear();
        return;
    }

    etiquetaCodigo.setBounds(area.removeFromTop(24));
    campoCodigo.setBounds(area.removeFromTop(64));
    area.removeFromTop(8);
    auto filaBotones = area.removeFromTop(38);
    botonCopiar.setBounds(filaBotones.removeFromLeft(filaBotones.getWidth() / 2 - 4));
    filaBotones.removeFromLeft(8);
    botonRecoger.setBounds(filaBotones);
    area.removeFromTop(14);
    etiquetaIdeas.setBounds(area.removeFromTop(24));
    area.removeFromTop(6);

    filas.clear();
    for (const auto& idea : buzon.ideasGuardadas())
    {
        if (area.getHeight() < 52)
            break;
        filas.add({ area.removeFromTop(52), idea });
        area.removeFromTop(8);
    }
}

void HumtapReceptorEditor::mouseDown(const juce::MouseEvent&)
{
    arrastreIniciado = false;
}

void HumtapReceptorEditor::mouseDrag(const juce::MouseEvent& evento)
{
    if (arrastreIniciado || evento.getDistanceFromDragStart() < 8)
        return;
    for (const auto& fila : filas)
    {
        if (fila.zona.contains(evento.getPosition()))
        {
            arrastreIniciado = true;
            performExternalDragDropOfFiles(fila.idea.archivos, false);
            return;
        }
    }
}
