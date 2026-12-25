# open-nsfw.onnx

YuhShi's on-phone nudity check for YuhHop (registers/now.v1.json safety.onPhoneNudityCheck). It runs only on the
person's own phone: no picture from a call ever leaves it for this check.

- **Model:** Yahoo's open_nsfw (ResNet-50 1by2), BSD 2-Clause licence. https://github.com/yahoo/open_nsfw
- **Weights as used here:** the Keras port by Bosco Yung, MIT licence. https://github.com/bhky/opennsfw2 (release v0.1.0, `open_nsfw_weights.h5`)
- **What YuhShi did:** converted it to ONNX (opset 17, tf2onnx) and quantised its weights to 8 bits (onnxruntime `quantize_dynamic`, QUInt8). On test pictures its scores stay within 0.001 of the original.
- **Input:** one picture, 224 × 224, BGR, each channel less its mean (104, 117, 123), shape [1, 224, 224, 3].
- **Output:** [safe, nsfw] probabilities.

## Yahoo open_nsfw licence (BSD 2-Clause)

Copyright 2016, Yahoo Inc.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the
following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following
   disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following
   disclaimer in the documentation and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES,
INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY,
WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

## opennsfw2 licence (MIT)

Copyright (c) 2021 Bosco Yung

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.


# person.onnx

Finds which spots of a picture are a person, for changing what is behind them (registers/lenses.v1.json `backs`). It runs
only on the person's own device: no picture, outline or result ever leaves it, and it says nothing about who the person is.

- **Model:** MediaPipe Selfie Segmentation (general), Copyright Google LLC, Apache License 2.0. https://github.com/google-ai-edge/mediapipe, as published in the npm package `@mediapipe/selfie_segmentation` 0.1.1675465747 (`selfie_segmentation.tflite`).
- **What YuhShi did:** converted it from TensorFlow Lite to ONNX (opset 17) with `scripts/person-model.py`; its weights and answers are unchanged.
- **Input:** one picture, 256 × 256, RGB from 0 to 1, shape [1, 256, 256, 3].
- **Output:** how sure it is that each spot is a person, 0 to 1, shape [1, 256, 256, 1].

The Apache License 2.0 is in `LICENSE-Apache-2.0.txt` beside this file.
