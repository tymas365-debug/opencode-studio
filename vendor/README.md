# vendor — голосовые бинари и модели

Эта папка **не хранится в git**: только модели занимают ~250 МБ, а лимит GitHub на один файл — 100 МБ. Без неё приложение собирается и работает, но в диагностике голос честно покажет «нет».

Приложение ждёт ровно такую раскладку:

```
vendor/
  piper/
    piper.exe, onnxruntime.dll, espeak-ng.dll, …   # Windows-сборка Piper
    espeak-ng-data/                                # данные произношения
    voices/ru_RU-dmitri-medium.onnx
    voices/ru_RU-dmitri-medium.onnx.json
  whisper/
    whisper-cli.exe, whisper.dll, ggml-*.dll, SDL2.dll, …   # Windows-сборка whisper.cpp
    ggml-small-q5_1.bin                                    # модель распознавания
```

## Откуда взять

| Что | Адрес |
|---|---|
| Piper для Windows (zip, распаковать в `vendor/piper/`) | `https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_windows_amd64.zip` |
| Голос `ru_RU-dmitri-medium` | `https://huggingface.co/rhasspy/piper-voices/resolve/main/ru/ru_RU/dmitri/medium/ru_RU-dmitri-medium.onnx` и рядом `.onnx.json` |
| whisper.cpp для Windows (zip с `whisper-cli.exe`, распаковать в `vendor/whisper/`) | `https://github.com/ggml-org/whisper.cpp/releases/latest` → ассет `whisper-bin-x64.zip` |
| Модель `ggml-small-q5_1.bin` (181 МБ) | `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin` |

Проверенные размеры: `ggml-small-q5_1.bin` — 190 085 487 байт, `ru_RU-dmitri-medium.onnx` — 63 221 984 байта. Если скачалось другое — файл битый или это другая модель.

## Проверка

```powershell
vendor\piper\piper.exe --version
vendor\whisper\whisper-cli.exe --help
```

Дальше `npm run dev` → «Настройки» → «Диагностика»: строки `piper` и `whisper.cpp` должны стать «готов».
