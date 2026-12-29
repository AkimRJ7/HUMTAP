#include "PluginEditor.h"
#include "FuenteInter.h"

namespace
{
const juce::Colour fondoArriba { 0xff101827 };
const juce::Colour fondoAbajo { 0xff070b13 };
const juce::Colour tarjeta { 0xff151f31 };
const juce::Colour tarjetaAlta { 0xff1b2942 };
const juce::Colour borde { 0xff27344c };
const juce::Colour acento { 0xff38bdf8 };
const juce::Colour acentoOscuro { 0xff0284c7 };
const juce::Colour textoSuave { 0xff93a3ba };
const juce::Colour textoTenue { 0xff5f6f88 };

// Inter incrustada: la misma tipografía que el móvil, en cualquier PC.
juce::Font fuente(float tamano, const char* base64)
{
    static juce::Typeface::Ptr regular, semibold, bold, extrabold;
    auto cargar = [](const char* datos) {
        juce::MemoryOutputStream salida;
        juce::Base64::convertFromBase64(salida, datos);
        return juce::Typeface::createSystemTypefaceFor(salida.getData(),
                                                       salida.getDataSize());
    };
    if (regular == nullptr)
    {
        regular = cargar(FuenteInter::interRegularBase64);
        semibold = cargar(FuenteInter::interSemiboldBase64);
        bold = cargar(FuenteInter::interBoldBase64);
        extrabold = cargar(FuenteInter::interExtraboldBase64);
    }
    juce::Typeface::Ptr elegida = regular;
    if (base64 == FuenteInter::interSemiboldBase64) elegida = semibold;
    if (base64 == FuenteInter::interBoldBase64) elegida = bold;
    if (base64 == FuenteInter::interExtraboldBase64) elegida = extrabold;
    return juce::Font(juce::FontOptions(elegida).withHeight(tamano));
}

juce::Font fRegular(float t) { return fuente(t, FuenteInter::interRegularBase64); }
juce::Font fSemi(float t) { return fuente(t, FuenteInter::interSemiboldBase64); }
juce::Font fBold(float t) { return fuente(t, FuenteInter::interBoldBase64); }
juce::Font fExtra(float t) { return fuente(t, FuenteInter::interExtraboldBase64); }

void estilarBoton(juce::TextButton& boton, bool principal)
{
    boton.setColour(juce::TextButton::buttonColourId,
                    principal ? acento : tarjeta);
    boton.setColour(juce::TextButton::buttonOnColourId, acentoOscuro);
    boton.setColour(juce::TextButton::textColourOffId,
                    principal ? juce::Colour(0xff06283d) : juce::Colours::white);
    boton.setColour(juce::TextButton::textColourOnId, juce::Colours::white);
    boton.setMouseCursor(juce::MouseCursor::PointingHandCursor);
}
} // namespace

