# Makes the recorded sentences the voice tests play as Chrome's microphone (Windows' own speech voices),
# each with a second of quiet before and a long pause after, since Chrome plays the file in a loop.
# Run: powershell -ExecutionPolicy Bypass -File tests/fixtures/make-speech.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$here = Split-Path -Parent $MyInvocation.MyCommand.Path

# Each sentence, and the quiet after it (long enough that the loop doesn't say it again while the test runs).
$sentences = @{
  'journal-say.wav'  = @('I want to finish the import today, and then call Ana about the launch.', 11)
  'speech-malta.wav' = @('Show me Malta, and tell me something about its history.', 45)
}

foreach ($name in $sentences.Keys) {
  $raw = Join-Path $here "$name.raw.wav"
  $synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
  $format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
  $synth.SetOutputToWaveFile($raw, $format)
  $synth.Rate = -1
  $synth.Speak($sentences[$name][0])
  $synth.Dispose()

  # 16 kHz, 16-bit mono: 1 s of quiet, the sentence, then the quiet after it.
  $bytes = [System.IO.File]::ReadAllBytes($raw)
  $dataAt = 12
  while ([System.Text.Encoding]::ASCII.GetString($bytes, $dataAt, 4) -ne 'data') { $dataAt += 8 + [BitConverter]::ToInt32($bytes, $dataAt + 4) }
  $size = [BitConverter]::ToInt32($bytes, $dataAt + 4)
  $speech = New-Object byte[] $size
  [Array]::Copy($bytes, $dataAt + 8, $speech, 0, $size)
  $before = New-Object byte[] (16000 * 2)
  $after = New-Object byte[] (16000 * 2 * $sentences[$name][1])
  $length = $before.Length + $speech.Length + $after.Length
  $out = New-Object System.IO.MemoryStream
  $w = New-Object System.IO.BinaryWriter($out)
  $w.Write([System.Text.Encoding]::ASCII.GetBytes('RIFF')); $w.Write([int](36 + $length)); $w.Write([System.Text.Encoding]::ASCII.GetBytes('WAVE'))
  $w.Write([System.Text.Encoding]::ASCII.GetBytes('fmt ')); $w.Write([int]16); $w.Write([int16]1); $w.Write([int16]1); $w.Write([int]16000); $w.Write([int]32000); $w.Write([int16]2); $w.Write([int16]16)
  $w.Write([System.Text.Encoding]::ASCII.GetBytes('data')); $w.Write([int]$length); $w.Write($before); $w.Write($speech); $w.Write($after)
  $w.Flush()
  [System.IO.File]::WriteAllBytes((Join-Path $here $name), $out.ToArray())
  Remove-Item $raw
  Write-Output "made $name"
}
