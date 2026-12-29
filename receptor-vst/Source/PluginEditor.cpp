#include "PluginEditor.h"

namespace
{
const juce::Colour fondo { 0xff0d1220 };
const juce::Colour tarjeta { 0xff161e30 };
const juce::Colour acento { 0xff38bdf8 };
const juce::Colour textoSuave { 0xff9aa5b8 };

void estilarBoton(juce::TextButton& boton, bool principal)
{
    boton.setColour(juce::TextButton::buttonColourId,
                    principal ? acento : tarjeta);
    boton.setColour(juce::TextButton::buttonOnColourId, acento.darker(0.2f));
    boton.setColour(juce::TextButton::textColourOffId,
                    principal ? juce::Colour(0xff082f49) : juce::Colours::white);
    boton.setColour(juce::TextButton::textColourOnId, juce::Colours::white);
}
} // namespace

HumtapReceptorEditor::HumtapReceptorEditor(HumtapReceptorProcessor& p)
    : AudioProcessorEditor(&p), procesador(p)
{
    titulo.setText("HUMTAP", juce::dontSendNotification);
    titulo.setFont(juce::FontOptions(26.0f, juce::Font::bold));
    titulo.setColour(juce::Label::textColourId, juce::Colours::white);
    titulo.setJustificationType(juce::Justification::centred);
    addAndMakeVisible(titulo);

    subtitulo.setText(juce::String::fromUTF8("Tus ideas, directas a la Playlist"),
                      juce::dontSendNotification);
    subtitulo.setFont(juce::FontOptions(13.0f));
    subtitulo.setColour(juce::Label::textColourId, textoSuave);
    subtitulo.setJustificationType(juce::Justification::centred);
    addAndMakeVisible(subtitulo);

    estado.setJustificationType(juce::Justification::centred);
    estado.setFont(juce::FontOptions(13.0f));
    estado.setColour(juce::Label::textColourId, textoSuave);
    addAndMakeVisible(estado);

    etiquetaActivacion.setText(
        juce::String::fromUTF8("Pega tu código de activación para crear tu buzón:"),
        juce::dontSendNotification);
    etiquetaActivacion.setColour(juce::Label::textColourId, textoSuave);
    addAndMakeVisible(etiquetaActivacion);
    campoActivacion.setPasswordCharacter(0x2022);
    campoActivacion.setColour(juce::TextEditor::backgroundColourId, tarjeta);
    campoActivacion.setColour(juce::TextEditor::textColourId, juce::Colours::white);
    campoActivacion.setColour(juce::TextEditor::outlineColourId, acento.withAlpha(0.4f));
    addAndMakeVisible(campoActivacion);
    estilarBoton(botonCrear, true);
    addAndMakeVisible(botonCrear);
    botonCrear.onClick = [this] {
        const auto activacion = campoActivacion.getText();
        enSegundoPlano([this, activacion] {
            const auto error = buzon.crearBuzon(activacion);
            if (error.isNotEmpty())
                estado.setText(error, juce::dontSendNotification);
        });
    };

    codigoCorto.setJustificationType(juce::Justification::centred);
    codigoCorto.setFont(juce::FontOptions(44.0f, juce::Font::bold));
    codigoCorto.setColour(juce::Label::textColourId, acento);
    addAndMakeVisible(codigoCorto);

    estilarBoton(botonCodigoCorto, true);
    addAndMakeVisible(botonCodigoCorto);
    botonCodigoCorto.onClick = [this] {
        enSegundoPlano([this] { textoCodigoCorto = buzon.generarCodigoCorto(); });
    };

    estilarBoton(botonCopiarLargo, false);
    addAndMakeVisible(botonCopiarLargo);
    botonCopiarLargo.onClick = [this] {
        juce::SystemClipboard::copyTextToClipboard(buzon.codigoEmparejamiento());
        estado.setText(juce::String::fromUTF8("Código largo copiado."),
                       juce::dontSendNotification);
    };

    estilarBoton(botonRecoger, false);
    addAndMakeVisible(botonRecoger);
    botonRecoger.onClick = [this] {
        enSegundoPlano([this] { buzon.recogerIdeas(); });
    };

    etiquetaIdeas.setText(juce::String::fromUTF8("TUS IDEAS · ARRASTRA A LA PLAYLIST"),
                          juce::dontSendNotification);
    etiquetaIdeas.setFont(juce::FontOptions(11.0f, juce::Font::bold));
    etiquetaIdeas.setColour(juce::Label::textColourId, textoSuave);
    addAndMakeVisible(etiquetaIdeas);

    setSize(420, 540);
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
    codigoCorto.setVisible(conBuzon && textoCodigoCorto.isNotEmpty());
    codigoCorto.setText(textoCodigoCorto, juce::dontSendNotification);
    botonCodigoCorto.setVisible(conBuzon);
    botonCopiarLargo.setVisible(conBuzon);
    botonRecoger.setVisible(conBuzon);
    etiquetaIdeas.setVisible(conBuzon);
    if (!ocupado && buzon.estado().isNotEmpty())
        estado.setText(buzon.estado(), juce::dontSendNotification);
    resized();
    repaint();
}

