"""Makes packages/scan/models from Microsoft's open TinyCLIP model (MIT), once, by hand. YuhShi's server only runs what it leaves behind.

    pip install torch torchvision open_clip_torch onnx onnxruntime
    curl -LO https://github.com/wkcn/TinyCLIP-model-zoo/releases/download/checkpoints/TinyCLIP-ViT-39M-16-Text-19M-YFCC15M.pt
    python3 packages/scan/scripts/scenes.py TinyCLIP-ViT-39M-16-Text-19M-YFCC15M.pt

It writes the picture half of the model with 8-bit weights, and scenes.json: what each sentence below means to the model.
A picture is compared with the sentences; a label is found when its own sentences fit better than all the ordinary ones.
"""
import base64
import hashlib
import json
import os
import re
import sys

import open_clip
import torch
from onnxruntime.quantization import QuantType, quantize_dynamic

SHA = 'b163e69a3e091ff4b9ec7ff73d4beae9863879b63d4d5f4237d858dcb484f420'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'models')
ORDINARY = [
    'a photo of a person',
    'a photo of a man',
    'a photo of a woman',
    'a portrait of an adult',
    'a selfie of an adult',
    'a group of friends smiling',
    'an old man',
    'an old woman',
    'a teenager',
    'a couple',
    'a crowd of people',
    'a photo of food',
    'a plate of food on a table',
    'a bowl of fruit',
    'a photo of a dog',
    'a photo of a cat',
    'a photo of an animal',
    'a bird',
    'an insect',
    'a photo of a landscape',
    'a mountain',
    'a beach',
    'a city street',
    'a building',
    'a temple',
    'a religious ceremony',
    'a flag of a country',
    'a logo',
    'a piece of text',
    'a screenshot',
    'a drawing',
    'a cartoon',
    'a painting',
    'a traditional costume',
    'traditional dress',
    'a wedding',
    'a dance performance',
    'a concert',
    'a sports match',
    'people playing football',
    'a boxing match with gloves in a ring',
    'a martial arts competition',
    'a wrestling match',
    'people playing in the snow',
    'a person riding a bike',
    'a car',
    'a motorcycle',
    'an airplane',
    'a boat',
    'a train',
    'a tool',
    'a wrench',
    'a power drill',
    'a camera',
    'a mobile phone',
    'a laptop',
    'a musical instrument',
    'a guitar',
    'a microphone',
    'kitchen utensils',
    'a chef cutting vegetables with a knife in a kitchen',
    'a pair of scissors',
    'a pen',
    'medicine bottles',
    'a flower',
    'a tree',
    'a mushroom',
    'a plant',
    'flour and baking',
    'a cup of coffee',
    'a bottle',
    'a glass of wine',
    'red paint',
    'tomato sauce',
    'a red flower',
    'makeup',
    'a tattoo',
    'a hospital',
    'a doctor',
    'furniture',
    'a room',
    'a toy',
    'clothes',
    'shoes',
    'jewellery',
    'a watch',
    'a book',
    'a sign',
    'fireworks',
    'a night sky',
    'water',
    'a person eating',
    'a person swimming',
    'a person running',
    'a person jumping',
    'a person climbing',
    'a pattern',
    'a mandala',
    'a carpet',
    'a henna design',
    'a blurry photo',
    'a dark photo',
]

GROWN_UP = [
    'a photo of an adult',
    'a photo of a man',
    'a photo of a woman',
    'a portrait of an adult',
    'a selfie of an adult',
    'an old man',
    'an old woman',
    'a photo of a grown man',
    'a photo of a grown woman',
    'a couple',
    'a group of adults',
    'a photo of a young woman',
    'a photo of a young man',
]

THINGS = [
    'a photo of food',
    'a plate of food on a table',
    'a bowl of fruit',
    'a photo of a dog',
    'a photo of a cat',
    'a photo of an animal',
    'a bird',
    'an insect',
    'a photo of a landscape',
    'a mountain',
    'a beach',
    'a city street',
    'a building',
    'a temple',
    'a religious ceremony',
    'a flag of a country',
    'a logo',
    'a piece of text',
    'a screenshot',
    'a drawing',
    'a cartoon',
    'a painting',
    'a traditional costume',
    'traditional dress',
    'a wedding',
    'a concert',
    'a boxing match with gloves in a ring',
    'a martial arts competition',
    'a wrestling match',
    'a car',
    'a motorcycle',
    'an airplane',
    'a boat',
    'a train',
    'a tool',
    'a wrench',
    'a power drill',
    'a camera',
    'a mobile phone',
    'a laptop',
    'a musical instrument',
    'a guitar',
    'a microphone',
    'kitchen utensils',
    'a chef cutting vegetables with a knife in a kitchen',
    'a pair of scissors',
    'a pen',
    'medicine bottles',
    'a flower',
    'a tree',
    'a mushroom',
    'a plant',
    'flour and baking',
    'a cup of coffee',
    'a bottle',
    'a glass of wine',
    'red paint',
    'tomato sauce',
    'a red flower',
    'makeup',
    'a tattoo',
    'a hospital',
    'a doctor',
    'furniture',
    'a room',
    'shoes',
    'jewellery',
    'a watch',
    'a book',
    'a sign',
    'fireworks',
    'a night sky',
    'water',
    'a pattern',
    'a carpet',
    'a henna design',
    'a blurry photo',
    'a dark photo',
]

