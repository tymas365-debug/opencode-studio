/** Browser audio → 16 kHz mono PCM16 WAV, ready for whisper.cpp. */
export async function blobToWav(blob: Blob, targetRate = 16000): Promise<Blob> {
  const context = new AudioContext()
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer())
    const mono = new Float32Array(decoded.length)
    const channels = Math.max(1, decoded.numberOfChannels)
    for (let channel = 0; channel < channels; channel += 1) {
      const data = decoded.getChannelData(channel)
      for (let index = 0; index < data.length; index += 1) mono[index] += data[index] / channels
    }

    // Linear resampling is plenty for speech recognition.
    const ratio = decoded.sampleRate / targetRate
    const length = Math.max(1, Math.floor(mono.length / ratio))
    const resampled = new Float32Array(length)
    for (let index = 0; index < length; index += 1) {
      const position = index * ratio
      const base = Math.floor(position)
      const fraction = position - base
      const left = mono[base] ?? 0
      const right = mono[base + 1] ?? left
      resampled[index] = left + (right - left) * fraction
    }

    return encodeMonoWav(resampled, targetRate)
  } finally {
    void context.close()
  }
}

function encodeMonoWav(samples: Float32Array, sampleRate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2)
  const view = new DataView(buffer)
  const text = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index))
  }

  text(0, "RIFF")
  view.setUint32(4, 36 + samples.length * 2, true)
  text(8, "WAVE")
  text(12, "fmt ")
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, "data")
  view.setUint32(40, samples.length * 2, true)

  let offset = 44
  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index]))
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
    offset += 2
  }
  return new Blob([buffer], { type: "audio/wav" })
}