HumtapReceptorEditor::HumtapReceptorEditor(HumtapReceptorProcessor& p)
    : AudioProcessorEditor(&p), procesador(p)
{
    titulo.setText("H U M T A P", juce::dontSendNotification);
    titulo.setFont(fExtra(25.0f));
    titulo.setColour(juce::Label::textColourId, juce::Colours::white);
    titulo.setJustificationType(juce::Justification::centred);
    addAndMakeVisible(titulo);

    subtitulo.setText(juce::String::fromUTF8("Tus ideas, directas a la Playlist"),
                      juce::dontSendNotification);
    subtitulo.setFont(fRegular(13.0f));
    subtitulo.setColour(juce::Label::textColourId, textoSuave);
    subtitulo.setJustificationType(juce::Justification::centred);
    addAndMakeVisible(subtitulo);

    estado.setJustificationType(juce::Justification::centred);
    estado.setFont(fRegular(13.0f));
    estado.setColour(juce::Label::textColourId, textoSuave);
    addAndMakeVisible(estado);

    etiquetaActivacion.setText(
        juce::String::fromUTF8("Pega tu código de activación para crear tu buzón:"),
        juce::dontSendNotification);
    etiquetaActivacion.setFont(fRegular(13.0f));
    etiquetaActivacion.setColour(juce::Label::textColourId, textoSuave);
    addAndMakeVisible(etiquetaActivacion);
    campoActivacion.setPasswordCharacter(0x2022);
    campoActivacion.setFont(fRegular(15.0f));
    campoActivacion.setColour(juce::TextEditor::backgroundColourId, tarjeta);
    campoActivacion.setColour(juce::TextEditor::textColourId, juce::Colours::white);
    campoActivacion.setColour(juce::TextEditor::outlineColourId, borde);
    campoActivacion.setColour(juce::TextEditor::focusedOutlineColourId, acento);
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
    codigoCorto.setFont(fExtra(46.0f));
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

    etiquetaIdeas.setText(juce::String::fromUTF8("TUS IDEAS"),
                          juce::dontSendNotification);
    etiquetaIdeas.setFont(fBold(11.0f));
    etiquetaIdeas.setColour(juce::Label::textColourId, textoTenue);
    addAndMakeVisible(etiquetaIdeas);

    setSize(440, 580);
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
    // Fondo con degradado y un halo suave tras el título.
    juce::ColourGradient degradado(fondoArriba, 0, 0, fondoAbajo,
                                   0, static_cast<float>(getHeight()), false);
    g.setGradientFill(degradado);
    g.fillAll();
    juce::ColourGradient halo(acento.withAlpha(0.16f),
                              static_cast<float>(getWidth() / 2), 40.0f,
                              acento.withAlpha(0.0f),
                              static_cast<float>(getWidth() / 2), 190.0f, true);
    g.setGradientFill(halo);
    g.fillRect(0, 0, getWidth(), 200);

    // Punto REC junto al título, como en el móvil.
    g.setColour(juce::Colour(0xffef4444));
    g.fillEllipse(static_cast<float>(getWidth() / 2 - 92), 30.0f, 11.0f, 11.0f);

    // Línea de acento bajo el subtítulo.
    g.setColour(acento);
    g.fillRoundedRectangle(
        juce::Rectangle<float>(static_cast<float>(getWidth() / 2 - 22), 80.0f, 44.0f, 3.0f),
        1.5f);

    for (int i = 0; i < filas.size(); ++i)
    {
        const auto& fila = filas[i];
        const bool resaltada = i == filaResaltada;
        auto zona = fila.zona.toFloat();

        // Sombra y tarjeta.
        g.setColour(juce::Colours::black.withAlpha(0.35f));
        g.fillRoundedRectangle(zona.translated(0.0f, 3.0f), 16.0f);
        juce::ColourGradient fondoTarjeta(
            resaltada ? tarjetaAlta : tarjeta, zona.getX(), zona.getY(),
            tarjeta.darker(0.25f), zona.getX(), zona.getBottom(), false);
        g.setGradientFill(fondoTarjeta);
        g.fillRoundedRectangle(zona, 16.0f);
        g.setColour(resaltada ? acento.withAlpha(0.8f) : borde);
        g.drawRoundedRectangle(zona, 16.0f, resaltada ? 1.4f : 1.0f);

        auto interior = fila.zona.reduced(16, 10);

        // BPM grande a la derecha, con su unidad debajo.
        auto bloqueBpm = interior.removeFromRight(74);
        g.setColour(juce::Colours::white);
        g.setFont(fExtra(26.0f));
        g.drawText(fila.idea.bpm > 0 ? juce::String(fila.idea.bpm) : "--",
                   bloqueBpm.removeFromTop(32), juce::Justification::centredRight);
        g.setColour(textoTenue);
        g.setFont(fBold(10.0f));
        g.drawText("BPM", bloqueBpm, juce::Justification::topRight);

        // Fecha y datos de la idea.
        auto cabecera = interior.removeFromTop(20);
        g.setColour(juce::Colours::white);
        g.setFont(fSemi(14.0f));
        g.drawText(fila.idea.fecha.isNotEmpty() ? fila.idea.fecha : fila.idea.nombre,
                   cabecera, juce::Justification::centredLeft);
        g.setColour(textoSuave);
        g.setFont(fRegular(12.0f));
        const auto detalle = fila.idea.compas + juce::String::fromUTF8("  ·  ")
                             + juce::String(fila.idea.compases) + " compases"
                             + juce::String::fromUTF8("  ·  ")
                             + juce::String(fila.idea.archivos.size())
                             + (fila.idea.archivos.size() == 1 ? " WAV" : " WAVs");
        g.drawText(detalle, interior.removeFromTop(18),
                   juce::Justification::centredLeft);

        // Forma de onda de la mezcla.
        auto onda = interior.removeFromTop(30);
        if (!fila.idea.picos.isEmpty())
        {
            const auto ancho = static_cast<float>(onda.getWidth())
                               / static_cast<float>(fila.idea.picos.size());
            for (int c = 0; c < fila.idea.picos.size(); ++c)
            {
                const auto alto = juce::jmax(2.0f, fila.idea.picos[c]
                                                       * static_cast<float>(onda.getHeight()));
                g.setColour(acento.withAlpha(resaltada ? 0.95f : 0.65f));
                g.fillRoundedRectangle(
                    juce::Rectangle<float>(static_cast<float>(onda.getX()) + ancho * c,
                                           static_cast<float>(onda.getCentreY()) - alto / 2.0f,
                                           juce::jmax(1.5f, ancho - 1.5f), alto),
                    1.0f);
            }
        }

        // Asa de arrastre.
        g.setColour(resaltada ? acento : textoTenue);
        for (int d = 0; d < 3; ++d)
            g.fillEllipse(static_cast<float>(fila.zona.getRight() - 16),
                          static_cast<float>(fila.zona.getCentreY() - 11 + d * 9),
                          4.0f, 4.0f);
    }

    if (buzon.tieneIdentidad() && filas.isEmpty())
    {
        g.setColour(textoSuave);
        g.setFont(fRegular(14.0f));
        g.drawText(juce::String::fromUTF8(
                       "Aún no hay ideas.\nGraba una en el móvil y pulsa «Al DAW»."),
                   getLocalBounds().removeFromBottom(130).reduced(24),
                   juce::Justification::centredTop);
    }
}