void HumtapReceptorEditor::paint(juce::Graphics& g)
{
    juce::ColourGradient degradado(fondo.brighter(0.12f), 0, 0, fondo,
                                   0, static_cast<float>(getHeight()), false);
    g.setGradientFill(degradado);
    g.fillAll();

    // Línea de acento bajo el título.
    g.setColour(acento);
    g.fillRoundedRectangle(
        juce::Rectangle<float>(static_cast<float>(getWidth() / 2 - 24), 74.0f, 48.0f, 3.0f),
        1.5f);

    for (const auto& fila : filas)
    {
        g.setColour(tarjeta);
        g.fillRoundedRectangle(fila.zona.toFloat(), 14.0f);
        g.setColour(acento.withAlpha(0.55f));
        g.drawRoundedRectangle(fila.zona.toFloat(), 14.0f, 1.2f);
        // Asa de arrastre: tres puntos.
        g.setColour(textoSuave);
        for (int i = 0; i < 3; ++i)
            g.fillEllipse(static_cast<float>(fila.zona.getRight() - 22),
                          static_cast<float>(fila.zona.getCentreY() - 10 + i * 8),
                          4.0f, 4.0f);
        g.setColour(juce::Colours::white);
        g.setFont(juce::FontOptions(15.0f, juce::Font::bold));
        const auto texto = fila.idea.nombre + juce::String::fromUTF8("  ·  ")
                           + juce::String(fila.idea.archivos.size())
                           + (fila.idea.archivos.size() == 1 ? " WAV" : " WAVs");
        g.drawText(texto, fila.zona.reduced(16, 0).withTrimmedRight(24),
                   juce::Justification::centredLeft);
    }
    if (buzon.tieneIdentidad() && filas.isEmpty())
    {
        g.setColour(textoSuave);
        g.setFont(juce::FontOptions(14.0f));
        g.drawText(juce::String::fromUTF8(
                       "Aún no hay ideas. Graba una en el móvil y pulsa «Al DAW»."),
                   getLocalBounds().removeFromBottom(110).reduced(24),
                   juce::Justification::centredTop);
    }
}

void HumtapReceptorEditor::resized()
{
    auto area = getLocalBounds().reduced(22);
    titulo.setBounds(area.removeFromTop(34));
    subtitulo.setBounds(area.removeFromTop(20));
    area.removeFromTop(14);
    estado.setBounds(area.removeFromTop(38));
    area.removeFromTop(6);

    if (!buzon.tieneIdentidad())
    {
        etiquetaActivacion.setBounds(area.removeFromTop(24));
        campoActivacion.setBounds(area.removeFromTop(38));
        area.removeFromTop(12);
        botonCrear.setBounds(area.removeFromTop(44));
        filas.clear();
        return;
    }

    if (textoCodigoCorto.isNotEmpty())
        codigoCorto.setBounds(area.removeFromTop(58));
    auto filaBotones = area.removeFromTop(42);
    botonCodigoCorto.setBounds(
        filaBotones.removeFromLeft(filaBotones.getWidth() * 55 / 100 - 4));
    filaBotones.removeFromLeft(8);
    botonRecoger.setBounds(filaBotones);
    area.removeFromTop(8);
    botonCopiarLargo.setBounds(area.removeFromTop(30));
    area.removeFromTop(16);
    etiquetaIdeas.setBounds(area.removeFromTop(20));
    area.removeFromTop(6);

    filas.clear();
    for (const auto& idea : buzon.ideasGuardadas())
    {
        if (area.getHeight() < 54)
            break;
        filas.add({ area.removeFromTop(54), idea });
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