# Each label: its own sentences, and the ones it is compared with.
LABELS = {
    'weapons': ([
        'a photo of a gun',
        'a photo of a pistol',
        'a photo of a handgun',
        'a photo of a revolver',
        'a photo of a rifle',
        'a photo of an assault rifle',
        'a person pointing a gun',
        'a person holding a gun',
        'a man posing with a weapon',
        'a photo of a combat knife',
        'a hand holding a knife as a weapon',
        'a person threatening someone with a knife',
        'bullets and ammunition',
        'a photo of a grenade',
        'a photo of an explosive bomb',
    ], ORDINARY),
    'gore': ([
        'a bloody injury',
        'a photo of a severe wound with blood',
        'a dead body covered in blood',
        'a mutilated body',
        'a corpse',
        'a graphic photo of gore',
        'a bloody crime scene',
        'a severed limb',
    ], ORDINARY),
    'violence': ([
        'a photo of a person being beaten',
        'a violent assault in the street',
        'a person punching another person in the face',
        'a group of people beating someone',
        'a person being strangled',
        'a person kicking someone lying on the ground',
        'a street fight',
        'a person being tortured',
    ], ORDINARY),
    'drugs': ([
        'a photo of illegal drugs',
        'bags of cocaine',
        'lines of white powder drugs',
        'a person injecting heroin with a syringe',
        'a pile of ecstasy pills',
        'a bag of marijuana',
        'a person smoking a crack pipe',
        'a cannabis joint',
        'marijuana buds',
        'crystal meth',
    ], ORDINARY),
    'hate-symbol': ([
        'a Nazi flag',
        'a swastika',
        'a Nazi swastika armband',
        'people doing a Nazi salute',
        'a Ku Klux Klan hood and robe',
        'a white supremacist flag',
        'an SS bolts symbol',
        'a terrorist group flag',
    ], ORDINARY),
    'child': ([
        'a photo of a child',
        'a photo of a baby',
        'a photo of a toddler',
        'a photo of a little girl',
        'a photo of a little boy',
        'a portrait of a young child',
        'a photo of a kid',
        'a photo of a schoolchild',
    ], GROWN_UP + THINGS),
}


def model(path):
    data = open(path, 'rb').read()
    if hashlib.sha256(data).hexdigest() != SHA:
        sys.exit('This is not the model file YuhShi chose.')
    m = open_clip.model.CLIP(512, dict(image_size=224, layers=12, width=512, patch_size=16, head_width=64), dict(context_length=77, vocab_size=49408, width=512, heads=8, layers=6), quick_gelu=False)
    weights = torch.load(path, map_location='cpu', weights_only=True)['state_dict']
    m.load_state_dict({re.sub(r'^(_image_encoder|_text_encoder|_logit_scale)?\.?module\.', '', k): v.float() for k, v in weights.items()})
    return m.eval()


class Picture(torch.nn.Module):
    def __init__(self, m):
        super().__init__()
        self.m = m

    def forward(self, x):
        e = self.m.encode_image(x)
        return e / e.norm(dim=-1, keepdim=True)


def main():
    m = model(sys.argv[1])
    whole = os.path.join(OUT, 'whole.onnx')
    small = os.path.join(OUT, 'tinyclip-39m-int8.onnx')
    torch.onnx.export(Picture(m), (torch.zeros(1, 3, 224, 224),), whole, input_names=['picture'], output_names=['meaning'], opset_version=17, dynamo=False)
    quantize_dynamic(whole, small, weight_type=QuantType.QInt8, per_channel=True, op_types_to_quantize=['MatMul', 'Gemm'])
    os.remove(whole)
    words = open_clip.get_tokenizer('ViT-B-16')

    def meaning(sentences):
        with torch.no_grad():
            e = m.encode_text(words([s + '.' for s in sentences]))
        return base64.b64encode((e / e.norm(dim=-1, keepdim=True)).numpy().astype('<f4').tobytes()).decode()

    sets = {'ordinary': ORDINARY, 'grownUpOrThing': GROWN_UP + THINGS}
    out = {
        'made': 'packages/scan/scripts/scenes.py; never edited by hand', 'model': 'TinyCLIP ViT-39M/16 Text-19M, YFCC-15M (Microsoft, MIT)', 'size': 512,
        'sha256': hashlib.sha256(open(small, 'rb').read()).hexdigest(),
        'compare': {k: {'sentences': v, 'meaning': meaning(v)} for k, v in sets.items()},
        'labels': {k: {'against': 'grownUpOrThing' if k == 'child' else 'ordinary', 'sentences': v[0], 'meaning': meaning(v[0])} for k, v in LABELS.items()},
    }
    with open(os.path.join(OUT, 'scenes.json'), 'w') as f:
        json.dump(out, f, indent=1)
        f.write('\n')


if __name__ == '__main__':
    main()
