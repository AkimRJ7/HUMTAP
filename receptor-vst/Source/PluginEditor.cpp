#include "PluginEditor.h"

namespace
{
// WAV mono 16 bits con un tono senoidal, escrito a mano para no depender
// de formatos de JUCE en el spike.
bool escribirWavTono(const juce::File& destino, double frecuencia, double segundos)
{
    constexpr int sampleRate = 48000;
    const int numMuestras = static_cast<int>(sampleRate * segundos);
    juce::MemoryOutputStream out;

    auto escribirTexto = [&out](const char* texto) { out.write(texto, 4); };
    auto escribirU32 = [&out](juce::uint32 v) { out.writeInt(static_cast<int>(v)); };
    auto escribirU16 = [&out](juce::uint16 v) { out.writeShort(static_cast<short>(v)); };

    const auto bytesDatos = static_cast<juce::uint32>(numMuestras * 2);
    escribirTexto("RIFF");
    escribirU32(36 + bytesDatos);
    escribirTexto("WAVE");
    escribirTexto("fmt ");
    escribirU32(16);
    escribirU16(1); // PCM
    escribirU16(1); // mono
    escribirU32(sampleRate);
    escribirU32(sampleRate * 2);
    escribirU16(2);
    escribirU16(16);
    escribirTexto("data");
    escribirU32(bytesDatos);

    for (int i = 0; i < numMuestras; ++i)
    {
        const double fase = juce::MathConstants<double>::twoPi * frecuencia * i / sampleRate;
        const auto muestra = static_cast<juce::int16>(0.25 * 32767.0 * std::sin(fase));
        out.writeShort(muestra);
    }

    destino.getParentDirectory().createDirectory();
    return destino.replaceWithData(out.getData(), out.getDataSize());
}
} // namespace

HumtapReceptorEditor::HumtapReceptorEditor(HumtapReceptorProcessor& p)
    : AudioProcessorEditor(&p), procesador(p)
{
    titulo.setText("HUMTAP Receptor", juce::dontSendNotification);
    titulo.setFont(juce::FontOptions(20.0f, juce::Font::bold));
    titulo.setJustificationType(juce::Justification::centred);
    addAndMakeVisible(titulo);

    ayuda.setText("Arrastra desde el recuadro hasta la Playlist de FL Studio",
                  juce::dontSendNotification);
    ayuda.setJustificationType(juce::Justification::centred);
    addAndMakeVisible(ayuda);

    setSize(360, 260);
}

void HumtapReceptorEditor::paint(juce::Graphics& g)
{
    g.fillAll(juce::Colour(0xff111621));
    g.setColour(juce::Colour(0xff38bdf8));
    g.drawRoundedRectangle(zonaArrastre.toFloat(), 16.0f, 2.0f);
    g.setColour(juce::Colours::white);
    g.setFont(juce::FontOptions(16.0f, juce::Font::bold));
    g.drawText("Arrastrar mezcla + pista", zonaArrastre, juce::Justification::centred);
}

void HumtapReceptorEditor::resized()
{
    auto area = getLocalBounds().reduced(20);
    titulo.setBounds(area.removeFromTop(32));
    ayuda.setBounds(area.removeFromTop(28));
    area.removeFromTop(12);
    zonaArrastre = area;
}

juce::StringArray HumtapReceptorEditor::archivosDePrueba()
{
    const auto carpeta = juce::File::getSpecialLocation(juce::File::userDocumentsDirectory)
                             .getChildFile("HUMTAP")
                             .getChildFile("spike-arrastre");
    const auto mezcla = carpeta.getChildFile("mezcla.wav");
    const auto pista = carpeta.getChildFile("pista-1.wav");

    if (!mezcla.existsAsFile())
        escribirWavTono(mezcla, 440.0, 8.0);
    if (!pista.existsAsFile())
        escribirWavTono(pista, 660.0, 8.0);

    return { mezcla.getFullPathName(), pista.getFullPathName() };
}

void HumtapReceptorEditor::mouseDown(const juce::MouseEvent&)
{
    arrastreIniciado = false;
}

void HumtapReceptorEditor::mouseDrag(const juce::MouseEvent& evento)
{
    if (arrastreIniciado || !zonaArrastre.contains(evento.getPosition()))
        return;
    if (evento.getDistanceFromDragStart() < 8)
        return;

    arrastreIniciado = true;
    // Arrastre externo nativo: FL Studio recibe los archivos como si
    // vinieran del Explorador de Windows.
    performExternalDragDropOfFiles(archivosDePrueba(), false);
}
