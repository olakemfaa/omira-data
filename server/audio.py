# Turns any recording into 16 kHz sound the speech engine can read, and works out who is speaking.
# Two separate channels mean two people. One channel is split by voice. Nothing leaves this computer.
import sys, json, os, wave
import av, numpy as np

def main(src, base, models, plain=False):
    c = av.open(src)
    s = next((x for x in c.streams if x.type == 'audio'), None)
    if s is None: return {'error': 'That file has no sound in it.'}
    stereo = (s.channels or 1) >= 2
    r = av.AudioResampler(format='s16', layout='stereo' if stereo else 'mono', rate=16000)
    parts = []
    for f in c.decode(s):
        for o in r.resample(f): parts.append(o.to_ndarray().reshape(-1))
    for o in r.resample(None) or []: parts.append(o.to_ndarray().reshape(-1))
    if not parts: return {'error': 'That recording is empty.'}
    x = np.concatenate(parts)
    if stereo: x = x[: len(x) // 2 * 2].reshape(-1, 2)
    n = len(x); seconds = n / 16000
    if seconds < 1: return {'error': 'That recording is shorter than one second.'}
    def save(a, name):
        p = f'{base}-{name}.wav'
        with wave.open(p, 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000); w.writeframes(a.astype('<i2').tobytes())
        return p
    if stereo:
        l, q = x[:, 0].astype(np.float64), x[:, 1].astype(np.float64)
        el, eq, d = np.sqrt((l * l).mean()), np.sqrt((q * q).mean()), np.sqrt(((l - q) ** 2).mean())
        # Real two-sided recordings carry a different voice in each ear. Ordinary stereo is nearly the same on both sides.
        if min(el, eq) > 20 and d > 0.6 * max(el, eq):
            return {'seconds': seconds, 'tracks': [{'file': save(x[:, 0], 'a'), 'speaker': 'Speaker 1'}, {'file': save(x[:, 1], 'b'), 'speaker': 'Speaker 2'}], 'turns': []}
        x = x.astype(np.int32).mean(axis=1).astype(np.int16)
    turns = []
    if plain: return {'seconds': seconds, 'tracks': [{'file': save(x, 'm')}], 'turns': []}
    try:
        import sherpa_onnx as so
        seg = os.path.join(models, 'sherpa-onnx-pyannote-segmentation-3-0', 'model.onnx')
        emb = next((os.path.join(models, f) for f in ('wespeaker_en_voxceleb_CAM++_LM.onnx', 'nemo_en_titanet_small.onnx') if os.path.exists(os.path.join(models, f))), '')
        if os.path.exists(seg) and emb:
            cfg = so.OfflineSpeakerDiarizationConfig(segmentation=so.OfflineSpeakerSegmentationModelConfig(pyannote=so.OfflineSpeakerSegmentationPyannoteModelConfig(model=seg), num_threads=4), embedding=so.SpeakerEmbeddingExtractorConfig(model=emb, num_threads=4), clustering=so.FastClusteringConfig(num_clusters=2), min_duration_on=0.2, min_duration_off=0.4)
            for t in so.OfflineSpeakerDiarization(cfg).process(x.astype(np.float32) / 32768).sort_by_start_time():
                turns.append({'start': round(t.start, 2), 'end': round(t.end, 2), 'speaker': f'Speaker {t.speaker + 1}'})
    except Exception as e: print('speakers not separated:', e, file=sys.stderr)
    return {'seconds': seconds, 'tracks': [{'file': save(x, 'm')}], 'turns': turns}

print(json.dumps(main(sys.argv[1], sys.argv[2], sys.argv[3], len(sys.argv) > 4)))
