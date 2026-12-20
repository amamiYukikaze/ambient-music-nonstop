"""Native offline ACE Music Flash adapter. CLI lives outside configurable model folders."""
import hashlib
import subprocess
import time
from pathlib import Path
from .config import DATA

ID = 'ace-music-v1-flash'
REVISION = '992ec990d757354e82d0854ef2a00e7950a8c6c6'
WEIGHT = 'ace-music-v1-flash-q4_0.gguf'
ENGINE = 'audio-v0.9.8-mr3-acemusic'
BIN = DATA/'tools'/ENGINE
CLI = BIN/'audiocpp_cli.exe'
CLI_SHA = 'cc5dfe2c8c54484f52186d889c741b29dd7d833ae623792c2754dcc79e336148'
WEIGHT_SHA = '6c29a9a25f1f4f4d303f36437f0a7055d4ecffcedb7d6a8885d61370fb66b9b3'

def required(folder):
    return [folder/WEIGHT, CLI, *(BIN/n for n in (
        'ggml.dll','ggml-base.dll','ggml-cuda.dll','cudart64_13.dll',
        'cufft64_12.dll','cublas64_13.dll','cublasLt64_13.dll'))]

def command(req, output):
    return [str(CLI),'--task','gen','--family','ace_music','--model',
            str(Path(req['model_root'])/WEIGHT),'--backend','cuda','--threads','6',
            '--session-option','mem_saver=true','--text',req['prompt'],
            '--request-option',f"duration_sec={int(req['duration'])}",
            '--seed',str(int(req['seed'])),'--out-format','float32','--output-gain-db','-6',
            '--out',str(output),'--log']

def render(owner, req, log_path):
    from .models import MODELS
    from .qc import probe
    start=time.monotonic()
    if hashlib.sha256(CLI.read_bytes()).hexdigest()!=CLI_SHA:
        return dict(success=False,error_code='model_load_error',error='audio.cpp CLI checksum mismatch')
    output=Path(req['output'])/'flash.wav'
    output.unlink(missing_ok=True)
    # The producer owns the actual GPU process so pause/quit/timeout can terminate it.
    with log_path.open('ab') as log:
        process=subprocess.Popen(command(req,output),cwd=BIN,stdout=log,stderr=log,
                                 creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        owner.process=process
        try:
            if owner.stop.is_set():process.terminate()
            code=process.wait(timeout=1800)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
            raise RuntimeError('worker_timeout: ACE Music Flash')
        finally:
            owner.process=None
    if code or not output.is_file():
        return dict(success=False,error_code='generation_error',error=f'ACE Music Flash exited {code}')
    info=probe(output)
    if info['channels']!=2 or info['sample_rate']!=48000:
        return dict(success=False,error_code='generation_error',error='Expected 48 kHz stereo')
    return dict(success=True,model=MODELS[ID]['name'],model_variant=ID,model_revision=REVISION,
                engine=ENGINE,quantization='Q4_0',memory_saver=True,reference_audio_used=False,output_gain_db=-6,
                seed=req['seed'],duration_requested=req['duration'],elapsed_seconds=time.monotonic()-start,
                path=str(output),**info)