void HumtapReceptorEditor::resized()
{
    auto area = getLocalBounds().reduced(24);
    titulo.setBounds(area.removeFromTop(36));
    subtitulo.setBounds(area.removeFromTop(22));
    area.removeFromTop(16);
    estado.setBounds(area.removeFromTop(36));
    area.removeFromTop(6);

    if (!buzon.tieneIdentidad())
    {
        etiquetaActivacion.setBounds(area.removeFromTop(24));
        campoActivacion.setBounds(area.removeFromTop(42));
        area.removeFromTop(12);
        botonCrear.setBounds(area.removeFromTop(46));
        filas.clear();
        return;
    }

    if (textoCodigoCorto.isNotEmpty())
        codigoCorto.setBounds(area.removeFromTop(62));
    auto filaBotones = area.removeFromTop(44);
    botonCodigoCorto.setBounds(
        filaBotones.removeFromLeft(filaBotones.getWidth() * 55 / 100 - 4));
    filaBotones.removeFromLeft(8);
    botonRecoger.setBounds(filaBotones);
    area.removeFromTop(8);
    botonCopiarLargo.setBounds(area.removeFromTop(32));
    area.removeFromTop(18);
    etiquetaIdeas.setBounds(area.removeFromTop(18));
    area.removeFromTop(8);

    filas.clear();
    for (const auto& idea : buzon.ideasGuardadas())
    {
        if (area.getHeight() < 104)
            break;
        filas.add({ area.removeFromTop(104), idea });
        area.removeFromTop(10);
    }
}

void HumtapReceptorEditor::mouseDown(const juce::MouseEvent&)
{
    arrastreIniciado = false;
}

void HumtapReceptorEditor::mouseMove(const juce::MouseEvent& evento)
{
    int nueva = -1;
    for (int i = 0; i < filas.size(); ++i)
        if (filas[i].zona.contains(evento.getPosition()))
            nueva = i;
    if (nueva != filaResaltada)
    {
        filaResaltada = nueva;
        setMouseCursor(nueva >= 0 ? juce::MouseCursor::DraggingHandCursor
                                  : juce::MouseCursor::NormalCursor);
        repaint();
    }
}

void HumtapReceptorEditor::mouseExit(const juce::MouseEvent&)
{
    if (filaResaltada != -1)
    {
        filaResaltada = -1;
        repaint();
    }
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
